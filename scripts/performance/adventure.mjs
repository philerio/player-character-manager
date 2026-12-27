// Exercise the same indexed views as the DM desk, player polls and leader
// clock. Start with the last pre-13.10 schema to check upgrade parity.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { fixtureSheets } from "../d1-fixture.mjs";
import { convertWorkbook } from "../import-workbook.mjs";

const db = new DatabaseSync(":memory:");
const migrationDir = "worker/migrations/";
const migrate = (name) => db.exec(readFileSync(migrationDir + name, "utf8"));
const steps = readdirSync(migrationDir)
  .filter((name) => name.endsWith(".sql"))
  .sort();
const queries = {
  referee:
    "SELECT * FROM adventure_latest WHERE thread='adventure:gate' AND thread_rank=1",
  player:
    "SELECT * FROM adventure_player_latest WHERE thread='adventure:gate' AND character_id='other-character'",
  clock: "SELECT * FROM adventure_leader_clock WHERE thread='adventure:gate'",
  history: `SELECT d.ordinal, l.body FROM adventure_delivery d JOIN adventure_lines l USING(thread,revision)
  WHERE d.viewer='other' AND d.thread='adventure:gate' AND d.ordinal<2001 ORDER BY d.ordinal DESC LIMIT 31`,
};
function measure(label) {
  const data = {};
  for (const [key, sql] of Object.entries(queries)) {
    const statement = db.prepare(sql);
    data[key] = statement.all();
    const samples = Array.from({ length: 15 }, () => {
      const start = performance.now();
      statement.all();
      return performance.now() - start;
    }).sort((a, b) => a - b);
    console.log(label, key, "median ms", samples[7].toFixed(3));
    if (process.argv.includes("--plan"))
      console.log(
        db
          .prepare("EXPLAIN QUERY PLAN " + sql)
          .all()
          .map((x) => x.detail)
          .join("\n"),
      );
  }
  return data;
}
try {
  steps.filter((name) => name.slice(0, 4) <= "0091").forEach(migrate);
  db.exec(convertWorkbook(fixtureSheets()).sql);
  db.exec(`BEGIN;
 INSERT INTO adventure_scenes(subject,version,author,state,data) VALUES('gate',1,'dm','open','{"title":"At the gate","prompt":"Who answers?"}');
 INSERT INTO adventure_cast(opening,character_id,player_id,character_name) VALUES(1,'player-character','player','A'),(1,'other-character','other','B');
 INSERT INTO adventure_leaders VALUES(1,'player-character');
 INSERT INTO adventure_lines(thread,revision,opening,player_id,actor_id,kind,body)
 VALUES('adventure:gate',1,1,'player','dm','reply','A voice calls.');
 INSERT INTO adventure_turns VALUES('adventure:gate',1,'ask','["player-character"]');
 WITH RECURSIVE seq(n) AS(VALUES(2) UNION ALL SELECT n+1 FROM seq WHERE n<10000)
 INSERT INTO adventure_lines(thread,revision,opening,player_id,actor_id,kind,body,private_pc)
 SELECT 'adventure:gate',n,1,'player','dm','reply',iif(n%4=0,'Secret','Public')||n,
 iif(n%4=0,'player-character',NULL) FROM seq;
 COMMIT;`);
  const before = measure("0091");
  assert.equal(before.referee[0].revision, 10000);
  assert.equal(before.player[0].revision, 7500);
  assert.equal(before.player[0].source_revision, 9999);
  assert.equal(before.clock[0].last_post_ms, null);
  assert.equal(before.history.length, 31);
  assert(
    before.history.every(
      (line, i) => line.body.startsWith("Public") && line.ordinal === 2000 - i,
    ),
  );
  steps.filter((name) => name.slice(0, 4) > "0091").forEach(migrate);
  const after = measure("current");
  assert.deepEqual(after, before);
  // Check the lookup strategy independently of machine speed.
  const plan = (key) =>
    db
      .prepare("EXPLAIN QUERY PLAN " + queries[key])
      .all()
      .map((row) => row.detail)
      .join("\n");
  assert.match(plan("player"), /viewer=\? AND thread=\? AND ordinal=\?/);
  assert.match(plan("referee"), /adventure_opening_lines/);
  assert.match(plan("clock"), /adventure_history_end/);
  console.log(
    "PASS 10,000 adventure lines, 2,500 private, same cursors, leader clock and history",
  );
} finally {
  db.close();
}
