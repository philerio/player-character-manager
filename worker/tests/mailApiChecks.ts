import { describe, expect, it, vi } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { validateMail } from "../../src/app/mailValidation";
import {
  localDirectory,
  googleDirectory,
  directorySource,
  readNpcs,
  type DirectorySource,
} from "../npcSheets";
import { syncNpcs, syncDueNpcs } from "../npcDirectory";
import { authenticated, authorize } from "../permissions";
import { noticeStatements, storeLetter } from "../mail";
import { releaseDueMail } from "../mailDispatch";

// Advance the disposable SQLite scheduler through the last in-flight courier.
// No dispatch guards, receipts or delivery rows are edited by the test.
export async function couriersArrive(sqlite: DatabaseSync, db: D1Database) {
  const due = Number(
    sqlite.prepare("SELECT max(arrival) due FROM mail_postage").get()?.due,
  );
  if (!due) return;
  if (!vi.isFakeTimers()) {
    vi.useFakeTimers({ toFake: ["Date"] });
    sqlite.function("unixepoch", (unit) =>
      unit === "subsec" ? Date.now() / 1000 : Math.floor(Date.now() / 1000),
    );
  }
  vi.setSystemTime(Math.max(Date.now(), due + 1000));
  await releaseDueMail(db);
}

type Input = Record<string, any>;
type Result = Promise<{ status: number; data: any }>;
const from = { voice: "character", characterId: "player-character" };
const letter = {
  from,
  subject: "At the bridge",
  body: "Meet at dawn.",
  commandId: "send-1",
};
const change = { field: "read", on: true, expectedVersion: 1 };
const otherMember = {
  voice: "character" as const,
  characterId: "other-character",
  playerId: "other",
};
export function checkMailApi(
  fixture: () => { sqlite: DatabaseSync; db: D1Database },
  signin: (id?: string) => Promise<string>,
  call: (action: string, input?: Input, method?: string) => Result,
  legacy: (action: string, input?: Input) => Result,
  beforeCommit: (fn: () => void) => void,
  beforeConfirm: (fn: () => void) => void,
) {
  const arrive = () => couriersArrive(fixture().sqlite, fixture().db);
  const free = { postage: { method: "foot", price: 0 } };
  const freePost = () =>
    fixture().sqlite.exec("UPDATE mail_rates SET foot=0,version=version+1");
  function local(npcId: string) {
    const { sqlite } = fixture();
    sqlite.exec(
      "INSERT INTO geo_movements(character_id,version,actor_id,command_id,request_hash,operation,hex_id) VALUES ('player-character',1,'dm','local',hex(zeroblob(32)),'place','damocles/M4')",
    );
    sqlite
      .prepare("INSERT INTO mail_addresses VALUES(?,1,'damocles/M4')")
      .run(npcId);
  }
  const api =
    (sessionToken: string) =>
    async (action: string, input: Input = {}, expected = 200) => {
      const { status, data } = await call("mail." + action, {
        sessionToken,
        ...input,
      });
      expect(status, action + " " + (data.error ?? "")).toBe(expected);
      if (status === 200) validateMail("mail." + action, data, input);
      return data;
    };
  const target = () =>
    fixture()
      .sqlite.prepare(
        "SELECT json_extract(data,'$.name') name FROM characters WHERE id='other-character'",
      )
      .get()!.name as string;
  async function actors() {
    const player = api(await signin()),
      other = api(await signin("other")),
      dm = api(await signin("dm"));
    const { contact } = await player("lookup", { name: target() });
    const request = { ...letter, to: contact };
    return { player, other, dm, request };
  }
  it("09.3 uses the actual letter or decision participant for time locks, preserving account mail and reading", async () => {
    const { player, dm, request } = await actors();
    const characterId = from.characterId;
    const incoming = {
      ...letter,
      from: { voice: "mask", name: "Guide" },
      to: { characterId, playerId: "player" },
    };
    const note = await dm("send", incoming);
    const choice = await dm("send", {
      ...incoming,
      choices: ["A", "B"],
      commandId: "formal",
    });
    await arrive();
    const pending = await player("send", {
      ...request,
      releaseMs: Date.now() + 3600000,
    });
    expect(
      (
        await call("world.tabletop", {
          sessionToken: await signin("dm"),
          characterId,
          commandId: "session",
          placements: [
            {
              characterId,
              ownerId: "player",
              expectedVersion: 0,
              expectedRevision: 0,
              target: { hexId: "damocles/M4" },
              arrived: "2099-02-12",
              available: "2099-02-12",
              note: "",
            },
          ],
        })
      ).status,
    ).toBe(200);
    await player("thread", { threadId: note.threadId });
    await player("change", { ...change, messageId: note.messageId });
    await player("send", { ...request, commandId: "later" }, 409);
    await player(
      "reply",
      {
        threadId: note.threadId,
        replyTo: note.messageId,
        commandId: "reply",
        body: "Can't come yet",
      },
      409,
    );
    await player(
      "decide",
      {
        threadId: choice.threadId,
        messageId: choice.messageId,
        choice: 0,
        commandId: "choose",
      },
      409,
    );
    await player(
      "schedule",
      { operation: "now", messageId: pending.messageId, expectedVersion: 1 },
      409,
    );
    await player("send", {
      ...letter,
      from: { voice: "account" },
      to: { dm: true },
      commandId: "question",
    });
  });
  it("09.10 uses three Eastern dates for one-off signatures and unknown addresses across clock changes", async () => {
    for (const [start, end] of [
      ["2027-03-12T15:30Z", "2027-03-15T14:30Z"],
      ["2027-11-05T14:30Z", "2027-11-08T15:30Z"],
    ]) {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(Date.parse(start));
      const dm = api(await signin("dm"));
      const address = {
        from: { voice: "mask", name: "Traveller" },
        to: { characterId: from.characterId, playerId: "player" },
      };
      const { options } = await dm("postage", address);
      expect(options).toEqual(
        ["foot", "mounted"].map((method, i) => ({
          method,
          price: i ? 5 : 1,
          fallback: true,
          arrival: Date.parse(end),
        })),
      );
      vi.useRealTimers();
    }
  });
  it("09.10 preserves the schedule controls and cost of an older NPC letter without postage", async () => {
    const { db, sqlite } = fixture();
    const token = await signin("dm"),
      dm = api(token),
      pc = api(await signin());
    const access = await authorize(
      db,
      await authenticated(db, token),
      "mail.send",
      {},
    );
    const threadId = "pre-courier";
    const messageId = await storeLetter(access, {
      threadId,
      commandId: "old-letter",
      body: "Legacy mail",
      releaseMs: Date.now() + 3600000,
      opening: {
        kind: "letter",
        subject: "Before couriers",
        members: [
          {
            playerId: "dm",
            voice: "npc",
            npcId: "mask-before",
            mask: { name: "Guide", title: "" },
          },
          {
            playerId: "player",
            voice: "character",
            characterId: from.characterId,
          },
        ],
      },
    });
    await pc("thread", { threadId }, 404);
    await dm("schedule", { messageId, expectedVersion: 1, operation: "now" });
    expect((await pc("thread", { threadId })).messages[0].body).toBe(
      "Legacy mail",
    );
    expect(sqlite.prepare("SELECT count(*) n FROM mail_postage").get()?.n).toBe(
      0,
    );
  });
  describe("06.7 DM correspondence", () => {
    const queue = { folder: "replies" };
    const to = { characterId: "player-character", playerId: "player" };
    const direct = { ...letter, to: { dm: true } };
    it("keeps a directory NPC's incoming mail with its own referee", async () => {
      const { dm, player } = await actors();
      const { npcId } = await dm("npc", {
        commandId: "librarian",
        name: "The Librarian",
        title: "Archivist",
        portraitRef: "guard",
      });
      await dm("contact", {
        ...to,
        npcId,
        mode: "contact",
        expectedVersion: 0,
      });
      local(npcId);
      freePost();
      const { messageId, threadId } = await player("send", {
        ...letter,
        ...free,
        to: { npcId },
      });
      fixture().sqlite.exec("UPDATE players SET role='dm' WHERE id='other'");
      const referee = api(await signin("other"));
      expect((await referee("inbox", queue)).items).toEqual([]);
      await referee("dismiss", { threadId, messageId }, 403);
      await dm("change", { ...change, messageId });
      expect((await dm("inbox", queue)).items).toMatchObject([
        { threadId, npcName: "The Librarian", delivery: { read: true } },
      ]);
      await dm("dismiss", { threadId, messageId });
      expect((await dm("thread", { threadId })).messages[0].delivery.read).toBe(
        true,
      );
    });
    it("keeps only the latest player delivery, independently of reading and archiving", async () => {
      const { player, dm, other, request } = await actors();
      const sessionToken = await signin("dm");
      const total = async () =>
        (await call("decisions.list", { sessionToken, filter: "all" })).data
          .counts.replies;
      await player("send", request);
      expect(await total()).toBe(0);
      await player("inbox", queue, 403);
      const { messageId, threadId } = await player("send", {
        ...direct,
        commandId: "dm-letter",
      });
      const target = { threadId, messageId };
      await other("dismiss", target, 403);
      expect((await player("thread", { threadId })).needsReply).toBeUndefined();
      await dm("change", { ...change, messageId, field: "archived" });
      expect((await dm("inbox", queue)).items).toMatchObject([
        { messageId, delivery: { archived: true, read: false } },
      ]);
      expect(await total()).toBe(1);
      await dm("dismiss", target);
      expect(await total()).toBe(0);
      expect(
        (await dm("thread", { threadId })).messages[0].delivery,
      ).toMatchObject({ archived: true, read: false, version: 2 });
      const response = await dm("reply", {
        threadId,
        replyTo: messageId,
        body: "At the inn",
        commandId: "dm-reply",
      });
      const again = (commandId: string) =>
        player("reply", {
          threadId,
          replyTo: response.messageId,
          commandId,
          body: "One more question",
        });
      const a = await again("first"),
        b = await again("second");
      await dm("dismiss", target);
      await dm("dismiss", { threadId, messageId: a.messageId }, 409);
      expect((await dm("inbox", queue)).items).toMatchObject([
        { messageId: b.messageId },
      ]);
      expect((await dm("thread", { threadId })).needsReply).toBe(b.messageId);
      await dm("dismiss", { threadId, messageId: b.messageId });
      expect((await dm("inbox", queue)).items).toEqual([]);
      expect((await dm("counts")).unread).toBe(2);
    });
    it("keeps the NPC identity, restores canceled answers and excludes formal choices and reassigned PCs", async () => {
      const { dm, player } = await actors();
      const mask = {
        ...letter,
        from: { voice: "mask", name: "The river guide" },
        to,
      };
      const { threadId, messageId } = await dm("send", mask);
      await arrive();
      freePost();
      const answer = await player("reply", {
        ...free,
        threadId,
        replyTo: messageId,
        commandId: "question",
        body: "Where?",
      });
      await arrive();
      const reply = {
        threadId,
        replyTo: answer.messageId,
        commandId: "later",
        body: "North.",
      };
      const pending = async () => (await dm("inbox", queue)).items;
      expect(await pending()).toMatchObject([
        { threadId, npcName: "The river guide", identity: { voice: "npc" } },
      ]);
      const delayed = await dm("reply", {
        ...reply,
        releaseMs: Date.now() + 60000,
      });
      expect(await pending()).toEqual([]);
      await dm("schedule", {
        messageId: delayed.messageId,
        operation: "cancel",
        expectedVersion: 1,
      });
      expect(await pending()).toHaveLength(1);
      await dm("reply", { ...reply, commandId: "now" });
      await arrive();
      expect(await pending()).toEqual([]);
      const q = await dm("send", {
        ...mask,
        choices: ["A", "B"],
        commandId: "formal",
      });
      await arrive();
      await player("decide", {
        threadId: q.threadId,
        messageId: q.messageId,
        choice: 0,
        commandId: "choose",
      });
      expect(await pending()).toEqual([]);
      expect(
        (await dm("thread", { threadId: q.threadId })).decision.ruling,
      ).toBe("needs");
      await player("send", direct);
      expect(await pending()).toHaveLength(1);
      fixture().sqlite.exec(
        "UPDATE characters SET player_id='other' WHERE id='player-character'",
      );
      expect(await pending()).toEqual([]);
    });
    it("includes private announcement replies only after delivery and pages by arrival", async () => {
      const { dm, player, other } = await actors();
      const msg = await dm("announce", {
        subject: "Festival",
        commandId: "festival",
        body: "Tomorrow",
        audience: { all: true },
      });
      const privateReply = await player("reply", {
        threadId: msg.threadId,
        replyTo: msg.messageId,
        body: "Can I attend?",
        commandId: "yes",
        releaseMs: Date.now() + 60000,
      });
      expect((await dm("inbox", queue)).items).toHaveLength(0);
      await player("schedule", {
        messageId: privateReply.messageId,
        operation: "now",
        expectedVersion: 1,
      });
      await other("thread", { threadId: privateReply.threadId }, 404);
      for (let i = 0; i < 20; i++)
        await player("send", { ...direct, commandId: "d" + i });
      const page = await dm("inbox", queue);
      expect(page.items).toHaveLength(20);
      expect(
        (await dm("inbox", { ...queue, before: page.next })).items,
      ).toMatchObject([
        { threadId: privateReply.threadId, identity: { voice: "dm" } },
      ]);
    });
  });
  describe("05.10 notification preferences", () => {
    const settings = { expectedVersion: 0, banners: true, topics: ["letters"] };
    const counts = { afterAlert: 0 };
    it("isolates account settings, rejects stale changes and accepts an empty selection", async () => {
      const { other, player, dm } = await actors();
      expect((await call("mail.preferences")).status).toBe(401);
      expect(await player("preferences")).toMatchObject({
        version: 0,
        banners: false,
        cursor: 0,
        topics: expect.arrayContaining([
          "decisions",
          "training",
          "announcements",
        ]),
      });
      for (const bad of [
        { topics: ["unknown"] },
        { topics: ["letters", "letters"] },
        { topics: [1] },
        { playerId: "other" },
        { expectedVersion: -1 },
        { banners: 1 },
      ]) {
        await player("preferences.save", { ...settings, ...bad }, 400);
      }
      await dm("preferences", { playerId: "other" }, 400);
      await player(
        "preferences.save",
        { ...settings, expectedVersion: 9 },
        409,
      );
      expect(await player("preferences.save", settings)).toMatchObject({
        version: 1,
        banners: true,
        topics: ["letters"],
      });
      await player("preferences.save", settings, 409);
      await player("preferences.save", {
        ...settings,
        expectedVersion: 1,
        topics: [],
      });
      expect(await player("preferences")).toMatchObject({
        version: 2,
        topics: [],
      });
      for (const account of [dm, other])
        expect((await account("preferences")).version).toBe(0);
      await player("counts", { afterAlert: -2 }, 400);
      await player("counts", { afterAlert: "1" }, 400);
    });
    it("keeps every unread message in the badge and coalesces only new, visible deliveries", async () => {
      const { player, other, dm, request } = await actors();
      await player("send", request);
      await other("preferences.save", settings);
      const announce = {
        commandId: "announce",
        subject: "Secret",
        body: "At midnight",
        audience: { all: true },
      };
      await dm("announce", announce);
      expect(await other("counts", counts)).toMatchObject({
        unread: 2,
        alerts: { cursor: 1, eligible: false, banner: false },
      });
      const id = (await player("send", { ...request, commandId: "second" }))
        .messageId;
      await player("send", { ...request, commandId: "second" });
      const news = await other("counts", counts);
      expect(news).toMatchObject({
        unread: 3,
        alerts: { cursor: 2, eligible: true, banner: true },
      });
      expect((await other("counts", { afterAlert: -1 })).alerts.eligible).toBe(
        false,
      );
      expect((await other("counts", { afterAlert: 2 })).alerts.eligible).toBe(
        false,
      );
      expect((await player("counts", counts)).alerts.cursor).toBe(0);
      await other("change", { ...change, messageId: id });
      expect((await other("counts", counts)).alerts.eligible).toBe(false);
      await other("change", {
        ...change,
        messageId: id,
        on: false,
        expectedVersion: 2,
      });
      expect((await other("counts", { afterAlert: 2 })).alerts).toEqual({
        eligible: false,
        cursor: 2,
        banner: false,
      });
      await other("change", {
        ...change,
        messageId: id,
        field: "archived",
        expectedVersion: 3,
      });
      expect((await other("counts", counts)).alerts.eligible).toBe(false);
      await other("preferences.save", {
        ...settings,
        topics: ["announcements"],
        expectedVersion: 1,
      });
      expect((await other("counts", counts)).alerts.eligible).toBe(false);
      await dm("announce", { ...announce, commandId: "second" });
      expect((await other("counts", { afterAlert: 2 })).alerts.eligible).toBe(
        true,
      );
    });
    it("alerts on release even when newer mail arrived first, never for a canceled or revoked letter", async () => {
      const { player, other, request } = await actors();
      await other("preferences.save", { ...settings, banners: false });
      const schedule = { ...request, releaseMs: Date.now() + 3600000 };
      const held = await player("send", schedule);
      const canceled = await player("send", {
        ...schedule,
        commandId: "canceled",
      });
      await player("schedule", {
        operation: "cancel",
        messageId: canceled.messageId,
        expectedVersion: 1,
      });
      expect((await other("counts", counts)).alerts.cursor).toBe(0);
      await player("send", { ...request, commandId: "immediate" });
      expect((await other("counts", counts)).alerts).toEqual({
        eligible: true,
        cursor: 1,
        banner: false,
      });
      await player("schedule", {
        operation: "now",
        messageId: held.messageId,
        expectedVersion: 1,
      });
      expect((await other("counts", { afterAlert: 1 })).alerts).toEqual({
        eligible: true,
        cursor: 2,
        banner: false,
      });
      fixture().sqlite.exec(
        "UPDATE characters SET active=0 WHERE id='other-character'",
      );
      expect(await other("counts", counts)).toMatchObject({
        unread: 0,
        alerts: { eligible: false },
      });
    });
    it.each([
      ["money", ["transfer", "treasury", "bill.request", "bill.pay"]],
      [
        "character",
        [
          "review.pending",
          "condition.add",
          "progress.award",
          "progress.permit",
        ],
      ],
      [
        "training",
        ["training.request", "progress.approve", "progress.complete"],
      ],
      ["scouting", ["scouting.ready", "custom.completed"]],
      ["territory", ["development"]],
    ] as const)("limits %s notices to that topic", async (topic, sources) => {
      const { other } = await actors();
      await other("preferences.save", { ...settings, topics: [topic] });
      const { db } = fixture();
      let afterAlert = 0;
      for (const kind of ["future.topic", ...sources]) {
        await db.batch(
          await noticeStatements(db, {
            threadId: kind,
            commandId: kind,
            recipient: otherMember,
            subject: "Private",
            body: "Confidential",
            source: { kind, id: "hidden", revision: 1 },
          }),
        );
        const result = await other("counts", { afterAlert });
        afterAlert++;
        expect(result.alerts).toEqual({
          cursor: afterAlert,
          banner: kind !== "future.topic",
          eligible: kind !== "future.topic",
        });
        expect(result.unread).toBe(afterAlert);
      }
    });
    it("classifies requests and answers separately from ordinary letters", async () => {
      const { dm, player } = await actors();
      for (const account of [dm, player])
        await account("preferences.save", {
          ...settings,
          topics: ["decisions"],
        });
      const input = {
        ...letter,
        from: { voice: "dm" },
        to: { characterId: "player-character", playerId: "player" },
      };
      await dm("send", input);
      expect((await player("counts", counts)).alerts.eligible).toBe(false);
      const { messageId, threadId } = await dm("send", {
        ...input,
        commandId: "choice",
        choices: ["Yes", "No"],
      });
      expect((await player("counts", counts)).alerts.eligible).toBe(true);
      await player("decide", {
        messageId,
        threadId,
        choice: 0,
        commandId: "answer",
      });
      expect((await dm("counts", counts)).alerts.eligible).toBe(true);
    });
  });
  describe("05.9 delivery scheduling", () => {
    const scheduled = () => {
      fixture().sqlite.exec(
        "INSERT INTO mail_npcs(id,dm_id,name) VALUES('ferry','dm','The Ferryman')",
      );
      local("ferry");
      return {
        ...letter,
        from: { voice: "npc", npcId: "ferry" },
        to: { characterId: "player-character", playerId: "player" },
        choices: ["Cross", "Wait"],
        releaseMs: Date.now() + 3600000,
      };
    };
    const queue = { folder: "scheduled" },
      pending = { folder: "decisions" };
    it("conceals decisions until delivery, then permits one reply and preserves explicit unread state", async () => {
      const { player, dm, other } = await actors();
      const input = scheduled();
      const receipt = await dm("send", input);
      const { messageId, threadId } = receipt;
      expect(await dm("send", input)).toEqual(receipt);
      await dm("send", { ...input, releaseMs: input.releaseMs + 1 }, 409);
      const schedule = { messageId, expectedVersion: 1, operation: "now" };
      await player("schedule", schedule, 409);
      expect((await player("inbox", queue)).items).toEqual([]);
      for (const account of [player, other]) {
        await account("thread", { threadId }, 404);
        expect((await account("counts")).unread).toBe(0);
        expect((await account("inbox", pending)).items).toEqual([]);
        await account(
          "decide",
          { messageId, threadId, choice: 0, commandId: "early" },
          404,
        );
        await account(
          "reply",
          { threadId, replyTo: messageId, commandId: "bad", body: "Hello" },
          404,
        );
        await account("change", { messageId, ...change }, 404);
      }
      await dm(
        "decide",
        {
          threadId,
          messageId,
          choice: "withdraw",
          commandId: "withdraw-early",
        },
        404,
      );
      expect((await dm("inbox", pending)).items).toEqual([]);
      expect((await dm("inbox", { folder: "sent" })).items).toEqual([]);
      expect((await dm("inbox", queue)).items).toMatchObject([
        {
          messageId,
          schedule: { version: 1, state: "scheduled", dueMs: input.releaseMs },
        },
      ]);
      expect((await dm("thread", { threadId })).messages[0].sender.name).toBe(
        "The Ferryman",
      );
      const later = input.releaseMs + 60000;
      await dm("schedule", {
        ...schedule,
        operation: "reschedule",
        releaseMs: later,
      });
      await dm("schedule", schedule, 409);
      expect((await dm("inbox", queue)).items[0].schedule.dueMs).toBe(later);
      await dm("schedule", { ...schedule, expectedVersion: 2 });
      await dm("schedule", { ...schedule, expectedVersion: 2 }, 409);
      expect((await dm("inbox", queue)).items).toEqual([]);
      expect((await dm("inbox", pending)).items[0].schedule).toMatchObject({
        state: "released",
        deliveredCount: 1,
        version: 3,
      });
      const item = (await player("inbox", pending)).items[0];
      expect(item.schedule).toBeUndefined();
      expect(item.delivery).toMatchObject({ version: 1, read: false });
      const received = await player("thread", { threadId });
      expect(received.messages[0].schedule).toBeUndefined();
      expect(received.decision.choices).toEqual(input.choices);
      await player("decide", {
        messageId,
        threadId,
        choice: 0,
        commandId: "vote",
      });
      expect((await player("counts")).unread).toBe(1);
      expect((await dm("inbox", pending)).items).toEqual([]);
    });
    it("cancels forever, rejects stale controls, forged times and late retries that change content", async () => {
      const { player, dm } = await actors();
      const input = scheduled();
      for (const releaseMs of [
        null,
        "tomorrow",
        0,
        1,
        -1,
        1.5,
        Number.MAX_SAFE_INTEGER,
      ])
        await dm("send", { ...input, releaseMs }, 400);
      const { messageId, threadId } = await dm("send", input);
      const req = { messageId, operation: "cancel", expectedVersion: 1 };
      await dm(
        "schedule",
        { ...req, operation: "reschedule", releaseMs: 1 },
        400,
      );
      await dm("schedule", { ...req, releaseMs: input.releaseMs }, 400);
      await dm("schedule", { ...req, operation: "other" }, 400);
      await dm("schedule", req);
      await dm(
        "schedule",
        { ...req, operation: "now", expectedVersion: 2 },
        409,
      );
      expect((await dm("send", input)).messageId).toBe(messageId);
      expect((await dm("inbox", queue)).items).toEqual([]);
      expect(
        (await dm("inbox", { folder: "sent" })).items[0].schedule.state,
      ).toBe("canceled");
      expect((await dm("thread", { threadId })).decision).toBeUndefined();
      expect((await player("counts")).unread).toBe(0);
      await player("thread", { threadId }, 404);
      expect(() =>
        fixture().sqlite.exec(
          "UPDATE mail_deliveries SET delivered_ms=1,version=1",
        ),
      ).toThrow();
      expect(() =>
        fixture().sqlite.exec("DELETE FROM mail_dispatch_log"),
      ).toThrow();
    });
    it("does not redirect letters after a transfer or revive a held request when ownership returns", async () => {
      const { dm, player, other } = await actors();
      const { messageId, threadId } = await dm("send", scheduled());
      const transfer = fixture().sqlite.prepare(
        "UPDATE characters SET player_id=? WHERE id='player-character'",
      );
      transfer.run("other");
      await dm("schedule", { messageId, operation: "now", expectedVersion: 1 });
      transfer.run("player");
      for (const reader of [player, other])
        await reader("thread", { threadId }, 404);
      const sent = await dm("thread", { threadId });
      expect(sent.messages[0].schedule.deliveredCount).toBe(0);
      expect(sent.decision).toBeUndefined();
    });
    it("delivers announcements only to the remaining original recipients", async () => {
      const { dm, player, other } = await actors();
      const input = {
        body: "The road opens.",
        subject: "Road",
        commandId: "fanout",
        releaseMs: Date.now() + 60000,
        audience: { all: true },
      };
      const { messageId, threadId } = await dm("announce", input);
      fixture().sqlite.exec("UPDATE players SET active=0 WHERE id='other'");
      await dm("schedule", { messageId, operation: "now", expectedVersion: 1 });
      fixture().sqlite.exec("UPDATE players SET active=1 WHERE id='other'");
      expect((await dm("thread", { threadId })).messages[0]).toMatchObject({
        destination: { count: 2 },
        schedule: { deliveredCount: 1 },
      });
      expect((await player("counts")).unread).toBe(1);
      await other("thread", { threadId }, 404);
    });
    it("keeps scheduled player letters private even from the DM and lets either side schedule a reply", async () => {
      const { dm, player, other, request } = await actors();
      const releaseMs = Date.now() + 60000;
      const { threadId, messageId } = await player("send", {
        ...request,
        releaseMs,
      });
      const control = { messageId, operation: "now", expectedVersion: 1 };
      for (const stranger of [dm, other]) {
        await stranger("thread", { threadId }, 404);
        expect((await stranger("inbox", queue)).items).toEqual([]);
        await stranger("schedule", control, 409);
        await stranger("schedule", { ...control, operation: "cancel" }, 409);
      }
      expect(
        (await player("inbox", { ...queue, forCharacter: from.characterId }))
          .items[0].messageId,
      ).toBe(messageId);
      await player("schedule", {
        ...control,
        operation: "reschedule",
        releaseMs: releaseMs + 30000,
      });
      await player("schedule", { ...control, expectedVersion: 2 });
      expect((await other("inbox")).items[0].messageId).toBe(messageId);
      await dm("thread", { threadId }, 404);
      const delayed = await other("reply", {
        threadId,
        replyTo: messageId,
        releaseMs,
        body: "Coming later",
        commandId: "later",
      });
      expect((await player("thread", { threadId })).messages).toHaveLength(1);
      await other("schedule", {
        messageId: delayed.messageId,
        expectedVersion: 1,
        operation: "cancel",
      });
      expect((await player("thread", { threadId })).messages).toHaveLength(1);
      expect(
        (await other("inbox", { folder: "sent" })).items[0].schedule.state,
      ).toBe("canceled");
      await player(
        "announce",
        { ...letter, releaseMs, audience: { all: true } },
        403,
      );
    });
    it("rechecks first contact rights when a player's scheduled letter to an NPC comes due", async () => {
      const { dm, player } = await actors();
      const { npcs } = await dm("sync");
      const npcId = npcs[0].npcId;
      const contact = {
        npcId,
        playerId: "player",
        characterId: from.characterId,
      };
      await dm("contact", { ...contact, mode: "contact", expectedVersion: 0 });
      local(npcId);
      freePost();
      const { messageId, threadId } = await player("send", {
        ...letter,
        ...free,
        to: { npcId },
        releaseMs: Date.now() + 60000,
      });
      await dm("contact", { ...contact, mode: "hidden", expectedVersion: 1 });
      await player("schedule", {
        messageId,
        operation: "now",
        expectedVersion: 1,
      });
      await dm("thread", { threadId }, 404);
      expect(
        (await player("thread", { threadId })).messages[0].schedule
          .deliveredCount,
      ).toBe(0);
    });
    it("lists pending letters soonest first using a stable cursor for equal dates", async () => {
      const { player } = await actors();
      const due = Date.now() + 60000;
      for (let i = 0; i < 23; i++)
        await player("send", {
          ...letter,
          to: { dm: true },
          releaseMs: due + (i === 22 ? 0 : 60000),
          commandId: "later-" + i,
        });
      const page = await player("inbox", queue);
      expect(page.items[0].schedule.dueMs).toBe(due);
      expect(page.next.time).toBe(due + 60000);
      const rest = await player("inbox", { ...queue, before: page.next });
      expect(rest.items).toHaveLength(3);
      expect(
        new Set([...page.items, ...rest.items].map((m) => m.messageId)).size,
      ).toBe(23);
    });
    it("pages tied schedules and drains a backlog without duplicating or losing deliveries", async () => {
      const { player, dm } = await actors();
      const now = Date.now(),
        releaseMs = now - 1000;
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(now - 5000);
      const ids = new Set<number>();
      for (let i = 0; i < 35; i++) {
        const item = await player("send", {
          ...letter,
          to: { dm: true },
          releaseMs,
          commandId: "due-" + i,
        });
        ids.add(item.messageId);
      }
      vi.useRealTimers();
      const { releaseDueMail } = await import("../mailDispatch");
      const { db, sqlite } = fixture();
      const visible = () =>
        sqlite
          .prepare("SELECT count(*) n FROM mail_inbox WHERE player_id='dm'")
          .get()?.n;
      expect(visible()).toBe(0);
      await releaseDueMail(db);
      expect(visible()).toBe(32);
      expect((await dm("counts")).unread).toBe(35);
      const page = await dm("inbox");
      const rest = await dm("inbox", { before: page.next });
      expect(
        new Set([...page.items, ...rest.items].map((m) => m.messageId)),
      ).toEqual(ids);
      expect((await player("inbox", queue)).items).toHaveLength(0);
      expect(visible()).toBe(35);
    });
    it("keeps a scheduled reply out of an already visible conversation until it arrives", async () => {
      const { dm, player } = await actors();
      const { messageId, threadId } = await player("send", {
        ...letter,
        to: { dm: true },
      });
      const req = {
        threadId,
        replyTo: messageId,
        body: "At dusk",
        commandId: "reply",
        releaseMs: Date.now() + 60000,
      };
      const sent = await dm("reply", req);
      expect((await player("thread", { threadId })).messages).toHaveLength(1);
      expect((await player("counts")).unread).toBe(0);
      await dm("schedule", {
        messageId: sent.messageId,
        operation: "now",
        expectedVersion: 1,
      });
      const page = await player("thread", { threadId });
      expect(page.messages[0]).toMatchObject({
        body: "At dusk",
        replyTo: messageId,
        delivery: { read: false },
      });
      expect(page.messages).toHaveLength(2);
    });
    it("releases overdue mail once across a scheduler restart, polling and a lost acknowledgement", async () => {
      const { dm, player } = await actors();
      const { db, sqlite } = fixture();
      const input = scheduled();
      const now = Date.now();
      input.releaseMs = now - 1000;
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(now - 2000);
      const receipt = await dm("send", input);
      vi.useRealTimers();
      const { runScheduled } = await import("../scheduled");
      await runScheduled(db);
      expect(
        sqlite.prepare("SELECT state,version FROM mail_dispatch").get(),
      ).toMatchObject({ state: "released", version: 2 });
      expect(await dm("send", input)).toEqual(receipt);
      await runScheduled(db);
      expect((await player("counts")).unread).toBe(1);
      expect((await player("inbox")).items).toHaveLength(1);
      expect(
        sqlite.prepare("SELECT count(*) total FROM mail_dispatch_log").get()
          ?.total,
      ).toBe(2);
    });
  });
  describe("05.8 NPC correspondence", () => {
    it("allows old tabs and reads private details only from rows with a hex and service", async () => {
      const fixture: DirectorySource = {
        key: "example",
        async read(ranges) {
          const header = [
            "Location",
            "NPC ID",
            "Name",
            "Title",
            "Hex number",
            "Service",
            "Settlement",
            "General tendencies",
            "Description",
            "NPC Notes",
          ];
          const rows = [
            [
              "East bank",
              "NPC-DOCK",
              "Ayla",
              "",
              " j2 ",
              "docks",
              "Helmfirth",
              "Kind",
              "Former sailor",
              "Secret",
            ],
            [
              "West bank",
              "NPC-SMITH",
              "Fen",
              "",
              "J2",
              "Blacksmith",
              "",
              "",
              "",
            ],
            [
              "West bank",
              "NPC-STABLE",
              "Wren",
              "",
              "J2",
              "Stables",
              "",
              "",
              "",
            ],
            [
              "West bank",
              "NPC-JANE",
              "Jane",
              "",
              "J2",
              "",
              "",
              "Private",
              "Hidden",
            ],
            ["Market", "NPC-BAKER", "Lee", "", "", "Baker", "", "", ""],
            [
              "Market",
              "NPC-TEA1",
              "Robin",
              "",
              "J2",
              "The Blue Kettle",
              "",
              "",
              "",
            ],
          ];
          return ranges.map((range) => {
            const [tab, area] = range.split("!");
            const headings = tab === "Commoners" ? header : header.slice(0, 4);
            if (area === "A1:Z1") return { range, values: [headings] };
            const n = area.charCodeAt(0) - 65;
            expect(n).toBeLessThan(tab === "Commoners" ? 9 : 4);
            const data = tab === "Commoners" ? rows : [];
            return {
              range,
              values: [[headings[n]], ...data.map((row) => [row[n]])],
            };
          });
        },
      };
      const result = await readNpcs(fixture);
      expect(result.map((row) => row.assignment?.service)).toEqual([
        "Harbor",
        "Smithy",
        "Stable",
        undefined,
        undefined,
        "The Blue Kettle",
      ]);
      expect(result[0].assignment).toMatchObject({
        hexId: "damocles/J2",
        place: "Helmfirth",
        profile: { tendencies: "Kind", description: "Former sailor" },
      });
      expect(JSON.stringify(result)).not.toMatch(/Private|Hidden|Secret/);
    });
    const to = { characterId: "player-character", playerId: "player" };
    it("keeps one-off signatures private, idempotent and limited to one thread", async () => {
      const { player, dm, other } = await actors();
      const signature = {
        voice: "mask",
        name: "Mira Quill",
        title: "Wayfarer",
      };
      const request = {
        ...letter,
        to,
        from: signature,
        choices: ["Yes", "No"],
      };
      await player("send", { ...request, to: { dm: true } }, 403);
      await dm(
        "send",
        { ...request, from: { ...signature, npcId: "faked" } },
        400,
      );
      await dm("send", { ...request, from: { ...signature, name: "  " } }, 400);
      const sent = await dm("send", request);
      expect(await dm("send", request)).toEqual(sent);
      await dm(
        "send",
        { ...request, from: { ...signature, title: "Changed" } },
        409,
      );
      const threadId = sent.threadId;
      await arrive();
      const first = await player("thread", { threadId });
      expect(first.messages[0].sender).toEqual({
        name: signature.name,
        title: signature.title,
      });
      expect(JSON.stringify(first)).not.toContain("mask-");
      expect((await dm("directory")).npcs).toEqual([]);
      expect((await dm("suggest", { query: "Mira" })).matches).toEqual([]);
      await other("thread", { threadId }, 404);
      const { identity } = await dm("thread", { threadId });
      await dm(
        "send",
        { ...request, commandId: "forged", from: identity },
        403,
      );
      await dm(
        "contact",
        { ...to, npcId: identity.npcId, mode: "contact", expectedVersion: 0 },
        403,
      );
      freePost();
      const reply = await player("reply", {
        ...free,
        threadId,
        replyTo: sent.messageId,
        body: "Who?",
        commandId: "ask",
      });
      await arrive();
      await dm("sync");
      await dm("reply", {
        threadId,
        replyTo: reply.messageId,
        body: "I am here.",
        commandId: "reply",
      });
      await arrive();
      expect((await player("thread", { threadId })).messages[0].sender).toEqual(
        first.messages[0].sender,
      );
      await player("decide", {
        threadId,
        messageId: sent.messageId,
        choice: 0,
        commandId: "choose",
      });
      expect((await dm("thread", { threadId })).decision.outcome).toBe(0);
      const { matches } = await dm("suggest", { query: "Mira" });
      expect(matches).toHaveLength(1);
      expect(matches[0].npcId).not.toBe(identity.npcId);
      expect((await dm("directory")).npcs).toHaveLength(6);
      expect(
        (await player("contacts", { characterId: to.characterId })).contacts,
      ).toEqual([]);
    });
    it("limits DM suggestions, distinguishes namesakes and skips new rows until the ID appears", async () => {
      const { dm, player } = await actors();
      const { db, sqlite } = fixture();
      await player("suggest", { query: "Mira" }, 403);
      await dm("suggest", { query: " " }, 400);
      const addition = (ready: boolean): DirectorySource => ({
        ...localDirectory,
        async read(ranges) {
          const tables = await localDirectory.read(ranges);
          for (const t of tables) {
            if (!t.range.startsWith("Sages!") || !t.values?.[1]) continue;
            const col = t.values[0][0];
            t.values.push(
              [
                col === "Name"
                  ? "Mira Quill"
                  : col === "Location"
                    ? "East bank"
                    : ready
                      ? "NPC-MIRA2"
                      : "",
              ],
              [
                col === "Name"
                  ? "Edda"
                  : col === "Location"
                    ? "West bank"
                    : "NPC-EDDA2",
              ],
            );
          }
          return tables;
        },
      });
      await syncNpcs(db, "dm", addition(false));
      expect((await dm("directory")).sync.issue).toContain("Sages row 3");
      expect((await dm("suggest", { query: "edd" })).matches).toHaveLength(1);
      await syncNpcs(db, "dm", addition(true));
      const result = (await dm("suggest", { query: "mIRA" })).matches;
      expect(result.map((r: Input) => r.location)).toEqual([
        "East bank",
        "Old library",
      ]);
      expect(result[0].npcId).not.toBe(result[1].npcId);
      expect((await dm("directory")).sync.issue).toBeUndefined();
      sqlite.exec(
        "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<200) INSERT INTO mail_npcs(id,dm_id,name) SELECT 'extra'||i,'dm','Mira '||i FROM n",
      );
      expect((await dm("suggest", { query: "Mira" })).matches).toHaveLength(5);
      expect((await dm("suggest", { query: "%" })).matches).toEqual([]);
    });
    it("keeps character-specific knowledge private, checks contact rights at commit and allows thread replies", async () => {
      const { dm, player, other } = await actors();
      await player("directory", {}, 403);
      await player("sync", {}, 403);
      await dm("sync", { url: "https://example.invalid" }, 400);
      const directory = await dm("sync");
      expect(directory.npcs).toHaveLength(6);
      const { npcId } = directory.npcs.find(
        (n: Input) => n.category === "Sages",
      );
      const query = { characterId: to.characterId };
      await other("contacts", query, 403);
      local(npcId);
      freePost();
      const send = { ...letter, ...free, to: { npcId } };
      await player("send", send, 404);
      const msg = await dm("send", {
        ...letter,
        from: { voice: "npc", npcId },
        to,
      });
      expect((await player("contacts", query)).contacts).toEqual([]);
      await player("reply", {
        ...free,
        threadId: msg.threadId,
        replyTo: msg.messageId,
        commandId: "response",
        body: "Hello",
      });
      await player("send", send, 404);
      const edit = { ...to, npcId, mode: "known", expectedVersion: 0 };
      await player("contact", edit, 403);
      await dm("contact", edit);
      await dm("contact", edit, 409);
      expect((await player("contacts", query)).contacts).toEqual([
        { npcId, name: "Mira Quill", mode: "known" },
      ]);
      await player("send", send, 404);
      await dm("contact", { ...edit, mode: "contact", expectedVersion: 1 });
      await player("send", send);
      await other(
        "send",
        { ...send, from: { ...from, characterId: "other-character" } },
        404,
      );
      beforeCommit(() =>
        fixture().sqlite.exec(
          "UPDATE npc_contacts SET mode='hidden',version=3",
        ),
      );
      await player("send", { ...send, commandId: "race" }, 409);
      expect((await player("contacts", query)).contacts).toEqual([]);
      expect((await dm("inbox")).items).toHaveLength(2);
    });
    it("binds an NPC decision to one recipient, records a single outcome and leaves unread state alone", async () => {
      const { dm, player, other } = await actors();
      const npc = {
        commandId: "local",
        name: "Aryn",
        title: "Steward",
        portraitRef: "guard",
      };
      const { npcId } = await dm("npc", npc);
      expect((await dm("npc", npc)).npcId).toBe(npcId);
      await dm("npc", { ...npc, name: "Different" }, 409);
      const ask = {
        ...letter,
        from: { voice: "npc", npcId },
        to,
        choices: ["Advance", "Return"],
      };
      await dm("send", { ...ask, choices: ["Yes", "yes"] }, 400);
      await player(
        "send",
        { ...letter, to: { dm: true }, choices: ask.choices },
        403,
      );
      const { messageId, threadId } = await dm("send", ask);
      await arrive();
      await dm("send", { ...ask, choices: ["A", "B"] }, 409);
      const answer = {
        messageId,
        threadId,
        choice: 0,
        commandId: "decision-1",
      };
      await other("decide", answer, 404);
      await dm("decide", answer, 400);
      await player("decide", { ...answer, choice: "withdraw" }, 400);
      await player("decide", { ...answer, choice: 2 }, 400);
      await player("change", { ...change, messageId });
      expect((await player("inbox")).items[0].pendingDecision).toBe(true);
      await player("change", {
        messageId,
        field: "archived",
        on: true,
        expectedVersion: 2,
      });
      expect(
        (await player("inbox", { folder: "decisions" })).items[0].delivery
          .archived,
      ).toBe(true);
      expect(
        (await dm("inbox", { folder: "decisions" })).items[0].messageId,
      ).toBe(messageId);
      const done = await player("decide", answer);
      expect(await player("decide", answer)).toEqual(done);
      await player("decide", { ...answer, choice: 1 }, 409);
      await dm(
        "decide",
        { ...answer, commandId: "late", choice: "withdraw" },
        409,
      );
      expect((await dm("thread", { threadId })).decision.outcome).toBe(0);
      expect((await dm("inbox")).items).toHaveLength(1);
      expect(
        (await player("inbox", { folder: "archived" })).items[0]
          .pendingDecision,
      ).toBeUndefined();
      expect((await dm("inbox", { folder: "decisions" })).items).toEqual([]);
      expect((await player("inbox", { folder: "decisions" })).items).toEqual(
        [],
      );
      const next = await dm("send", {
        ...ask,
        commandId: "again",
        from: { voice: "dm" },
      });
      const cancel = {
        threadId: next.threadId,
        messageId: next.messageId,
        choice: "withdraw",
        commandId: "cancel",
      };
      await dm("decide", cancel);
      await player("decide", { ...cancel, choice: 1 }, 409);
      expect(
        (await player("thread", { threadId: next.threadId })).decision.outcome,
      ).toBe("withdrawn");
      expect((await player("counts")).unread).toBe(2);
    });
    it("preserves identity, permissions, snapshots and notes privacy across moves, errors, removal and recovery", async () => {
      const { dm, player } = await actors();
      const { db, sqlite } = fixture();
      const { npcId } = (await dm("sync")).npcs.find(
        (n: Input) => n.category === "Sages",
      );
      await dm("contact", {
        ...to,
        npcId,
        mode: "contact",
        expectedVersion: 0,
      });
      const msg = await dm("send", {
        ...letter,
        from: { voice: "npc", npcId },
        to,
      });
      await arrive();
      const fake = (mode: string): DirectorySource => ({
        ...localDirectory,
        async read(ranges) {
          const tables = await localDirectory.read(ranges);
          for (const t of tables) {
            if (!t.values?.[1]) continue;
            if (t.range.startsWith("Sages!")) {
              if (mode === "missing") t.values.length = 1;
              else if (t.values[0][0] === "Name") t.values[1][0] = "New name";
              else if (t.values[0][0] === "NPC ID")
                t.values[1][0] = mode === "invalid" ? "bad id" : "NPC-TEST0002";
            }
            if (
              t.range.startsWith("Nobles!") &&
              t.values[0][0] === "NPC ID" &&
              mode === "move"
            )
              t.values[1][0] = "NPC-TEST0003";
          }
          return tables;
        },
      });
      await syncNpcs(db, "dm", fake("move"));
      const current = async () =>
        (await dm("directory")).npcs.find((n: Input) => n.npcId === npcId);
      expect(await current()).toMatchObject({
        category: "Nobles",
        title: "Baron",
        missing: false,
      });
      expect(
        (await player("thread", { threadId: msg.threadId })).messages[0].sender
          .name,
      ).toBe("Mira Quill");
      for (const broken of ["invalid", "duplicate"]) {
        await syncNpcs(db, "dm", fake(broken));
        expect((await dm("directory")).sync.issue).toContain("NPC ID");
        expect((await current()).category).toBe("Nobles");
      }
      await syncNpcs(db, "dm", fake("missing"));
      expect((await current()).missing).toBe(true);
      await player("send", { ...letter, to: { npcId } }, 404);
      await syncDueNpcs(db);
      expect((await current()).missing).toBe(true);
      sqlite.exec("UPDATE npc_sync SET attempted_ms=0");
      await syncDueNpcs(db);
      expect(await current()).toMatchObject({
        name: "Mira Quill",
        missing: false,
      });
      freePost();
      await player("send", { ...letter, ...free, to: { npcId } });
    });
    it("uses only the two Google endpoints and requests allowlisted column values with the server token", async () => {
      const NPC_SHEET = JSON.stringify({
        owner: "dm",
        spreadsheetId: "fixture",
        clientId: "test",
        clientSecret: "test",
        refreshToken: "test",
      });
      expect(
        directorySource({
          NPC_SHEET,
          ALLOWED_ORIGINS: "http://127.0.0.1:5174",
        }),
      ).toBe(localDirectory);
      const connected = directorySource({
        NPC_SHEET,
        ALLOWED_ORIGINS: "https://campaign.example.test",
      });
      expect(connected.owner).toBe("dm");
      await expect(syncNpcs(fixture().db, "player", connected)).rejects.toThrow(
        "another DM",
      );
      let reads = 0;
      const source = googleDirectory(
        {
          spreadsheetId: "fixture",
          clientId: "fake",
          clientSecret: "fake",
          refreshToken: "fake",
        },
        async (url, options) => {
          if (String(url) === "https://oauth2.googleapis.com/token")
            return Response.json({ access_token: "test" });
          const u = new URL(String(url));
          expect(u.origin + u.pathname).toBe(
            "https://sheets.googleapis.com/v4/spreadsheets/fixture/values:batchGet",
          );
          expect(options?.headers).toMatchObject({
            Authorization: "Bearer test",
          });
          const ranges = u.searchParams.getAll("ranges");
          expect(ranges.length).toBe(++reads === 1 ? 6 : 55);
          expect(ranges.some((r) => /[!]O1:O/.test(r))).toBe(false);
          return Response.json({
            valueRanges: await localDirectory.read(ranges),
          });
        },
      );
      expect(await readNpcs(source)).toHaveLength(6);
      expect(reads).toBe(2);
    });
  });
  describe("05.3 messaging API", () => {
    it("requires authenticated POSTs, validates legacy requests and returns only a unique exact name", async () => {
      expect((await call("mail.counts")).status).toBe(401);
      expect((await call("mail.counts", {}, "GET")).status).toBe(405);
      const sessionToken = await signin(),
        player = api(sessionToken);
      expect((await legacy("mail.send", { sessionToken })).status).toBe(400);
      const name = target();
      const { contact } = await player("lookup", { name });
      expect(contact).toEqual({ name, confirmation: expect.any(String) });
      for (const bad of [
        name.slice(0, 3),
        name.toUpperCase(),
        "%",
        "_",
        name + "son",
        "Test player",
      ])
        await player("lookup", { name: bad }, 404);
      await player("lookup", { name, role: "dm" }, 400);
      await player("lookup", { name: " " }, 400);
      await player(
        "send",
        { ...letter, to: { ...contact, confirmation: "guessed" } },
        404,
      );
      const second = api(await signin());
      await second("send", { ...letter, to: contact }, 404);
      fixture()
        .sqlite.prepare(
          "UPDATE characters SET data=json_set(data,'$.name',?) WHERE id='player-character'",
        )
        .run(name);
      await player("lookup", { name }, 404);
      await player("send", { ...letter, to: contact }, 404);
    });
    it("bounds repeated name guesses across sessions without throttling other accounts", async () => {
      const session = api(await signin());
      for (let n = 0; n < 20; n++)
        await session("lookup", { name: "Missing " + n }, 404);
      await api(await signin())("lookup", { name: target() }, 429);
      await api(await signin("dm"))("lookup", { name: target() });
    });
    it("keeps correspondence private, separates opening from reading and safely replays a send and reply", async () => {
      const { player, other, dm, request } = await actors();
      const receipt = await player("send", request);
      expect(await player("send", request)).toEqual(receipt);
      await player("send", { ...request, body: "Different" }, 409);
      const { messageId, threadId } = receipt;
      expect((await player("inbox")).items).toEqual([]);
      const sent = await player("inbox", {
        folder: "sent",
        forCharacter: from.characterId,
      });
      expect(sent.items).toHaveLength(1);
      expect(sent.items[0]).not.toHaveProperty("delivery");
      expect(sent.items[0].destination).toEqual({ name: target() });
      expect(
        (await player("thread", { threadId })).messages[0].destination,
      ).toEqual({ name: target() });
      const row = (await other("inbox")).items[0];
      expect(row).toMatchObject({
        threadId,
        messageId,
        subject: letter.subject,
        sender: { name: "Test player" },
        identity: { voice: "character", characterId: "other-character" },
        delivery: { version: 1, read: false },
      });
      expect(JSON.stringify(row)).not.toMatch(
        /Meet at dawn|player-character|playerId|commandId|@example/,
      );
      expect(
        (await other("inbox", { forCharacter: from.characterId })).items,
      ).toEqual([]);
      const opened = await other("thread", { threadId });
      expect(opened.messages[0]).not.toHaveProperty("destination");
      expect(opened.messages[0]).toMatchObject({
        mine: false,
        body: letter.body,
      });
      expect(await other("counts")).toMatchObject({ unread: 1, version: 1 });
      const reply = {
        threadId,
        replyTo: messageId,
        body: "Agreed.",
        commandId: "respond",
      };
      await dm("thread", { threadId }, 404);
      await dm("change", { messageId, ...change }, 404);
      await dm("reply", reply, 404);
      expect((await dm("inbox")).items).toEqual([]);
      await player("reply", reply, 404);
      await other("reply", { ...reply, threadId: "another" }, 404);
      const answer = await other("reply", reply);
      expect(await other("reply", reply)).toEqual(answer);
      expect(answer.threadId).toBe(threadId);
      expect((await player("thread", { threadId })).messages[0]).toMatchObject({
        body: reply.body,
        replyTo: messageId,
      });
      expect(await other("change", { messageId, ...change })).toMatchObject({
        version: 2,
      });
      await other("change", { messageId, ...change, field: "archived" }, 409);
      await other("change", {
        messageId,
        ...change,
        expectedVersion: 2,
        field: "archived",
      });
      expect((await other("inbox")).items).toHaveLength(0);
      expect((await other("inbox", { folder: "archived" })).items).toHaveLength(
        1,
      );
      await other("change", {
        messageId,
        ...change,
        expectedVersion: 3,
        on: false,
      });
      expect((await other("counts")).unread).toBe(0);
      await other("change", {
        messageId,
        ...change,
        expectedVersion: 4,
        field: "archived",
        on: false,
      });
      expect((await other("counts")).unread).toBe(1);
      expect((await player("counts")).unread).toBe(1);
    });
    it("forbids impersonation, recipient IDs, invalid dates, injected fields and sending account names to other players", async () => {
      const { player, dm, request } = await actors();
      for (const who of [
        { voice: "dm" },
        { voice: "npc", npcId: "sage" },
        { voice: "account" },
        { voice: "character", characterId: "other-character" },
      ])
        await player("send", { ...request, from: who }, 403);
      await player(
        "send",
        {
          ...request,
          to: { playerId: "other", characterId: "other-character" },
        },
        403,
      );
      await dm("send", request, 403);
      for (const patch of [
        { body: " " },
        { body: "x".repeat(16001) },
        { subject: "x\ny" },
        { releaseMs: 0 },
        { senderName: "The DM" },
        { source: { kind: "bill" } },
        { from: { ...from, playerId: "other" } },
        { to: { ...request.to, role: "dm" } },
      ])
        await player("send", { ...request, ...patch }, 400);
      await player("inbox", { playerId: "other" }, 400);
      await player("inbox", { before: { time: 5, messageId: -1 } }, 400);
      await player("inbox", { folder: "all" }, 400);
      await player(
        "change",
        { ...change, messageId: 1, field: "delivered" },
        400,
      );
      await player(
        "announce",
        {
          commandId: "all",
          subject: "Title",
          body: "Hi",
          audience: { all: true },
        },
        403,
      );
      expect((await dm("counts")).unread).toBe(0);
      expect((await player("inbox", { folder: "sent" })).items).toEqual([]);
      const result = await player("send", {
        ...letter,
        to: { dm: true },
        from: { voice: "account" },
      });
      expect(
        (await dm("thread", { threadId: result.threadId })).identity,
      ).toEqual({ voice: "dm" });
    });
    it("rejects changed recipients at confirmation, at commit and before returning a thread", async () => {
      const { player, other, dm, request } = await actors();
      const { sqlite } = fixture();
      const rename = (name: string) =>
        sqlite
          .prepare(
            "UPDATE characters SET data=json_set(data,'$.name',?) WHERE id='other-character'",
          )
          .run(name);
      const old = target();
      rename("Someone else");
      await player("send", request, 404);
      rename(old);
      beforeCommit(() => rename("Changed during send"));
      await player("send", request, 403);
      expect(
        sqlite.prepare("SELECT count(*) n FROM mail_threads").get()!.n,
      ).toBe(0);
      rename(old);
      const { threadId, messageId } = await player("send", request);
      beforeConfirm(() =>
        sqlite.exec(
          "UPDATE characters SET player_id='dm' WHERE id='other-character'",
        ),
      );
      await other("thread", { threadId }, 403);
      expect(
        (await player("inbox", { folder: "sent" })).items[0],
      ).not.toHaveProperty("destination");
      for (const reader of [dm, other]) {
        await reader("thread", { threadId }, 404);
        expect((await reader("inbox")).items).toEqual([]);
        await reader("change", { ...change, messageId }, 404);
        await reader(
          "reply",
          { threadId, replyTo: messageId, commandId: "reply", body: "Hi" },
          404,
        );
      }
      await player("send", { ...request, commandId: "new" }, 404);
    });
    it("routes NPC replies to the controlling DM and removes access when the NPC is retired", async () => {
      const { other, dm, player } = await actors();
      const { sqlite } = fixture();
      sqlite.exec(
        "INSERT INTO mail_npcs(id,dm_id,name,title,portrait_ref) VALUES('sage','dm','Gwin','Court sage','face')",
      );
      const npc = { voice: "npc", npcId: "sage" };
      const { messageId, threadId } = await dm("send", {
        ...letter,
        from: npc,
        to: { playerId: "other", characterId: "other-character" },
      });
      await arrive();
      const [{ sender }] = (await other("inbox")).items;
      expect(sender).toEqual({
        name: "Gwin",
        title: "Court sage",
        portraitRef: "face",
      });
      await player("thread", { threadId }, 404);
      freePost();
      const reply = {
        ...free,
        threadId,
        replyTo: messageId,
        body: "When?",
        commandId: "question",
      };
      await other("reply", reply);
      await arrive();
      expect((await dm("inbox")).items[0].identity).toEqual(npc);
      sqlite.exec("UPDATE mail_npcs SET active=0 WHERE id='sage'");
      await dm("thread", { threadId }, 404);
      await other("reply", { ...reply, commandId: "again" }, 409);
      expect((await dm("counts")).unread).toBe(0);
    });
    it("keeps announcement replies private and uses the original audience for retries", async () => {
      const { player, other, dm } = await actors();
      const all = {
        commandId: "broadcast",
        subject: "Festival",
        body: "Tonight",
        audience: { all: true },
      };
      const receipt = await dm("announce", all);
      expect(
        (await dm("inbox", { folder: "sent" })).items[0].destination,
      ).toEqual({ count: 2 });
      expect((await other("inbox")).items[0]).not.toHaveProperty("destination");
      const { messageId, threadId } = receipt;
      expect((await other("counts")).unread).toBe(1);
      const answer = await player("reply", {
        threadId,
        replyTo: messageId,
        commandId: "reply",
        body: "I'll come.",
      });
      expect(answer.threadId).not.toBe(threadId);
      await other("thread", { threadId: answer.threadId }, 404);
      const privateReply = await dm("thread", { threadId: answer.threadId });
      expect(privateReply.messages).toHaveLength(1);
      expect(privateReply.messages[0].body).toBe("I'll come.");
      expect((await other("thread", { threadId })).messages).toHaveLength(1);
      const narrow = {
        ...all,
        commandId: "private",
        audience: { playerIds: ["player"] },
      };
      await dm("announce", narrow);
      expect((await other("counts")).unread).toBe(1);
      await dm(
        "announce",
        { ...narrow, audience: { playerIds: ["other"] } },
        409,
      );
      await dm(
        "announce",
        { ...all, audience: { playerIds: ["player", "other"] } },
        409,
      );
      await dm(
        "announce",
        {
          ...narrow,
          commandId: "missing",
          audience: { playerIds: ["nobody"] },
        },
        404,
      );
      fixture().sqlite.exec("UPDATE players SET active=0 WHERE id='other'");
      expect(await dm("announce", all)).toEqual(receipt);
      expect((await player("counts")).unread).toBe(2);
    });
    it("hides held messages, disallows notice replies and excludes private source fields", async () => {
      const { db } = fixture();
      const token = await signin(),
        other = api(await signin("other"));
      const a = await authorize(
        db,
        await authenticated(db, token),
        "mail.send",
        {},
      );
      const id = await storeLetter(a, {
        threadId: "road",
        body: "Travelling",
        commandId: "pending",
        opening: {
          kind: "letter",
          subject: "Late",
          members: [
            {
              playerId: "player",
              voice: "character",
              characterId: "player-character",
            },
            otherMember,
          ],
        },
        releaseMs: Date.now() + 60000,
      });
      await other("thread", { threadId: "road" }, 404);
      await other("change", { messageId: id, ...change }, 404);
      await other(
        "reply",
        { threadId: "road", replyTo: id, commandId: "bad", body: "No" },
        404,
      );
      expect((await other("counts")).unread).toBe(0);
      await db.batch(
        await noticeStatements(db, {
          threadId: "training",
          subject: "Training",
          commandId: "course",
          recipient: otherMember,
          source: { kind: "course", id: "confidential", revision: 1 },
          body: "Approved",
        }),
      );
      const page = await other("thread", { threadId: "training" });
      expect(JSON.stringify(page)).not.toMatch(/confidential|course/);
      await other(
        "reply",
        {
          threadId: "training",
          replyTo: page.messages[0].messageId,
          commandId: "no",
          body: "Hello",
        },
        403,
      );
    });
    it("pages through an inbox, a sent folder and a long conversation without leaking recipients", async () => {
      const { player, other, request } = await actors();
      const { threadId, messageId } = await player("send", request);
      for (let i = 0; i < 22; i++)
        await other("reply", {
          threadId,
          replyTo: messageId,
          body: "Page " + i,
          commandId: "page-" + i,
        });
      for (const [read, folder] of [
        [player, "inbox"],
        [other, "sent"],
      ] as const) {
        const first = await read("inbox", { folder });
        const second = await read("inbox", { folder, before: first.next });
        expect(second.items).toHaveLength(2);
        expect(
          new Set([...first.items, ...second.items].map((i) => i.messageId))
            .size,
        ).toBe(22);
        expect(second.next).toBeUndefined();
      }
      const first = await player("thread", { threadId });
      const second = await player("thread", { threadId, beforeId: first.next });
      expect(second.messages).toHaveLength(3);
      expect(second.messages.at(-1).messageId).toBe(messageId);
      expect(second.next).toBeUndefined();
    });
  });
}
