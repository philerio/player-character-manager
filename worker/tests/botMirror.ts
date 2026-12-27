import { DatabaseSync } from "node:sqlite";
import type { EventPage } from "../../shared/campaignBot";

// Disposable receiving database only. No key, URL or network dependency.
// A retry with older data cannot replace a newer approval or rewind the cursor.
export function openBotMirror(path: string) {
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,entry TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS checkpoint(id INTEGER PRIMARY KEY CHECK(id=1),cursor INTEGER NOT NULL);
    INSERT OR IGNORE INTO checkpoint VALUES(1,0);`);
  const put = db.prepare(`INSERT INTO events VALUES(?,?,?)
    ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,entry=excluded.entry
    WHERE excluded.revision>events.revision`);
  return {
    db,
    cursor: () =>
      Number(db.prepare("SELECT cursor FROM checkpoint").get()?.cursor),
    receive(page: EventPage, interrupt = false) {
      db.exec("BEGIN");
      try {
        for (const e of page.events)
          put.run(e.id, e.revision, JSON.stringify(e));
        if (interrupt) throw Error("Simulated interruption");
        db.prepare("UPDATE checkpoint SET cursor=max(cursor,?)").run(page.next);
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
}
