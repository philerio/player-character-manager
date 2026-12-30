import { describe, expect, it, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
// @ts-expect-error JavaScript test fixture.
import { dump } from "../../scripts/d1-test-export.mjs";
// @ts-expect-error JavaScript backup verifier.
import { verifyBackup } from "../../scripts/d1-backup.mjs";
import { releaseDueMail } from "../mailDispatch";
import { authenticated, authorize, type SessionAccess } from "../permissions";
import {
  changeDelivery,
  inboxCounts,
  inboxPage,
  sentPage,
  noticeStatements,
  storeLetter,
  threadPage,
  type MailMember,
  type MailCursor,
} from "../mail";

const player = {
  playerId: "player",
  voice: "character",
  characterId: "player-character",
} as const;
const other = {
  playerId: "other",
  voice: "character",
  characterId: "other-character",
} as const;
const dm = { playerId: "dm", voice: "dm" } as const;
const npc = { playerId: "dm", voice: "npc", npcId: "sage" } as const;
const letter = (
  members: MailMember[] = [player, other],
  threadId = "road",
) => ({
  opening: { kind: "letter" as const, subject: "At the bridge", members },
  threadId,
  commandId: "send-" + threadId,
  body: "Meet at dawn.",
});
const page = async (a: SessionAccess, archived = false) =>
  (await inboxPage(a, undefined, archived).all()).results;
const counts = (a: SessionAccess) => inboxCounts(a).first();

export function checkMail(
  fixture: () => { db: D1Database; sqlite: DatabaseSync },
  login: (id: string) => Promise<string>,
) {
  const access = async (id: string) => {
    const { db } = fixture();
    const actor = await authenticated(db, await login(id));
    return authorize(db, actor, "account-roster", {});
  };
  it("05.11 pages sent, scheduled and archived mail in index order and groups unread threads without a temporary sort", async () => {
    const a = await access("player"),
      { sqlite } = fixture();
    const spy = vi.spyOn(a.db, "prepare");
    try {
      const plan = (query: () => D1PreparedStatement) => {
        query();
        const sql = spy.mock.calls.at(-1)![0];
        const rows = sqlite.prepare("EXPLAIN QUERY PLAN " + sql).all();
        const detail = rows.map((row) => row.detail).join("\n");
        expect(detail).not.toContain("TEMP B-TREE");
        return detail;
      };
      expect(plan(() => sentPage(a))).toContain("mail_history_sent");
      expect(
        plan(() => sentPage(a, undefined, undefined, false, true)),
      ).toContain("mail_dispatch_due");
      expect(plan(() => inboxPage(a, undefined, true))).toContain(
        "mail_history_archived",
      );
      expect(plan(() => inboxCounts(a))).toContain("mail_unread");
      expect(plan(() => inboxPage(a))).toContain("mail_by_recipient");
      inboxPage(a, undefined, false, undefined, false, true);
      const replies = sqlite
        .prepare("EXPLAIN QUERY PLAN " + spy.mock.calls.at(-1)![0])
        .all()
        .map((r) => r.detail)
        .join("\n");
      expect(replies).toContain("mail_dm_threads");
      expect(replies).toContain("mail_latest_arrival");
      expect(replies).toContain("mail_reply_target");
      expect(replies).not.toContain("mail_by_recipient");
    } finally {
      spy.mockRestore();
    }
  });
  describe("05.2 communication storage", () => {
    it("keeps letters private across logins, lost replies, owner changes and character retirement", async () => {
      const { sqlite } = fixture();
      const a = await access("player"),
        b = await access("other"),
        master = await access("dm");
      const id = await storeLetter(a, letter());
      expect(await storeLetter(a, letter([other, player]))).toBe(id);
      await expect(
        storeLetter(a, { ...letter(), body: "different" }),
      ).rejects.toMatchObject({ status: 409 });
      await expect(storeLetter(a, letter([player, dm]))).rejects.toMatchObject({
        status: 409,
      });
      expect(await page(a)).toHaveLength(0);
      expect(await page(master)).toHaveLength(0);
      expect(await threadPage(master, "road").first()).toBeNull();
      expect(await threadPage(a, "road").first()).toMatchObject({
        mine: 1,
        body: "Meet at dawn.",
      });
      expect(await threadPage(b, "road").first()).toMatchObject({
        mine: 0,
        body: "Meet at dawn.",
        read_ms: null,
      });
      const entries = await page(b);
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        message_id: id,
        character_id: "other-character",
        sender_name: "Test player",
        version: 1,
      });
      expect(entries[0]).not.toHaveProperty("body");
      expect(await counts(b)).toEqual({
        version: 1,
        unread: 1,
        letters: 1,
        reports: 0,
      });
      expect(
        await master.first(changeDelivery(master, id, 1, "read", true)),
      ).toBeNull();
      await expect(
        storeLetter(master, {
          threadId: "road",
          commandId: "dm",
          body: "Hello",
          replyTo: id,
        }),
      ).rejects.toThrow();
      expect(() =>
        sqlite.exec(
          "INSERT INTO mail_members(thread_id,player_id,voice) VALUES('road','dm','dm')",
        ),
      ).toThrow();
      const reply = await storeLetter(b, {
        threadId: "road",
        commandId: "send-road",
        body: "Agreed",
        replyTo: id,
      });
      expect((await page(a))[0].message_id).toBe(reply);
      expect(() =>
        sqlite.exec("UPDATE mail_messages SET body='Changed'"),
      ).toThrow();
      expect(() => sqlite.exec("DELETE FROM mail_deliveries")).toThrow();
      sqlite.exec(
        "UPDATE characters SET player_id='player' WHERE id='other-character'",
      );
      expect(await counts(b)).toMatchObject({ unread: 0 });
      expect(await threadPage(b, "road").first()).toBeNull();
      expect((await page(a)).map((r) => r.message_id)).toEqual([reply]);
      expect(await b.first(changeDelivery(b, id, 1, "read", true))).toBeNull();
      await expect(
        storeLetter(b, { threadId: "road", commandId: "lost", body: "No" }),
      ).rejects.toThrow();
      sqlite.exec("UPDATE characters SET active=0 WHERE id='player-character'");
      expect(await page(a)).toEqual([]);
      await expect(storeLetter(a, letter())).rejects.toMatchObject({
        status: 403,
      });
    });

    it("preserves the original NPC signature and routes replies to the controlling DM", async () => {
      const { sqlite } = fixture();
      const a = await access("player"),
        master = await access("dm");
      expect(() =>
        sqlite.exec(
          "INSERT INTO mail_npcs(id,dm_id,name) VALUES('sage','player','Gwin')",
        ),
      ).toThrow();
      sqlite.exec(
        "INSERT INTO mail_npcs(id,dm_id,name,title,portrait_ref) VALUES('sage','dm','Gwin','Sage','portrait_17')",
      );
      const id = await storeLetter(master, letter([npc, player]));
      sqlite.exec("UPDATE mail_npcs SET name='Gwina',portrait_ref=NULL");
      const entry = (await page(a))[0];
      expect(entry).toMatchObject({
        sender_name: "Gwin",
        sender_title: "Sage",
        sender_portrait: "portrait_17",
      });
      expect(entry).not.toHaveProperty("author_id");
      const reply = await storeLetter(a, {
        threadId: "road",
        commandId: "reply",
        body: "Thank you",
        replyTo: id,
      });
      expect((await page(master))[0]).toMatchObject({
        message_id: reply,
        npc_id: "sage",
      });
      expect(
        sqlite.prepare("SELECT author_id FROM mail_messages WHERE id=?").get(id)
          ?.author_id,
      ).toBe("dm");
      sqlite.exec("UPDATE players SET role='player' WHERE id='dm'");
      expect(await page(master)).toEqual([]);
      await expect(
        storeLetter(a, { threadId: "road", commandId: "later", body: "Again" }),
      ).rejects.toThrow();
    });

    it("delivers announcements once per login, isolates device revisions and keeps replies private", async () => {
      const a = await access("player"),
        b = await access("other"),
        master = await access("dm");
      const send = {
        ...letter(),
        opening: {
          kind: "announcement" as const,
          subject: "Campaign update",
          members: [
            dm,
            player,
            { playerId: "other", voice: "account" as const },
          ],
        },
      };
      const id = await storeLetter(master, send);
      expect((await page(b))[0].character_id).toBeNull();
      expect(
        await a.first(changeDelivery(a, id, 1, "read", true)),
      ).toMatchObject({ version: 2 });
      expect(
        await a.first(changeDelivery(a, id, 1, "archived", true)),
      ).toBeNull();
      expect(await counts(a)).toEqual({
        version: 2,
        unread: 0,
        letters: 0,
        reports: 0,
      });
      expect(await counts(b)).toEqual({
        version: 1,
        unread: 1,
        letters: 0,
        reports: 1,
      });
      const another = await access("player");
      expect(await counts(another)).toEqual({
        version: 2,
        unread: 0,
        letters: 0,
        reports: 0,
      });
      await another.run(changeDelivery(another, id, 2, "archived", true));
      expect(await page(a)).toEqual([]);
      expect(await page(a, true)).toHaveLength(1);
      await a.run(changeDelivery(a, id, 3, "archived", false));
      await a.run(changeDelivery(a, id, 4, "read", false));
      expect(await counts(another)).toEqual({
        version: 5,
        unread: 1,
        letters: 0,
        reports: 1,
      });
      await expect(
        storeLetter(b, {
          threadId: "road",
          commandId: "reply",
          body: "Private",
          replyTo: id,
        }),
      ).rejects.toThrow();
      await expect(
        storeLetter(a, { ...send, threadId: "fake" }),
      ).rejects.toThrow();
    });
    it("withholds deferred messages from counts, replies and read actions until release", async () => {
      const { sqlite } = fixture();
      const a = await access("player"),
        b = await access("other");
      const release = Date.now() + 60000;
      const id = await storeLetter(a, { ...letter(), releaseMs: release });
      expect(await counts(b)).toEqual({
        version: 0,
        unread: 0,
        letters: 0,
        reports: 0,
      });
      expect(await threadPage(b, "road").first()).toBeNull();
      expect(await page(b)).toEqual([]);
      expect(await b.first(changeDelivery(b, id, 0, "read", true))).toBeNull();
      const dispatch = sqlite.prepare(
        "UPDATE mail_deliveries SET delivered_ms=?,version=1 WHERE message_id=?",
      );
      expect(() => dispatch.run(release, id)).toThrow();
      expect(() => dispatch.run(Date.now(), id)).toThrow();
      await expect(
        storeLetter(b, { threadId: "road", body: "Early", commandId: "early" }),
      ).rejects.toThrow();
      const due = Date.now() - 1000;
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(due - 1000);
      const next = await storeLetter(await access("dm"), {
        ...letter([dm, other], "inn"),
        releaseMs: due,
      });
      vi.useRealTimers();
      expect(await page(b)).toEqual([]);
      await releaseDueMail(fixture().db);
      expect(() => dispatch.run(due, next)).toThrow();
      expect(await counts(b)).toEqual({
        version: 1,
        unread: 1,
        letters: 1,
        reports: 0,
      });
      expect((await page(b))[0].message_id).toBe(next);
      await expect(
        storeLetter(b, {
          threadId: "inn",
          body: "Wrong thread",
          commandId: "wrong",
          replyTo: id,
        }),
      ).rejects.toThrow();
    });

    it("links one notice per recipient and source revision without acting on game data", async () => {
      const { db, sqlite } = fixture();
      const a = await access("player");
      const notice = {
        source: { kind: "training.approved", id: "course", revision: 1 },
        recipient: player,
        subject: "Training",
        threadId: "training",
        commandId: "course-1",
        body: "Approved",
      };
      const before = () =>
        [
          "obligation_events",
          "account_events",
          "sheet_activity",
          "notification_outbox",
          "progress_events",
          "records",
        ].map(
          (table) => sqlite.prepare("SELECT count(*) n FROM " + table).get()?.n,
        );
      const original = before();
      await db.batch(await noticeStatements(db, notice));
      await expect(
        db.batch(
          await noticeStatements(db, {
            ...notice,
            subject: undefined,
            source: { ...notice.source, revision: 2 },
            recipient: { playerId: "player", voice: "account" },
          }),
        ),
      ).rejects.toThrow();
      await expect(
        db.batch(
          await noticeStatements(db, {
            ...notice,
            threadId: "retry",
            commandId: "retry",
          }),
        ),
      ).rejects.toThrow();
      expect(
        sqlite.prepare("SELECT 1 FROM mail_threads WHERE id='retry'").get(),
      ).toBeUndefined();
      expect(await counts(a)).toEqual({
        version: 1,
        unread: 1,
        letters: 0,
        reports: 1,
      });
      const row = (await page(a))[0];
      await a.run(
        changeDelivery(a, Number(row.message_id), 1, "archived", true),
      );
      expect(await counts(a)).toEqual({
        version: 2,
        unread: 0,
        letters: 0,
        reports: 0,
      });
      expect((await page(a, true))[0].read_ms).toBeNull();
      expect(before()).toEqual(original);
      await expect(
        storeLetter(a, {
          threadId: "training",
          body: "Self approval",
          commandId: "invalid",
        }),
      ).rejects.toThrow();
    });

    // Fourteen independent restores replay the full campaign schema, including adventure delivery.
    it("round-trips letters, notices and pending deliveries, rejecting damaged correspondence", async () => {
      const { sqlite, db } = fixture(),
        dir = mkdtempSync(join(tmpdir(), "pcm-mail-"));
      const a = await access("player"),
        b = await access("other");
      sqlite.exec(
        "INSERT INTO mail_alert_preferences(player_id,version,banners,topics) VALUES('other',1,1,255)",
      );
      const first = await storeLetter(a, letter());
      await b.run(changeDelivery(b, first, 1, "read", true));
      await b.run(changeDelivery(b, first, 2, "archived", true));
      const reply = await storeLetter(b, {
        threadId: "road",
        commandId: "reply",
        body: "A reply",
        replyTo: first,
      });
      await storeLetter(a, {
        threadId: "road",
        commandId: "delayed",
        body: "Still travelling",
        releaseMs: Date.now() + 60000,
      });
      await db.batch(
        await noticeStatements(db, {
          commandId: "fee",
          body: "Fee due",
          subject: "Training",
          threadId: "training",
          recipient: other,
          source: { kind: "training", id: "class-1", revision: 1 },
        }),
      );
      const snapshot = dump(sqlite);
      const verify = (data: string, name: string) => {
        const file = join(dir, name + ".sql");
        writeFileSync(file, data);
        verifyBackup(file, join(dir, name));
      };
      const restored = new DatabaseSync(":memory:");
      try {
        verify(snapshot, "valid");
        restored.exec("BEGIN");
        restored.exec(readFileSync(join(dir, "valid", "restore.sql"), "utf8"));
        restored.exec("COMMIT");
        expect(
          restored
            .prepare(
              "SELECT message_id FROM mail_inbox WHERE player_id='player'",
            )
            .get()?.message_id,
        ).toBe(reply);
        expect(
          restored
            .prepare(
              "SELECT count(*) n FROM mail_inbox WHERE player_id='other' AND read_ms IS NULL",
            )
            .get()?.n,
        ).toBe(1);
        expect(
          restored
            .prepare(
              "SELECT version FROM mail_inbox WHERE archived_ms IS NOT NULL",
            )
            .get()?.version,
        ).toBe(3);
        expect(
          restored
            .prepare(
              "SELECT count(*) n FROM mail_deliveries WHERE delivered_ms IS NULL",
            )
            .get()?.n,
        ).toBe(1);
        expect(
          restored
            .prepare(
              "SELECT count(*) n FROM mail_alert_events WHERE player_id='other'",
            )
            .get()?.n,
        ).toBe(2);
        const orphaned = snapshot.replace(
          /^INSERT INTO "mail_deliveries" .*'other'.*$/m,
          "",
        );
        expect(() => verify(orphaned, "orphaned-alert")).toThrow(/foreign-key/);
        const broken = [
          snapshot.replace(
            "CREATE VIEW mail_reply_queue",
            "CREATE VIEW missing_queue",
          ),
          snapshot.replace(
            "CREATE TRIGGER mail_reply_dismissed",
            "CREATE TRIGGER missing_dismissal",
          ),
          snapshot.replace(
            "CREATE INDEX mail_history_sent",
            "CREATE INDEX missing_sent",
          ),
          snapshot.replace(
            "CREATE INDEX mail_history_archived",
            "CREATE INDEX missing_archive",
          ),
          snapshot.replace(
            "CREATE TRIGGER mail_alert_release",
            "CREATE TRIGGER missing_release",
          ),
          snapshot.replace(/^INSERT INTO "mail_alert_events" .*$/m, ""),
          snapshot.replace(/^INSERT INTO "mail_deliveries" .*'player'.*$/m, ""),
          snapshot.replace(/^INSERT INTO "mail_dispatch_log" .*$/m, ""),
          snapshot.replace(
            /^INSERT INTO "mail_dispatch" .*$/m,
            (line: string) => line.replace("scheduled", "canceled"),
          ),
          snapshot.replace("'A reply'", "'Changed reply'"),
          snapshot.replace(/^INSERT INTO "mail_versions" .*$/m, ""),
          snapshot.replace(
            "CREATE TRIGGER mail_send",
            "CREATE TRIGGER missing_send",
          ),
        ];
        for (const [n, sql] of broken.entries()) {
          expect(sql).not.toBe(snapshot);
          expect(() => verify(sql, "broken-" + n)).toThrow(/correspondence/);
        }
      } finally {
        restored.close();
        rmSync(dir, { recursive: true, force: true });
      }
    }, 15000);
    it("rolls back broken audiences and paginates tied timestamps without gaps", async () => {
      const { sqlite } = fixture();
      const a = await access("player"),
        b = await access("other");
      for (const members of [
        [player, player],
        [player, { ...other, characterId: player.characterId }],
        [player, dm, { ...npc, playerId: "other" }],
        [player],
      ]) {
        await expect(storeLetter(a, letter(members))).rejects.toThrow();
      }
      expect(
        sqlite.prepare("SELECT count(*) n FROM mail_threads").get()?.n,
      ).toBe(0);
      const first = await storeLetter(a, letter());
      sqlite.exec(`WITH RECURSIVE series(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM series WHERE n<50)
      INSERT INTO mail_messages(thread_id,author_id,sender_name,body,sent_ms,command_id,request_hash)
      SELECT thread_id,author_id,sender_name,body,sent_ms,'test-'||n,request_hash FROM mail_messages,series WHERE id=${first}`);
      const rows = [];
      let cursor: MailCursor | undefined;
      for (;;) {
        const { results } = await inboxPage(b, cursor).all<{
          message_id: number;
          delivered_ms: number;
        }>();
        rows.push(...results.slice(0, 20).map((row) => row.message_id));
        if (results.length < 21) break;
        cursor = {
          deliveredMs: results[19].delivered_ms,
          messageId: results[19].message_id,
        };
      }
      expect(rows).toEqual(Array.from({ length: 51 }, (_, i) => 51 - i));
      expect(await counts(b)).toEqual({
        version: 51,
        unread: 51,
        letters: 51,
        reports: 0,
      });
    });
  });
}
