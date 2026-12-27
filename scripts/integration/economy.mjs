// Run against the disposable D1 binding only. No persistent dev saves or external notifications.
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";

const app = await campaign();
try {
  const pc = "player-character";
  const sql = (statement, ...values) =>
    app.db.prepare(statement).bind(...values);
  const managed = (id, code, name) => [
    sql(
      "INSERT OR IGNORE INTO geo_local_maps(hex_id) VALUES(?)",
      "damocles/" + code,
    ),
    sql(
      "INSERT INTO territories(id,character_id,active,data) VALUES(?,?,1,json_object('characterId',?,'name',?,'hexNumber',?)) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
      id,
      pc,
      pc,
      name,
      code,
    ),
    sql("INSERT INTO geo_territories VALUES(?,?)", id, "damocles/" + code),
  ];
  const dm = async () => ({ sessionToken: await app.login("dm") });
  const overview = (token, params = {}) =>
    app.call("world.economy", { ...token, ...params });
  const reports = async () =>
    (
      await sql(`SELECT n.territory_id,n.revision,m.body,m.id,t.subject FROM notice_events n
    JOIN mail_messages m ON m.id=n.message_id JOIN mail_threads t ON t.id=m.thread_id
    WHERE n.topic='holding.month' ORDER BY n.id`).all()
    ).results;
  // Two active holdings with two months due, plus a holding waiting for setup.
  const now = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/New_York",
  }).format(new Date());
  const [year, month, date] = now.split("-").map(Number);
  const last =
    date === new Date(Date.UTC(year, month, 0)).getUTCDate()
      ? month
      : month - 1;
  const from = new Date(Date.UTC(year, last - 2, 0)).toISOString().slice(0, 7);
  const start = Date.UTC(year, last - 2, 1) / 86400000;
  await app.db.batch([
    sql("UPDATE characters SET active=0 WHERE id<>?", pc),
    ...managed("territory", "M5", "Willow Keep"),
    ...managed("second", "M6", "Alder Hall"),
    ...managed("setup", "S13", "Southgate"),
    sql(`INSERT INTO account_events
      SELECT a.id,coalesce(b.revision,0),'test-funds',NULL,c.player_id,'test-funds','test-funds','2026-01-01',
      '{"transactions":[{"label":"Test funds","kind":"income","coins":{"pp":0,"gp":400,"sp":0,"cp":0}}]}'
      FROM finance_accounts a JOIN territories t ON t.id=a.entity_id JOIN characters c ON c.id=t.character_id
      LEFT JOIN account_totals b ON b.account_id=a.id WHERE a.kind='territory' AND t.id='territory' AND a.slot='primary'`),
    sql(
      "INSERT INTO geo_land_settings(character_id,force_id,actor_id,data) VALUES(?,?,'player',?)",
      pc,
      JSON.stringify(["upkeep", "territory", "damocles/M5"]),
      JSON.stringify({
        expenses: [
          {
            id: "oil",
            label: "Lamp oil",
            since: start,
            frequency: "monthly",
            cp: 500,
          },
        ],
      }),
    ),
    sql(
      "INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)",
      "jobs.population." + pc,
      from,
    ),
  ]);
  for (const [id, hex, amount] of [
    ["territory", "damocles/M5", 0],
    ["second", "damocles/M6", 9000],
  ]) {
    const value = {
      residents: 40,
      opening: 40,
      opened: from + "-01",
      source: "Legacy",
      taxable: 20,
      ratio: [20, 40],
      changes: [],
      accepted: JSON.stringify(Array(8).fill(null)),
      remainder: 0,
      confirmedBy: pc,
    };
    const count = {
      day: start,
      residents: 40,
      amount,
      food: 0,
      harvest: start + 365,
    };
    await app.db.batch([
      sql(
        "INSERT INTO geo_census_log(territory_id,hex_id,character_id,previous,through_month,recorded_at,state,changes) VALUES(?,?,?,0,?,?,?,'[]')",
        id,
        hex,
        pc,
        from,
        from + "-01",
        JSON.stringify({ rate: 0, cells: { 4.4: value } }),
      ),
      sql(
        "INSERT INTO settings(key,value) VALUES(?,?)",
        "jobs.household." + JSON.stringify([pc, id, hex]),
        JSON.stringify({
          day: start,
          active: true,
          owner: count,
          dm: count,
          accounts: { start: year * 12 + last - 2 },
        }),
      ),
    ]);
  }
  const token = await dm();
  const pending = await overview(token);
  assert.equal(pending.held, 1);
  assert.equal(pending.issues, 2);
  assert.deepEqual(await reports(), []);
  await app.tick();
  const closed = await overview(token);
  const mail = await reports();
  assert.equal(mail.length, 4, JSON.stringify(closed));
  assert.equal(
    new Set(mail.map((m) => m.territory_id + "/" + m.revision)).size,
    4,
  );
  assert.equal(closed.rows[0].territoryId, "territory");
  assert.equal(closed.rows[0].residents, 33);
  assert.equal(closed.rows[0].treasuryCp, 79000);
  assert.equal(closed.issues, 1);
  assert(mail.every((m) => m.body.includes("class and level did not qualify")));
  assert.match(
    mail.find((m) => m.territory_id === "territory").body,
    /left because of hunger/,
  );
  const snapshot = async () => ({
    account: (
      await sql(
        `SELECT a.entity_id,b.pp,b.gp,b.sp,b.cp,b.revision FROM account_totals b JOIN finance_accounts a ON b.account_id=a.id WHERE a.kind='territory' ORDER BY a.entity_id`,
      ).all()
    ).results,
    mail: await reports(),
  });
  const saved = await snapshot();
  await app.checkRestore(3, {
    reopen: true,
    outbox: await sql("SELECT count(*) n FROM notification_outbox").first("n"),
  });
  await app.tick();
  const restored = await dm();
  assert.deepEqual(await overview(restored), closed);
  assert.deepEqual(await snapshot(), saved);
  console.log(
    "PASS two active holdings, held setup, four delivered closes, restored balances and replay",
  );
  if (process.argv.includes("--screens")) {
    await checkWorld(
      app,
      "player",
      async (ui) => {
        await ui.resize(390);
        await ui.click(".inbox-trigger");
        await ui.find(".mail-row", "Monthly report · Willow Keep");
        assert.equal(
          await ui.evaluate(
            () =>
              [...document.querySelectorAll(".mail-row")].filter((e) =>
                e.textContent.includes("Monthly report"),
              ).length,
          ),
          4,
        );
        await ui.click(".mail-row", "Monthly report · Willow Keep");
        await ui.find(".mail-body", "left because of hunger");
        assert(
          await ui.evaluate(() =>
            [...document.querySelectorAll(".mail-reader,.mail-body")].every(
              (e) => e.scrollWidth <= e.clientWidth + 1,
            ),
          ),
        );
        await ui.capture("inbox", ".mail-dialog");
      },
      "economy",
    );
    await checkWorld(
      app,
      "dm",
      async (ui) => {
        await ui.nav("Administration");
        await ui.click(".dm-tools .dm-funds button", "Financial oversight");
        await ui.click(".dm-tools .dm-funds button", "Holding accounts");
        await ui.find(".economy-row", "Willow Keep");
        await ui.capture("overview", ".economy-view");
        await ui.resize(390);
        await ui.capture("phone", ".economy-view");
        await ui.click(".economy-filters button", "Needs attention");
        await ui.find(".economy-view", "1 holding ·");
        await ui.click(".economy-row", "Willow Keep");
        await ui.click(
          ".record-section > summary",
          "Rent, stores and accounts",
        );
        await ui.click(".register-close summary", "Monthly report");
        await ui.find(".register-close", "left because of hunger");
        await ui.capture("report", ".register-close");
      },
      "economy",
    );
  }
  const more = await sql(
    "SELECT code FROM geo_hexes WHERE region_id='damocles' AND code NOT IN ('I2','M4','M5','M6','S13') ORDER BY code LIMIT 57",
  ).all();
  assert.equal(more.results.length, 57);
  for (const { code } of more.results)
    await app.db.batch(managed("sample-" + code, code, "Estate " + code));
  const pages = [];
  for (let page = 0; page < 3; page++) {
    const begin = performance.now();
    const data = await overview(restored, { page });
    const elapsed = performance.now() - begin,
      bytes = Buffer.byteLength(JSON.stringify(data));
    assert.equal(data.rows.length, 20);
    assert.equal(data.total, 60);
    assert.equal(data.page, page);
    assert(bytes < 16384);
    pages.push(...data.rows);
    console.log(
      "PASS page",
      page + 1,
      "of 3,",
      bytes,
      "bytes,",
      Math.round(elapsed),
      "ms",
    );
  }
  assert.equal(new Set(pages.map((r) => r.territoryId)).size, 60);
  assert.equal(pages[0].territoryId, "territory");
  assert.deepEqual(await reports(), mail);
} finally {
  await app.close();
}
