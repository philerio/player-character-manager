import { expect, it, vi } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import worker, { type Env } from "../index";
import { lookupTool } from "../botLookupSchema";
import { readFileSync } from "node:fs";

const pc = { characterId: "player-character" };
const revoke =
  "INSERT INTO bot_delegations(revision,actor_id,command_id,enabled) VALUES(2,'dm','stop',0)";
export function checkBotLookups(
  create: () => Promise<{
    env: Env;
    sqlite: DatabaseSync;
    fund: () => Promise<void>;
  }>,
) {
  async function setup() {
    const context = await create();
    const { env, sqlite } = context;
    const confirm = vi.fn(async () => new Response(null, { status: 204 }));
    env.CAMPAIGN_BOT_CALLER = { fetch: confirm } as unknown as Fetcher;
    const read = async (
      topic: string,
      extra: object = {},
      proof: string = crypto.randomUUID(),
      key = env.CAMPAIGN_BOT_KEY,
    ) => {
      const response = await worker.fetch(
        new Request("http://localhost:8788/campaign-bot/lookup", {
          method: "POST",
          headers: {
            Authorization: "Bearer " + key,
            "X-Campaign-Proof": proof,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ grantRevision: 1, topic, ...extra }),
        }) as any,
        env,
      );
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      const body = (await response.json()) as any;
      if (!response.ok) expect(body.data).toBeUndefined();
      return { status: response.status, ...body };
    };
    function interrupt(sql: string) {
      const prepare = env.DB.prepare.bind(env.DB);
      const spy = vi.spyOn(env.DB, "prepare").mockImplementation((query) => {
        if (query.startsWith("SELECT 1 FROM players p WHERE ")) {
          spy.mockRestore();
          sqlite.exec(sql);
        }
        return prepare(query);
      });
    }
    return { ...context, confirm, read, interrupt };
  }
  it("09.2 includes the public calendar in the authorized dates lookup", async () => {
    const { read, sqlite } = await setup();
    const result = await read("dates");
    expect(result.status).toBe(200);
    expect(result.data.world.calendar.holidays).toHaveLength(14);
    expect(result.data.world.calendar.zone).toBe("America/New_York");
    sqlite.exec(revoke);
    expect((await read("dates")).status).toBe(403);
  });
  it("07.9 rejects a personal verifier that ignores cancellation and answers late", async () => {
    const { read, confirm } = await setup();
    vi.useFakeTimers();
    let finish!: (response: Response) => void;
    confirm.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    try {
      const lookup = read("notes");
      await vi.waitFor(() => expect(finish).toBeDefined());
      await vi.advanceTimersByTimeAsync(3001);
      expect((await lookup).status).toBe(403);
      finish(new Response(null, { status: 204 }));
      await vi.advanceTimersByTimeAsync(1);
      expect(confirm).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
  it("07.6 denies missing or interchangeable credentials and verifier failures", async () => {
    const { env, read, confirm } = await setup();
    env.CAMPAIGN_BOT_WEBHOOK_KEY = crypto.randomUUID();
    for (const proof of [
      "",
      "short",
      env.CAMPAIGN_BOT_KEY!,
      env.CAMPAIGN_BOT_WEBHOOK_KEY,
    ]) {
      expect((await read("notes", {}, proof)).status).toBe(403);
    }
    expect((await read("notes", {}, crypto.randomUUID(), "wrong")).status).toBe(
      403,
    );
    expect(confirm).not.toHaveBeenCalled();
    confirm
      .mockRejectedValueOnce(Error("Private verifier failure"))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    const failed = await read("notes");
    expect(failed.status).toBe(403);
    expect(JSON.stringify(failed)).not.toContain("Private verifier failure");
    expect((await read("notes")).status).toBe(403);
    delete env.CAMPAIGN_BOT_CALLER;
    expect((await read("notes")).status).toBe(403);
  });
  it("07.6 accepts only the topic's bounded arguments without caller identity or commands", async () => {
    const { read, confirm } = await setup();
    for (const topic of [
      "__proto__",
      "constructor",
      "mail.send",
      "auth.login",
      "finance.post",
      "sheet.review",
      "thread",
      "sheet",
      "npcs",
    ]) {
      expect((await read(topic)).status).toBe(400);
    }
    for (const input of [
      { dmId: "other" },
      { sessionToken: "x" },
      { accountId: "other" },
      { action: "mail.send" },
      { sql: "select 1" },
      { page: -1 },
      { page: 0.5 },
      { page: 1e10 },
      { search: [] },
      { search: " " },
      { search: "x".repeat(121) },
      { after: { at: 1, key: "x" } },
      pc,
    ]) {
      expect((await read("characters", input)).status).toBe(400);
    }
    expect((await read("notes", { grantRevision: 3 })).status).toBe(403);
    expect(confirm).not.toHaveBeenCalled();
    expect((await read("sheet", { characterId: "unknown" })).status).toBe(403);
    expect((await read("reviews", { ...pc, filter: "approved" })).status).toBe(
      400,
    );
  });
  it("07.6 rechecks the DM before reading and before returning private data", async () => {
    const { sqlite, read, confirm, interrupt } = await setup();
    confirm.mockImplementationOnce(async () => {
      sqlite.exec("UPDATE players SET active=0 WHERE id='dm'");
      return new Response(null, { status: 204 });
    });
    expect((await read("characters")).status).toBe(403);
    sqlite.exec("UPDATE players SET active=1 WHERE id='dm'");
    interrupt(revoke);
    expect((await read("characters")).status).toBe(403);
  });
  it("07.6 withholds a character on reassignment, archive or DM ownership", async () => {
    const { read, sqlite, interrupt } = await setup();
    interrupt(
      "UPDATE characters SET player_id='other' WHERE id='player-character'",
    );
    expect((await read("sheet", pc)).status).toBe(403);
    sqlite.exec("UPDATE characters SET active=0 WHERE id='player-character'");
    expect((await read("wallet", pc)).status).toBe(403);
    sqlite.exec("UPDATE players SET role='dm' WHERE id='other'");
    expect((await read("characters")).data.items).toEqual([]);
    expect(
      (await read("sheet", { characterId: "other-character" })).status,
    ).toBe(403);
  });
  it("07.6 searches only disclosed text, pages records, and never returns unrelated data", async () => {
    const { read, sqlite, interrupt } = await setup();
    const add = sqlite.prepare(
      "INSERT INTO records(kind,id,character_id,updated_at,data) VALUES('journal',?,?,?,?)",
    );
    for (let i = 1; i <= 15; i++)
      add.run(
        "entry-" + i,
        i === 15 ? "other-character" : pc.characterId,
        String(100 + i),
        JSON.stringify({
          title: "Gate " + i,
          notes: "Find 100% of it",
          extra: "secret",
          deleted: i === 14,
        }),
      );
    const one = await read("journal", { ...pc, search: "100%" });
    expect(one.data.items).toHaveLength(12);
    expect(one.data.items[0].title).toBe("Gate 13");
    expect(JSON.stringify(one.data)).not.toContain("secret");
    expect(
      (await read("journal", { ...pc, page: one.data.nextPage })).data.items,
    ).toEqual([{ id: "entry-1", title: "Gate 1", notes: "Find 100% of it" }]);
    expect(
      (await read("journal", { ...pc, search: "secret" })).data.items,
    ).toEqual([]);
    sqlite.exec(
      `UPDATE territories SET data=json_set(data,'$.scoutingWebhookUrl','never-show','$.assets',json('[{"token":"secret"}]'))`,
    );
    expect(JSON.stringify((await read("territories", pc)).data)).not.toMatch(
      /never-show|secret|mapUrl/,
    );
    expect(
      (await read("hexes", { ...pc, search: "DM secret" })).data.items.length,
    ).toBe(3);
    interrupt("UPDATE territories SET active=0");
    expect((await read("hexes", pc)).status).toBe(403);
    expect((await read("territories", pc)).data.items).toEqual([]);
  });
  it("07.6 leaves unopened purses alone and reads a real posting with its running balance", async () => {
    const { read, sqlite, fund } = await setup();
    const changes = () => sqlite.prepare("SELECT total_changes() n").get()?.n;
    const before = changes();
    expect((await read("wallet", pc)).data.balance).toBeNull();
    expect((await read("bills", pc)).data.initialized).toBe(false);
    expect((await read("ledger", pc)).data.initialized).toBe(false);
    expect(changes()).toBe(before);
    await fund();
    const after = changes();
    expect((await read("wallet", pc)).data.balance.gp).toBe(10);
    expect((await read("bills", pc)).data.items).toEqual([]);
    expect(
      (await read("ledger", { ...pc, search: "toll" })).data.items[0],
    ).toMatchObject({
      label: "Bridge toll",
      coins: { gp: 10 },
      runningBalance: { gp: 10 },
    });
    expect(changes()).toBe(after);
  });
  it("07.6 withholds oversized answers and permits a narrower search without truncation", async () => {
    const { read, sqlite } = await setup();
    const add = sqlite.prepare(
      "INSERT INTO records(kind,id,character_id,updated_at,data) VALUES('journal',?,?,?,?)",
    );
    const notes = "Full entry " + "a".repeat(24000);
    for (let i = 0; i < 12; i++)
      add.run(
        "large-" + i,
        pc.characterId,
        String(i),
        JSON.stringify({ title: "Volume " + i, notes }),
      );
    const large = await read("journal", pc);
    expect(large.status).toBe(413);
    expect(JSON.stringify(large)).not.toContain("Full entry");
    const one = await read("journal", { ...pc, search: "Volume 11" });
    expect(one.data.items[0].notes).toBe(notes);
  });
  it("07.6 keeps the direct API and MCP lookup contracts aligned", () => {
    const api = JSON.parse(
      readFileSync("docs/architecture/campaign-bot.openapi.json", "utf8"),
    );
    const post = api.paths["/campaign-bot/lookup"].post;
    expect(post.parameters).toContainEqual(
      expect.objectContaining({
        in: "header",
        name: "X-Campaign-Proof",
        required: true,
      }),
    );
    expect(post.requestBody.content["application/json"].schema).toEqual(
      lookupTool.inputSchema,
    );
  });
}
