import assert from "node:assert/strict";
import { catalogById, catalogGear } from "../../shared/gear.ts";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";
import { prepareTrip, travelWorker } from "./travel-fixture.mjs";

const app = await campaign();
const day = 86400000;
try {
  const { dm, query, sessionToken, characterId } = await prepareTrip(app);
  // Match the worker's pacing fixture. Feed the traveller for the entire
  // simulated delay without changing speed or introducing a rest lock.
  const inventory = () => app.call("gear.read", { sessionToken, characterId });
  const food = { ...catalogGear(catalogById.get("e138"), 20), weight: 0 };
  await app.call("gear.change", {
    sessionToken,
    characterId,
    expectedRevision: (await inventory()).revision,
    commandId: "provisions",
    change: { kind: "add", item: food },
  });
  const second = await app.login("player");
  assert.notEqual(second, sessionToken);
  const advance = await travelWorker();
  const call = app.call;
  const trip = { ...query, via: ["N5"], wait: ["N5"] };
  const { fastest } = await call("world.route", trip);
  const start = {
    ...trip,
    signature: fastest.signature,
    operation: "start",
    prefer: false,
  };
  const devices = [sessionToken, second].map((token, i) => ({
    ...start,
    sessionToken: token,
    commandId: "device-" + i,
  }));
  const replies = await Promise.all(
    devices.map((command) => call("world.walk", command, false, [200, 409])),
  );
  assert.equal(replies.filter((r) => r.ok).length, 1);
  const winner = devices[replies.findIndex((r) => r.ok)];
  const list = () => call("dates.list", { sessionToken: dm, filter: "travel" });
  const { items } = await list();
  assert.equal(items.length, 1);
  const [stop] = items;
  assert.equal(stop.trip.waiting, true);
  const inspect = (token) =>
    call("world.location", { sessionToken: token, characterId });
  await call(
    "world.location",
    { sessionToken: await app.login("other"), characterId },
    false,
    403,
  );
  // Delay the stop well past both per-run accounting limits. This is a test
  // clock on a disposable binding, never a change to the machine clock.
  const arrival = stop.at + 130 * day;
  const request = {
    characterId,
    arrival,
    crew: stop.trip.crew,
    sessionToken: dm,
  };
  const preview = await call("dates.travel.preview", request);
  const edit = {
    ...request,
    signature: preview.signature,
    commandId: "extend",
  };
  await call("dates.travel", edit, false);
  await call(
    "world.walk",
    {
      sessionToken: second,
      characterId,
      operation: "pause",
      expectedVersion: 2,
      revision: stop.trip.crew[0].revision,
      commandId: "old-pause",
    },
    false,
    409,
  );
  await app.restart();
  // Simulate lost acknowledgements. Both commands must replay from a new
  // session, despite the DM edit changing the walk's revision.
  await call("world.walk", {
    ...winner,
    sessionToken: await app.login("player"),
  });
  await call("dates.travel", { ...edit, sessionToken: await app.login("dm") });
  for (const token of [sessionToken, second]) {
    const current = await inspect(token);
    assert.equal(current.walk.arrival, arrival);
    assert.equal(current.current, null);
    assert.equal(current.destination.hexId, "damocles/N5");
  }
  await checkWorld(app, "player", async (ui) => {
    await ui.find(".walk-progress", "End journey");
    await ui.find(".walk-progress .trip-fact", "Arrival");
    await ui.absent(".local-art,.where-pin");
    await ui.resize(320);
  });
  const rows = async (table) =>
    (await app.db.prepare("SELECT * FROM " + table).all()).results;
  const nights = () => rows("geo_walk_nights ORDER BY night_ms");
  const totals = () => rows("account_totals ORDER BY account_id");
  const balances = await totals();
  const late = arrival + 60 * day;
  const tick = () => advance(app.db, late, (sides) => sides);
  assert.equal(await tick(), 0);
  const earned = await nights();
  assert(earned.length > 0 && earned.length < 90);
  assert.equal((await rows("geo_walks"))[0].state, "walking");
  assert.equal((await rows("geo_travel_edits")).length, 1);
  assert.equal((await rows("geo_movements")).length, 2);
  await app.checkRestore(3, { outbox: 0, reopen: true });
  assert.deepEqual(await nights(), earned);
  await app.restart();
  // Charged overnights are now posted in batches of twelve. A racing
  // job may report a retry while the winner still has overdue nights.
  const results = await Promise.all([tick(), tick()]);
  assert(
    results.includes(0) && results.every((count) => count === 0 || count === 1),
  );
  assert((await nights()).length > earned.length);
  for (
    let i = 0;
    i < 16 && (await rows("geo_walks"))[0].state === "walking";
    i++
  ) {
    assert.equal(await tick(), 0);
  }
  assert.equal((await rows("geo_walks"))[0].state, "arrived");
  const ledger = await nights();
  assert.deepEqual(ledger.slice(0, earned.length), earned);
  assert(ledger.length >= 130);
  const after = await app.call("gear.read", {
    sessionToken: await app.login("player"),
    characterId,
  });
  assert.equal(
    after.items.find((row) => row.catalogId === "e138").quantity,
    food.quantity - ledger.length,
  );
  assert.equal(new Set(ledger.map((n) => n.night_ms)).size, ledger.length);
  await app.restart();
  assert.equal(await tick(), 0);
  assert.deepEqual(await nights(), ledger);
  assert.deepEqual(await totals(), balances);
  assert.equal((await rows("geo_travel_reservations")).length, 0);
  const arrivals = await rows("geo_movements WHERE operation='arrive'");
  assert.equal(arrivals.length, 1);
  assert.equal(arrivals[0].saved_ms, arrival);
  assert.equal(
    (await rows("notice_events WHERE topic='travel.arrived'")).length,
    1,
  );
  const saved = await inspect(await app.login("player"));
  assert.equal(saved.current.hexId, "damocles/N5");
  assert.equal(saved.walk.remaining.target.hexId, "damocles/G4");
  assert.equal(saved.walk.nights, ledger.length);
  assert.equal(saved.walk.lodging.length, 30);
  await checkWorld(app, "player", async (ui) => {
    await ui.find(".where-current", "Stonebridge");
    await ui.find(".walk-progress button", "Continue route");
    await ui.resize(1366);
  });
  console.log(
    "PASS 09.16 two device sessions, duplicate departure and edit retries, cleared browser, competing jobs, partial restore and one stop after",
    ledger.length,
    "nights",
  );
} finally {
  await app.close();
}
