import { DatabaseSync } from "node:sqlite";
import type {
  CampaignEvent,
  EventPosition,
  MemoryPage,
} from "../../shared/campaignBot.ts";
import { readApprovedPage, type CallFeed } from "./approvedFeed.ts";

const fileType = 0x434d3031; // CM01, reserved for this receiver's own SQLite file.
const schema = `
  CREATE TABLE sources (
    source TEXT PRIMARY KEY,
    cursor INTEGER NOT NULL DEFAULT 0 CHECK(cursor>=0),
    checkpoint TEXT NOT NULL DEFAULT ''
  ) STRICT;
  CREATE TABLE approvals (
    source TEXT NOT NULL REFERENCES sources(source),
    id TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK(revision>0),
    day TEXT NOT NULL,
    entry TEXT NOT NULL CHECK(json_valid(entry)),
    PRIMARY KEY(source,id)
  ) STRICT;
  CREATE INDEX by_day ON approvals(source,day DESC,id DESC);
  PRAGMA application_id=${fileType};
  PRAGMA user_version=1;
`;

function write<T>(db: DatabaseSync, task: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = task();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}

function initialize(db: DatabaseSync, source: string) {
  db.exec(
    "PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;",
  );
  write(db, () => {
    const kind = db.prepare("PRAGMA application_id").get()?.application_id;
    const version = db.prepare("PRAGMA user_version").get()?.user_version;
    if (
      kind === 0 &&
      version === 0 &&
      !db.prepare("SELECT 1 FROM sqlite_schema LIMIT 1").get()
    ) {
      db.exec(schema);
    } else if (kind !== fileType || version !== 1) {
      throw new Error(
        "Choose a separate Campaign Manager memory file. Existing storage was left intact.",
      );
    }
    db.prepare(
      "INSERT INTO sources(source) VALUES(?) ON CONFLICT DO NOTHING",
    ).run(source);
  });
}

type Before = Pick<CampaignEvent, "day" | "id">;
type Filter = { character?: string; before?: Before };
const pageSize = 25;

// The configured source is a stable campaign identifier, never its editable
// name, a DM's login, or a field in a player message. Each handle is scoped.
export function openCampaignMemory(file: string, source: string) {
  if (!/^[a-zA-Z0-9_-]{1,120}$/.test(source))
    throw new Error("Invalid campaign source.");
  const db = new DatabaseSync(file);
  try {
    initialize(db, source);
    const position = db.prepare(
      "SELECT cursor AS after,checkpoint FROM sources WHERE source=?",
    );
    const state = (): EventPosition => {
      const row = position.get(source);
      if (
        !row ||
        typeof row.after !== "number" ||
        typeof row.checkpoint !== "string"
      )
        throw new Error("Campaign sync position unavailable.");
      return { after: row.after, checkpoint: row.checkpoint };
    };
    const byId = db.prepare(
      "SELECT revision,entry FROM approvals WHERE source=? AND id=?",
    );
    const store =
      db.prepare(`INSERT INTO approvals(source,id,revision,day,entry) VALUES(?,?,?,?,?)
      ON CONFLICT(source,id) DO UPDATE SET revision=excluded.revision,day=excluded.day,entry=excluded.entry
      WHERE excluded.revision>approvals.revision`);
    const advance = db.prepare(
      "UPDATE sources SET cursor=?,checkpoint=? WHERE source=?",
    );

    function commit(start: EventPosition, page: MemoryPage) {
      return write(db, () => {
        // A slower reader may have fetched this page before a second process
        // finished it. Discard its entire response and re-read persisted state.
        const current = state();
        if (
          current.after !== start.after ||
          current.checkpoint !== start.checkpoint
        )
          return;
        let inserted = 0,
          updated = 0;
        for (const e of page.events) {
          const previous = byId.get(source, e.id);
          const entry = JSON.stringify(e);
          if (previous) {
            if (previous.revision === e.revision && previous.entry === entry)
              continue;
            if (Number(previous.revision) >= e.revision)
              throw new Error(
                "Conflicting event revision. Check the campaign source before retrying.",
              );
            updated++;
          } else inserted++;
          store.run(source, e.id, e.revision, e.day, entry);
        }
        if (page.next !== current.after)
          advance.run(page.next, page.checkpoint, source);
        return { inserted, updated };
      });
    }

    async function sync(call: CallFeed, maxPages = 100) {
      if (!Number.isSafeInteger(maxPages) || maxPages < 1)
        throw new Error("Invalid page budget.");
      let inserted = 0,
        updated = 0,
        pages = 0,
        more = true;
      // Never hold a database transaction over an async request.
      while (more && pages < maxPages) {
        const start = state();
        const page = await readApprovedPage(call, start);
        pages++;
        const saved = commit(start, page);
        if (!saved) continue;
        inserted += saved.inserted;
        updated += saved.updated;
        more = page.more;
      }
      return { inserted, updated, pages, more, cursor: state().after };
    }
    const get = (id: string): CampaignEvent | undefined => {
      const row = byId.get(source, id);
      return row ? JSON.parse(String(row.entry)) : undefined;
    };
    function history({ character, before }: Filter = {}) {
      // Match named outcomes exactly. Names are historical labels, never keys.
      const rows = db
        .prepare(
          `SELECT a.entry FROM approvals a WHERE a.source=?
        ${before ? "AND (a.day,a.id)<(?,?)" : ""}
        ${
          character === undefined
            ? ""
            : `AND EXISTS(
          SELECT 1 FROM json_each(a.entry,'$.outcomes') o
          WHERE json_extract(o.value,'$.name')=? COLLATE NOCASE)`
        }
        ORDER BY a.day DESC,a.id DESC LIMIT ?`,
        )
        .all(
          source,
          ...(before ? [before.day, before.id] : []),
          ...(character === undefined ? [] : [character]),
          pageSize + 1,
        );
      const events: CampaignEvent[] = rows
        .slice(0, pageSize)
        .map((r) => JSON.parse(String(r.entry)));
      const last = events.at(-1);
      return {
        events,
        next:
          last && rows.length > pageSize
            ? { day: last.day, id: last.id }
            : undefined,
      };
    }
    function status() {
      const total = db
        .prepare("SELECT count(*) n FROM approvals WHERE source=?")
        .get(source);
      return { cursor: state().after, events: Number(total?.n) };
    }
    return {
      sync,
      get,
      history,
      status,
      position: state,
      close: () => db.close(),
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
