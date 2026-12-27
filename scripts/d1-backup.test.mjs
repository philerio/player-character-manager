import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
  existsSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { fixtureSheets } from "./d1-fixture.mjs";
import { convertWorkbook } from "./import-workbook.mjs";
import { parseArgs, verifyBackup } from "./d1-backup.mjs";
import { dump } from "./d1-test-export.mjs";
import { calendarDay, startOfWorldDay } from "../shared/worldClock.ts";
function fixture(through = "9999") {
  const db = new DatabaseSync(":memory:");
  for (const file of readdirSync("worker/migrations")
    .filter((f) => f.endsWith(".sql") && f.slice(0, 4) <= through)
    .sort())
    db.exec(readFileSync("worker/migrations/" + file, "utf8"));
  db.exec(convertWorkbook(fixtureSheets()).sql);
  return db;
}
test("14.9 restores the old directory and each upgrade and rejects incomplete proprietor links", () => {
  const dir = mkdtempSync(join(tmpdir(), "npc-restore-"));
  const db = fixture("0093");
  try {
    const file = join(dir, "npc.sql");
    const verify = (label) => {
      writeFileSync(file, dump(db));
      return verifyBackup(file, join(dir, label));
    };
    assert.ok(verify("old").tables.npc_sources);
    for (const file of readdirSync("worker/migrations")
      .filter((n) => /^009[4-7]_.*\.sql$/.test(n))
      .sort()) {
      db.exec(readFileSync("worker/migrations/" + file, "utf8"));
      assert.ok(verify(file.slice(0, 4)).tables.npc_sources);
    }
    db.exec("DROP TRIGGER npc_chat_link");
    assert.throws(() => verify("partial"), /mail|correspondence/i);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("13.3 upgrades older adventure transcripts and rejects extra private deliveries", () => {
  const dir = mkdtempSync(join(tmpdir(), "adventure-restore-")),
    db = fixture("0083");
  try {
    const file = join(dir, "campaign.sql");
    const verify = (name) => {
      writeFileSync(file, dump(db));
      return verifyBackup(file, join(dir, name));
    };
    db.exec(`
      INSERT INTO adventure_scenes(subject,version,author,state,data) VALUES('tower',1,'dm','open','{"title":"Tower"}');
      INSERT INTO adventure_cast(opening,character_id,player_id) VALUES(1,'player-character','player');
      INSERT INTO adventure_lines(thread,revision,opening,player_id,actor_id,kind,body)
        VALUES('adventure:tower',1,1,'player','dm','reply','Dusk.'),('adventure:tower',2,1,'player','player','say','I wait.');
      INSERT INTO adventure_seen VALUES('player','adventure:tower',2);
    `);
    verify("solo");
    db.exec(
      readFileSync("worker/migrations/0084_adventure_parties.sql", "utf8"),
    );
    db.exec(`
      INSERT INTO adventure_lines(thread,revision,opening,player_id,actor_id,kind,body)
        VALUES('adventure:tower',3,1,'player','dm','end','Done.');
      INSERT INTO adventure_scenes(subject,version,author,state,data) VALUES('gate',1,'dm','open','{"title":"Gate"}');
      INSERT INTO adventure_cast(opening,character_id,player_id,character_name)
        VALUES(2,'player-character','player','A'),(2,'other-character','other','B');
      INSERT INTO adventure_lines(thread,revision,opening,player_id,actor_id,kind,body)
        VALUES('adventure:gate',1,2,'player','dm','reply','A locked gate.');
    `);
    verify("party");
    db.exec(
      readFileSync("worker/migrations/0085_adventure_conversation.sql", "utf8"),
    );
    db.exec(`INSERT INTO adventure_lines(thread,revision,opening,player_id,actor_id,kind,body,private_pc)
      VALUES('adventure:gate',2,2,'player','dm','reply','You have the key.','player-character')`);
    assert.equal(
      db.prepare("SELECT count(*) n FROM adventure_delivery").get().n,
      6,
    );
    assert.equal(
      db
        .prepare(
          "SELECT revision FROM adventure_player_latest WHERE player_id='other'",
        )
        .get().revision,
      1,
    );
    verify("private");
    db.exec(readFileSync("worker/migrations/0086_adventure_turns.sql", "utf8"));
    verify("turns");
    db.exec(
      readFileSync("worker/migrations/0087_adventure_leaders.sql", "utf8"),
    );
    assert.equal(
      db.prepare("SELECT count(*) n FROM adventure_leaders").get().n,
      2,
    );
    assert.equal(
      db.prepare("SELECT count(*) n FROM adventure_leader_clock").get().n,
      0,
    );
    verify("leaders");
    db.exec(readFileSync("worker/migrations/0088_adventure_dice.sql", "utf8"));
    verify("dice");
    db.exec(
      readFileSync("worker/migrations/0089_adventure_referee.sql", "utf8"),
    );
    db.exec("INSERT INTO adventure_notes VALUES(2,'dm',1,'Only the referee')");
    verify("referee");
    for (const file of [
      "0090_adventure_conclusions",
      "0091_adventure_shares",
      "0092_adventure_history",
    ]) {
      db.exec(readFileSync("worker/migrations/" + file + ".sql", "utf8"));
      verify(file);
    }
    db.exec(
      "INSERT INTO adventure_delivery VALUES('other','adventure:gate',2,2)",
    );
    assert.throws(
      () => verify("exposed"),
      /Invalid adventure message audience/,
    );
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("13.10 rejects an adventure restore with a changed time lock, missing XP grant or invalid return", () => {
  const dir = mkdtempSync(join(tmpdir(), "adventure-award-restore-")),
    db = fixture();
  try {
    const calendar = JSON.parse(
      db.prepare("SELECT value FROM settings WHERE key='world.calendar'").get()
        .value,
    );
    const date = "2040-03-12",
      day = calendarDay(calendar, date);
    const time = startOfWorldDay(calendar, day.index);
    const ending = {
      date,
      days: 0,
      label: day.label,
      xp: 0,
      ending: "Home.",
      treasure: "The cup",
      coins: { pp: 0, gp: 7, sp: 0, cp: 0 },
      shares: [{ characterId: "player-character", name: "A", xp: 0 }],
    };
    db.exec(`INSERT INTO adventure_scenes(subject,version,author,state,data) VALUES('cup',1,'dm','open','{"title":"The cup"}');
      INSERT INTO adventure_cast(opening,character_id,player_id,character_name) VALUES(1,'player-character','player','A');
      INSERT INTO adventure_leaders VALUES(1,'player-character');
      INSERT INTO adventure_lines(thread,revision,opening,player_id,actor_id,kind,body)
      VALUES('adventure:cup',1,1,'player','dm','reply','Who will go?'),('adventure:cup',2,1,'player','dm','end','Home.');`);
    function restore(name, summary = ending, release = time) {
      const file = join(dir, name + ".sql");
      db.exec("SAVEPOINT fixture");
      try {
        db.prepare("INSERT INTO adventure_endings VALUES(1,2,?,?)").run(
          JSON.stringify(summary),
          release,
        );
        if (name === "missing-visit")
          db.exec(
            `INSERT INTO adventure_choices(opening,character_id,actor_id,command_id,visit,hex_id) VALUES(1,'player-character','player','missing',1,'damocles/I5')`,
          );
        writeFileSync(file, dump(db));
        return verifyBackup(file, join(dir, name));
      } finally {
        db.exec("ROLLBACK TO fixture; RELEASE fixture");
      }
    }
    restore("good");
    assert.throws(
      () => restore("wrong-time", ending, time + 3600000),
      /release time/,
    );
    assert.throws(
      () => restore("missing-xp", { ...ending, xp: 50 }),
      /Invalid adventure awards/,
    );
    assert.throws(() => restore("missing-visit"), /Invalid adventure awards/);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("10.11 restores earlier holding schemas and rejects partial business accounts", () => {
  const dir = mkdtempSync(join(tmpdir(), "business-restore-")),
    db = fixture("0073");
  try {
    const file = join(dir, "campaign.sql");
    const verify = (name) => {
      writeFileSync(file, dump(db));
      return verifyBackup(file, join(dir, name));
    };
    for (const fileName of [
      "0074_census",
      "0075_holding_setup",
      "0076_changes_of_control",
      "0077_enterprises",
    ]) {
      db.exec(readFileSync("worker/migrations/" + fileName + ".sql", "utf8"));
      assert.ok(verify(fileName).tables.geo_census_log);
    }
    db.exec("DROP INDEX enterprise_address");
    assert.throws(() => verify("partial"), /enterprise_address/);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("09.13 restores earlier journeys and rejects stranded encounters and missing indexes", () => {
  const dir = mkdtempSync(join(tmpdir(), "encounter-restore-")),
    db = fixture("0069");
  try {
    const file = join(dir, "encounter.sql");
    const verify = (name) => {
      writeFileSync(file, dump(db));
      return verifyBackup(file, join(dir, name));
    };
    assert.ok(verify("before").tables.geo_walks);
    db.exec(readFileSync("worker/migrations/0070_encounters.sql", "utf8"));
    assert.ok(verify("after").tables.travel_watch);
    db.exec(
      readFileSync("worker/migrations/0071_encounter_responses.sql", "utf8"),
    );
    assert.ok(verify("timers").tables.travel_response);
    db.exec(
      "INSERT INTO travel_encounters(id,occurred_ms,queued_ms,deadline_ms,place,terrain,odds,travelers) VALUES('orphan',100,100,86400100,'M4','Forest',12,1)",
    );
    assert.throws(() => verify("lost"), /Inconsistent travel encounter/);
    db.exec("DROP INDEX travel_response_due");
    assert.throws(() => verify("partial"), /travel_response_due/);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("09.12 restores an unpublished patrol and detects lost commitments and partial upgrades", () => {
  const dir = mkdtempSync(join(tmpdir(), "scout-restore-")),
    db = fixture("0068");
  try {
    const file = join(dir, "scout.sql");
    const verify = (name) => {
      writeFileSync(file, dump(db));
      return verifyBackup(file, join(dir, name));
    };
    assert.ok(verify("before").tables.records);
    db.exec(readFileSync("worker/migrations/0069_scouting.sql", "utf8"));
    db.exec(`INSERT INTO records(kind,id,character_id,hex_key,updated_at,data)
 VALUES('map-scout','s','player-character','damocles/F5','now',
 '{"id":"s","characterId":"player-character","hexId":"damocles/F5","cellKey":"2.4","allocations":[],"personal":true,"status":"active","trip":{"origin":"4.4","departure":1000,"arrival":2000,"searched":3000,"due":4000}}')`);
    assert.throws(() => verify("orphan"), /Inconsistent World scouting/);
    db.exec(
      `INSERT INTO character_commitments(character_id,kind,source_id,started_at,due_at) VALUES('player-character','adventure','scout:s','1970-01-01T00:00:01Z','1970-01-01T00:00:04Z')`,
    );
    assert.ok(verify("after").tables.records);
    db.exec("DROP INDEX map_scout_due");
    assert.throws(() => verify("partial"), /map_scout_due/);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("08.8 restores older maps and rejects missing site history guards", () => {
  const dir = mkdtempSync(join(tmpdir(), "site-dir-")),
    db = fixture("0054");
  try {
    const file = join(dir, "old.sql");
    writeFileSync(file, dump(db));
    assert.ok(verifyBackup(file, join(dir, "valid")).tables.geo_sites);
    db.exec(readFileSync("worker/migrations/0055_site_directory.sql", "utf8"));
    writeFileSync(file, dump(db));
    assert.ok(verifyBackup(file, join(dir, "directory")).tables.geo_sites);
    db.exec(readFileSync("worker/migrations/0056_routes.sql", "utf8"));
    db.exec("SAVEPOINT intact; DROP VIEW geo_route_connections");
    writeFileSync(file, dump(db));
    assert.throws(
      () => verifyBackup(file, join(dir, "partial-routes")),
      /geo_route_connections/,
    );
    db.exec("ROLLBACK TO intact; RELEASE intact");
    writeFileSync(file, dump(db));
    assert.ok(verifyBackup(file, join(dir, "routes")).tables.geo_sites);
    db.exec(
      readFileSync("worker/migrations/0057_targeted_discoveries.sql", "utf8"),
    );
    db.exec("SAVEPOINT intact; DROP INDEX geo_targeted_by_pc");
    writeFileSync(file, dump(db));
    assert.throws(
      () => verifyBackup(file, join(dir, "partial-targeted")),
      /geo_targeted_by_pc/,
    );
    db.exec("ROLLBACK TO intact; RELEASE intact");
    writeFileSync(file, dump(db));
    assert.ok(verifyBackup(file, join(dir, "targeted")).tables.geo_sites);
    db.exec(readFileSync("worker/migrations/0058_legacy_scouting.sql", "utf8"));
    db.exec("SAVEPOINT intact; DROP VIEW geo_holding_control");
    writeFileSync(file, dump(db));
    assert.throws(
      () => verifyBackup(file, join(dir, "partial-holdings")),
      /geo_holding_control/,
    );
    db.exec("ROLLBACK TO intact; RELEASE intact");
    writeFileSync(file, dump(db));
    assert.ok(
      verifyBackup(file, join(dir, "pre-land")).tables.geo_holding_reports,
    );
    db.exec(readFileSync("worker/migrations/0059_land_projects.sql", "utf8"));
    db.exec("SAVEPOINT intact; DROP VIEW geo_land_crews");
    writeFileSync(file, dump(db));
    assert.throws(
      () => verifyBackup(file, join(dir, "partial-land")),
      /geo_land_crews/,
    );
    db.exec("ROLLBACK TO intact; RELEASE intact");
    writeFileSync(file, dump(db));
    assert.ok(
      verifyBackup(file, join(dir, "pre-dialogue")).tables.geo_land_log,
    );
    db.exec(readFileSync("worker/migrations/0060_dialogue.sql", "utf8"));
    db.exec("SAVEPOINT intact; DROP TRIGGER geo_dialogue_keep");
    writeFileSync(file, dump(db));
    assert.throws(
      () => verifyBackup(file, join(dir, "partial-dialogue")),
      /geo_dialogue_keep/,
    );
    db.exec("ROLLBACK TO intact; RELEASE intact");
    db.exec(readFileSync("worker/migrations/0061_bot_actions.sql", "utf8"));
    db.exec("SAVEPOINT intact; DROP TRIGGER bot_actions_fixed");
    writeFileSync(file, dump(db));
    assert.throws(
      () => verifyBackup(file, join(dir, "partial-bot-actions")),
      /bot_actions_fixed/,
    );
    db.exec("ROLLBACK TO intact; RELEASE intact");
    db.exec("DROP TRIGGER geo_directory_fixed");
    writeFileSync(file, dump(db));
    assert.throws(
      () => verifyBackup(file, join(dir, "invalid")),
      /geo_directory_fixed/,
    );
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("08.7 restores pre-editor maps and detects a partial editor upgrade", () => {
  const dir = mkdtempSync(join(tmpdir(), "map-editor-")),
    db = fixture("0052");
  try {
    const file = join(dir, "old.sql");
    writeFileSync(file, dump(db));
    assert.ok(verifyBackup(file, join(dir, "valid")).tables.geo_sight_facts);
    db.exec(readFileSync("worker/migrations/0053_map_editor.sql", "utf8"));
    db.exec("DROP TABLE geo_editor_maps");
    writeFileSync(file, dump(db));
    assert.throws(
      () => verifyBackup(file, join(dir, "invalid")),
      /geo_editor_maps/,
    );
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("08.5 restores pre-art facts and requires both new symbol columns after an upgrade", () => {
  const dir = mkdtempSync(join(tmpdir(), "local-art-")),
    db = fixture("0051");
  try {
    const file = join(dir, "old.sql");
    writeFileSync(file, dump(db));
    assert.ok(verifyBackup(file, join(dir, "valid")).tables.geo_sight_facts);
    db.exec("ALTER TABLE geo_sight_facts ADD COLUMN terrain TEXT");
    writeFileSync(file, dump(db));
    assert.throws(
      () => verifyBackup(file, join(dir, "invalid")),
      /geo_sight_facts/,
    );
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("08.4 restores dated knowledge separately from hidden current facts and rejects incorrect observations", () => {
  const dir = mkdtempSync(join(tmpdir(), "knowledge-restore-")),
    db = fixture();
  try {
    const file = join(dir, "knowledge.sql");
    db.exec(`INSERT INTO geo_local_maps(hex_id) VALUES('damocles/M4');
 INSERT INTO geo_sight_facts(hex_id,cell_key,actor_id,description,activity,observable) VALUES('damocles/M4','4.4','dm','Known keep','Signal',1);
 INSERT INTO geo_movements(character_id,version,actor_id,command_id,request_hash,operation,hex_id,cell_key)
 VALUES ('player-character',1,'dm','one',hex(zeroblob(32)),'place','damocles/M4','4.4');
 INSERT INTO geo_sight_facts(hex_id,cell_key,actor_id,description,activity,observable) VALUES('damocles/M4','4.4','dm','New hidden state','',0);`);
    writeFileSync(file, dump(db));
    assert.equal(
      verifyBackup(file, join(dir, "valid")).tables.geo_sight_memory.rows,
      1,
    );
    const trigger = db
      .prepare(
        "SELECT sql FROM sqlite_master WHERE name='geo_sight_memory_fixed'",
      )
      .get().sql;
    db.exec(
      "DROP TRIGGER geo_sight_memory_fixed; UPDATE geo_sight_memory SET fact_id=2;" +
        trigger,
    );
    writeFileSync(file, dump(db));
    assert.throws(
      () => verifyBackup(file, join(dir, "bad")),
      /knowledge history/,
    );
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("09.7 restores active membership and rejects a party missing its leader", () => {
  const dir = mkdtempSync(join(tmpdir(), "party-restore-")),
    db = fixture();
  try {
    const file = join(dir, "party.sql");
    db.exec(
      "INSERT INTO geo_party_groups(id,leader) VALUES('g','player-character'); INSERT INTO geo_party_members VALUES('player-character','g','member',1)",
    );
    writeFileSync(file, dump(db));
    assert.equal(
      verifyBackup(file, join(dir, "after")).tables.geo_party_members.rows,
      1,
    );
    db.exec("UPDATE geo_party_groups SET leader='other-character'");
    writeFileSync(file, dump(db));
    assert.throws(
      () => verifyBackup(file, join(dir, "wrong")),
      /Inconsistent travel party/,
    );
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("09.6 restores an open walk, rejects a displaced endpoint and preserves older movement-only backups", () => {
  const dir = mkdtempSync(join(tmpdir(), "walk-restore-")),
    db = fixture("0063");
  try {
    const file = join(dir, "walk.sql");
    const verify = (label) => {
      writeFileSync(file, dump(db));
      return verifyBackup(file, join(dir, label));
    };
    db.exec(`INSERT INTO geo_movements(character_id,version,actor_id,command_id,request_hash,operation,hex_id,saved_ms)
      VALUES ('player-character',1,'dm','origin',hex(zeroblob(32)),'place','damocles/M4',1),
             ('player-character',2,'player','start',hex(zeroblob(32)),'depart','damocles/M3',2);`);
    assert.equal(verify("before").tables.geo_movements.rows, 2);
    db.exec(readFileSync("worker/migrations/0064_timed_walks.sql", "utf8"));
    const plan = {
      path: ["M4", "M3"],
      destination: { hexId: "damocles/M3" },
      label: "M3",
      roads: [],
      near: [true, true],
      inns: [false, false],
      legs: [
        { miles: 13.5, milesPerDay: 18 },
        { miles: 13.5, milesPerDay: 18 },
      ],
    };
    const insert = db.prepare(
      "INSERT INTO geo_walks(character_id,departure,plan,state,anchor_ms,elapsed_ms,arrival_ms,next_ms) VALUES('player-character',2,?,'walking',3,0,50000,40000)",
    );
    db.exec("SAVEPOINT empty");
    insert.run(JSON.stringify(plan));
    assert.equal(verify("after").tables.geo_walks.rows, 1);
    db.exec("ROLLBACK TO empty; RELEASE empty");
    plan.destination.hexId = "damocles/F5";
    insert.run(JSON.stringify(plan));
    assert.throws(() => verify("wrong"), /Inconsistent timed walk/);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("09.3 accepts pre-session backups and verifies Eastern release times and reservations after upgrade", () => {
  const dir = mkdtempSync(join(tmpdir(), "session-restore-")),
    db = fixture("0062");
  try {
    const file = join(dir, "session.sql");
    const verify = (label) => {
      writeFileSync(file, dump(db));
      return verifyBackup(file, join(dir, label));
    };
    assert.ok(verify("old").tables.geo_movements);
    db.exec(
      readFileSync("worker/migrations/0063_tabletop_placements.sql", "utf8"),
    );
    db.exec(`INSERT INTO geo_movements(character_id,version,actor_id,command_id,request_hash,operation,hex_id)
      VALUES('player-character',1,'dm','visit',hex(zeroblob(32)),'place','damocles/M4');
      INSERT INTO command_receipts VALUES('dm','a','world.tabletop','player-character',hex(zeroblob(32)),'{"count":1}','2026-01-01');
      INSERT INTO geo_tabletop VALUES('player-character',1,1,'dm','a','2026-01-01','2026-01-01',1767243600000,'Dawnlight 1, 2E 131','',1);`);
    assert.equal(verify("valid").tables.geo_tabletop.rows, 1);
    db.exec("SAVEPOINT intact; DROP VIEW geo_travel_reservations");
    assert.throws(() => verify("missing"), /geo_travel_reservations/);
    db.exec("ROLLBACK TO intact; RELEASE intact");
    const guard = db
      .prepare("SELECT sql FROM sqlite_master WHERE name='geo_tabletop_fixed'")
      .get().sql;
    db.exec(
      "DROP TRIGGER geo_tabletop_fixed;UPDATE geo_tabletop SET release_ms=release_ms-1;" +
        guard,
    );
    assert.throws(() => verify("altered"), /tabletop release time/);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("08.3 rejects altered arrivals and missing protections, restores in transit", () => {
  const dir = mkdtempSync(join(tmpdir(), "presence-restore-")),
    db = fixture();
  try {
    const file = join(dir, "presence.sql");
    const record = db.prepare(
      "INSERT INTO geo_movements(character_id,version,actor_id,command_id,request_hash,operation,hex_id) VALUES ('player-character',?,'dm',?,?,?,?)",
    );
    record.run(1, "one", "x".repeat(64), "place", "damocles/M4");
    record.run(2, "two", "y".repeat(64), "depart", "damocles/F5");
    writeFileSync(file, dump(db));
    assert.equal(
      verifyBackup(file, join(dir, "valid")).tables.geo_movements.rows,
      2,
    );
    record.run(3, "three", "z".repeat(64), "arrive", "damocles/F5");
    const trigger = db
      .prepare("SELECT sql FROM sqlite_master WHERE name='geo_move_fixed'")
      .get().sql;
    db.exec(
      "DROP TRIGGER geo_move_fixed; UPDATE geo_movements SET hex_id='damocles/AB3' WHERE version=3;" +
        trigger,
    );
    writeFileSync(file, dump(db));
    assert.throws(
      () => verifyBackup(file, join(dir, "bad-arrival")),
      /movement history/,
    );
    db.exec("DROP TRIGGER geo_move_keep");
    writeFileSync(file, dump(db));
    assert.throws(
      () => verifyBackup(file, join(dir, "missing")),
      /geography schema/,
    );
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("08.2 restores a map, settlement and legacy links and rejects an incomplete grid", () => {
  const dir = mkdtempSync(join(tmpdir(), "geography-restore-")),
    db = fixture();
  try {
    const file = join(dir, "maps.sql");
    db.exec(`INSERT INTO geo_local_maps(hex_id) VALUES('damocles/M4');
     INSERT INTO geo_territories VALUES('territory','damocles/M4');
     INSERT INTO geo_sites VALUES('new','damocles/M4','4.4','settlement','Example');`);
    writeFileSync(file, dump(db));
    const { tables } = verifyBackup(file, join(dir, "valid"));
    assert.equal(tables.geo_cells.rows, 61);
    assert.equal(tables.geo_sites.rows, 41);
    assert.equal(tables.geo_territories.rows, 1);
    const trigger = db
      .prepare("SELECT sql FROM sqlite_master WHERE name='geo_cell_keep'")
      .get().sql;
    db.exec(
      "DROP TRIGGER geo_cell_keep; DELETE FROM geo_cells WHERE cell_key='2.0';" +
        trigger,
    );
    writeFileSync(file, dump(db));
    assert.throws(
      () => verifyBackup(file, join(dir, "gap")),
      /geographical data/,
    );
    db.exec("DROP TRIGGER geo_cell_check");
    writeFileSync(file, dump(db));
    assert.throws(
      () => verifyBackup(file, join(dir, "broken")),
      /geography schema/,
    );
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("07.7 restores pending private drafts and rejects a false delivery receipt", () => {
  const dir = mkdtempSync(join(tmpdir(), "campaign-draft-restore-")),
    db = fixture();
  try {
    const file = join(dir, "drafts.sql");
    db.exec(`INSERT INTO bot_delegations(revision,actor_id,command_id,enabled) VALUES(1,'dm','start',1);
   INSERT INTO bot_drafts(id,revision,dm_id,grant_revision,origin,command_id,request_hash,state,draft,audience)
    VALUES('one',1,'dm',1,'bot','propose','hash','pending','{"kind":"letter","body":"Private"}','{}')`);
    writeFileSync(file, dump(db));
    assert.equal(
      verifyBackup(file, join(dir, "restored")).tables.bot_drafts.rows,
      1,
    );
    db.exec(`INSERT INTO bot_drafts(id,revision,dm_id,grant_revision,origin,command_id,request_hash,state,draft,audience,delivery_id)
     SELECT id,2,dm_id,grant_revision,'dm','approve','other','approved',draft,audience,'absent' FROM bot_drafts`);
    writeFileSync(file, dump(db));
    assert.throws(
      () => verifyBackup(file, join(dir, "broken")),
      /missing delivery/,
    );
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("04.3 restores active and released commitments and rejects a missing exclusivity index", () => {
  const dir = mkdtempSync(join(tmpdir(), "pcm-roster-restore-"));
  const db = fixture();
  try {
    const file = join(dir, "roster.sql");
    db.exec(`INSERT INTO character_commitments(character_id,kind,source_id,started_at,released_at)
    VALUES('player-character','adventure','outing','2026-02-02','2026-02-05'),('player-character','training','course','2026-02-06',NULL)`);
    writeFileSync(file, dump(db));
    assert.equal(
      verifyBackup(file, join(dir, "restored")).tables.character_commitments
        .rows,
      2,
    );
    db.exec("DROP INDEX one_active_commitment");
    writeFileSync(file, dump(db));
    assert.throws(
      () => verifyBackup(file, join(dir, "broken")),
      /exclusivity index/,
    );
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("04.2 upgrades a populated pre-sheet backup without changing identities, purses, grants or legacy labels and rejects broken sheet history", () => {
  const dir = mkdtempSync(join(tmpdir(), "pcm-sheet-restore-"));
  const db = new DatabaseSync(":memory:"),
    rollback = new DatabaseSync(":memory:");
  try {
    for (const file of readdirSync("worker/migrations")
      .filter((n) => n.endsWith(".sql") && n < "0024")
      .sort())
      db.exec(readFileSync("worker/migrations/" + file, "utf8"));
    db.exec(convertWorkbook(fixtureSheets()).sql);
    db.exec(`UPDATE characters SET data=json_set(data,'$.name','Tarn','$.class','Fighter/Thief','$.level',9) WHERE id='player-character';
  INSERT INTO characters(id,player_id,active,data) VALUES('archived','other',0,'{"name":"Tarn","class":"Custom","level":5}');
  INSERT INTO account_access_events(account_id,owner_id,character_id,permission,reason,actor_id,command_id,request_hash)
  SELECT id,'player-character','other-character','view','DM','dm','grant','hash' FROM finance_accounts WHERE kind='territory';
  INSERT INTO account_events SELECT id,0,'op',NULL,'player','opening','hash','2026-10-19','{"transactions":[{"id":1,"coins":{"pp":0,"gp":41,"sp":0,"cp":0}}]}' FROM finance_accounts WHERE entity_id='player-character';`);
    const take = (source) =>
      [
        "characters",
        "account_access_events",
        "account_totals",
        "account_events",
        "finance_accounts",
        "territories",
        "revisions",
        "campaign_clocks",
        "records",
      ].map((t) =>
        source
          .prepare("SELECT * FROM " + t)
          .all()
          .map((row) => JSON.stringify(row))
          .sort(),
      );
    const original = take(db);
    const file = join(dir, "before.sql");
    writeFileSync(file, dump(db));
    verifyBackup(file, join(dir, "baseline"));
    db.exec(
      readFileSync("worker/migrations/0024_character_sheets.sql", "utf8"),
    );
    assert.deepEqual(take(db), original);
    assert.deepEqual(
      Object.values(
        db
          .prepare(
            "SELECT label,level,kind,xp FROM character_classes WHERE character_id='player-character'",
          )
          .get(),
      ),
      ["Fighter/Thief", 9, "legacy", null],
    );
    assert.equal(
      db
        .prepare("SELECT count(*) n FROM character_sheets WHERE fields='{}'")
        .get().n,
      3,
    );
    const after = join(dir, "after.sql");
    writeFileSync(after, dump(db));
    assert.equal(
      verifyBackup(after, join(dir, "after")).tables.character_classes.rows,
      3,
    );
    rollback.exec("BEGIN;");
    rollback.exec(readFileSync(join(dir, "baseline", "restore.sql"), "utf8"));
    rollback.exec("COMMIT;");
    assert.deepEqual(take(rollback), original);
    assert.equal(
      rollback
        .prepare("SELECT 1 FROM sqlite_master WHERE name='character_sheets'")
        .get(),
      undefined,
    );
    assert.throws(
      () => db.exec("UPDATE character_sheets SET fields='{}'"),
      /Append/,
    );
    db.exec(
      "UPDATE characters SET data=json_set(data,'$.level',3) WHERE id='player-character'",
    );
    writeFileSync(after, dump(db));
    assert.throws(
      () => verifyBackup(after, join(dir, "broken")),
      /sheet history/,
    );
  } finally {
    db.close();
    rollback.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("03.9 verifies local D1 exports and transaction-wrapped dumps without altering their checksum", () => {
  const dir = mkdtempSync(join(tmpdir(), "pcm-backup-test-")),
    db = fixture();
  try {
    const wrapped = dump(db);
    const bare = wrapped.slice("BEGIN;\n".length, -"\nCOMMIT;".length);
    const raw = join(dir, "export.sql");
    for (const [kind, statements] of Object.entries({ bare, wrapped })) {
      const sql = "PRAGMA defer_foreign_keys=TRUE;\n" + statements;
      const hash = createHash("sha256").update(sql).digest("hex");
      writeFileSync(raw, sql);
      const verified = verifyBackup(raw, join(dir, kind), hash);
      assert.equal(verified.sourceSha256, hash);
      assert.equal(
        verified.tables.characters.rows,
        db.prepare("SELECT count(*) n FROM characters").get().n,
      );
    }
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("full backup restores all tables, file bytes, clocks and receipts with bounded SQL statements", () => {
  const dir = mkdtempSync(join(tmpdir(), "pcm-backup-test-")),
    db = fixture();
  try {
    db.prepare(
      "INSERT INTO account_events SELECT id,0,'op',NULL,'player','opening','hash','2026-10-19',? FROM finance_accounts WHERE entity_id='player-character'",
    ).run(
      JSON.stringify({
        transactions: [{ id: 1, coins: { pp: 0, gp: 41, sp: 0, cp: 0 } }],
      }),
    );
    db.exec(
      "INSERT INTO account_access_events(account_id,owner_id,character_id,permission,reason,actor_id,command_id,request_hash) SELECT id,'player-character','other-character','view','DM','dm','grant','hash' FROM finance_accounts WHERE kind='territory' AND entity_id='territory'",
    );
    const bytes = Buffer.alloc(400000, 65),
      base64 = bytes.toString("base64"),
      sha = createHash("sha256").update(bytes).digest("hex");
    db.prepare(
      "INSERT INTO media_files(id,character_id,category,name,mime_type,created_at,storage,byte_length,encoded_length,part_count,sha256) VALUES('image','player-character','territory.map.upload','map.png','image/png','2026-10-19','d1',?,?,2,?)",
    ).run(bytes.length, base64.length, sha);
    db.prepare("INSERT INTO media_file_parts VALUES('image',0,?)").run(
      base64.slice(0, 524288),
    );
    db.prepare("INSERT INTO media_file_parts VALUES('image',1,?)").run(
      base64.slice(524288),
    );
    db.exec(
      "UPDATE territories SET data=json_set(data,'$.mapFileId','d1:image') WHERE id='territory'",
    );
    db.prepare("INSERT INTO settings(key,value) VALUES('long-test',?)").run(
      "Apostrophe's 😀\n".repeat(8000),
    );
    db.exec(
      "INSERT INTO command_receipts VALUES('player','test','test','player-character','hash','{\"ok\":true}','2026-10-19')",
    );
    const file = join(dir, "export.sql"),
      out = join(dir, "verified");
    writeFileSync(file, dump(db));
    const manifest = verifyBackup(file, out);
    assert.equal(manifest.tables.media_file_parts.rows, 2);
    assert.equal(manifest.tables.command_receipts.rows, 1);
    assert.throws(
      () => verifyBackup(file, join(dir, "tampered"), "0".repeat(64)),
      /checksum differs/,
    );
    const restored = new DatabaseSync(":memory:");
    try {
      restored.exec("PRAGMA foreign_keys=ON; BEGIN;");
      restored.exec(readFileSync(join(out, "restore.sql"), "utf8"));
      restored.exec("COMMIT");
      assert.equal(
        restored
          .prepare("SELECT value FROM settings WHERE key='long-test'")
          .get().value,
        "Apostrophe's 😀\n".repeat(8000),
      );
      const encoded = restored
        .prepare("SELECT data FROM media_file_parts ORDER BY part")
        .all()
        .map((r) => r.data)
        .join("");
      assert(Buffer.from(encoded, "base64").equals(bytes));
      const clock = restored
        .prepare(
          "SELECT revision FROM campaign_clocks WHERE character_id='player-character'",
        )
        .get().revision;
      restored.exec(
        "UPDATE territories SET data=json_set(data,'$.name','Restored') WHERE id='territory'",
      );
      assert.equal(
        restored
          .prepare(
            "SELECT revision FROM campaign_clocks WHERE character_id='player-character'",
          )
          .get().revision,
        clock + 1,
      );
      assert.equal(
        restored.prepare("SELECT gp FROM account_totals").get().gp,
        41,
      );
      assert.equal(
        restored
          .prepare(
            "SELECT permission FROM treasury_access WHERE character_id='other-character'",
          )
          .get().permission,
        "view",
      );
      restored.exec(
        "UPDATE characters SET active=0 WHERE id='other-character'",
      );
      assert.equal(
        restored.prepare("SELECT count(*) n FROM current_account_grants").get()
          .n,
        0,
      );
      // Windows reports read/write attributes without POSIX group/other bits.
      const mask = process.platform === "win32" ? 0o700 : 0o777;
      assert.equal(statSync(join(out, "restore.sql")).mode & mask, 0o600);
      assert.throws(() => verifyBackup(file, out), /exist/);
    } finally {
      restored.close();
    }
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("rejects incomplete files and broken relationships without a verification manifest", () => {
  const dir = mkdtempSync(join(tmpdir(), "pcm-backup-test-")),
    db = fixture();
  try {
    const file = join(dir, "bad.sql"),
      out = join(dir, "verified");
    db.exec(
      "INSERT INTO media_files(id,character_id,category,name,mime_type,created_at,storage,part_count) VALUES('bad','player-character','test','bad','image/png','2026-10-19','d1',1)",
    );
    writeFileSync(file, dump(db));
    assert.throws(() => verifyBackup(file, out), /missing content/);
    assert(!existsSync(join(out, "manifest.json")));
    db.exec(
      "DELETE FROM media_files; PRAGMA foreign_keys=OFF; UPDATE characters SET player_id='missing'",
    );
    writeFileSync(file, dump(db));
    assert.throws(() => verifyBackup(file, out), /foreign-key/);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("rejects incomplete club document parts", () => {
  const dir = mkdtempSync(join(tmpdir(), "pcm-backup-test-")),
    db = fixture();
  try {
    db.prepare(
      "INSERT INTO club_documents(id,title,filename,encoded_data,created_at,created_by,part_count,encoded_length) VALUES(?,?,?,'',?,?,?,?)",
    ).run("doc", "Rules", "rules.pdf", "2026-12-09", "dm", 2, 8);
    db.prepare("INSERT INTO club_document_parts VALUES(?,?,?)").run(
      "doc",
      0,
      "AAAA",
    );
    const file = join(dir, "bad-document.sql");
    writeFileSync(file, dump(db));
    assert.throws(
      () => verifyBackup(file, join(dir, "verified")),
      /missing or incomplete content parts/,
    );
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("requires explicit backup target and rejects ambiguous or unknown options", () => {
  assert.throws(() => parseArgs(["create"]), /explicitly/);
  assert.throws(
    () => parseArgs(["create", "--local", "--remote"]),
    /exactly one/,
  );
  assert.throws(
    () => parseArgs(["verify", "--file", "dump.sql", "--remote"]),
    /does not connect/,
  );
  assert.throws(
    () => parseArgs(["create", "--remote", "--out"]),
    /Missing value/,
  );
  assert.throws(
    () => parseArgs(["create", "--remote", "--unknown"]),
    /Unknown/,
  );
  assert.equal(parseArgs(["create", "--local"]).target, "--local");
});

test("rejects totals that disagree with the immutable account history", () => {
  const dir = mkdtempSync(join(tmpdir(), "pcm-ledger-test-")),
    db = fixture();
  try {
    db.exec(
      "INSERT INTO account_events SELECT id,0,'op',NULL,'player','opening','hash','2026-10-19','{}' FROM finance_accounts WHERE entity_id='player-character';UPDATE account_totals SET gp=9",
    );
    const file = join(dir, "export.sql");
    writeFileSync(file, dump(db));
    assert.throws(
      () => verifyBackup(file, join(dir, "bad")),
      /Ledger mismatch/,
    );
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("verifies both transfer legs even when each ledger agrees with its totals", () => {
  const dir = mkdtempSync(join(tmpdir(), "pcm-paired-test-")),
    db = fixture();
  try {
    const add = db.prepare(
      "INSERT INTO account_events SELECT a.id,0,'operation',b.id,'player',?,'hash','2026-10-19',? FROM finance_accounts a JOIN finance_accounts b ON b.entity_id=? WHERE a.entity_id=?",
    );
    const tx = (gp) =>
      JSON.stringify({
        transactions: [{ id: 1, coins: { pp: 0, gp, sp: 0, cp: 0 } }],
      });
    add.run("transfer:command", tx(3), "other-character", "player-character");
    const file = join(dir, "export.sql");
    writeFileSync(file, dump(db));
    assert.throws(
      () => verifyBackup(file, join(dir, "missing")),
      /Unbalanced transfer/,
    );
    add.run("mirror:operation", tx(3), "player-character", "other-character");
    writeFileSync(file, dump(db));
    assert.throws(
      () => verifyBackup(file, join(dir, "bad")),
      /Unbalanced transfer/,
    );
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("preserves obligation history and rejects a fabricated remaining balance", () => {
  const dir = mkdtempSync(join(tmpdir(), "pcm-requests-")),
    db = fixture();
  try {
    const requested = JSON.stringify({ pp: 0, gp: 10, sp: 0, cp: 0 });
    db.prepare(
      "INSERT INTO obligations SELECT 'invoice',a.id,b.id,'Test',NULL,?,'2026-01-01' FROM finance_accounts a JOIN finance_accounts b ON b.entity_id='other-character' WHERE a.entity_id='player-character'",
    ).run(requested);
    db.prepare(
      "INSERT INTO obligation_events VALUES('invoice',0,'player','create','hash','request','pending',?,NULL,NULL,NULL,'2026-01-01')",
    ).run(requested);
    const file = join(dir, "export.sql");
    writeFileSync(file, dump(db));
    const valid = verifyBackup(file, join(dir, "good"));
    assert.equal(valid.tables.obligation_events.rows, 1);
    db.prepare(
      "INSERT INTO obligation_events VALUES('invoice',1,'other','approve','hash','approve','open',?,NULL,NULL,NULL,'2026-01-02')",
    ).run(JSON.stringify({ pp: 0, gp: 1, sp: 0, cp: 0 }));
    writeFileSync(file, dump(db));
    assert.throws(
      () => verifyBackup(file, join(dir, "bad")),
      /Obligation mismatch/,
    );
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("checks ledger links against event order, including opening batches", () => {
  const dir = mkdtempSync(join(tmpdir(), "pcm-trace-")),
    db = fixture();
  try {
    const add = db.prepare(
      "INSERT INTO account_events SELECT id,?, ?,NULL,'player',?,'hash','2026-01-01',? FROM finance_accounts WHERE entity_id='player-character'",
    );
    const tx = (id) => ({
      id,
      label: "Test",
      coins: { pp: 0, gp: 1, sp: 0, cp: 0 },
    });
    add.run(
      0,
      "one",
      "opening",
      JSON.stringify({ transactions: [tx(2), tx(1)] }),
    );
    add.run(
      1,
      "two",
      "wallet:test",
      JSON.stringify({ origin: "manual", transactions: [tx(3)] }),
    );
    const file = join(dir, "export.sql");
    writeFileSync(file, dump(db));

    const good = verifyBackup(file, join(dir, "good"));
    assert.equal(good.tables.ledger_links.rows, 3);
    assert.equal(good.tables.posting_origins.rows, 1);
    db.exec(
      "DROP TRIGGER ledger_link_fixed;UPDATE ledger_links SET version=1 WHERE seq=1",
    );
    writeFileSync(file, dump(db));
    assert.throws(
      () => verifyBackup(file, join(dir, "bad")),
      /Ledger mismatch/,
    );
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("refuses a backup with missing finance controls even if all balances match", () => {
  const dir = mkdtempSync(join(tmpdir(), "pcm-finance-controls-")),
    db = fixture();
  try {
    const file = join(dir, "export.sql");
    for (const statement of [
      "DROP TRIGGER account_event_rollup",
      "DROP TRIGGER account_events_no_update",
      "DROP VIEW traced_ledger",
      "DROP INDEX transfer_command",
    ]) {
      db.exec("SAVEPOINT damaged;" + statement);
      writeFileSync(file, dump(db));
      const target = join(dir, "bad-" + statement.split(" ").at(-1));
      assert.throws(
        () => verifyBackup(file, target),
        /missing.*(trigger|view|index)/i,
      );
      assert.equal(existsSync(join(target, "manifest.json")), false);
      db.exec("ROLLBACK TO damaged;RELEASE damaged");
    }
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("rejects a debt released before approval even when remaining coins agree", () => {
  const dir = mkdtempSync(join(tmpdir(), "pcm-invalid-decisions-")),
    db = fixture();
  try {
    const amount = JSON.stringify({ pp: 0, gp: 5, sp: 0, cp: 0 });
    db.prepare(
      "INSERT INTO obligations SELECT 'debt',a.id,b.id,'Test',NULL,?,'2026-01-01' FROM finance_accounts a JOIN finance_accounts b ON b.entity_id='other-character' WHERE a.entity_id='player-character'",
    ).run(amount);
    db.prepare(
      "INSERT INTO obligation_events VALUES('debt',0,'player','new','h','request','pending',?,NULL,NULL,NULL,'2026-01-01'),('debt',1,'player','done','h','release','released',?,NULL,NULL,NULL,'2026-01-02')",
    ).run(amount, amount);
    const file = join(dir, "export.sql");
    writeFileSync(file, dump(db));
    assert.throws(
      () => verifyBackup(file, join(dir, "bad")),
      /Obligation mismatch/,
    );
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("rejects a reversal that doesn't offset its original even with matching totals", () => {
  const dir = mkdtempSync(join(tmpdir(), "pcm-invalid-reversal-")),
    db = fixture();
  try {
    const add = db.prepare(
      "INSERT INTO account_events SELECT id,?,?,NULL,'player',?,'h','2026-01-01',? FROM finance_accounts WHERE entity_id='player-character'",
    );
    const entry = (id, gp, extra = {}) =>
      JSON.stringify({
        transactions: [
          {
            id,
            kind: gp > 0 ? "income" : "expense",
            coins: { pp: 0, gp, sp: 0, cp: 0 },
            ...extra,
          },
        ],
      });
    add.run(0, "op1", "opening", entry(1, 10));
    add.run(1, "op2", "wallet:reverse", entry(2, -4, { reverses: 1 }));
    const file = join(dir, "export.sql");
    writeFileSync(file, dump(db));
    assert.throws(
      () => verifyBackup(file, join(dir, "bad")),
      /Ledger mismatch/,
    );
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
