import { describe, expect, it, vi } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import type { Env } from "../index";
import { monitorBot } from "../botSync";
import { readBotHealth } from "../botHealth";
import { openCampaignMemory } from "../../scripts/campaign-bot/memory";
import { syncCampaignWork } from "../../scripts/campaign-bot/sync";

export function checkBotSync(
  current: () => { env: Env; sqlite: DatabaseSync },
  bot: (path: string, data?: object) => Promise<{ status: number; data: any }>,
  grant: () => Promise<{
    delegate: (enabled: boolean, revision: number) => Promise<unknown>;
    edit: (revision?: number) => Promise<void>;
    approve: (id: string) => Promise<void>;
  }>,
) {
  const now = 1_800_000_000_000;
  const alertKey = "private-test-alert-01234567890123456789";
  const setup = async () => {
    const commands = await grant();
    const { env, sqlite } = current();
    const send = vi.fn(async () => new Response(null, { status: 202 }));
    env.CAMPAIGN_BOT_WEBHOOK_KEY = alertKey;
    env.CAMPAIGN_BOT_WAKE = { fetch: send } as unknown as Fetcher;
    const saved = () =>
      JSON.parse(
        String(
          sqlite
            .prepare("SELECT value FROM settings WHERE key='backend.botSync'")
            .get()?.value ?? "null",
        ),
      );
    const tick = (at = now) => monitorBot(env.DB, env, at);
    return { ...commands, send, saved, tick, env, sqlite };
  };
  const position = async () => {
    const response = await bot("events", {
      after: 0,
      checkpoint: "",
      grantRevision: 1,
    });
    expect(response.status).toBe(200);
    return {
      after: response.data.next,
      checkpoint: response.data.checkpoint,
      grantRevision: 1,
    };
  };
  describe("07.9 usage limits and interrupted requests", () => {
    const limited = (retry?: string) =>
      new Response("Private service error", {
        status: 429,
        headers: retry ? { "Retry-After": retry } : {},
      });
    const read = async (request: object) => (await bot("mcp", request)).data;
    it("honors a multiday reset across new work, idle checks and an earlier receipt", async () => {
      const { send, tick, approve, edit, saved, env } = await setup();
      const start = Date.now(),
        due = start + 172800000;
      await approve("north");
      send.mockResolvedValueOnce(limited("172800"));
      await tick(start);
      expect(saved()).toMatchObject({ lastResult: "limited", retryAt: due });
      expect((await bot("work")).data.retryAt).toBe(due);
      expect((await bot("confirm", await position())).status).toBe(200);
      await tick(start + 5000);
      await edit();
      await approve("west");
      await tick(due - 1);
      expect(send).toHaveBeenCalledOnce();
      const health = await readBotHealth(env.DB, env, "dm", {
        revision: 1,
        enabled: true,
        granted: true,
      });
      expect(health.sync).toMatchObject({
        events: 1,
        retryAt: due,
        nextAttemptAt: due,
      });
      expect(JSON.stringify([saved(), health])).not.toContain(
        "Private service",
      );
      const memory = openCampaignMemory(":memory:", "limit");
      try {
        await expect(
          syncCampaignWork(memory, read, 1, "scheduled"),
        ).rejects.toMatchObject({ retryAt: due });
        expect(memory.status().events).toBe(0);
      } finally {
        memory.close();
      }
      await Promise.all([tick(due), tick(due)]);
      expect(send).toHaveBeenCalledTimes(2);
      expect(saved().retryAt).toBeUndefined();
      expect(saved().confirmedThrough).toBe(1);
    });
    it("handles UTC retry dates and temporary service backoff separately", async () => {
      const { send, tick, approve, saved } = await setup();
      await approve("track");
      const reset = now + 36000000;
      send
        .mockResolvedValueOnce(limited(new Date(reset).toUTCString()))
        .mockResolvedValueOnce(
          new Response(null, {
            status: 503,
            headers: { "Retry-After": "7200" },
          }),
        );
      await tick();
      expect(saved().retryAt).toBe(reset);
      await tick(reset - 1);
      expect(send).toHaveBeenCalledOnce();
      await tick(reset);
      expect(saved()).toMatchObject({
        lastResult: "failed",
        serviceRetryAt: reset + 7200000,
      });
      expect(saved().retryAt).toBeUndefined();
      await tick(reset + 7199999);
      expect(send).toHaveBeenCalledTimes(2);
      await tick(reset + 7200000);
      expect(send).toHaveBeenCalledTimes(3);
    });
    it("leaves undated limits to a scheduled bot check and rejects old attempts", async () => {
      const { edit, send, tick, approve, env, saved, delegate } = await setup();
      await edit();
      const [change] = (await bot("changes")).data.changes;
      const { id, through, sheetRevision, grantRevision } = change;
      send
        .mockResolvedValueOnce(limited())
        .mockResolvedValueOnce(limited("Private nonsense"));
      await tick();
      await approve("tower");
      await tick(now + 30 * 86400000);
      expect(send).toHaveBeenCalledOnce();
      const first = (await bot("work")).data;
      expect(first.pauseId).toBeTruthy();
      expect((await bot("changes")).status).toBe(403);
      expect(
        (
          await bot("review", {
            id,
            through,
            sheetRevision,
            grantRevision,
            result: change.suggested,
          })
        ).status,
      ).toBe(409);
      const h = await readBotHealth(env.DB, env, "dm", {
        enabled: true,
        revision: 1,
        granted: true,
      });
      expect(h.sync?.paused).toBe(true);
      expect(h.sync?.nextAttemptAt).toBeUndefined();
      expect(JSON.stringify(h)).not.toContain(first.pauseId);
      const memory = openCampaignMemory(":memory:", "manual");
      try {
        await expect(syncCampaignWork(memory, read)).rejects.toThrow(
          /scheduled bot check/,
        );
        expect(saved().pauseId).toBe(first.pauseId);
        const result = await syncCampaignWork(memory, read, 10, "scheduled");
        expect(result.reviews.cleared).toBe(1);
        expect(memory.status().events).toBe(1);
        expect(saved().pauseId).toBeUndefined();
        await approve("more");
        await tick(now + 600000);
        const second = (await bot("work")).data;
        expect(second.pauseId).toBeTruthy();
        expect(second.pauseId).not.toBe(first.pauseId);
        expect(JSON.stringify(saved())).not.toContain("Private nonsense");
        expect(
          (await bot("resume", { grantRevision, pauseId: first.pauseId }))
            .status,
        ).toBe(409);
        expect(
          (
            await bot("resume", {
              grantRevision,
              pauseId: second.pauseId,
              dmId: "dm",
            })
          ).status,
        ).toBe(400);
        expect(saved().pauseId).toBe(second.pauseId);
        await delegate(false, 1);
        expect(
          (await bot("resume", { grantRevision, pauseId: second.pauseId }))
            .status,
        ).toBe(403);
        await delegate(true, 2);
        expect(
          (await bot("resume", { grantRevision, pauseId: second.pauseId }))
            .status,
        ).toBe(409);
        expect((await bot("work")).data.pauseId).toBeUndefined();
      } finally {
        memory.close();
      }
    });
    it("ignores a late quota response when a later wake-up owns the batch", async () => {
      const { approve, send, tick, saved } = await setup();
      await approve("hill");
      send.mockImplementationOnce(async () => {
        await tick(now + 60000);
        return limited();
      });
      await tick();
      expect(saved()).toMatchObject({
        lastAttemptAt: now + 60000,
        lastResult: "accepted",
      });
      expect(saved().pauseId).toBeUndefined();
    });
    it("drops a delayed usage response after the DM revokes and grants access again", async () => {
      const { approve, send, tick, saved, delegate } = await setup();
      await approve("river");
      send.mockImplementationOnce(async () => {
        await delegate(false, 1);
        await delegate(true, 2);
        await tick(now + 1);
        return limited();
      });
      await tick();
      expect(saved()).toMatchObject({
        grantRevision: 3,
        lastResult: "accepted",
      });
      expect(saved().pauseId).toBeUndefined();
    });
    it("abandons a hung event read, ignores its late page and retries from committed memory", async () => {
      const { approve, saved } = await setup();
      await approve("harbor");
      const memory = openCampaignMemory(":memory:", "late");
      vi.useFakeTimers();
      let finish!: () => void,
        aborted = false;
      try {
        const job = syncCampaignWork(memory, async (request, signal) => {
          const data = await read(request);
          if (request.params.name === "readEvents") {
            signal!.addEventListener("abort", () => {
              aborted = true;
            });
            await new Promise<void>((resolve) => {
              finish = resolve;
            });
          }
          return data;
        });
        const rejected = expect(job).rejects.toThrow(/timed out/);
        await vi.waitFor(() => expect(finish).toBeDefined());
        await vi.advanceTimersByTimeAsync(30001);
        await rejected;
        expect(aborted).toBe(true);
        finish();
        await vi.advanceTimersByTimeAsync(1);
        expect(memory.status().events).toBe(0);
        expect(saved()).toBeNull();
        vi.useRealTimers();
        await syncCampaignWork(memory, read);
        expect(saved().confirmedThrough).toBe(memory.status().cursor);
        expect(memory.status().events).toBe(1);
      } finally {
        vi.useRealTimers();
        memory.close();
      }
    });
  });
  it("07.8 separates failed and accepted signals from receipts and leaves outstanding flags with the DM", async () => {
    const { edit, approve, send, saved, tick, env } = await setup();
    const status = () =>
      readBotHealth(env.DB, env, "dm", {
        enabled: true,
        revision: 1,
        granted: true,
      });
    await edit();
    await approve("north");
    const at = Date.now();
    send.mockRejectedValueOnce(Error("Private failure"));
    await tick(at);
    const before = saved();
    const failed = await status();
    expect(failed).toMatchObject({
      reviews: 1,
      flagged: 0,
      wakeConfigured: true,
      sync: {
        events: 1,
        wake: { at, result: "failed" },
        nextAttemptAt: at + 60000,
      },
    });
    expect(send).toHaveBeenCalledOnce();
    expect(saved()).toEqual(before);
    expect(JSON.stringify(failed)).not.toMatch(/Private|Northern|private-test/);
    await tick(at + 60000);
    const accepted = await status();
    expect(accepted.sync?.wake?.result).toBe("accepted");
    expect(accepted.sync?.confirmedAt).toBeUndefined();
    expect(accepted.activity).toContainEqual({ kind: "failed", at });
    expect((await bot("confirm", await position())).status).toBe(200);
    const [{ id, grantRevision, through, sheetRevision }] = (
      await bot("changes")
    ).data.changes;
    expect(
      (
        await bot("review", {
          id,
          grantRevision,
          through,
          sheetRevision,
          result: "flag",
        })
      ).status,
    ).toBe(200);
    const done = await status();
    expect(done).toMatchObject({
      reviews: 0,
      flagged: 1,
      sync: { events: 0, confirmedAt: expect.any(Number) },
    });
    expect(done.sync?.nextAttemptAt).toBeUndefined();
    expect(done.activity.map((a) => a.kind)).toContain("flag");
  });
  it("07.5 resumes only unfinished reviews after a lost response and keeps memory free of edits", async () => {
    const { edit, send, tick, sqlite } = await setup();
    await edit();
    await edit(2);
    await tick();
    const memory = openCampaignMemory(":memory:", "test");
    const read = async (request: object) => (await bot("mcp", request)).data;
    const count = () =>
      sqlite.prepare("SELECT count(*) n FROM sheet_bot_checks").get()?.n;
    try {
      await expect(
        syncCampaignWork(memory, async (request) => {
          const data = await read(request);
          if (request.params.name === "reviewChange")
            throw Error("Response lost");
          return data;
        }),
      ).rejects.toThrow("Response lost");
      expect(count()).toBe(1);
      await tick(now + 29_999);
      expect(send).toHaveBeenCalledOnce();
      await tick(now + 30_000);
      expect(send).toHaveBeenCalledTimes(2);
      const next = await syncCampaignWork(memory, read);
      expect(next.reviews).toEqual({ cleared: 1, flagged: 0, conflicts: 0 });
      expect(next.changesPending).toBe(false);
      expect(count()).toBe(2);
      expect(memory.status()).toEqual({ events: 0, cursor: 0 });
      await tick(now + 60_000);
      expect(send).toHaveBeenCalledTimes(2);
    } finally {
      memory.close();
    }
  });
  it("07.5 blocks stale reads and duplicate runs leave exactly one receipt", async () => {
    const { edit, delegate, sqlite } = await setup();
    await edit();
    expect((await bot("changes", { grantRevision: 0 })).status).toBe(400);
    await delegate(false, 1);
    await delegate(true, 2);
    expect((await bot("changes", { grantRevision: 1 })).status).toBe(409);
    const memory = openCampaignMemory(":memory:", "test");
    const run = () =>
      syncCampaignWork(
        memory,
        async (request) => (await bot("mcp", request)).data,
      );
    try {
      const results = await Promise.all([run(), run()]);
      expect(results.every((r) => !r.changesPending)).toBe(true);
      expect(
        sqlite.prepare("SELECT result,reason FROM sheet_bot_checks").all(),
      ).toEqual([{ result: "clear", reason: "routine" }]);
    } finally {
      memory.close();
    }
  });
  describe("07.4 scheduled Campaign Bot work", () => {
    it("keeps idle and disconnected jobs silent and checks pairing before dispatch", async () => {
      const { tick, send, approve, env, saved, sqlite } = await setup();
      await tick();
      await approve("north");
      env.CAMPAIGN_BOT_WEBHOOK_KEY = env.CAMPAIGN_BOT_KEY;
      await tick();
      env.CAMPAIGN_BOT_WEBHOOK_KEY = undefined;
      await tick();
      env.CAMPAIGN_BOT_WEBHOOK_KEY = alertKey;
      env.CAMPAIGN_BOT_DM_ID = "other";
      await tick();
      env.CAMPAIGN_BOT_DM_ID = "dm";
      sqlite.exec("UPDATE players SET active=0 WHERE id='dm'");
      await tick();
      expect(send).not.toHaveBeenCalled();
      expect(saved()).toBeNull();
    });
    it("coalesces mixed work, keeps pending sheets independent and excludes DM-only flags", async () => {
      const { tick, edit, approve, send, saved } = await setup();
      await edit();
      await approve("north");
      await approve("south");
      expect((await bot("work")).data).toEqual({
        ok: true,
        grantRevision: 1,
        approvedThrough: 2,
        confirmedThrough: 0,
        changesPending: true,
      });
      await Promise.all([tick(), tick(), tick()]);
      expect(send).toHaveBeenCalledOnce();
      expect(saved().lastResult).toBe("accepted");
      expect(JSON.stringify(saved())).not.toMatch(
        /gear|Northern|Approved text|private-test|synthetic-only/,
      );
      expect((await bot("confirm", await position())).status).toBe(200);
      await tick(now + 10_000);
      expect(send).toHaveBeenCalledOnce();
      expect((await bot("work")).data.changesPending).toBe(true);
      await tick(now + 300_000);
      expect(send).toHaveBeenCalledTimes(2);
      const [{ id, grantRevision, through, sheetRevision }] = (
        await bot("changes")
      ).data.changes;
      expect(
        (
          await bot("review", {
            id,
            grantRevision,
            through,
            sheetRevision,
            result: "flag",
          })
        ).status,
      ).toBe(200);
      expect((await bot("work")).data.changesPending).toBe(false);
      await tick(now + 5_000_000);
      expect(send).toHaveBeenCalledTimes(2);
      expect(saved().attempts).toBe(0);
    });
    it("backs off after failures and accepted but unfinished runs, and caps the wait", async () => {
      const { tick, send, approve, saved } = await setup();
      await approve("north");
      send
        .mockRejectedValueOnce(Error("Private error"))
        .mockResolvedValueOnce(new Response(null, { status: 302 }));
      let at = now;
      for (const minutes of [1, 2, 20, 40, 60, 60, 60]) {
        await tick(at);
        const deadline = at + minutes * 60_000;
        expect(saved().nextAttemptAt).toBe(deadline);
        expect(saved().confirmedThrough).toBe(0);
        expect(JSON.stringify(saved())).not.toContain("Private error");
        const count = send.mock.calls.length;
        await tick(deadline - 1);
        expect(send).toHaveBeenCalledTimes(count);
        at = deadline;
      }
      expect(send).toHaveBeenCalledTimes(7);
    });
    it("times out even when the service ignores cancellation", async () => {
      const { tick, send, approve, saved } = await setup();
      await approve("north");
      vi.useFakeTimers();
      send.mockImplementationOnce(() => new Promise<Response>(() => {}));
      const task = tick();
      await vi.advanceTimersByTimeAsync(5001);
      await task;
      expect(saved()).toMatchObject({
        lastResult: "timeout",
        lastTimeoutAt: now,
        confirmedThrough: 0,
        nextAttemptAt: now + 60_000,
      });
    });
    it("requires the correct immutable approval and never rolls confirmations back", async () => {
      const { approve, delegate, saved } = await setup();
      await approve("north");
      const old = await position();
      await approve("south");
      const latest = await position();
      expect((await bot("work", { actor: "dm" })).status).toBe(400);
      for (const input of [
        { ...old, after: 0 },
        { ...old, unexpected: true },
        { ...old, checkpoint: "bad" },
        { ...old, grantRevision: null },
      ])
        expect((await bot("confirm", input)).status).toBe(400);
      for (const input of [
        { ...old, after: latest.after },
        { ...old, after: 1000 },
        { ...old, grantRevision: 3 },
      ])
        expect((await bot("confirm", input)).status).toBe(409);
      expect(saved()).toBeNull();
      expect((await bot("confirm", latest)).data.confirmedThrough).toBe(2);
      const confirmed = saved();
      for (const receipt of [old, latest]) {
        expect((await bot("confirm", receipt)).data.confirmedThrough).toBe(2);
        expect(saved()).toEqual(confirmed);
      }
      await delegate(false, 1);
      expect((await bot("confirm", latest)).status).toBe(403);
      await delegate(true, 2);
      expect((await bot("events", old)).status).toBe(409);
      expect((await bot("confirm", latest)).status).toBe(409);
      expect((await bot("work")).data.confirmedThrough).toBe(0);
    });
    it("cannot overwrite a receipt which arrived before the webhook returned", async () => {
      const { tick, send, approve, saved } = await setup();
      await approve("north");
      const receipt = await position();
      send.mockImplementationOnce(async () => {
        await bot("confirm", receipt);
        return new Response(null, { status: 202 });
      });
      await tick();
      expect(saved()).toMatchObject({
        confirmedThrough: 1,
        attempts: 0,
        lastResult: "accepted",
      });
      await approve("south");
      await tick(now + 10000);
      expect(send).toHaveBeenCalledTimes(2);
    });
    it("rechecks DM access in the confirmation write itself", async () => {
      const { env, sqlite, approve, saved } = await setup();
      await approve("north");
      const receipt = await position();
      const prepare = env.DB.prepare.bind(env.DB);
      let revoked = false;
      vi.spyOn(env.DB, "prepare").mockImplementation((sql: string) => {
        if (!revoked && sql.includes("INSERT INTO settings(key,value)")) {
          revoked = true;
          sqlite.exec(
            "INSERT INTO bot_delegations(revision,actor_id,command_id,enabled) VALUES(2,'dm','stop',0)",
          );
        }
        return prepare(sql);
      });
      expect([403, 409]).toContain((await bot("confirm", receipt)).status);
      expect(revoked).toBe(true);
      expect(saved()).toBeNull();
    });
  });
}
