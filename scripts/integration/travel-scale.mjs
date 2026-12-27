import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { populate } from "./world.mjs";
import { prepareTrip, travelWorker } from "./travel-fixture.mjs";

const app = await campaign();
let { db } = app;
const trips = 498,
  history = 10;
const percentile = (times, fraction) =>
  Math.round(
    [...times].sort((a, b) => a - b)[Math.ceil(times.length * fraction) - 1],
  );
const count = async (sql) =>
  db.prepare("SELECT count(*) n FROM " + sql).first("n");

// Replay a booked plan over the synthetic roster. Retain closed legs so a
// scan of the whole travel history will be visible on an idle scheduler tick.
async function traffic() {
  const ids = " FROM characters c WHERE c.id LIKE 'world-%'";
  const requests = [];
  for (let n = 0; n <= history; n++) {
    const v = 3 * n + 1;
    const time =
      "(SELECT anchor_ms FROM geo_walks WHERE character_id='player-character')-" +
      (history - n) * 10 * 86400000;
    const move = (offset, op, hex, at) =>
      requests.push(
        db.prepare(
          `INSERT INTO geo_movements(character_id,version,actor_id,command_id,request_hash,operation,hex_id,saved_ms)
   SELECT c.id,${v + offset},${offset ? "c.player_id" : "'dm'"},c.id||'-${v + offset}',lower(hex(randomblob(32))),'${op}','damocles/${hex}',${at}` +
            ids,
        ),
      );
    move(0, "place", "M4", time + "-1");
    move(1, "depart", "G4", time);
    const past = n < history;
    requests.push(
      db.prepare(`INSERT INTO geo_walks(character_id,departure,plan,state,anchor_ms,elapsed_ms,arrival_ms,next_ms)
    SELECT c.id,${v + 1},w.plan,'${past ? "arrived" : "walking"}',${time},0,w.arrival_ms-${(history - n) * 10 * 86400000},${past ? "NULL" : "w.next_ms"}
    FROM characters c CROSS JOIN geo_walks w WHERE w.character_id='player-character' AND c.id LIKE 'world-%'`),
      db.prepare(
        `INSERT INTO travel_watch(character_id,departure,next_ms)
    SELECT c.id,${v + 1},${past ? "NULL" : "(SELECT next_ms FROM travel_watch WHERE character_id='player-character')"}` +
          ids,
      ),
    );
    if (past)
      move(
        2,
        "arrive",
        "G4",
        "(SELECT arrival_ms FROM geo_walks WHERE character_id=c.id AND departure=" +
          (v + 1) +
          ")",
      );
  }
  await db.batch(requests);
  assert.equal(await count("geo_walks WHERE state='walking'"), trips);
}

try {
  await populate(db);
  const advance = await travelWorker();
  const { dm, query, sessionToken } = await prepareTrip(app);
  const routes = [];
  let walk;
  for (let n = 0; n < 10; n++) {
    const started = performance.now();
    walk = (await app.call("world.route", query)).fastest;
    routes.push(performance.now() - started);
    assert.ok(walk);
  }
  console.log("Regional route ms", {
    median: percentile(routes, 0.5),
    p95: percentile(routes, 0.95),
  });
  await app.call("world.walk", {
    ...query,
    operation: "start",
    prefer: false,
    signature: walk.signature,
    commandId: "depart",
  });
  await traffic();
  const dates = { sessionToken: dm, filter: "travel" };
  await app.call("dates.list", { ...dates, sessionToken }, false, 403);
  const ids = new Set(),
    pages = [];
  let after,
    maxBytes = 0;
  do {
    const t = performance.now();
    const page = await app.call("dates.list", { ...dates, after });
    pages.push(performance.now() - t);
    maxBytes = Math.max(maxBytes, Buffer.byteLength(JSON.stringify(page)));
    assert(page.items.length <= 12);
    for (const item of page.items) {
      assert(!ids.has(item.key));
      ids.add(item.key);
    }
    const last = page.items.at(-1);
    after = page.more ? { key: last.key, at: last.at } : undefined;
  } while (after);
  assert.equal(ids.size, trips);
  console.log("Upcoming journeys", {
    count: ids.size,
    pages: pages.length,
    maxBytes,
    medianMs: percentile(pages, 0.5),
    p95Ms: percentile(pages, 0.95),
  });
  const { arrival_ms: arrival, anchor_ms: start } = await db
    .prepare("SELECT * FROM geo_walks WHERE character_id='player-character'")
    .first();
  const noHit = (sides) => sides;
  const idle = async () => {
    let sql;
    const traced = {
      prepare(query) {
        if (query.includes("geo_walks")) sql = query;
        return db.prepare(query);
      },
    };
    assert.equal(await advance(traced, start - 1, noHit), 0);
    const stats = await db
      .prepare(sql)
      .bind(start - 1)
      .all();
    const plan = await db
      .prepare("EXPLAIN QUERY PLAN " + sql)
      .bind(start - 1)
      .all();
    console.log(
      "Idle travel poll",
      stats.meta.rows_read,
      "rows read",
      plan.results.map((row) => row.detail),
    );
    assert(stats.meta.rows_read < 20, "Travel poll scanned journey history");
    for (const index of ["geo_walk_due", "travel_watch_due"])
      assert(
        plan.results.some((row) => row.detail.includes(index)),
        index,
      );
  };
  await idle();
  const times = [],
    due = arrival + 180 * 86400000;
  // Lose every commit on one full page. Reopening with a healthy binding
  // must let later trips finish first, then retry the failed page exactly once.
  const interrupted = {
    prepare: (q) => db.prepare(q),
    batch: async () => {
      throw Error("Simulated outage");
    },
  };
  const failed = await advance(interrupted, due, noHit);
  assert(failed > 0);
  assert.equal(await count("notice_events WHERE topic='travel.arrived'"), 0);
  assert.equal(await count("geo_walk_nights"), 0);
  const oldest = await db
    .prepare("SELECT min(character_id) id FROM geo_walks WHERE state='walking'")
    .first("id");
  await app.restart();
  db = app.db;
  const startRun = performance.now();
  let remaining = trips;
  while (remaining) {
    const t = performance.now();
    assert.equal(await advance(db, due, noHit), 0);
    times.push(performance.now() - t);
    const pending = await count("geo_walks WHERE state='walking'");
    assert(pending < remaining, "Backlog did not drain");
    if (times.length === 1) {
      assert.equal(trips - pending, failed);
      assert.equal(
        await db
          .prepare(
            "SELECT state FROM geo_walks WHERE character_id=? ORDER BY departure DESC LIMIT 1",
          )
          .bind(oldest)
          .first("state"),
        "walking",
      );
    }
    remaining = pending;
  }
  console.log("Catch-up", {
    passes: times.length,
    ms: Math.round(performance.now() - startRun),
    p95Ms: percentile(times, 0.95),
  });
  assert(times.length <= 24, "Recovery took too many scheduler passes");
  await idle();
  assert.equal(await advance(db, due, noHit), 0);
  assert.equal(
    await count(
      "geo_movements WHERE operation='arrive' AND saved_ms=" + arrival,
    ),
    trips,
  );
  assert.equal(
    await count("notice_events WHERE topic='travel.arrived'"),
    trips,
  );
  assert.equal(await count("travel_watch WHERE next_ms IS NOT NULL"), 0);
  assert.equal(await count("geo_travel_reservations"), 0);
  assert.equal((await app.call("dates.list", dates)).items.length, 0);
  console.log(
    "PASS travel scale, tied dates, catch-up after 180 days and one notice per PC",
  );
} finally {
  await app.close();
}
