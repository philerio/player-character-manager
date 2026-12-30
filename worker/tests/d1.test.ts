import { advanceBedrest, restDay } from "../bedrest";
import { forcedRestHours, recovery } from "../../shared/hospitality";
import {
  actionHeader,
  apiVersion,
  isApiAction,
  operations,
  versionHeader,
} from "../../shared/apiContracts";
import {
  recurringOccurrenceDate,
  deductCostPreservingCoins,
  type CoinBalances,
} from "../../shared/coins";
import { campaignDay } from "../../shared/worldClock";
import { catalogById, catalogGear } from "../../shared/gear";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { localKey } from "../../shared/geography";
import { regionHexes, savedHexes } from "../../src/app/worldAtlas";
import { checkMail } from "./mailChecks";
import { checkPresence } from "./presenceChecks";
import { checkKnowledge } from "./knowledgeChecks";
import { checkMailApi, couriersArrive } from "./mailApiChecks";
import { checkBotSync } from "./botSyncChecks";
import { checkBotLookups } from "./botLookupChecks";
import { openBotMirror } from "./botMirror";
import { prepareBotWakeup, requireGrant } from "../botConnection";
import {
  readFileSync,
  readdirSync,
  mkdtempSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
// @ts-expect-error Node CLI backup tools are JavaScript modules.
import { verifyBackup } from "../../scripts/d1-backup.mjs";
// @ts-expect-error SQLite export helper for disposable fixtures.
import { dump } from "../../scripts/d1-test-export.mjs";
import worker, { type Env } from "../index";
import { migratedGameActions } from "../game";
import { runScheduled as tick } from "../scheduled";
import { releaseDueEvents } from "../eventSchedules";
import { mediaActions } from "../media";
import { adminActions } from "../admin";
import { documentActions } from "../documents";
import { validateResponse } from "../../src/app/validation";
import { settleEnterprises, closedMonth } from "../business";
import type { Row } from "../ruleContext";
import { validateRuling } from "../../src/app/rulingValidation";
import { validateDates } from "../../src/app/dateValidation";
import { validateChronicle } from "../../src/app/chronicleValidation";
import { validateDraftResponse } from "../../src/app/draftValidation";
// @ts-expect-error The importer is a Node CLI module.
import { convertWorkbook } from "../../scripts/import-workbook.mjs";
// @ts-expect-error Synthetic fixture shared with the CLI seed.
import { fixtureSheets } from "../../scripts/d1-fixture.mjs";
let sqlite: DatabaseSync, env: Env;
let queryCount = 0;
const paperScores = {
  strength: 18,
  intelligence: 14,
  wisdom: 12,
  dexterity: 16,
  constitution: 15,
  charisma: 11,
};
let afterJournalRead: (() => Promise<void>) | undefined;
let beforeAccessConfirmation: (() => void) | undefined;
/** Runs Worker SQL against SQLite, including transactions and real constraints. */
function statement(sql: string, args: any[] = []): any {
  return {
    bind: (...values: any[]) => statement(sql, values),
    first: async () => {
      queryCount++;
      if (
        beforeAccessConfirmation &&
        sql.startsWith("SELECT 1 FROM players p JOIN sessions s")
      ) {
        const change = beforeAccessConfirmation;
        beforeAccessConfirmation = undefined;
        change();
      }
      const row = sqlite.prepare(sql).get(...args) ?? null;
      if (
        afterJournalRead &&
        sql.startsWith("SELECT data, updated_at FROM records")
      ) {
        const hook = afterJournalRead;
        afterJournalRead = undefined;
        await hook();
      }
      return row;
    },
    all: async () => {
      queryCount++;
      return { results: sqlite.prepare(sql).all(...args) };
    },
    run: async () => {
      queryCount++;
      // D1 batches include rows returned by a guarded INSERT/UPDATE/DELETE.
      if (/\bRETURNING\b|^\s*SELECT\b/i.test(sql)) {
        const results = sqlite.prepare(sql).all(...args);
        return { success: true, results, meta: { changes: results.length } };
      }
      const result = sqlite.prepare(sql).run(...args);
      return { success: true, meta: { changes: Number(result.changes) } };
    },
  };
}
function testDatabase(through?: string) {
  const database = new DatabaseSync(":memory:");
  for (const file of readdirSync("worker/migrations")
    .filter((file) => file.endsWith(".sql") && (!through || file <= through))
    .sort())
    database.exec(readFileSync(`worker/migrations/${file}`, "utf8"));
  const result = convertWorkbook(fixtureSheets());
  expect(result.errors).toEqual([]);
  database.exec(result.sql);
  return database;
}
beforeEach(() => {
  afterJournalRead = undefined;
  beforeAccessConfirmation = undefined;
  queryCount = 0;
  sqlite = testDatabase();
  env = {
    CAMPAIGN_BOT_DM_ID: "dm",
    DB: {
      prepare: statement,
      batch: async (statements: any[]) => {
        sqlite.exec("BEGIN");
        try {
          const result = [];
          for (const item of statements) result.push(await item.run());
          sqlite.exec("COMMIT");
          return result;
        } catch (error) {
          sqlite.exec("ROLLBACK");
          throw error;
        }
      },
    } as unknown as D1Database,
    ALLOWED_ORIGINS: "http://localhost:5173",
  };
});
afterEach(() => {
  sqlite.close();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
async function call(
  action: string,
  input: Record<string, unknown> = {},
  read = false,
) {
  const url = new URL("http://localhost:8787/");
  const body = {
    action,
    ...(migratedGameActions.has(action) || mediaActions.has(action)
      ? { commandId: crypto.randomUUID() }
      : {}),
    ...input,
  };
  const headers: Record<string, string> = {};
  if (read)
    for (const [key, value] of Object.entries(body)) {
      if (key === "sessionToken") {
        if (value !== undefined && value !== "")
          headers.Authorization = "Bearer " + String(value);
      } else url.searchParams.set(key, String(value));
    }
  const request = new Request(url, {
    method: read ? "GET" : "POST",
    headers,
    ...(read ? {} : { body: JSON.stringify(body) }),
  });
  const response = await worker.fetch(request as any, env);
  const data: any = await response.json();
  if (response.ok)
    validateResponse(
      action,
      data,
      input.characterId as string | undefined,
      body,
    );
  return { status: response.status, data };
}
async function signin(id = "player") {
  const result = await call("auth.login", {
    email: `${id}@example.test`,
    password: "local-test-password",
  });
  expect(result.status).toBe(200);
  expect(JSON.stringify(result.data)).not.toMatch(
    /passwordSalt|passwordHash|recoveryAnswer/,
  );
  return result.data.sessionToken as string;
}
checkMail(() => ({ db: env.DB, sqlite }), signin);
it("08.9 indexes each reciprocal segment once on a full older map without inferring crossings", async () => {
  const sessionToken = await signin("dm"),
    hexId = "damocles/F5";
  const grid = sqlite.prepare("SELECT cell_key FROM geo_grid").all();
  const cells = Object.fromEntries(
    grid.map(({ cell_key }) => [String(cell_key), { drawing: 4095 }]),
  );
  const save = { sessionToken, hexId, base: 0 };
  expect(
    (
      await call("world.editor.change", {
        ...save,
        operation: "save",
        expectedVersion: 0,
        draft: { cells },
      })
    ).status,
  ).toBe(200);
  expect(sqlite.prepare("SELECT * FROM geo_route_segments").all()).toHaveLength(
    0,
  );
  expect(
    (
      await call("world.editor.change", {
        ...save,
        operation: "publish",
        expectedVersion: 1,
      })
    ).status,
  ).toBe(200);
  expect(
    sqlite
      .prepare(
        "SELECT kind,count(*) n FROM geo_route_segments GROUP BY kind ORDER BY kind",
      )
      .all(),
  ).toEqual([
    { kind: "River", n: 156 },
    { kind: "Road", n: 156 },
  ]);
  expect(
    sqlite.prepare("SELECT * FROM geo_route_crossings").all(),
  ).toHaveLength(0);
  expect(sqlite.prepare("SELECT * FROM geo_route_exits").all()).toHaveLength(0);
});
it("08.9 only pairs facing exits after both maps publish and removes stale connections", async () => {
  const sessionToken = await signin("dm"),
    hexId = "damocles/F5",
    other = "damocles/F4";
  const editor = async (id: string) =>
    (await call("world.editor", { sessionToken, hexId: id })).data;
  const change = async (id: string, draft?: unknown) => {
    const w = await editor(id);
    return call("world.editor.change", {
      sessionToken,
      hexId: id,
      base: w.base,
      expectedVersion: w.version,
      operation: draft ? "save" : "publish",
      draft,
    });
  };
  const exit = {
    at: "4.0",
    direction: "N",
    toHexId: other,
    toKey: "4.8",
    kind: "Road",
  };
  const map = (x: unknown) => ({
    cells: {},
    network: { routes: [], crossings: [], exits: x ? [x] : [] },
  });
  const connections = () =>
    sqlite.prepare("SELECT * FROM geo_route_connections").all();
  for (const bad of [
    { at: "4.4" },
    { direction: "S" },
    { toKey: "4.0" },
    { toHexId: "damocles/M4" },
    { toHexId: hexId },
    { toHexId: undefined },
  ]) {
    expect((await change(hexId, map({ ...exit, ...bad }))).status).toBe(400);
  }
  expect((await change(hexId, map(exit))).status).toBe(200);
  expect((await editor(other)).incoming).toBeUndefined();
  expect((await change(hexId)).status).toBe(200);
  expect((await editor(other)).incoming[0]).toMatchObject({
    hexId,
    code: "F5",
    connected: false,
  });
  const back = {
    at: "4.8",
    direction: "S",
    kind: "Road",
    toHexId: hexId,
    toKey: "4.0",
  };
  expect((await change(other, map({ ...back, toKey: "3.0" }))).status).toBe(
    200,
  );
  expect((await change(other)).status).toBe(200);
  expect(connections()).toHaveLength(0);
  expect((await change(other, map(back))).status).toBe(200);
  expect(connections()).toHaveLength(0);
  expect((await change(other)).status).toBe(200);
  expect(connections()).toHaveLength(2);
  expect((await editor(other)).incoming[0].connected).toBe(true);
  expect((await change(hexId, map(null))).status).toBe(200);
  expect((await change(hexId)).status).toBe(200);
  expect(connections()).toHaveLength(0);
});
it("08.9 separates drawings, crossings, secret routes, historical scouting and exit knowledge", async () => {
  const sessionToken = await signin("dm"),
    player = await signin(),
    hexId = "damocles/F5",
    characterId = "player-character",
    cellKey = "4.0";
  const local = async () =>
    (
      await call("world.local", {
        sessionToken: player,
        characterId,
        visit: 1,
        hexId,
      })
    ).data;
  const draft = {
    cells: {
      "4.0": { terrain: "Plain", drawing: 65, observable: true },
      "5.0": { drawing: 520 },
    },
    network: {
      routes: [
        {
          id: "hidden",
          name: "Hidden Track",
          kind: "Road",
          secret: true,
          links: ["4.0/5.0"],
        },
        {
          id: "water",
          name: "Blue Run",
          kind: "River",
          navigable: true,
          links: ["4.0/5.0"],
        },
      ],
      crossings: [] as any[],
      exits: [
        {
          at: cellKey,
          kind: "Road",
          direction: "N",
          toHexId: "damocles/F4",
          toKey: "4.8",
        },
      ],
    },
  };
  const publish = async () => {
    const w = (await call("world.editor", { hexId, sessionToken })).data;
    const change = { hexId, sessionToken, base: w.base };
    expect(
      (
        await call("world.editor.change", {
          ...change,
          operation: "save",
          draft,
          expectedVersion: w.version,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call("world.editor.change", {
          ...change,
          operation: "publish",
          expectedVersion: w.version + 1,
        })
      ).status,
    ).toBe(200);
  };
  await publish();
  expect(
    sqlite
      .prepare("SELECT route_id FROM geo_route_segments ORDER BY route_id")
      .all(),
  ).toEqual([{ route_id: "hidden" }, { route_id: "water" }]);
  expect(
    sqlite.prepare("SELECT * FROM geo_route_crossings").all(),
  ).toHaveLength(0);
  draft.network.crossings.push({ at: cellKey, kind: "Ferry" });
  await publish();
  expect(
    sqlite.prepare("SELECT kind FROM geo_route_crossings").get()?.kind,
  ).toBe("Ferry");
  expect(
    (
      await call("world.move", {
        characterId,
        sessionToken,
        operation: "place",
        expectedVersion: 0,
        commandId: crypto.randomUUID(),
        target: { hexId, cellKey },
      })
    ).status,
  ).toBe(200);
  expect((await local()).observed[0]).toMatchObject({
    drawing: 64,
    description: "Plain · River",
  });
  expect(JSON.stringify(await local())).not.toMatch(
    /Hidden Track|Road|Ferry|Blue Run|F4/,
  );
  const snapshot = sqlite
    .prepare("SELECT id FROM geo_sight_latest WHERE hex_id=? AND cell_key=?")
    .get(hexId, cellKey)!.id;
  sqlite
    .prepare(
      "INSERT INTO records(kind,id,character_id,updated_at,data) VALUES('scouting','r1',?,'old',?)",
    )
    .run(
      characterId,
      JSON.stringify({ status: "completed", resultsViewedAt: "today" }),
    );
  sqlite
    .prepare(
      "INSERT INTO geo_discovery_scouts(mission,character_id,fact_id,zone) VALUES('r1',?,?,'UTC')",
    )
    .run(characterId, snapshot);
  draft.network.crossings = [{ at: cellKey, kind: "Bridge", secret: true }];
  draft.network.routes[1].name = "New name";
  await publish();
  const remembered = (await local()).remembered.find(
    (m: any) => m.kind === "scouting",
  );
  expect(remembered).toMatchObject({
    drawing: 64,
    crossing: "Ferry",
    arrows: [{ direction: "N", kind: "Road" }],
  });
  expect(remembered.description).toContain("Blue Run · navigable");
  expect(JSON.stringify(await local())).not.toMatch(
    /Hidden Track|Bridge|New name|F4|4\.8/,
  );
  expect(
    (await call("world.editor", { sessionToken: player, hexId })).status,
  ).toBe(403);
});
it("08.8 keeps place revisions, private coordinates and printed captions separate", async () => {
  const sessionToken = await signin("dm"),
    player = await signin(),
    hexId = "damocles/M4";
  const details = {
    hexId,
    name: "Silver Fir",
    kind: "Village",
    origin: "existing",
    effectiveDate: "Autumn 576",
    notes: "private archive",
  };
  const create = {
    sessionToken,
    commandId: crypto.randomUUID(),
    expectedVersion: 0,
    details,
  };
  const save = (input: Record<string, unknown>) =>
    call("world.site.save", { ...create, ...input });
  expect((await call("world.sites", { sessionToken: player })).status).toBe(
    403,
  );
  expect((await save({ sessionToken: player })).status).toBe(403);
  for (const bad of [
    { cellKey: "0.0" },
    { hexId: "unknown" },
    { kind: "Spam" },
    { notes: 42 },
    { name: " " },
    { visible: true },
  ]) {
    expect((await save({ details: { ...details, ...bad } })).status).toBe(400);
  }
  const made = await save({});
  expect(made.status).toBe(200);
  const site = made.data.site;
  expect(site).toMatchObject({ ...details, version: 1 });
  expect((await save({})).data.site).toEqual(site);
  expect((await save({ details: { ...details, name: "X" } })).status).toBe(409);
  const search = (input: Record<string, unknown>) =>
    call("world.sites", { sessionToken, ...input });
  expect(
    (await search({ query: "FIR", hexId, unplaced: true })).data.sites,
  ).toEqual([site]);
  expect((await search({})).data.more).toBe(true);
  expect((await search({ offset: 25 })).data.sites).toHaveLength(16);
  const edit = {
    siteId: site.id,
    commandId: crypto.randomUUID(),
    expectedVersion: 1,
    details: { ...details, cellKey: "4.4" },
  };
  expect((await save(edit)).data.site).toMatchObject({
    version: 2,
    cellKey: "4.4",
    id: site.id,
  });
  expect((await save({ ...edit, commandId: crypto.randomUUID() })).status).toBe(
    409,
  );
  expect((await search({ query: "M4", unplaced: true })).data.sites).toEqual(
    [],
  );
  expect(() => sqlite.exec("DELETE FROM geo_directory_revisions")).toThrow();
  const printed = (await search({ query: "Winterfell" })).data.sites[0];
  expect(printed.kind).toBe("Settlement");
  expect(
    (
      await save({
        siteId: printed.id,
        commandId: crypto.randomUUID(),
        details: { ...details, hexId: printed.hexId, name: "Hidden port" },
      })
    ).data.site.caption,
  ).toBe("Winterfell");
  expect((await search({ query: "Winterfell" })).data.sites[0].name).toBe(
    "Hidden port",
  );
  const atlas = await call("world.atlas", { sessionToken: player }, true);
  expect(JSON.stringify(atlas.data)).toContain("Winterfell");
  expect(JSON.stringify(atlas.data)).not.toMatch(
    /Hidden port|Silver Fir|private archive/,
  );
  expect(
    sqlite.prepare("SELECT count(*) n FROM geo_sight_facts").get()?.n,
  ).toBe(0);
});
it("08.15 verifies the exact visit, current class and visible entries before releasing a settlement", async () => {
  const dm = await signin("dm"),
    sessionToken = (await walletSession()).base.sessionToken,
    characterId = "player-character",
    hexId = "damocles/F5",
    cellKey = "4.4";
  const details = {
    hexId,
    cellKey,
    name: "Briarford",
    kind: "Town",
    notes: "Hidden chamber",
    panorama: {
      open: true,
      culture: "Lowland",
      entries: [
        { id: "shop", type: "Provisioner" },
        { id: "a", type: "Tavern", name: "Fox", npcId: "private-npc" },
        { id: "b", type: "Tavern", name: "Badger", closed: true },
        {
          id: "c",
          type: "Rumor",
          description: "Missing cargo",
          characters: [],
        },
        { id: "d", type: "Person", name: "Stranger", characters: ["other-pc"] },
        { id: "e", type: "Black market", name: "Lantern cellar" },
        { id: "f", type: "Thieves’ guild", name: "Hand" },
        {
          id: "g",
          type: "Landmark",
          name: "Old gate",
          characters: [characterId],
        },
      ],
    },
  };
  const create = {
    sessionToken: dm,
    details,
    expectedVersion: 0,
    commandId: crypto.randomUUID(),
  };
  const saved = await call("world.site.save", create);
  expect(saved.status).toBe(200);
  const directoryId = saved.data.site.id;
  const at = { sessionToken, characterId, hexId, visit: 1 };
  const local = () => call("world.local", at);
  const place = async (expectedVersion: number, cellKey: string) =>
    call("world.move", {
      sessionToken: dm,
      characterId,
      commandId: crypto.randomUUID(),
      operation: "place",
      expectedVersion,
      target: { hexId, cellKey },
    });
  expect((await place(0, cellKey)).status).toBe(200);
  const publish = async (input: Record<string, unknown>) =>
    call("world.editor.change", {
      sessionToken: dm,
      hexId,
      operation: "save",
      expectedVersion: 0,
      base: 0,
      ...input,
    });
  expect(
    (
      await publish({
        draft: {
          cells: {
            [cellKey]: {
              landmark: "Town",
              siteName: details.name,
              directoryId,
            },
          },
        },
      })
    ).status,
  ).toBe(200);
  expect((await local()).data.settlements).toBeUndefined();
  expect(
    (await publish({ operation: "publish", expectedVersion: 1 })).status,
  ).toBe(200);
  const data = (await local()).data;
  expect(data.settlements).toMatchObject([{ name: "Briarford", cellKey }]);
  expect(JSON.stringify(data)).not.toMatch(
    /Tavern|Lantern|Missing cargo|private-npc/,
  );
  const key = data.settlements[0].key;
  const read = (args = {}) => call("world.settlement", { ...at, key, ...args });
  expect((await read({ key: "unknown" })).status).toBe(403);
  const visitor = await read({ thief: true });
  expect(visitor.status).toBe(200);
  expect(
    visitor.data.settlement.entries.map((e: { id: string }) => e.id),
  ).toEqual(["shop", "a", "b", "g", "@moneychanger", "@docks"]);
  expect(JSON.stringify(visitor.data)).not.toMatch(
    /npcId|Hidden chamber|other-pc|characters|private-npc|Lantern|Thieves|Missing cargo/,
  );
  const rev = Number(
    sqlite
      .prepare(
        "SELECT max(revision) n FROM character_sheets WHERE character_id=?",
      )
      .get(characterId)?.n,
  );
  const hiddenShop = await versioned("world.shop", {
    ...at,
    key,
    serviceId: "f",
  });
  expect(hiddenShop.status, JSON.stringify(hiddenShop.data)).toBe(403);
  sqlite
    .prepare(
      "INSERT INTO character_classes(character_id,revision,slot,label,level,kind) VALUES(?,?,2,'Thief',3,'simultaneous')",
    )
    .run(characterId, rev);
  expect((await read()).status).toBe(403);
  const thiefKey = (await local()).data.settlements[0].key;
  expect(
    (await read({ key: thiefKey })).data.settlement.entries.map(
      (e: { id: string }) => e.id,
    ),
  ).toEqual(["shop", "a", "b", "e", "f", "g", "@moneychanger", "@docks"]);
  const guild = { hexId: at.hexId, visit: 1, key: thiefKey, serviceId: "f" };
  const tools = await versioned("world.shop", { ...at, ...guild });
  expect(tools.data.stock).toMatchObject([{ id: "e129" }]);
  const chat = { characterId, sessionToken: at.sessionToken, at: guild };
  const { thread } = (await versioned("chat.read", chat)).data;
  const order = await versioned("chat.send", {
    ...chat,
    thread,
    kind: "request",
    expectedRevision: 0,
    commandId: "guild-order",
    body: "Custom order\nI need a custom set of tools.",
  });
  expect(order.status, JSON.stringify(order.data)).toBe(200);
  const queue = await versioned("decisions.list", {
    sessionToken: dm,
    filter: "chat",
  });
  expect(queue.data.items).toMatchObject([
    {
      thread,
      characterId,
      title: expect.stringContaining("Custom order · Hand · Briarford"),
    },
  ]);
  expect((await place(1, "4.5")).status).toBe(200);
  expect((await read()).status).toBe(403);
  expect((await read({ visit: 2 })).status).toBe(403);
  expect((await place(2, cellKey)).status).toBe(200);
  expect((await read({ visit: 3 })).status).toBe(403);
  const nextKey = (await call("world.local", { ...at, visit: 3 })).data
    .settlements[0].key;
  expect((await read({ visit: 3, key: nextKey })).status).toBe(200);
  expect(
    (
      await call("world.site.save", {
        ...create,
        commandId: crypto.randomUUID(),
        details: { ...details, panorama: { ...details.panorama, open: false } },
        siteId: directoryId,
        expectedVersion: 1,
      })
    ).status,
  ).toBe(200);
  expect((await read({ visit: 3, key: nextKey })).status).toBe(403);
});
async function provisionerVisit(withBank = false, opening = 10) {
  const player = await walletSession(),
    dm = await signin("dm");
  const hexId = "damocles/I5",
    siteId = "printed/I5",
    characterId = player.base.characterId;
  const details = {
    hexId,
    name: "Damocles",
    kind: "City",
    notes: "Never expose this",
    panorama: {
      open: true,
      culture: "Lowland",
      entries: [
        { id: "stall", type: "Provisioner", name: "The Copper Bell" },
        ...(withBank ? [{ id: "bank", type: "Moneychanger" }] : []),
        { id: "hidden", type: "Provisioner", characters: [] },
        { id: "closed", type: "Provisioner", closed: true },
        {
          id: "tavern",
          type: "Tavern",
          npcId: "shared-voice",
          npcName: "Bram",
          profile: {
            name: "Bram Reed",
            age: "43",
            tendencies: "Protective of strangers",
            description: "Wears a blue apron",
          },
        },
        {
          id: "inn",
          type: "Inn",
          npcId: "shared-voice",
          npcName: "Bram",
          profile: { description: "At the other establishment" },
        },
        { id: "rope", type: "Provisioner", stock: ["e124"] },
        { id: "empty", type: "Provisioner", stock: [] },
        { id: "stable", type: "Stable" },
      ],
    },
  };
  const save = (expectedVersion: number, place: object = details) =>
    call("world.site.save", {
      sessionToken: dm,
      details: place,
      expectedVersion,
      siteId,
      commandId: crypto.randomUUID(),
    });
  expect((await save(0)).status).toBe(200);
  const place = () =>
    call("world.move", {
      sessionToken: dm,
      characterId,
      operation: "place",
      expectedVersion: 0,
      commandId: crypto.randomUUID(),
      target: { hexId, siteId },
    });
  expect((await place()).status).toBe(200);
  const local = { ...player.base, hexId, visit: 1 };
  const key = (await call("world.local", local)).data.settlements[0].key;
  const at = { ...local, key, serviceId: "stall" };
  const funds = (await player.post(0, "income", { amount: opening })).data;
  const select = {
    ...at,
    accountId: funds.accountId,
    itemId: "e124",
    quantity: 1,
  };
  const quote = await versioned("world.quote", select);
  expect(quote.status, JSON.stringify(quote.data)).toBe(200);
  const buy = { ...select, quoteId: quote.data.quoteId, commandId: "buy-rope" };
  return {
    player,
    dm,
    save,
    siteId,
    details,
    at,
    select,
    buy,
    quote: quote.data,
  };
}
async function courierContacts(player: string, dm: string) {
  const characterId = "player-character";
  const api = async (
    action: string,
    sessionToken: string,
    input: Record<string, unknown>,
    expected = 200,
  ) => {
    const { status, data } = await versioned("mail." + action, {
      sessionToken,
      ...input,
    });
    expect(status, action + " " + JSON.stringify(data.error)).toBe(expected);
    return data;
  };
  const { npcId } = await api("npc", dm, {
    commandId: "postal",
    name: "Test postmaster",
    title: "Clerk",
  });
  await api("contact", dm, {
    npcId,
    characterId,
    playerId: "player",
    expectedVersion: 0,
    mode: "contact",
  });
  const out = { from: { voice: "character", characterId }, to: { npcId } };
  const back = {
    from: { voice: "npc", npcId },
    to: { characterId, playerId: "player" },
  };
  const letter = {
    subject: "Road",
    body: "Heading home.",
    commandId: "delivery",
  };
  return { api, npcId, out, back, letter };
}
it("09.10 prices local delivery per letter and spends once from only the writer’s available purse", async () => {
  const { player, dm } = await provisionerVisit();
  const pc = player.base.sessionToken;
  const { api, npcId, out, back, letter } = await courierContacts(pc, dm);
  const address = { npcId, expectedVersion: 0, code: "i5" };
  await api("address", pc, address, 403);
  await api("address", dm, address);
  await api("address", dm, address, 409);
  const { options } = await api("postage", pc, out);
  expect(options).toEqual([
    { method: "foot", price: 1, arrival: null },
    { method: "mounted", price: 5, arrival: null },
  ]);
  const send = { ...out, ...letter, postage: { method: "mounted", price: 5 } };
  await api("send", pc, { ...out, ...letter }, 400);
  await api(
    "send",
    pc,
    { ...send, postage: { method: "magic", price: 0 } },
    409,
  );
  await api(
    "send",
    pc,
    { ...send, postage: { method: "mounted", price: 0 } },
    409,
  );
  const sent = await api("send", pc, send);
  expect(sent.arrival).toBeUndefined();
  expect((await api("inbox", dm, {})).items[0].messageId).toBe(sent.messageId);
  const rates = { expectedVersion: 1, foot: 2, mounted: 300 };
  await api("rates", pc, rates, 403);
  await api("rates", dm, rates);
  await api("rates", dm, rates, 409);
  expect(await api("send", pc, send)).toEqual(sent);
  await api(
    "send",
    pc,
    { ...send, postage: { method: "foot", price: 1 } },
    409,
  );
  await api("send", pc, { ...send, commandId: "stale" }, 409);
  await api(
    "send",
    pc,
    {
      ...send,
      commandId: "too-much",
      postage: { method: "mounted", price: 300 },
    },
    409,
  );
  await api("send", dm, {
    ...letter,
    ...back,
    postage: { method: "mounted", price: 300 },
  });
  expect((await player.read()).data.balance).toEqual({
    pp: 0,
    gp: 9,
    sp: 15,
    cp: 0,
  });
  expect(sqlite.prepare("SELECT count(*) n FROM mail_postage").get()?.n).toBe(
    2,
  );
});
it("09.10 routes both ways, protects the arrival floor, preserves arrival after a move and keeps formal answers instant", async () => {
  const { player, dm } = await provisionerVisit();
  const pc = player.base.sessionToken;
  const { api, npcId, out, back, letter } = await courierContacts(pc, dm);
  await api("address", dm, { npcId, code: "B1", expectedVersion: 0 });
  const { options } = await api("postage", pc, out);
  expect(options[0].fallback).toBeUndefined();
  expect(options[0].arrival).toBeGreaterThan(options[1].arrival);
  expect(JSON.stringify(options)).not.toContain("B1");
  const received = await api("send", dm, {
    ...back,
    ...letter,
    choices: ["Go", "Stay"],
  });
  const control = { messageId: received.messageId, expectedVersion: 1 };
  await api("schedule", dm, { ...control, operation: "now" }, 409);
  await api(
    "schedule",
    dm,
    { ...control, operation: "reschedule", releaseMs: Date.now() + 60000 },
    409,
  );
  await api("thread", pc, { threadId: received.threadId }, 404);
  const send = { ...letter, ...out, postage: { method: "foot", price: 1 } };
  const sent = await api("send", pc, send);
  expect((await api("inbox", dm, { folder: "replies" })).items).toHaveLength(0);
  sqlite.exec(
    "INSERT INTO geo_movements(character_id,version,actor_id,command_id,request_hash,operation,hex_id) VALUES ('player-character',2,'dm','move',hex(zeroblob(32)),'place','damocles/B1')",
  );
  expect(await api("send", pc, send)).toEqual(sent);
  expect(
    (await api("inbox", pc, { folder: "scheduled" })).items[0].schedule.dueMs,
  ).toBe(sent.arrival);
  await couriersArrive(sqlite, env.DB);
  await couriersArrive(sqlite, env.DB);
  expect(
    (await api("inbox", dm, { folder: "replies" })).items.map(
      (r: any) => r.messageId,
    ),
  ).toEqual([sent.messageId]);
  await api("decide", pc, {
    threadId: received.threadId,
    messageId: received.messageId,
    commandId: "choice",
    choice: 1,
  });
  expect(
    (await api("thread", dm, { threadId: received.threadId })).decision.outcome,
  ).toBe(1);
  expect((await player.read()).data.balance.sp).toBe(19);
});
it("09.10 checks magical service at the actual sender for both directions, including replies", async () => {
  const { player, dm, details, save } = await provisionerVisit();
  const pc = player.base.sessionToken;
  const { api, npcId, out, back, letter } = await courierContacts(pc, dm);
  const place = (code: string, expectedVersion: number) =>
    api("address", dm, { npcId, code, expectedVersion });
  const magic = { method: "magic", price: 200 };
  const setMagic = async (version: number, extra: object = {}) => {
    const panorama = {
      ...details.panorama,
      entries: [{ id: "magic", type: "Magical services", ...extra }],
    };
    expect((await save(version, { ...details, panorama })).status).toBe(200);
  };
  await setMagic(1, { closed: true });
  expect((await api("postage", pc, out)).options).toHaveLength(2);
  await setMagic(2);
  expect((await api("postage", pc, out)).options).toContainEqual({
    ...magic,
    arrival: null,
  });
  await api("send", dm, { ...back, ...letter, postage: magic }, 409);
  await api(
    "send",
    pc,
    { ...out, ...letter, postage: { ...magic, price: 0 } },
    409,
  );
  const sent = await api("send", pc, { ...out, ...letter, postage: magic });
  expect(await api("send", pc, { ...out, ...letter, postage: magic })).toEqual(
    sent,
  );
  expect((await player.read()).data.balance.gp).toBe(0);
  await api(
    "send",
    pc,
    { ...out, ...letter, commandId: "broke", postage: magic },
    409,
  );
  const reply = { threadId: sent.threadId, replyTo: sent.messageId };
  await place("I5", 0);
  expect((await api("postage", dm, reply)).options).toContainEqual({
    ...magic,
    arrival: null,
  });
  await setMagic(3, { characters: [] });
  await api(
    "reply",
    dm,
    { ...reply, commandId: "reply", body: "OK", postage: magic },
    409,
  );
  await setMagic(4);
  await api("reply", dm, {
    ...reply,
    commandId: "reply",
    body: "OK",
    postage: magic,
  });
  expect(
    (await api("thread", pc, { threadId: sent.threadId })).messages[0].body,
  ).toBe("OK");
  expect((await player.read()).data.balance.gp).toBe(0);
  const rates = { expectedVersion: 1, foot: 1, mounted: 5, magic: 0 };
  await api("rates", pc, rates, 403);
  await api("rates", dm, { ...rates, magic: -1 }, 400);
  await api("rates", dm, rates);
  await api("rates", dm, { expectedVersion: 2, foot: 3, mounted: 5 });
  expect((await api("postage", pc, out)).options).toContainEqual({
    ...magic,
    price: 0,
    arrival: null,
  });
  await api("send", pc, {
    ...out,
    ...letter,
    commandId: "free",
    postage: { ...magic, price: 0 },
  });
  expect(
    sqlite
      .prepare("SELECT price FROM mail_postage WHERE message_id=?")
      .get(sent.messageId)?.price,
  ).toBe(200);
});
it("08.17 keeps smith inventories separate and verifies the actual trade on checkout", async () => {
  const { at, details, save, select, player } = await provisionerVisit();
  const entries = [
    ...details.panorama.entries,
    { id: "forge", type: "Smithy" },
    { id: "armor", type: "Armorer" },
    { id: "weapons", type: "Weaponsmith" },
    { id: "custom", type: "Smithy", name: "Specialist", stock: ["e007"] },
  ];
  expect(
    (await save(1, { ...details, panorama: { ...details.panorama, entries } }))
      .status,
  ).toBe(200);
  const key = (
    await call("world.local", { ...player.base, hexId: at.hexId, visit: 1 })
  ).data.settlements[0].key;
  const stock = async (serviceId: string) =>
    (await versioned("world.shop", { ...at, key, serviceId })).data.stock.map(
      (r: { id: string }) => r.id,
    );
  const forge = await stock("forge");
  expect(forge).toEqual(
    expect.arrayContaining([
      "e002",
      "e005",
      "e009",
      "e011",
      "e030",
      "e043",
      "e059",
      "e064",
    ]),
  );
  for (const id of ["e001", "e007", "e013", "e063"])
    expect(forge).not.toContain(id);
  expect(await stock("custom")).toEqual(["e007"]);
  expect(await stock("armor")).toContain("e007");
  expect(await stock("armor")).not.toContain("e063");
  expect(await stock("weapons")).toContain("e063");
  expect(await stock("weapons")).not.toContain("e002");
  const pick = { ...select, key, serviceId: "forge", itemId: "e043" };
  expect(
    (await versioned("world.quote", { ...pick, itemId: "e007" })).status,
  ).toBe(400);
  const quote = await versioned("world.quote", pick);
  expect(quote.status).toBe(200);
  expect((await player.read()).data.balance.gp).toBe(10);
  const buy = { ...pick, quoteId: quote.data.quoteId, commandId: "buy-hammer" };
  const first = await versioned("world.purchase", buy);
  expect(first.status).toBe(200);
  expect((await versioned("world.purchase", buy)).data.transactionId).toBe(
    first.data.transactionId,
  );
  const ledger = (await player.read()).data;
  expect(ledger.balance.gp).toBe(9);
  expect(ledger.transactions[0].note).toBe("Blacksmith · Damocles");
  expect((await call("gear.read", player.base)).data.items).toHaveLength(1);
});
async function chatVisit() {
  const { at, dm, player, save, details } = await provisionerVisit();
  const { characterId, sessionToken, ...door } = at;
  const visit = { ...door, serviceId: "tavern" };
  const entry = { characterId, sessionToken, at: visit };
  const read = await versioned("chat.read", entry);
  expect(read.status, JSON.stringify(read.data)).toBe(200);
  const thread = read.data.thread;
  const pc = { characterId, sessionToken, thread },
    referee = { characterId, sessionToken: dm, thread };
  const start = {
    ...entry,
    thread,
    kind: "request",
    expectedRevision: 0,
    body: "Could the innkeeper find a guide?",
    commandId: "ask",
  };
  const reply = {
    ...referee,
    body: "Which road?",
    note: "My private plans",
    kind: "clarify",
    expectedRevision: 1,
    commandId: "reply",
  };
  return { pc, referee, entry, visit, player, start, reply, save, details };
}
async function libraryVisit() {
  const { player, dm, save, at, details } = await provisionerVisit();
  const { characterId, sessionToken } = player.base;
  const prepare = await versioned("sheet.update", {
    ...player.base,
    expectedRevision: 1,
    section: "basics",
    changes: readinessFields,
    commandId: "ready",
  });
  expect(prepare.status).toBe(200);
  const edit = (expectedVersion: number, closed: boolean) =>
    save(expectedVersion, {
      ...details,
      panorama: {
        ...details.panorama,
        entries: [{ id: "library", type: "Library", closed }],
      },
    });
  expect((await edit(1, false)).status).toBe(200);
  const key = (
    await call("world.local", { ...player.base, hexId: at.hexId, visit: 1 })
  ).data.settlements[0].key;
  const door = { key, visit: 1, hexId: at.hexId, serviceId: "library" };
  const { thread } = (
    await versioned("chat.read", { ...player.base, at: door })
  ).data;
  const common = { characterId, thread };
  const start = await versioned("chat.send", {
    ...common,
    sessionToken,
    at: door,
    kind: "request",
    body: "Research\nOld roads",
    expectedRevision: 0,
    commandId: "ask",
  });
  expect(start.status).toBe(200);
  const offer = (expectedRevision: number, gp: number) =>
    versioned("chat.send", {
      ...common,
      sessionToken: dm,
      kind: "reply",
      body: "",
      expectedRevision,
      commandId: crypto.randomUUID(),
      research: { action: "quote", gp, days: 2 },
    });
  expect((await offer(1, 4)).status).toBe(200);
  const accept = {
    ...common,
    sessionToken,
    kind: "say",
    body: "",
    commandId: "accept",
    expectedRevision: 2,
    research: { action: "accept", quote: 2 },
  };
  const read = async () =>
    (await versioned("chat.read", { ...common, sessionToken })).data;
  return { offer, accept, edit, read, dm, player, common };
}

it("10.12h binds research to the current offer, visit and open library", async () => {
  const { offer, accept, edit, read, dm, player } = await libraryVisit();
  expect((await offer(2, 0)).status).toBe(200);
  expect(
    (await versioned("chat.send", { ...accept, expectedRevision: 3 })).status,
  ).toBe(409);
  const current = {
    ...accept,
    expectedRevision: 3,
    research: { action: "accept", quote: 3 },
  };
  expect((await edit(2, true)).status).toBe(200);
  expect((await versioned("chat.send", current)).status).toBe(403);
  expect((await edit(3, false)).status).toBe(200);
  expect(
    (
      await versioned("world.move", {
        ...player.base,
        sessionToken: dm,
        operation: "place",
        expectedVersion: 1,
        commandId: "leave",
        target: { hexId: "damocles/M4" },
      })
    ).status,
  ).toBe(200);
  expect((await versioned("chat.send", current)).status).toBe(403);
  expect((await read()).research).toEqual({ gp: 0, days: 2, quote: 3 });
});

it("10.12h rolls back a failed purse posting, replays once and releases the PC before the DM reports", async () => {
  const { accept, read, dm, player, common } = await libraryVisit();
  sqlite.exec(
    "CREATE TRIGGER stop_research BEFORE INSERT ON account_events WHEN NEW.command_id LIKE 'research:%' BEGIN SELECT raise(ABORT,'constraint'); END;",
  );
  expect((await versioned("chat.send", accept)).status).toBe(409);
  expect(await read()).toMatchObject({ revision: 2, research: { quote: 2 } });
  sqlite.exec("DROP TRIGGER stop_research");
  const payment = await versioned("chat.send", accept);
  expect(payment.status, JSON.stringify(payment.data)).toBe(200);
  expect((await versioned("chat.send", accept)).data).toEqual(payment.data);
  expect(
    sqlite
      .prepare(
        "SELECT count(*) n FROM account_events WHERE command_id LIKE 'research:%'",
      )
      .get()?.n,
  ).toBe(1);
  const { research } = await read();
  expect(research.started).toBe(3);
  const status = async () =>
    (await versioned("world.location", player.base)).data.blockers.join(" ");
  const queue = async () =>
    (await versioned("decisions.list", { sessionToken: dm, filter: "chat" }))
      .data.items;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(research.due - 1);
  expect(await status()).toContain("library");
  expect(await queue()).toEqual([]);
  vi.setSystemTime(research.due);
  expect(await status()).toBe("");
  expect((await queue())[0].title).toContain("Research result due");
  const result = await versioned("chat.send", {
    ...common,
    sessionToken: dm,
    kind: "reply",
    body: "The bridge is north.",
    expectedRevision: 3,
    commandId: "findings",
    research: { action: "result", quote: 2 },
  });
  expect(result.status).toBe(200);
  expect(await queue()).toEqual([]);
  expect((await read()).research).toBeUndefined();
});
it("10.12c buys hand-entered gear by the unit, with a confirmed, replayable purse entry", async () => {
  const { player, dm, at, select } = await provisionerVisit();
  const added = await versioned("gear.change", {
    ...player.base,
    expectedRevision: 0,
    commandId: "loot",
    change: { kind: "add", item: catalogGear(catalogById.get("e016")!, 2) },
  });
  expect(added.status, JSON.stringify(added.data)).toBe(200);
  const itemId = added.data.items[0].id;
  const menu = await versioned("world.resale", at);
  expect(menu.data).toMatchObject({
    percent: 50,
    items: [{ id: itemId, quantity: 24, units: 12 }],
  });
  for (const serviceId of ["empty", "rope"]) {
    expect(
      (await versioned("world.resale", { ...at, serviceId })).data.items,
    ).toEqual([]);
  }
  for (const serviceId of ["hidden", "closed", "tavern"]) {
    expect(
      (await versioned("world.resale", { ...at, serviceId })).status,
    ).toBeGreaterThanOrEqual(400);
  }
  const offer = { ...select, itemId, quantity: 6 };
  const quote = await versioned("world.sellQuote", offer);
  expect(quote.data).toMatchObject({
    proceeds: { gp: 0, sp: 5, cp: 0 },
    after: { gp: 10, sp: 5 },
  });
  expect(
    (await versioned("world.sellQuote", { ...offer, quantity: 25 })).status,
  ).toBe(400);
  const sale = {
    ...offer,
    quoteId: quote.data.quoteId,
    commandId: "sell-arrows",
  };
  expect(
    (await versioned("world.sell", { ...sale, quantity: 12 })).status,
  ).toBe(409);
  expect(
    (await versioned("world.sell", { ...sale, serviceId: "rope" })).status,
  ).toBe(409);
  const rate = { sessionToken: dm, expectedVersion: 0, percent: 75 };
  expect(
    (
      await versioned("world.resaleSave", {
        ...rate,
        sessionToken: at.sessionToken,
      })
    ).status,
  ).toBe(403);
  expect(
    (await versioned("world.resaleSave", { ...rate, percent: 101 })).status,
  ).toBe(400);
  expect((await versioned("world.resaleSave", rate)).data).toMatchObject({
    percent: 75,
    version: 1,
  });
  expect((await versioned("world.resaleSave", rate)).status).toBe(409);
  expect((await versioned("world.sell", sale)).status).toBe(409);
  expect((await player.read()).data.balance.gp).toBe(10);
  const fresh = await versioned("world.sellQuote", offer);
  const confirmed = { ...sale, quoteId: fresh.data.quoteId };
  const receipt = await versioned("world.sell", confirmed);
  expect(receipt.status, JSON.stringify(receipt.data)).toBe(200);
  expect(receipt.data).toMatchObject({
    revision: 2,
    percent: 75,
    quantity: 6,
    proceeds: { sp: 7, cp: 5 },
  });
  expect((await versioned("world.sell", confirmed)).data).toEqual(receipt.data);
  expect(
    (await versioned("world.sell", { ...confirmed, commandId: "sell-again" }))
      .status,
  ).toBe(409);
  expect((await call("gear.read", player.base)).data).toMatchObject({
    revision: receipt.data.revision,
    items: [{ id: itemId, quantity: 18 }],
  });
  const ledger = (await player.read()).data;
  expect(ledger.balance).toMatchObject({ gp: 10, sp: 7, cp: 5 });
  expect(ledger.transactions[0]).toMatchObject({
    transactionId: receipt.data.transactionId,
    trace: { category: "income" },
    note: expect.stringContaining("6 × Arrow"),
  });
  expect(
    (
      await versioned("world.resaleSave", {
        ...rate,
        percent: 0,
        expectedVersion: 1,
      })
    ).status,
  ).toBe(200);
  expect((await versioned("world.sellQuote", offer)).status).toBe(400);
});
it("10.12c protects a purchased item if the visitor leaves before sale commit", async () => {
  const { player, at, buy, select } = await provisionerVisit();
  expect((await versioned("world.purchase", buy)).status).toBe(200);
  const item = (await call("gear.read", player.base)).data.items[0];
  const offer = { ...select, serviceId: "rope", itemId: item.id };
  const quote = await versioned("world.sellQuote", offer);
  expect(quote.data).toMatchObject({ proceeds: { sp: 2 } });
  beforeCommit(() =>
    sqlite.exec(
      "INSERT INTO geo_movements(character_id,version,actor_id,command_id,request_hash,operation,hex_id) VALUES ('player-character',2,'dm','leave-shop',hex(zeroblob(32)),'place','damocles/F5')",
    ),
  );
  expect(
    (
      await versioned("world.sell", {
        ...offer,
        quoteId: quote.data.quoteId,
        commandId: "sell-rope",
      })
    ).status,
  ).toBe(403);
  expect((await player.read()).data.balance).toMatchObject({ gp: 9, sp: 16 });
  expect((await call("gear.read", player.base)).data.items).toEqual([item]);
  expect((await versioned("world.resale", at)).status).toBeGreaterThanOrEqual(
    400,
  );
});
it("10.12b keeps the stable, boarding quote, gear lock and regional pickup in sync", async () => {
  const { at, select, details, save, player, dm } = await provisionerVisit();
  const ok = async (p: ReturnType<typeof versioned>) => {
    const r = await p;
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    return r.data;
  };
  const base = player.base;
  await ok(
    versioned("sheet.update", {
      ...base,
      expectedRevision: 1,
      section: "basics",
      changes: readinessFields,
      commandId: "ready",
    }),
  );
  expect((await versioned("world.stable", at)).status).toBe(403);
  expect(
    (
      await save(1, {
        ...details,
        panorama: {
          ...details.panorama,
          entries: [{ id: "barn", type: "Stable" }],
        },
      })
    ).status,
  ).toBe(200);
  const door = {
    ...at,
    serviceId: "barn",
    key: (await call("world.local", { ...base, hexId: at.hexId, visit: 1 }))
      .data.settlements[0].key,
  };
  const shop = await ok(versioned("world.shop", door));
  expect(shop.stock.map((i: any) => i.id)).toEqual(
    expect.arrayContaining(["e090", "e094", "e100", "e136"]),
  );
  expect(shop.stock.some((i: any) => i.id === "wagon")).toBe(true);
  await player.post(1, "income", { amount: 50 });
  const sale = { ...select, ...door, itemId: "e094" };
  const quote = await ok(versioned("world.quote", sale));
  await ok(
    versioned("world.purchase", {
      ...sale,
      quoteId: quote.quoteId,
      commandId: "horse",
    }),
  );
  const transport = () => ok(versioned("world.transport", base));
  const request = async (operation: string, extra: object) => ({
    ...base,
    operation,
    ...extra,
    commandId: crypto.randomUUID(),
    stamp: (await transport()).stamp,
  });
  const mount = (await transport()).animals[0].id;
  const choice = { mode: "Lead", mount };
  await ok(
    versioned("world.transport.change", await request("select", { choice })),
  );
  const menu = await ok(versioned("world.stable", door));
  expect(menu.mounts[0]).toMatchObject({ id: mount, active: true });
  const book = {
    ...door,
    days: 2,
    mount,
    quoteId: menu.quoteId,
    commandId: "board",
  };
  const booked = await ok(versioned("world.boardMount", book));
  expect(booked.cost).toBe(100);
  expect(await ok(versioned("world.boardMount", book))).toEqual(booked);
  expect((await ok(versioned("world.stable", door))).mounts).toHaveLength(0);
  expect((await transport()).choice.mode).toBe("Foot");
  expect(
    (
      await versioned(
        "world.transport.change",
        await request("select", { choice }),
      )
    ).status,
  ).toBe(409);
  const gear = await ok(versioned("gear.read", base));
  expect(
    (
      await versioned("gear.change", {
        ...base,
        commandId: "remove",
        expectedRevision: gear.revision,
        change: { kind: "remove", id: mount },
      })
    ).status,
  ).toBe(409);
  const free = await request("pickup", { mount });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse(menu.day + "T16:00:00Z") + 3 * 86400000);
  expect((await versioned("world.transport.change", free)).status).toBe(409);
  const place = async (expectedVersion: number, hexId: string) =>
    ok(
      versioned("world.move", {
        sessionToken: dm,
        characterId: base.characterId,
        commandId: crypto.randomUUID(),
        operation: "place",
        expectedVersion,
        target: { hexId, cellKey: "4.4" },
      }),
    );
  await place(1, "damocles/M4");
  expect(
    (
      await versioned(
        "world.transport.change",
        await request("pickup", { mount }),
      )
    ).status,
  ).toBe(409);
  await place(2, at.hexId);
  expect((await transport()).animals[0].boarding).toMatchObject({
    due: 100,
    nearby: true,
  });
  const paid = await request("pickup", { mount });
  await ok(versioned("world.transport.change", paid));
  await ok(versioned("world.transport.change", paid));
  expect((await transport()).animals[0].boarding).toBeUndefined();
  expect((await transport()).balance).toEqual({ gp: 34, pp: 0, cp: 0, sp: 0 });
  await ok(
    versioned("world.transport.change", await request("select", { choice })),
  );
});
it("10.12a charges once at an open establishment, guards prices and permits only the DM to edit them", async () => {
  const { player, dm, at } = await provisionerVisit();
  const tavern = { ...at, serviceId: "tavern" };
  const menu = await versioned("world.menu", tavern);
  expect(menu.status, JSON.stringify(menu.data)).toBe(200);
  expect(menu.data.prices).toMatchObject({
    room: 10,
    poor: 5,
    meal: 50,
    feast: 90,
    cityAverage: 600,
  });
  expect((await versioned("world.menu", at)).status).toBe(403);
  const order = {
    ...tavern,
    choice: "ale",
    quantity: 2,
    quoteId: menu.data.quoteId,
    commandId: "ale",
  };
  const paid = await versioned("world.serviceOrder", order);
  expect(paid.status, JSON.stringify(paid.data)).toBe(200);
  expect(paid.data.order.cost).toBe(20);
  expect((await versioned("world.serviceOrder", order)).data).toEqual(
    paid.data,
  );
  const now = (await versioned("world.menu", tavern)).data;
  expect(now.history).toHaveLength(1);
  expect(now.balance).toBe(menu.data.balance - 20);
  const prices = { ...now.prices, ale: 25 };
  const save = { sessionToken: dm, prices, expectedVersion: 0 };
  expect(
    (
      await versioned("world.hospitalitySave", {
        ...save,
        sessionToken: player.base.sessionToken,
      })
    ).status,
  ).toBe(403);
  const saved = await versioned("world.hospitalitySave", save);
  expect(saved.status, JSON.stringify(saved.data)).toBe(200);
  expect((await versioned("world.hospitalitySave", save)).status).toBe(409);
  expect(
    (
      await versioned("world.serviceOrder", {
        ...order,
        quoteId: now.quoteId,
        commandId: "different",
      })
    ).status,
  ).toBe(409);
  expect((await versioned("world.menu", tavern)).data.prices.ale).toBe(25);
  const inn = { ...at, serviceId: "inn" };
  const quoteId = (await versioned("world.menu", inn)).data.quoteId;
  const room = await versioned("world.serviceOrder", {
    ...inn,
    quoteId,
    choice: "cityPoor",
    quantity: 2,
    commandId: "room",
  });
  expect(room.status, JSON.stringify(room.data)).toBe(200);
  expect(
    (await versioned("world.menu", inn)).data.starts.room > room.data.order.end,
  ).toBe(true);
});
it("10.12f gives a named published town a counter, preserves deposits on registration and isolates nearby towns", async () => {
  const player = await walletSession(),
    dm = await signin("dm");
  const hexId = "damocles/F5",
    cellKey = "4.4",
    m = { sessionToken: dm, hexId };
  await player.post(0, "income", { amount: 8 });
  const move = (expectedVersion: number, cellKey: string) =>
    call("world.move", {
      sessionToken: dm,
      characterId: player.base.characterId,
      commandId: crypto.randomUUID(),
      operation: "place",
      expectedVersion,
      target: { hexId, cellKey },
    });
  expect((await move(0, cellKey)).status).toBe(200);
  const at = { ...player.base, hexId, visit: 1 };
  const local = async (visit = 1) =>
    (await call("world.local", { ...at, visit })).data;
  const publish = async (directoryId?: string) => {
    const { base, version } = (await call("world.editor", m)).data;
    const a = await call("world.editor.change", {
      ...m,
      operation: "save",
      base,
      expectedVersion: version,
      draft: {
        cells: {
          [cellKey]: { landmark: "Town", siteName: "Birchbank", directoryId },
          "4.5": { landmark: "City", siteName: "Windwall" },
          "5.4": { landmark: "Hamlet", siteName: "Ford End" },
        },
      },
    });
    expect(a.status, JSON.stringify(a.data)).toBe(200);
    if (!directoryId) expect((await local()).settlements).toBeUndefined();
    const b = await call("world.editor.change", {
      ...m,
      operation: "publish",
      base,
      expectedVersion: version + 1,
    });
    expect(b.status, JSON.stringify(b.data)).toBe(200);
  };
  const read = async (visit = 1) => {
    const key = (await local(visit)).settlements[0].key;
    const args = { ...at, visit, key, serviceId: "@moneychanger" };
    const result = await versioned("world.moneychanger", args);
    expect(result.status, JSON.stringify(result.data)).toBe(200);
    return { args, ...result.data };
  };
  await publish();
  const firstDoors = (await local()).settlements;
  expect(firstDoors.map((d: { name: string }) => d.name)).toEqual([
    "Birchbank",
    "Windwall",
  ]);
  const windwall = await call("world.settlement", {
    ...at,
    key: firstDoors[1].key,
  });
  expect(windwall.data.settlement).toMatchObject({
    name: "Windwall",
    cellKey: "4.5",
  });
  const first = await read();
  const deposit = await versioned("world.changeCoins", {
    ...first.args,
    quoteId: first.quoteId,
    commandId: "local",
    order: {
      kind: "deposit",
      accountId: first.purse.id,
      coins: { pp: 0, gp: 4, sp: 0, cp: 0 },
    },
  });
  expect(deposit.status, JSON.stringify(deposit.data)).toBe(200);
  const place = await call("world.site.save", {
    sessionToken: dm,
    details: { hexId, cellKey, name: "Birchbank", kind: "Town" },
    expectedVersion: 0,
    commandId: "register-bank",
  });
  expect(place.status, JSON.stringify(place.data)).toBe(200);
  await publish(place.data.site.id);
  expect((await read()).purse.deposited.gp).toBe(4);
  expect((await move(1, "4.5")).status).toBe(200);
  expect((await read(2)).purse.deposited.gp).toBe(0);
  expect((await move(2, "5.4")).status).toBe(200);
  expect((await local(3)).settlements[0].name).toBe("Ford End");
  expect((await move(3, cellKey)).status).toBe(200);
  expect((await local(4)).settlements).toContainEqual(
    expect.objectContaining({ name: "Ford End" }),
  );
});
async function moneyVisit() {
  const base = await provisionerVisit();
  const { player, save, details, at } = base;
  const entries = [
    { id: "east", type: "Moneychanger" },
    { id: "west", type: "Moneychanger" },
    { id: "closed", type: "Moneychanger", closed: true },
    { id: "private", type: "Moneychanger", characters: [] },
    { id: "store", type: "Provisioner" },
  ];
  expect(
    (await save(1, { ...details, panorama: { ...details.panorama, entries } }))
      .status,
  ).toBe(200);
  const key = (
    await call("world.local", { ...player.base, visit: 1, hexId: at.hexId })
  ).data.settlements[0].key;
  const visit = { ...at, key, serviceId: "east" };
  const menu = async (serviceId = "east") => {
    const result = await versioned("world.moneychanger", {
      ...visit,
      serviceId,
    });
    expect(result.status, JSON.stringify(result.data)).toBe(200);
    return result.data;
  };
  const order = (
    quoteId: string,
    accountId: string,
    kind: string,
    gp: number,
    extra: object = {},
  ) => ({
    ...visit,
    commandId: crypto.randomUUID(),
    quoteId,
    order: {
      accountId,
      kind,
      coins: { pp: 0, gp, sp: 0, cp: 0 },
      ...(kind === "exchange" ? { receive: "sp" } : {}),
    },
    ...extra,
  });
  return { ...base, visit, menu, order };
}
it("10.12f charges off the top, shares personal deposits only within the settlement and honors a retry once", async () => {
  const { visit, menu, order, player } = await moneyVisit();
  for (const serviceId of ["closed", "private", "store"])
    expect(
      (await versioned("world.moneychanger", { ...visit, serviceId })).status,
    ).toBe(403);
  const start = await menu();
  expect(start.percent).toBe(4);
  const id = start.purse.id;
  const deposit = order(start.quoteId, id, "deposit", 5);
  const result = await versioned("world.changeCoins", deposit);
  expect(result.status, JSON.stringify(result.data)).toBe(200);
  expect(result.data.receipt).toMatchObject({
    balance: { gp: 5 },
    deposited: { gp: 5 },
    fee: 0,
  });
  expect((await versioned("world.changeCoins", deposit)).data).toEqual(
    result.data,
  );
  expect(
    (await versioned("world.changeCoins", { ...deposit, commandId: "stale" }))
      .status,
  ).toBe(409);
  const storage = (await versioned("gear.storage", player.base)).data;
  expect(storage.locations).toEqual([]);
  expect(storage.deposits).toMatchObject([{ balance: { gp: 5 } }]);
  expect(
    (
      await versioned("gear.moveCoins", {
        ...visit,
        accountId: id,
        revision: storage.revision,
        location: storage.deposits[0].location,
        direction: "retrieve",
        coins: deposit.order.coins,
        commandId: "bypass",
      })
    ).status,
  ).toBe(409);
  const west = await menu("west");
  expect(west.purse.deposited.gp).toBe(5);
  const claim = order(west.quoteId, id, "withdraw", 5, { serviceId: "west" });
  const take = await versioned("world.changeCoins", claim);
  expect(take.status, JSON.stringify(take.data)).toBe(200);
  expect(take.data.receipt).toMatchObject({
    fee: 40,
    received: { gp: 4, sp: 16 },
    balance: { gp: 9, sp: 16 },
    deposited: { gp: 0 },
  });
  expect((await versioned("world.changeCoins", claim)).data).toEqual(take.data);
  expect((await player.read()).data.balance).toEqual({
    pp: 0,
    gp: 9,
    sp: 16,
    cp: 0,
  });
  const now = await menu();
  const exchanged = await versioned(
    "world.changeCoins",
    order(now.quoteId, id, "exchange", 5),
  );
  expect(exchanged.data.receipt).toMatchObject({
    fee: 40,
    received: { sp: 96 },
    balance: { gp: 4, sp: 112 },
  });
  expect((await player.read()).data.balance).toEqual({
    pp: 0,
    gp: 4,
    sp: 112,
    cp: 0,
  });
});
it("10.12f rechecks counter access, current prices and source coins before posting", async () => {
  const { visit, menu, order, player, dm } = await moneyVisit();
  const start = await menu(),
    id = start.purse.id;
  for (const bad of [
    order(start.quoteId, id, "exchange", 11),
    order(start.quoteId, id, "exchange", -1),
    order(start.quoteId, "another", "deposit", 1),
    order(start.quoteId, id, "withdraw", 1),
  ]) {
    expect((await versioned("world.changeCoins", bad)).status).toBe(400);
  }
  const rate = { expectedVersion: 0, percent: 0, sessionToken: dm };
  expect(
    (
      await versioned("world.exchangeSave", {
        ...rate,
        sessionToken: visit.sessionToken,
      })
    ).status,
  ).toBe(403);
  expect(
    (await versioned("world.exchangeSave", { ...rate, percent: 100 })).status,
  ).toBe(400);
  expect((await versioned("world.exchangeSave", rate)).status).toBe(200);
  expect((await versioned("world.exchangeSave", rate)).status).toBe(409);
  expect(
    (
      await versioned(
        "world.changeCoins",
        order(start.quoteId, id, "exchange", 2),
      )
    ).status,
  ).toBe(409);
  const current = await menu();
  expect(current.percent).toBe(0);
  expect(
    (
      await versioned(
        "world.changeCoins",
        order(current.quoteId, id, "exchange", 2),
      )
    ).status,
  ).toBe(200);
  const stale = order((await menu()).quoteId, id, "deposit", 1);
  expect(
    (
      await call("world.move", {
        sessionToken: dm,
        characterId: visit.characterId,
        operation: "place",
        expectedVersion: 1,
        commandId: "leave-bank",
        target: { hexId: "damocles/F5" },
      })
    ).status,
  ).toBe(200);
  expect((await versioned("world.changeCoins", stale)).status).toBe(403);
  expect((await player.read()).data.balance).toMatchObject({ gp: 8, sp: 40 });
});
it("10.12f keeps a local treasury deposit separate, rejects remote funds and checks control again", async () => {
  const { menu, order, player } = await moneyVisit();
  expect(
    (await player.post(1, "deposit", { territoryId: "territory", amount: 8 }))
      .status,
  ).toBe(200);
  expect((await menu()).treasuries).toEqual([]);
  sqlite.exec(
    "INSERT OR IGNORE INTO geo_local_maps(hex_id) VALUES('damocles/I5'); INSERT INTO geo_territories VALUES('territory','damocles/I5')",
  );
  const start = await menu();
  expect(start.treasuries).toHaveLength(1);
  const id = start.treasuries[0].id;
  const pay = await versioned(
    "world.changeCoins",
    order(start.quoteId, id, "deposit", 5),
  );
  expect(pay.status, JSON.stringify(pay.data)).toBe(200);
  const west = await menu("west");
  expect(west.purse.deposited.gp).toBe(0);
  expect(west.treasuries[0].deposited.gp).toBe(5);
  const claim = await versioned(
    "world.changeCoins",
    order(west.quoteId, id, "withdraw", 5, { serviceId: "west" }),
  );
  expect(claim.status, JSON.stringify(claim.data)).toBe(200);
  expect(claim.data.receipt.balance).toMatchObject({ gp: 7, sp: 16 });
  const trade = await versioned(
    "world.changeCoins",
    order((await menu()).quoteId, id, "exchange", 5),
  );
  expect(trade.data.receipt.balance).toMatchObject({ gp: 2, sp: 112 });
  const stale = order((await menu()).quoteId, id, "deposit", 1);
  sqlite.exec("UPDATE territories SET active=0 WHERE id='territory'");
  expect((await versioned("world.changeCoins", stale)).status).toBe(409);
  expect((await menu()).treasuries).toEqual([]);
  expect((await player.read()).data.balance.gp).toBe(2);
});
it("14.5 moves gross coins and fees atomically between local accounts and rejects bypasses", async () => {
  const { menu, order, player, visit } = await moneyVisit();
  sqlite.exec(
    "INSERT OR IGNORE INTO geo_local_maps(hex_id) VALUES('damocles/I5'); INSERT INTO geo_territories VALUES('territory','damocles/I5')",
  );
  const start = await menu(),
    purse = start.purse.id,
    treasury = start.treasuries[0].id;
  expect(
    (await player.post(1, "deposit", { territoryId: "territory", amount: 5 }))
      .status,
  ).toBe(403);
  const send = order(start.quoteId, purse, "transfer", 5);
  const move = { ...send, order: { ...send.order, destinationId: treasury } };
  const run = (data: Record<string, unknown>) =>
    versioned("world.changeCoins", data);
  expect((await run({ ...move, serviceId: "closed" })).status).toBe(403);
  const paid = await run(move);
  expect(paid.status, JSON.stringify(paid.data)).toBe(200);
  expect(paid.data.receipt).toMatchObject({
    fee: 40,
    balance: { gp: 5 },
    destination: { balance: { gp: 4, sp: 16 } },
  });
  expect((await run(move)).data).toEqual(paid.data);
  expect((await run({ ...move, commandId: "stale" })).status).toBe(409);
  const next = await menu();
  expect(next.treasuries[0].balance).toEqual(
    paid.data.receipt.destination.balance,
  );
  const back = order(next.quoteId, treasury, "transfer", 4);
  const result = await run({
    ...back,
    order: { ...back.order, destinationId: purse },
  });
  expect(result.status, JSON.stringify(result.data)).toBe(200);
  const last = await menu();
  expect(last.purse.balance).toMatchObject({ gp: 8, sp: 16, cp: 8 });
  expect(last.treasuries[0].balance).toMatchObject({ gp: 0, sp: 16 });
  expect(
    (
      await versioned("gear.moveCoins", {
        ...visit,
        serviceId: "closed",
        commandId: "wrong",
        accountId: purse,
        revision: 3,
        location: "Tower",
        direction: "store",
        coins: send.order.coins,
      })
    ).status,
  ).toBe(403);
  const book = (await player.read()).data;
  for (const tx of book.transactions.filter(
    (t: any) => t.gameAction || t.transferId,
  ))
    expect(
      (await player.post(book.version, "remove", { id: tx.id })).status,
    ).toBe(409);
});
it("14.5 checks delegated transfer direction at the local counter without showing deposits or ledger", async () => {
  const { dm, visit } = await moneyVisit();
  const { guest, grant, id } = await sharedTreasury();
  sqlite.exec(
    "INSERT OR IGNORE INTO geo_local_maps(hex_id) VALUES('damocles/I5'); INSERT INTO geo_territories VALUES('territory','damocles/I5')",
  );
  expect(
    (
      await call("world.move", {
        sessionToken: dm,
        characterId: guest.characterId,
        operation: "place",
        expectedVersion: 0,
        commandId: "visit-other",
        target: { hexId: visit.hexId, siteId: "printed/I5" },
      })
    ).status,
  ).toBe(200);
  const local = { ...guest, visit: 1, hexId: visit.hexId };
  const key = (await call("world.local", local)).data.settlements[0].key;
  const at = { ...local, key, serviceId: visit.serviceId };
  const counter = async () => (await versioned("world.moneychanger", at)).data;
  const seed = await call("finance.post", {
    ...guest,
    version: 0,
    kind: "income",
    commandId: "spend",
    label: "Supplies",
    amount: 10,
    coin: "gp",
  });
  expect(seed.status).toBe(200);
  expect((await grant("deposit")).status).toBe(200);
  const start = await counter();
  expect(start.treasuries).toHaveLength(0);
  expect(start.shared[0]).toMatchObject({ id, permission: "deposit" });
  expect(start.shared[0]).not.toHaveProperty("deposited");
  const purse = start.purse.id;
  const pay = (quoteId: string, accountId: string, destinationId: string) =>
    versioned("world.changeCoins", {
      ...at,
      commandId: crypto.randomUUID(),
      quoteId,
      order: {
        kind: "transfer",
        accountId,
        destinationId,
        coins: { pp: 0, gp: 3, sp: 0, cp: 0 },
      },
    });
  expect((await pay(start.quoteId, purse, id)).status).toBe(200);
  expect((await pay((await counter()).quoteId, id, purse)).status).toBe(400);
  const prior = await counter();
  expect((await grant("withdraw")).status).toBe(200);
  expect((await pay(prior.quoteId, purse, id)).status).toBe(409);
  expect((await pay((await counter()).quoteId, purse, id)).status).toBe(400);
  expect((await grant("view")).status).toBe(200);
  expect((await counter()).shared).toHaveLength(0);
});
it("14.5 corrects manual entries once, preserves the original and checks spendable coins", async () => {
  const a = await walletSession();
  const original = (await a.post(0, "income")).data.transactions[0];
  const cost = (await a.post(1, "expense", { amount: 8 })).data.transactions[0];
  const edit = {
    id: original.id,
    label: "Toll",
    amount: 9,
    commandId: "correct-once",
    category: "gift",
  };
  const change = await a.post(2, "edit", edit);
  expect(change.status, JSON.stringify(change.data)).toBe(200);
  expect(change.data.balance.gp).toBe(1);
  expect((await a.post(2, "edit", edit)).data.balance.gp).toBe(1);
  expect((await a.post(3, "remove", { id: original.id })).status).toBe(409);
  const corrected = change.data.transactions.find(
    (t: any) => t.label === "Toll",
  );
  expect(corrected.trace.category).toBe("gift");
  expect((await a.post(3, "remove", { id: corrected.id })).status).not.toBe(
    200,
  );
  expect((await a.post(3, "edit", { id: cost.id, amount: 11 })).status).toBe(
    409,
  );
  const remove = await a.post(3, "remove", { id: cost.id });
  expect(remove.data.balance.gp).toBe(9);
  expect(
    remove.data.transactions.find((t: any) => t.id === cost.id).reversed,
  ).toBe(true);
  expect(
    (await a.post(4, "remove", { id: corrected.id })).data.balance.gp,
  ).toBe(0);
});
async function recruiterVisit() {
  const base = await provisionerVisit();
  const { player, details, at, save } = base;
  const entries = [
    { id: "hall", type: "Recruitment", name: "Town Watch" },
    { id: "other", type: "Recruitment" },
    { id: "closed", type: "Recruitment", closed: true },
    { id: "hidden", type: "Recruitment", characters: [] },
    {
      id: "trainer",
      type: "Training",
      name: "Academy",
      profile: { name: "Tess", description: "secret" },
    },
  ];
  expect(
    (await save(1, { ...details, panorama: { ...details.panorama, entries } }))
      .status,
  ).toBe(200);
  const key = (
    await call("world.local", { ...player.base, visit: 1, hexId: at.hexId })
  ).data.settlements[0].key;
  const hall = { ...at, key, serviceId: "hall" };
  const order = (order: object, extra: object = {}) =>
    versioned("world.recruit", {
      ...hall,
      order,
      commandId: crypto.randomUUID(),
      ...extra,
    });
  return { ...base, hall, order };
}
it("recruits a missile troop remotely only from its own treasury and charges the equipment once", async () => {
  const player = await walletSession();
  await player.post(0, "income", { amount: 100 });
  const territoryId = "territory";
  expect(
    (await player.post(1, "deposit", { territoryId, amount: 40 })).status,
  ).toBe(200);
  linkRecruitmentHolding();
  const base = { ...player.base, territoryId };
  vi.spyOn(Math, "random").mockReturnValue(0.885);
  const roll = await call("territory.recruitment.roll", base);
  expect(roll.data.offer.soldierType).toBe("Select any type of missile troop");
  expect(roll.data.funds).toMatchObject({
    walletHere: false,
    treasury: { territoryId, cp: 8000 },
  });
  const hire = (extra: object = {}) =>
    call("territory.recruitment.complete", {
      ...base,
      commandId: crypto.randomUUID(),
      offerId: roll.data.offer.offerId,
      chosenSoldierType: "crossbowman",
      newForceName: "Gate Guard",
      walletBalance: { pp: 0, gp: 999, sp: 0, cp: 0 },
      equipment: [
        { name: "Spear", amount: 1, coin: "gp", quantityPerSoldier: 1 },
        {
          name: "Crossbow, heavy",
          amount: 20,
          coin: "gp",
          quantityPerSoldier: 1,
        },
      ],
      ...extra,
    });
  expect((await hire()).status).toBe(403);
  expect((await hire({ treasuryId: "other" })).status).toBe(403);
  const badEquipment = [
    { name: "Spear", amount: 1, coin: "gp", quantityPerSoldier: 1 },
    { name: "Crossbow, heavy", amount: 0, coin: "gp", quantityPerSoldier: 1 },
  ];
  expect(
    (await hire({ treasuryId: territoryId, equipment: badEquipment })).status,
  ).toBe(400);
  expect(
    (
      await hire({
        treasuryId: territoryId,
        chosenSoldierType: "footman, light",
      })
    ).status,
  ).toBe(400);
  const source = { treasuryId: territoryId, commandId: "recruit-at-home" };
  const result = await hire(source);
  expect(result.status, JSON.stringify(result.data)).toBe(200);
  expect(result.data.retainer.role).toBe("crossbowman");
  expect((await hire(source)).data).toEqual(result.data);
  const balance = (await player.read()).data;
  expect(balance.balance.gp).toBe(60);
  expect(balance.treasuries.territory.gp).toBe(19);
});
it("keeps a short treasury separate from an on-site recruiter's wallet", async () => {
  const { player } = await recruiterVisit();
  const territoryId = "territory";
  const base = { ...player.base, territoryId };
  await player.post(1, "deposit", { territoryId, amount: 1 });
  linkRecruitmentHolding();
  vi.spyOn(Math, "random").mockReturnValue(0.91);
  const roll = await call("territory.recruitment.roll", base);
  expect(roll.data.offer.soldierType).toBe("Select any type of footman");
  expect(roll.data.funds).toMatchObject({
    walletHere: true,
    walletCp: 1800,
    treasury: { territoryId, cp: 200 },
  });
  const hire = (source: object) =>
    call("territory.recruitment.complete", {
      ...base,
      commandId: crypto.randomUUID(),
      offerId: roll.data.offer.offerId,
      chosenSoldierType: "footman, light",
      newForceName: "Keep Watch",
      walletBalance: { pp: 0, gp: 99, sp: 0, cp: 0 },
      equipment: [
        { name: "Leather armor", amount: 5, coin: "gp", quantityPerSoldier: 1 },
        { name: "Spear", amount: 1, coin: "gp", quantityPerSoldier: 1 },
      ],
      ...source,
    });
  const short = await hire({ treasuryId: territoryId });
  expect(short.status).toBe(400);
  expect(JSON.stringify(short.data)).toMatch(/treasury cannot cover/);
  const result = await hire({});
  expect(result.status, JSON.stringify(result.data)).toBe(200);
  const balance = (await player.read()).data;
  expect(balance.balance.gp).toBe(3);
  expect(balance.treasuries.territory.gp).toBe(1);
});
it("recruitment at the local hall offers both sources and checks location again before the hire", async () => {
  const { player, order } = await recruiterVisit();
  vi.spyOn(Math, "random").mockReturnValue(0.3);
  const before = await order({ kind: "offer" });
  expect(before.data.funds.treasury).toBeUndefined();
  const territoryId = "territory";
  await player.post(1, "deposit", { territoryId, amount: 8 });
  linkRecruitmentHolding();
  const roll = await order({ kind: "offer" });
  expect(roll.data.funds).toMatchObject({
    walletHere: true,
    walletCp: 400,
    treasury: { territoryId, cp: 1600 },
  });
  const quantity = roll.data.offer.quantity;
  const cmd = {
    kind: "hire",
    name: "Watch",
    offerId: roll.data.offer.offerId,
    type: "footman, light",
    kit: { armor: "Unarmored", weapons: ["Spear"], shield: "" },
    cost: quantity * 200,
  };
  expect((await order({ ...cmd, treasuryId: "other" })).status).toBe(403);
  const result = await order({ ...cmd, treasuryId: territoryId });
  expect(result.status, JSON.stringify(result.data)).toBe(200);
  const balance = (await player.read()).data;
  expect(balance.balance.gp).toBe(2);
  expect(balance.treasuries.territory.gp).toBe(8 - quantity);
  const base = { ...player.base, territoryId };
  const local = await call("territory.recruitment.roll", base);
  expect(local.data.funds.walletHere).toBe(true);
  sqlite.exec(
    "INSERT INTO geo_movements(character_id,version,actor_id,command_id,request_hash,operation,hex_id) VALUES ('player-character',2,'dm','left-town',hex(zeroblob(32)),'place','damocles/F5')",
  );
  const away = await call("territory.recruitment.complete", {
    ...base,
    offerId: local.data.offer.offerId,
    newForceName: "Second",
    equipment: [
      { name: "Spear", amount: 1, coin: "gp", quantityPerSoldier: 1 },
    ],
    walletBalance: balance.balance,
    commandId: "left",
  });
  expect(away.status).toBe(403);
});
it("10.12e allows a landless visitor with Territories disabled and rejects another PC's offer or yesterday's offer", async () => {
  const { dm, hall, order } = await recruiterVisit();
  const first = await order({ kind: "offer" });
  expect(first.status).toBe(200);
  const other = {
    characterId: "other-character",
    sessionToken: await signin("other"),
  };
  sqlite.exec(
    "UPDATE players SET data=json_set(data,'$.territoriesEnabled',0) WHERE id='other'",
  );
  expect(
    sqlite
      .prepare(
        "SELECT count(*) n FROM territories WHERE character_id='other-character' AND active=1",
      )
      .get()!.n,
  ).toBe(0);
  expect(
    (
      await call("world.move", {
        sessionToken: dm,
        characterId: other.characterId,
        operation: "place",
        expectedVersion: 0,
        commandId: "arrive-recruitment",
        target: { hexId: hall.hexId, siteId: "printed/I5" },
      })
    ).status,
  ).toBe(200);
  const local = await call("world.local", {
    ...other,
    hexId: hall.hexId,
    visit: 1,
  });
  const otherAt = { ...other, key: local.data.settlements[0].key };
  const own = await order({ kind: "offer" }, otherAt);
  expect(own.status, JSON.stringify(own.data)).toBe(200);
  expect(own.data.offer.offerId).not.toBe(first.data.offer.offerId);
  expect(own.data.offer).not.toHaveProperty("recruitmentSite");
  expect(
    (
      await order(
        { kind: "decline", offerId: first.data.offer.offerId },
        otherAt,
      )
    ).status,
  ).toBe(409);
  sqlite
    .prepare(
      "UPDATE records SET data=json_set(data,'$.rollDate','2000-01-01') WHERE kind='recruitment' AND id=?",
    )
    .run(own.data.offer.offerId);
  expect(
    (await order({ kind: "decline", offerId: own.data.offer.offerId }, otherAt))
      .status,
  ).toBeGreaterThanOrEqual(400);
  expect((await order({ kind: "offer" }, otherAt)).data.offer.offerId).not.toBe(
    own.data.offer.offerId,
  );
  const hire = await order(
    { kind: "specialist", name: "Leif", role: "Sapper/miner", gp: 4 },
    otherAt,
  );
  expect(hire.data.retainer).toMatchObject({
    characterId: other.characterId,
    wageGp: 4,
  });
});
it("10.12e offers one daily group per PC and settlement, independent of land, and pays for a new force once", async () => {
  const { player, order, hall } = await recruiterVisit();
  vi.spyOn(Math, "random").mockReturnValue(0.3);
  const roll = await order({ kind: "offer" });
  expect(roll.status, JSON.stringify(roll.data)).toBe(200);
  const { offer, balance } = roll.data;
  expect(balance).toBe(2000);
  expect(offer.soldierType).toBe("footman, light");
  expect(
    (await order({ kind: "offer" }, { serviceId: "other" })).data.offer.offerId,
  ).toBe(offer.offerId);
  const legacy = await call("territory.recruitment.roll", {
    ...player.base,
    territoryId: "territory",
    commandId: "separate",
  });
  expect(legacy.status, JSON.stringify(legacy.data)).toBe(200);
  expect(legacy.data.offer.offerId).not.toBe(offer.offerId);
  const hire = {
    kind: "hire",
    name: "Watch",
    offerId: offer.offerId,
    type: offer.soldierType,
    kit: { armor: "Unarmored", shield: "", weapons: ["Spear"] },
    cost: 200 * offer.quantity,
  };
  for (const bad of [
    { offerId: legacy.data.offer.offerId },
    { type: "archer (longbow)" },
    { cost: 0 },
    { kit: { ...hire.kit, weapons: ["Club"] } },
    { kit: { ...hire.kit, armor: "Plate mail" } },
    { kit: { ...hire.kit, weapons: [] } },
  ]) {
    expect((await order({ ...hire, ...bad })).status).toBeGreaterThanOrEqual(
      400,
    );
  }
  expect(
    (
      await order(
        {
          ...hire,
          kit: { ...hire.kit, weapons: ["Sword, long"] },
          cost: 3000 * offer.quantity,
        },
        { walletBalance: { gp: 900 } },
      )
    ).status,
  ).toBeGreaterThanOrEqual(400);
  expect((await player.read()).data.balance.gp).toBe(10);
  const result = await order(hire, { commandId: "hire", forceId: "elsewhere" });
  expect(result.status, JSON.stringify(result.data)).toBe(200);
  expect(result.data.retainer).toMatchObject({
    type: "force",
    name: "Watch",
    men: offer.quantity,
    characterId: hall.characterId,
    wageGp: offer.quantity + 9,
  });
  expect(
    (await order(hire, { commandId: "hire", forceId: "elsewhere" })).data,
  ).toEqual(result.data);
  expect((await order(hire)).status).toBe(409);
  expect((await order({ kind: "offer" })).data.offer.status).toBe("recruited");
  expect((await player.read()).data.balance.gp).toBe(10 - offer.quantity);
  expect(
    sqlite
      .prepare("SELECT count(*) n FROM records WHERE kind='retainer'")
      .get()!.n,
  ).toBe(1);
});
it("10.12e validates the visit, records specialist wages once without a purse debit, and honors declined offers", async () => {
  const { player, order } = await recruiterVisit();
  const hire = { kind: "specialist", role: "Scribe", gp: 15, name: "Kay" };
  for (const serviceId of ["closed", "hidden", "trainer", "missing"])
    expect((await order(hire, { serviceId })).status).toBe(403);
  expect((await order(hire, { visit: 0 })).status).toBeGreaterThanOrEqual(400);
  expect((await order({ ...hire, gp: 1 })).status).toBe(400);
  expect((await order({ ...hire, role: "Engineer" })).status).toBe(400);
  const first = await order(hire, { commandId: "scribe" });
  expect(first.status, JSON.stringify(first.data)).toBe(200);
  expect(first.data.retainer).toMatchObject({
    name: "Kay",
    type: "individual",
    role: "Scribe",
    wageGp: 15,
    wageFrequency: "monthly",
  });
  expect((await order(hire, { commandId: "scribe" })).data).toEqual(first.data);
  expect((await player.read()).data.balance.gp).toBe(10);
  const { offer } = (await order({ kind: "offer" })).data;
  expect(
    (await order({ kind: "decline", offerId: offer.offerId })).data.offer
      .status,
  ).toBe("denied");
  expect((await order({ kind: "offer" })).data.offer.status).toBe("denied");
  beforeCommit(() =>
    sqlite.exec(
      "INSERT INTO geo_movements(character_id,version,actor_id,command_id,request_hash,operation,hex_id) VALUES ('player-character',2,'dm','leave-hall',hex(zeroblob(32)),'place','damocles/F5')",
    ),
  );
  expect((await order(hire)).status).toBeGreaterThanOrEqual(400);
  expect(
    sqlite
      .prepare("SELECT count(*) n FROM records WHERE kind='retainer'")
      .get()!.n,
  ).toBe(1);
});
it("10.12e requires eligible XP and an open trainer and adds the public trainer to the same DM review", async () => {
  const { player, hall, dm } = await recruiterVisit();
  const trainer = {
    key: hall.key,
    hexId: hall.hexId,
    visit: 1,
    serviceId: "trainer",
    label: "Damocles · Academy · Tess",
  };
  const update = async (change: object) => {
    const book = (await call("progress.read", player.base)).data;
    return versioned("progress.change", {
      ...player.base,
      commandId: crypto.randomUUID(),
      expectedRevision: book.revision,
      sheetRevision: book.sheetRevision,
      change,
    });
  };
  const request = { kind: "request", slot: 1, trainer };
  expect((await update(request)).status).toBe(400);
  const init = await update({ kind: "start", slot: 1, amount: 2001 });
  expect(init.status, JSON.stringify(init.data)).toBe(200);
  for (const bad of [{ serviceId: "hall" }, { label: "False" }, { visit: 2 }])
    expect(
      (await update({ ...request, trainer: { ...trainer, ...bad } })).status,
    ).toBeGreaterThanOrEqual(400);
  const asked = await update(request);
  expect(asked.status, JSON.stringify(asked.data)).toBe(200);
  expect(JSON.stringify(asked.data)).not.toContain("secret");
  const book = (
    await call("progress.read", { ...player.base, sessionToken: dm })
  ).data;
  expect(book.state.requests[0].trainer).toBe(trainer.label);
  expect((await update({ kind: "request", slot: 1 })).status).toBe(400);
});
async function templeVisit(cures?: string[], kind = "City") {
  const base = await provisionerVisit();
  const { player, details, save, at } = base;
  const panorama = {
    ...details.panorama,
    entries: [
      {
        id: "shrine",
        name: "The Abbey",
        type: "Temple",
        cures,
        profile: { name: "Tess", description: "secret" },
      },
      { id: "other-shrine", type: "Temple", cures: [] },
      { id: "closed", type: "Temple", closed: true },
      { id: "hidden", type: "Temple", characters: [] },
      { id: "inn", type: "Inn" },
    ],
  };
  expect((await save(1, { ...details, kind, panorama })).status).toBe(200);
  const local = await call("world.local", {
    ...player.base,
    visit: 1,
    hexId: at.hexId,
  });
  const shrine = {
    ...at,
    key: local.data.settlements[0].key,
    serviceId: "shrine",
  };
  const menu = async () => {
    const r = await versioned("world.temple", shrine);
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    return r.data;
  };
  const pay = (values: object) =>
    versioned("world.templeOrder", { ...shrine, ...values });
  const injure = async (currentHp: number, expectedRevision = 1) => {
    const result = await versioned("sheet.update", {
      ...player.base,
      section: "basics",
      expectedRevision,
      changes: { ...readinessFields, currentHp },
      commandId: crypto.randomUUID(),
    });
    expect(result.status, JSON.stringify(result.data)).toBe(200);
  };
  return { ...base, shrine, menu, pay, injure };
}
it("10.12i keeps high level spells out of a town even with a saved critical cure, while allowing temple purchases", async () => {
  const { shrine, menu, pay, select, player } = await templeVisit(
    ["light", "serious", "critical"],
    "Town",
  );
  const before = await menu();
  expect(before).toMatchObject({
    maxSpellLevel: 4,
    spells: ["light", "serious"],
  });
  expect(
    (
      await pay({
        choice: "critical",
        commandId: "not-city",
        quoteId: before.quoteId,
      })
    ).status,
  ).toBe(403);
  const goods = await versioned("world.shop", shrine);
  expect(goods.data.stock.map((e: { id: string }) => e.id)).toEqual([
    "e151",
    "e152",
    "e153",
    "e154",
    "e155",
    "e156",
  ]);
  const pick = { ...select, ...shrine, itemId: "e151" };
  const quote = await versioned("world.quote", pick);
  expect(quote.status, JSON.stringify(quote.data)).toBe(200);
  expect(
    (
      await versioned("world.purchase", {
        ...pick,
        commandId: "beads",
        quoteId: quote.data.quoteId,
      })
    ).status,
  ).toBe(200);
  expect((await call("gear.read", player.base)).data.items[0].catalogId).toBe(
    "e151",
  );
});
it("10.12d records a donation only once, visible to the DM and paid by a present visitor", async () => {
  const { player, dm, shrine, menu, pay, save, details } = await templeVisit();
  const { balance, quoteId } = await menu();
  for (const serviceId of ["inn", "closed", "hidden"])
    expect(
      (await versioned("world.temple", { ...shrine, serviceId })).status,
    ).toBe(403);
  const donate = {
    choice: "donate",
    donation: 210,
    quoteId,
    commandId: "gift",
  };
  for (const donation of [0, -10, 1.5, null])
    expect((await pay({ ...donate, donation })).status).toBe(400);
  expect((await pay({ ...donate, donation: balance + 1 })).status).toBe(409);
  const sent = await pay(donate);
  expect(sent.status, JSON.stringify(sent.data)).toBe(200);
  expect((await pay(donate)).data).toEqual(sent.data);
  expect(sent.data.receipt).toMatchObject({
    cost: 210,
    place: "Damocles",
    temple: "The Abbey",
  });
  expect((await menu()).balance).toBe(balance - 210);
  expect((await pay({ ...donate, commandId: "again" })).status).toBe(409);
  expect(
    (
      await versioned("world.templeHistory", {
        sessionToken: player.base.sessionToken,
      })
    ).status,
  ).toBe(403);
  const history = await versioned("world.templeHistory", { sessionToken: dm });
  expect(history.data.donations).toEqual([sent.data.receipt]);
  expect(JSON.stringify(history.data)).not.toContain("secret");
  const latest = await menu();
  expect((await save(2, details)).status).toBe(200);
  expect(
    (await pay({ ...donate, commandId: "removed", quoteId: latest.quoteId }))
      .status,
  ).toBe(403);
});
it.each([
  ["light", 100, 1, 8],
  ["serious", 350, 3, 17],
  ["critical", 600, 6, 27],
] as const)(
  "10.12d charges the DMG fee for %s once, rolls in bounds and caps healing at maximum HP",
  async (choice, fee, min, max) => {
    const { player, menu, pay, injure } = await templeVisit([choice]);
    const request = { choice, commandId: "paid" };
    await injure(7);
    const insufficient = await menu();
    expect(
      (await pay({ ...request, quoteId: insufficient.quoteId })).status,
    ).toBe(409);
    expect((await player.post(1, "income", { amount: 1000 })).status).toBe(200);
    const quote = await menu();
    const input = { ...request, quoteId: quote.quoteId };
    expect((await pay({ ...input, donation: 1 })).status).toBe(400);
    const paid = await pay(input);
    expect(paid.status, JSON.stringify(paid.data)).toBe(200);
    const { healing } = paid.data.receipt;
    expect(healing).toMatchObject({ before: 7, after: 8, max: 8 });
    expect(healing.roll).toBeGreaterThanOrEqual(min);
    expect(healing.roll).toBeLessThanOrEqual(max);
    expect((await pay(input)).data).toEqual(paid.data);
    const after = await menu();
    expect(after).toMatchObject({ hp: 8, balance: quote.balance - fee * 200 });
    expect(
      (await pay({ ...input, commandId: "full", quoteId: after.quoteId }))
        .status,
    ).toBe(409);
  },
);
it("10.12d defaults to light wounds and checks each temple independently", async () => {
  const { player, shrine, menu, pay, injure } = await templeVisit();
  await player.post(1, "income", { amount: 1000 });
  await injure(1);
  const before = await menu();
  expect(before.maxSpellLevel).toBe(7);
  expect(before.spells).toEqual(["light"]);
  expect(
    (
      await pay({
        choice: "critical",
        commandId: "disabled",
        quoteId: before.quoteId,
      })
    ).status,
  ).toBe(403);
  const other = { ...shrine, serviceId: "other-shrine" };
  const second = await versioned("world.temple", other);
  expect(second.data.spells).toEqual([]);
  expect(
    (
      await versioned("world.templeOrder", {
        ...other,
        commandId: "disabled",
        quoteId: second.data.quoteId,
        choice: "light",
      })
    ).status,
  ).toBe(403);
  expect(await menu()).toEqual(before);
});
it("10.12d invalidates outdated quotes and rolls back both HP and coins if payment fails", async () => {
  const { player, menu, pay, injure } = await templeVisit();
  await player.post(1, "income", { amount: 110 });
  const order = {
    choice: "light",
    commandId: "healing",
    quoteId: (await menu()).quoteId,
  };
  await injure(0);
  expect((await pay(order)).status).toBe(409);
  expect(
    (await pay({ ...order, quoteId: (await menu()).quoteId })).status,
  ).toBe(409);
  await injure(2, 2);
  const before = await menu();
  sqlite.exec(
    "CREATE TRIGGER stop_temple BEFORE INSERT ON account_events WHEN NEW.command_id LIKE 'temple:%' BEGIN SELECT raise(ABORT,'constraint'); END;",
  );
  expect((await pay({ ...order, quoteId: before.quoteId })).status).toBe(409);
  expect(await menu()).toEqual(before);
});
it("10.12a heals completed rest days only, ends early and keeps a replay from healing twice", async () => {
  const { player, at } = await provisionerVisit();
  const inn = { ...at, serviceId: "inn" };
  const change = await versioned("sheet.update", {
    ...player.base,
    expectedRevision: 1,
    section: "basics",
    changes: { ...readinessFields, currentHp: 2 },
    commandId: "injury",
  });
  expect(change.status, JSON.stringify(change.data)).toBe(200);
  const quoteId = (await versioned("world.menu", inn)).data.quoteId;
  const order = await versioned("world.serviceOrder", {
    ...inn,
    choice: "cityPoor",
    quantity: 4,
    quoteId,
    commandId: "rest",
    bedrest: true,
  });
  expect(order.status, JSON.stringify(order.data)).toBe(200);
  const hp = () =>
    sqlite
      .prepare(
        "SELECT json_extract(fields,'$.currentHp') hp FROM character_sheets WHERE character_id=? ORDER BY revision DESC LIMIT 1",
      )
      .get(at.characterId)?.hp;
  const rest = (await versioned("world.location", player.base)).data.care
    .bedrest;
  expect(await advanceBedrest(env.DB, rest.started + restDay - 1)).toBe(0);
  expect(hp()).toBe(2);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(rest.started + 2 * restDay + 1);
  expect(await advanceBedrest(env.DB, Date.now())).toBe(0);
  expect(await advanceBedrest(env.DB, Date.now())).toBe(0);
  expect(hp()).toBe(4);
  const end = await versioned("world.travelCare", {
    ...player.base,
    operation: "end",
    commandId: "end-rest",
    id: rest.id,
  });
  expect(end.status, JSON.stringify(end.data)).toBe(200);
  await advanceBedrest(env.DB, rest.started + 5 * restDay);
  expect(hp()).toBe(4);
  expect([1, 2, 7].map((n) => recovery(n, -2))).toEqual([0, 0, 5]);
  expect(recovery(14, 4) - recovery(7, 4)).toBe(11);
  expect([1, 3, 4, 6, 7, 10].map(forcedRestHours)).toEqual([
    1, 3, 8, 12, 21, 30,
  ]);
});
it("10.11 starts a private DM chat and grants a custom business only once", async () => {
  const { base } = await walletSession(),
    dm = await signin("dm"),
    other = await signin("other");
  const event = {
    ...base,
    sessionToken: dm,
    commandId: "start-event",
    title: "Royal charter",
    body: "A new grant",
  };
  expect((await versioned("chat.start", { ...event, ...base })).status).toBe(
    403,
  );
  expect((await versioned("chat.start", { ...event, title: " " })).status).toBe(
    400,
  );
  const r = await versioned("chat.start", event);
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  expect((await versioned("chat.start", event)).data).toEqual(r.data);
  const { thread } = r.data;
  expect(
    (await versioned("chat.read", { ...base, thread, sessionToken: other }))
      .status,
  ).toBe(403);
  const chats = async (sessionToken: string) =>
    (await versioned("chat.list", { sessionToken, view: "active" })).data.items;
  expect(await chats(other)).toEqual([]);
  expect(await chats(base.sessionToken)).toMatchObject([
    { thread, place: event.title },
  ]);
  const grant = {
    ...base,
    sessionToken: dm,
    thread,
    revision: 1,
    plan: {
      kind: "custom",
      code: "S13",
      name: "Wool Farm",
      monthly: 9000,
      place: "Whitekirk",
      terms: "Granted by DM",
    },
  };
  const preview = await versioned("chat.grantPreview", grant);
  expect(preview.status, JSON.stringify(preview.data)).toBe(200);
  const confirm = { ...grant, commandId: "confirm", stamp: preview.data.stamp };
  const applied = await versioned("chat.grant", confirm);
  expect(applied.status, JSON.stringify(applied.data)).toBe(200);
  expect((await versioned("chat.grant", confirm)).data).toEqual(applied.data);
  expect(
    (await versioned("chat.grant", { ...confirm, commandId: "again" })).status,
  ).toBe(409);
  expect(
    (await versioned("business.list", base)).data.businesses,
  ).toMatchObject([{ name: "Wool Farm", monthly: 9000 }]);
  expect(
    (await versioned("chat.read", { ...base, thread })).data.lines,
  ).toHaveLength(2);
});
it("10.11 grants a whole hex directly and keeps map and ownership history on replay", async () => {
  const owner = await walletSession(),
    sessionToken = await signin("dm");
  const grant = {
    ...owner.base,
    sessionToken,
    commandId: "grant-s13",
    hexId: "damocles/S13",
    name: "River March",
  };
  const run = (input: Row) => versioned("world.grantHex", input);
  expect((await run({ ...grant, ...owner.base })).status).toBe(403);
  expect((await run({ ...grant, hexId: "damocles/N999" })).status).toBe(409);
  const result = await run(grant);
  expect(result.status, JSON.stringify(result.data)).toBe(200);
  expect((await run(grant)).data).toEqual(result.data);
  expect((await run({ ...grant, commandId: "another" })).status).toBe(409);
  const maps = await versioned("world.maps", { sessionToken });
  expect(maps.data.holdings).toContainEqual(
    expect.objectContaining({
      hexId: grant.hexId,
      name: grant.name,
      territoryId: result.data.territoryId,
      held: true,
    }),
  );
  expect(
    await env.DB.prepare(
      "SELECT count(*) n FROM geo_domain_cells WHERE territory_id=?",
    )
      .bind(result.data.territoryId)
      .first(),
  ).toEqual({ n: 61 });
  expect(
    await env.DB.prepare(
      "SELECT count(*) n FROM geo_control_history WHERE territory_id=?",
    )
      .bind(result.data.territoryId)
      .first(),
  ).toEqual({ n: 1 });
});
it("10.11 grants a custom business by hex without a directory or conversation", async () => {
  const owner = await walletSession(),
    sessionToken = await signin("dm");
  const grant = {
    ...owner.base,
    sessionToken,
    commandId: "farm",
    code: "m4",
    name: "Hillside flock",
    place: "Brook Ward",
    monthly: 12345,
  };
  const grantAs = (data: Row) => versioned("business.grant", data);
  expect((await grantAs({ ...grant, ...owner.base })).status).toBe(403);
  expect((await grantAs({ ...grant, code: "XYZ999" })).status).toBe(400);
  const r = await grantAs(grant);
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  expect((await grantAs(grant)).data).toEqual(r.data);
  const read = async () =>
    (await versioned("business.list", owner.base)).data.businesses;
  expect(await read()).toMatchObject([
    {
      name: grant.name,
      code: "M4",
      place: grant.place,
      monthly: 12345,
      balance: 0,
    },
  ]);
  const now = new Date(),
    next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 15));
  if (closedMonth(next) === closedMonth())
    next.setUTCMonth(next.getUTCMonth() + 1);
  expect(await settleEnterprises(env.DB, next)).toBe(0);
  expect(await settleEnterprises(env.DB, next)).toBe(0);
  expect(await read()).toMatchObject([{ balance: 12345 }]);
  const register = await versioned("business.register", { sessionToken });
  expect(register.data.records).toMatchObject([
    { name: grant.name, place: "Brook Ward · M4" },
  ]);
  expect(
    register.data.owners.some((p: Row) => p.id === owner.base.characterId),
  ).toBe(true);
});
it("10.11 links negotiated deeds to a conversation and posts only completed months to separate local accounts", async () => {
  const { pc, referee, start, entry, player } = await chatVisit();
  const turn = { ...referee, revision: 1 };
  const ask = async (action: string, input: Row) => {
    const r = await versioned(action, input);
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    return r.data;
  };
  const read = () => ask("business.list", player.base);
  await ask("chat.send", start);
  expect(
    (await versioned("chat.properties", { ...pc, revision: 1 })).status,
  ).toBe(403);
  const options = await ask("chat.properties", turn);
  expect(options.business).toMatchObject({
    name: "Tavern",
    settlement: "City",
    monthly: 0,
  });
  expect((await read()).businesses).toEqual([]);
  const rate = { gross: 40000, costs: 20000, share: 50 };
  const grant = {
    ...turn,
    plan: { kind: "business", terms: "Agreed 500 gp, paid separately", rate },
  };
  const preview = await ask("chat.grantPreview", grant);
  const submit = { ...grant, stamp: preview.stamp, commandId: "sale" };
  expect(
    (
      await versioned("chat.grant", {
        ...submit,
        plan: { ...grant.plan, terms: "Changed" },
      })
    ).status,
  ).toBe(409);
  const done = await ask("chat.grant", submit);
  expect(await ask("chat.grant", submit)).toEqual(done);
  expect(
    (await versioned("chat.grant", { ...submit, commandId: "twice" })).status,
  ).toBe(409);
  expect((await ask("chat.read", pc)).lines.at(-1).body).toContain(
    "Agreed 500",
  );
  expect((await read()).businesses).toMatchObject([
    { name: "Tavern", here: true, monthly: 10000, balance: 0 },
  ]);
  const inn = { ...entry, at: { ...entry.at, serviceId: "inn" } };
  const thread = (await ask("chat.read", inn)).thread;
  await ask("chat.send", { ...start, ...inn, thread, commandId: "ask-inn" });
  const second = {
    ...grant,
    thread,
    plan: { ...grant.plan, rate: { ...rate, net: 1533 } },
  };
  await ask("chat.grant", {
    ...second,
    stamp: (await ask("chat.grantPreview", second)).stamp,
    commandId: "inn",
  });
  const dm = { sessionToken: referee.sessionToken };
  expect(
    (await versioned("business.register", { sessionToken: pc.sessionToken }))
      .status,
  ).toBe(403);
  const all = await ask("business.register", dm);
  expect(all.records).toHaveLength(2);
  expect(all.records[0].place).toBe("Damocles · I5");
  const { id, revision, characterId } = all.records.find(
    (r: Row) => r.name === "Tavern",
  );
  const edit = {
    ...dm,
    id,
    revision,
    characterId,
    commandId: "edit",
    rate: { ...rate, net: 12000 },
  };
  await ask("business.update", edit);
  expect(
    (await versioned("business.update", { ...edit, commandId: "again" }))
      .status,
  ).toBe(409);
  const now = new Date(),
    next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 15));
  if (closedMonth(next) === closedMonth())
    next.setUTCMonth(next.getUTCMonth() + 1);
  expect(await settleEnterprises(env.DB, now)).toBe(0);
  expect(await settleEnterprises(env.DB, next)).toBe(0);
  expect(await settleEnterprises(env.DB, next)).toBe(0);
  const businesses = (await read()).businesses;
  expect(businesses).toMatchObject([
    { name: "Inn", balance: 1533 },
    { name: "Tavern", balance: 12000 },
  ]);
  const collect = {
    ...player.base,
    id: businesses[0].id,
    revision: businesses[0].revision,
    amount: 1533,
    commandId: "take",
  };
  expect((await ask("business.collect", collect)).collected).toBe(1533);
  await ask("business.collect", collect);
  expect((await read()).businesses).toMatchObject([
    { balance: 0 },
    { balance: 12000 },
  ]);
  expect(
    sqlite
      .prepare(
        "SELECT gp,sp,cp FROM account_totals JOIN finance_accounts f ON f.id=account_id WHERE f.kind='character' AND f.entity_id=?",
      )
      .get(characterId),
  ).toMatchObject({ gp: 17, sp: 13, cp: 3 });
  await ask("world.move", {
    ...dm,
    characterId,
    operation: "place",
    expectedVersion: 1,
    commandId: "away",
    target: { hexId: "damocles/M4" },
  });
  expect(
    (
      await versioned("business.collect", {
        ...collect,
        id,
        revision: businesses[1].revision,
        amount: 12000,
        commandId: "remote",
      })
    ).status,
  ).toBe(403);
  const delivery = {
    ...collect,
    id: businesses[1].id,
    revision: businesses[1].revision,
    amount: 9000,
    destination: "purse",
    commandId: "send-proceeds",
  };
  const invalid = await versioned("business.collect", {
    ...delivery,
    destination: "not-owned",
  });
  expect(invalid.status).toBe(403);
  const received = await ask("business.collect", delivery);
  expect(received).toMatchObject({ collected: 8100, fee: 900 });
  expect(await ask("business.collect", delivery)).toEqual(received);
  expect(
    (
      await versioned("business.collect", {
        ...delivery,
        commandId: "again-transfer",
      })
    ).status,
  ).toBe(409);
  expect(
    sqlite
      .prepare(
        "SELECT gp,sp,cp FROM account_totals JOIN finance_accounts f ON f.id=account_id WHERE f.kind='character' AND f.entity_id=?",
      )
      .get(characterId),
  ).toMatchObject({ gp: 57, sp: 23, cp: 3 });
  const remaining = await read();
  expect(remaining.businesses[1].balance).toBe(3000);
  const [target] = remaining.treasuries;
  expect(target).toBeDefined();
  const total = () =>
    sqlite
      .prepare(
        "SELECT gp*200+sp*10+pp*1000+cp value FROM account_totals WHERE account_id=?",
      )
      .get(target.id)?.value ?? 0;
  const before = Number(total());
  const toTreasury = {
    ...delivery,
    destination: target.id,
    commandId: "send-treasury",
    revision: remaining.businesses[1].revision,
    amount: 3000,
  };
  expect(await ask("business.collect", toTreasury)).toMatchObject({
    fee: 300,
    collected: 2700,
  });
  expect(total()).toBe(before + 2700);
  expect((await read()).businesses[1].balance).toBe(0);
});
it("10.11 refuses ended negotiations and grants land without conveying the establishment or revealing terrain", async () => {
  const { pc, referee, start } = await chatVisit();
  await versioned("chat.send", start);
  const turn = { ...referee, revision: 1 };
  const options = await versioned("chat.properties", turn);
  expect(options.status, JSON.stringify(options.data)).toBe(200);
  const code = options.data.vacant[0];
  const req = {
    ...turn,
    plan: { kind: "land", name: "Brook", code, terms: "A royal charter" },
  };
  const preview = await versioned("chat.grantPreview", req);
  const submit = { ...req, stamp: preview.data.stamp, commandId: "land" };
  const ok = await versioned("chat.grant", submit);
  expect(ok.status, JSON.stringify(ok.data)).toBe(200);
  expect((await versioned("chat.grant", submit)).status).toBe(200);
  expect(
    sqlite
      .prepare(
        "SELECT count(*) n FROM geo_holding_control WHERE hex_id=? AND character_id=?",
      )
      .get("damocles/" + code, pc.characterId),
  ).toMatchObject({ n: 61 });
  const sale = {
    ...turn,
    revision: 2,
    plan: {
      kind: "business",
      terms: "A sale",
      rate: options.data.business.rate,
    },
  };
  const quote = await versioned("chat.grantPreview", sale);
  expect(quote.status).toBe(200);
  expect(
    (
      await versioned("chat.send", {
        ...referee,
        expectedRevision: 2,
        kind: "resolve",
        body: "No sale",
        commandId: "close",
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await versioned("chat.grant", {
        ...sale,
        stamp: quote.data.stamp,
        commandId: "refused",
      })
    ).status,
  ).toBe(409);
  expect(
    sqlite.prepare("SELECT count(*) n FROM enterprise_deeds").get(),
  ).toMatchObject({ n: 0 });
});
async function secondVisitor(referee: { sessionToken: string }) {
  const characterId = "other-character",
    sessionToken = await signin("other");
  const hexId = "damocles/I5";
  expect(
    (
      await call("world.move", {
        sessionToken: referee.sessionToken,
        characterId,
        operation: "place",
        expectedVersion: 0,
        commandId: "second-visit",
        target: { hexId, siteId: "printed/I5" },
      })
    ).status,
  ).toBe(200);
  const base = { sessionToken, characterId };
  const local = await call("world.local", { ...base, hexId, visit: 1 });
  const entry = {
    ...base,
    at: {
      hexId,
      visit: 1,
      key: local.data.settlements[0].key,
      serviceId: "tavern",
    },
  };
  const thread = (await versioned("chat.read", entry)).data.thread;
  const ask = await versioned("chat.send", {
    ...entry,
    thread,
    kind: "say",
    expectedRevision: 0,
    body: "May we negotiate?",
    commandId: "second-question",
  });
  expect(ask.status, JSON.stringify(ask.data)).toBe(200);
  return { base, turn: { ...referee, thread, characterId, revision: 1 } };
}
it.each([true, false])(
  "10.11 conveys a business, including the previous earnings only by agreement (%s)",
  async (includeBalance) => {
    const { start, referee, player } = await chatVisit();
    await versioned("chat.send", start);
    const { base, turn } = await secondVisitor(referee);
    const transfer = async (visitor: Row, include: boolean) => {
      const sale = {
        ...visitor,
        plan: {
          kind: "business",
          terms: "Paid by hand",
          includeBalance: include,
          rate: { gross: 9000, costs: 1000, share: 100 },
        },
      };
      const quote = await versioned("chat.grantPreview", sale);
      expect(quote.status, JSON.stringify(quote.data)).toBe(200);
      const result = await versioned("chat.grant", {
        ...sale,
        stamp: quote.data.stamp,
        commandId: crypto.randomUUID(),
      });
      expect(result.status, JSON.stringify(result.data)).toBe(200);
    };
    await transfer({ ...referee, revision: 1 }, false);
    const future = new Date();
    future.setUTCMonth(future.getUTCMonth() + 1, 15);
    if (closedMonth(future) === closedMonth())
      future.setUTCMonth(future.getUTCMonth() + 1);
    expect(await settleEnterprises(env.DB, future)).toBe(0);
    const list = async (request: Row) =>
      (await versioned("business.list", request)).data.businesses;
    const [seller] = await list(player.base);
    expect(seller.balance).toBe(8000);
    expect((await versioned("chat.properties", turn)).data.business.owner).toBe(
      "Test player",
    );
    await transfer(turn, includeBalance);
    expect(await list(base)).toMatchObject([
      { former: false, balance: includeBalance ? 8000 : 0 },
    ]);
    expect(await list(player.base)).toMatchObject(
      includeBalance ? [] : [{ former: true, balance: 8000, monthly: 0 }],
    );
    const pickup = await versioned("business.collect", {
      ...player.base,
      id: seller.id,
      revision: seller.revision,
      amount: 8000,
      commandId: "former",
    });
    expect(pickup.status, JSON.stringify(pickup.data)).toBe(
      includeBalance ? 403 : 200,
    );
    expect(await list(player.base)).toEqual([]);
  },
);
it("10.11 grants an occupied parcel to the visitor after preview without taking coins or transferring the rest", async () => {
  const { referee } = await chatVisit();
  const { turn } = await secondVisitor(referee);
  sqlite.exec(
    "INSERT INTO geo_local_maps(hex_id) VALUES('damocles/M4'); INSERT INTO geo_territories VALUES('territory','damocles/M4')",
  );
  const existing = (await versioned("chat.properties", turn)).data.land.find(
    (x: Row) => x.id === "territory",
  );
  expect(existing.owner).toBe("Test player");
  const { thread, revision, characterId, sessionToken } = turn;
  const request = {
    sessionToken,
    territoryId: existing.id,
    plan: {
      mode: "transfer",
      target: characterId,
      cells: ["4.4"],
      reason: "Special event",
      event: { thread, revision, terms: "Land awarded" },
    },
  };
  const preview = await versioned("world.controlPreview", request);
  expect(preview.status, JSON.stringify(preview.data)).toBe(200);
  expect(preview.data.effect.summary).toContain("Test player");
  const input = { ...request, commandId: "award", stamp: preview.data.stamp };
  const grant = await versioned("world.control", input);
  expect(grant.status, JSON.stringify(grant.data)).toBe(200);
  expect((await versioned("world.control", input)).data).toEqual(grant.data);
  expect(
    sqlite
      .prepare(
        "SELECT count(*) n FROM geo_holding_control WHERE territory_id='territory'",
      )
      .get(),
  ).toMatchObject({ n: 60 });
  expect(
    sqlite
      .prepare(
        "SELECT character_id FROM geo_holding_control WHERE cell_key='4.4' AND hex_id='damocles/M4'",
      )
      .get(),
  ).toMatchObject({ character_id: characterId });
  expect(
    sqlite
      .prepare(
        "SELECT count(*) n FROM geo_dialogue_lines WHERE thread=? AND body LIKE '%Land awarded%'",
      )
      .get(thread),
  ).toMatchObject({ n: 1 });
});
it("08.17 routes one request to the right DM queue, preserves private notes and keeps chat separate from mail, money and time", async () => {
  const { pc, referee, start, reply, player } = await chatVisit();
  const queue = async () =>
    (
      await versioned("decisions.list", {
        sessionToken: referee.sessionToken,
        filter: "chat",
      })
    ).data;
  const badge = async (sessionToken: string) =>
    (await versioned("chat.list", { sessionToken, view: "badge" })).data;
  const count = () =>
    sqlite.prepare("SELECT count(*) n FROM mail_messages").get();
  const initial = count();
  expect((await queue()).items).toEqual([]);
  const sent = await versioned("chat.send", start);
  expect(sent.status, JSON.stringify(sent.data)).toBe(200);
  expect((await versioned("chat.send", start)).data.revision).toBe(1);
  expect(
    (await versioned("chat.send", { ...start, body: "Different question" }))
      .status,
  ).toBe(409);
  expect((await queue()).items).toMatchObject([
    {
      thread: pc.thread,
      characterId: pc.characterId,
      title: "Service request · Tavern · Damocles · I5 · Bram Reed",
    },
  ]);
  expect(await badge(referee.sessionToken)).toMatchObject({
    unread: 1,
    active: 1,
  });
  expect((await versioned("chat.read", referee)).data.lines).toMatchObject([
    { body: start.body, fromPlayer: true },
  ]);
  expect(
    (await versioned("chat.seen", { ...referee, revision: 1 })).status,
  ).toBe(200);
  expect((await queue()).counts.chat).toBe(1);
  expect(await badge(referee.sessionToken)).toMatchObject({ unread: 0 });
  const answer = await versioned("chat.send", reply);
  expect(answer.status, JSON.stringify(answer.data)).toBe(200);
  expect(
    (await versioned("chat.send", { ...reply, commandId: "duplicate" })).status,
  ).toBe(409);
  expect((await queue()).items).toEqual([]);
  expect(await badge(pc.sessionToken)).toMatchObject({ unread: 1, active: 1 });
  const guest = (await versioned("chat.read", pc)).data;
  expect(guest.lines).toMatchObject([
    { body: start.body },
    { body: reply.body, fromPlayer: false },
  ]);
  expect(JSON.stringify(guest)).not.toMatch(/private plans|Never expose/);
  expect((await versioned("chat.read", referee)).data.lines[1].note).toBe(
    reply.note,
  );
  expect((await versioned("chat.seen", { ...pc, revision: 3 })).status).toBe(
    400,
  );
  await versioned("chat.seen", { ...pc, revision: 2 });
  await versioned("chat.seen", { ...pc, revision: 1 });
  expect(await badge(pc.sessionToken)).toMatchObject({ unread: 0 });
  expect(count()).toEqual(initial);
  expect((await player.read()).data.balance.gp).toBe(10);
  expect((await call("gear.read", player.base)).data.revision).toBe(0);
});
it("08.17 opens the exact establishment's private bio for the DM and verified personal lookup only", async () => {
  const { pc, referee, start, reply, entry, visit } = await chatVisit();
  const visitor = await versioned("world.settlement", {
    ...visit,
    characterId: pc.characterId,
    sessionToken: pc.sessionToken,
  });
  expect(visitor.status).toBe(200);
  const services = visitor.data.settlement.entries;
  expect(services.find((e: { id: string }) => e.id === "tavern").npc).toBe(
    "Bram Reed",
  );
  expect(
    services.find((e: { id: string }) => e.id === "inn"),
  ).not.toHaveProperty("npc");
  const privateFields =
    /strangers|apron|shared-voice|profile|private plans|npcName|other establishment|"age"|tendencies|npcId/;
  expect(JSON.stringify(visitor.data)).not.toMatch(privateFields);
  const opening = (await versioned("chat.read", entry)).data;
  expect(opening.npc).toBe("Bram Reed");
  expect(JSON.stringify(opening)).not.toMatch(privateFields);
  expect((await versioned("chat.send", start)).status).toBe(200);
  expect((await versioned("chat.send", reply)).status).toBe(200);
  const details = (await versioned("chat.read", referee)).data;
  expect(details).toMatchObject({
    npc: "Bram Reed",
    location: "I5",
    profile: { age: "43", description: "Wears a blue apron" },
  });
  for (const data of [
    (await versioned("chat.read", entry)).data,
    (await versioned("chat.read", pc)).data,
    (
      await versioned("chat.list", {
        sessionToken: pc.sessionToken,
        view: "active",
      })
    ).data,
  ]) {
    expect((data.items?.[0] ?? data).npc).toBe("Bram Reed");
    expect(JSON.stringify(data)).not.toMatch(privateFields);
  }
  await draftFixture(referee.sessionToken);
  async function lookup(proof: boolean, recordId = pc.thread) {
    const response = await worker.fetch(
      new Request("http://localhost:8788/campaign-bot/lookup", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + key412,
          "Content-Type": "application/json",
          ...(proof ? { "X-Campaign-Proof": crypto.randomUUID() } : {}),
        },
        body: JSON.stringify({
          grantRevision: 1,
          topic: "proprietor",
          recordId,
        }),
      }) as any,
      env,
    );
    return { status: response.status, body: (await response.json()) as any };
  }
  expect((await lookup(false)).status).toBe(403);
  expect((await lookup(true, "missing")).status).toBe(403);
  const result = await lookup(true);
  expect(result.body.data).toMatchObject({
    hexId: "damocles/I5",
    place: "Damocles",
    speaker: "Tavern",
    npc: "Bram Reed",
    profile: details.profile,
  });
  expect(JSON.stringify(result)).not.toMatch(
    /Never expose|other establishment|private plans|Which road/,
  );
});
it("08.17 rejects hidden services, spoofed speakers, stale openings, unauthorized players and remote starts", async () => {
  const { pc, referee, start, entry, visit } = await chatVisit();
  for (const extra of [
    { serviceId: "hidden" },
    { serviceId: "closed" },
    { serviceId: "secret" },
    { key: "stale" },
    { visit: 2 },
  ]) {
    expect(
      (await versioned("chat.read", { ...entry, at: { ...visit, ...extra } }))
        .status,
    ).toBe(403);
  }
  for (const extra of [
    { kind: "reply" },
    { note: "secret" },
    { body: " " },
    { body: "x".repeat(2001) },
  ])
    expect((await versioned("chat.send", { ...start, ...extra })).status).toBe(
      400,
    );
  expect(
    (
      await versioned("chat.send", {
        ...start,
        at: { ...visit, serviceId: "stall" },
      })
    ).status,
  ).toBe(409);
  expect((await versioned("chat.send", start)).status).toBe(200);
  const other = await signin("other");
  expect(
    (await versioned("chat.read", { ...pc, sessionToken: other })).status,
  ).toBe(403);
  expect(
    (await versioned("chat.list", { view: "active", sessionToken: other })).data
      .items,
  ).toEqual([]);
  const meeting = (await versioned("chat.read", pc)).data.meeting;
  expect(meeting).toMatch(/2E \d+ · \d\d:\d\d/);
  const move = await call("world.move", {
    sessionToken: referee.sessionToken,
    characterId: pc.characterId,
    operation: "place",
    expectedVersion: 1,
    commandId: "exit",
    target: { hexId: "damocles/F5" },
  });
  expect(move.status).toBe(200);
  expect(
    (await versioned("chat.send", { ...start, commandId: "restart" })).status,
  ).toBe(403);
  expect(
    (
      await versioned("chat.send", {
        ...start,
        at: undefined,
        expectedRevision: 1,
        commandId: "remote",
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await versioned("chat.send", {
        ...pc,
        kind: "say",
        expectedRevision: 1,
        commandId: "follow",
        body: "The north road.",
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await versioned("chat.send", {
        ...referee,
        kind: "defer",
        expectedRevision: 2,
        commandId: "defer",
        body: "We will settle this at the table.",
      })
    ).status,
  ).toBe(200);
  expect((await versioned("chat.read", referee)).data.meeting).toBe(meeting);
  const resolve = {
    ...referee,
    kind: "resolve",
    expectedRevision: 3,
    body: "Meet the guide at dawn.",
    commandId: "resolve",
  };
  expect((await versioned("chat.send", resolve)).status).toBe(200);
  expect(
    (
      await versioned("chat.list", {
        view: "active",
        sessionToken: pc.sessionToken,
      })
    ).data.active,
  ).toBe(0);
  expect(
    (
      await versioned("chat.list", {
        view: "past",
        sessionToken: pc.sessionToken,
      })
    ).data.items,
  ).toMatchObject([{ thread: pc.thread, unread: true }]);
  expect(
    (
      await versioned("chat.send", {
        ...pc,
        kind: "say",
        expectedRevision: 4,
        body: "More",
        commandId: "more",
      })
    ).status,
  ).toBe(409);
});
it("08.17 pages long exchanges, handles simultaneous answers and separates one DM's note from the other", async () => {
  const { start, reply, referee, pc } = await chatVisit();
  sqlite.exec("UPDATE players SET role='dm' WHERE id='other'");
  const second = { ...referee, sessionToken: await signin("other") };
  expect((await versioned("chat.send", start)).status).toBe(200);
  const attempts = await Promise.all(
    [
      reply,
      { ...reply, ...second, commandId: "second", note: "Another note" },
    ].map((action) => versioned("chat.send", action)),
  );
  expect(attempts.map((r) => r.status).sort()).toEqual([200, 409]);
  const winner = attempts[0].status === 200 ? referee : second;
  const loser = winner === second ? referee : second;
  const page = await versioned("chat.read", loser);
  expect(page.data.answeredByOther).toBe(true);
  expect(page.data.lines[1].note).toBeUndefined();
  expect(
    (
      await versioned("chat.send", {
        ...reply,
        ...loser,
        commandId: "second-again",
        expectedRevision: 2,
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await versioned("chat.send", {
        ...reply,
        ...winner,
        commandId: "follow-up",
        expectedRevision: 2,
        kind: "reply",
      })
    ).status,
  ).toBe(200);
  for (let i = 3; i < 33; i++) {
    const sent = await versioned("chat.send", {
      ...pc,
      body: "Line " + i,
      kind: "say",
      expectedRevision: i,
      commandId: "line-" + i,
    });
    expect(sent.status).toBe(200);
  }
  const latest = (await versioned("chat.read", pc)).data;
  expect(latest.lines).toHaveLength(30);
  expect(latest.more).toBe(true);
  const first = (
    await versioned("chat.read", { ...pc, before: latest.lines[0].revision })
  ).data;
  expect(first.lines.map((r: { revision: number }) => r.revision)).toEqual([
    1, 2, 3,
  ]);
  expect(first.more).toBe(false);
  expect(
    (await versioned("chat.read", { ...pc, since: 33 })).data.unchanged,
  ).toBe(true);
  expect(
    (
      await versioned("chat.list", {
        sessionToken: referee.sessionToken,
        view: "active",
      })
    ).data.items,
  ).toHaveLength(1);
});
it("08.17 pins the directory revision at commit and supports a fresh chat after either side ends the previous one", async () => {
  const { pc, entry, start } = await chatVisit();
  expect((await versioned("chat.send", start)).status).toBe(200);
  expect(
    (
      await versioned("chat.send", {
        ...pc,
        kind: "end",
        expectedRevision: 1,
        commandId: "stop",
        body: "",
      })
    ).status,
  ).toBe(200);
  const next = (await versioned("chat.read", entry)).data;
  expect(next.thread).not.toBe(pc.thread);
  const past = (
    await versioned("chat.list", {
      sessionToken: pc.sessionToken,
      view: "past",
    })
  ).data;
  expect(past.items[0].npc).toBe("Bram Reed");
  expect(JSON.stringify(past)).not.toMatch(
    /profile|strangers|apron|shared-voice/,
  );
  expect(next.lines).toEqual([]);
  beforeCommit(() =>
    sqlite.exec(
      "INSERT INTO geo_directory_revisions(site_id,version,actor_id,command_id,details) SELECT site_id,2,actor_id,'close',json_set(details,'$.panorama.open',0) FROM geo_directory_revisions WHERE site_id='printed/I5'",
    ),
  );
  expect(
    (
      await versioned("chat.send", {
        ...start,
        thread: next.thread,
        commandId: "stale",
      })
    ).status,
  ).toBe(403);
  expect(
    sqlite.prepare("SELECT count(*) n FROM geo_dialogue_lines").get(),
  ).toMatchObject({ n: 2 });
});
it("10.12i recalculates missing trades, invalidates old offers and leaves explicit inventories alone", async () => {
  const { player, at, select, save, details } = await provisionerVisit();
  const dagger = { ...select, itemId: "e030" };
  const quote = await versioned("world.quote", dagger);
  expect(quote.status).toBe(200);
  const entries = [
    ...details.panorama.entries,
    { id: "smith", type: "Smithy", stock: [] },
    { id: "exception", type: "Provisioner", stock: ["e007"] },
  ];
  expect(
    (await save(1, { ...details, panorama: { ...details.panorama, entries } }))
      .status,
  ).toBe(200);
  const { hexId, visit } = at;
  const key = (await call("world.local", { ...player.base, hexId, visit })).data
    .settlements[0].key;
  expect(
    (
      await versioned("world.purchase", {
        ...dagger,
        quoteId: quote.data.quoteId,
        commandId: "old-sale",
      })
    ).status,
  ).toBeGreaterThanOrEqual(400);
  expect((await versioned("world.quote", { ...dagger, key })).status).toBe(400);
  expect(
    (await versioned("world.shop", { ...at, key, serviceId: "exception" })).data
      .stock,
  ).toMatchObject([{ id: "e007" }]);
  expect(
    (await versioned("world.shop", { ...at, key, serviceId: "smith" })).data
      .stock,
  ).toEqual([]);
  expect((await player.read()).data.balance.gp).toBe(10);
});
it("09.8 buys a wagon once at the stable and keeps the draft horse separate", async () => {
  const { player, select } = await provisionerVisit();
  expect((await player.post(1, "income", { amount: 200 })).status).toBe(200);
  const buy = async (itemId: string, price: number) => {
    const pick = { ...select, serviceId: "stable", itemId };
    const q = await versioned("world.quote", pick);
    expect(q.status, JSON.stringify(q.data)).toBe(200);
    expect(q.data.amount).toBe(price);
    const command = {
      ...pick,
      quoteId: q.data.quoteId,
      commandId: crypto.randomUUID(),
    };
    const sold = await versioned("world.purchase", command);
    expect(sold.status, JSON.stringify(sold.data)).toBe(200);
    expect((await versioned("world.purchase", command)).data).toEqual(
      sold.data,
    );
  };
  await buy("wagon", 150);
  await buy("e090", 30);
  const show = await versioned("world.transport", player.base);
  expect(show.status, JSON.stringify(show.data)).toBe(200);
  expect(show.data.wagons).toMatchObject([
    { owner: true, here: true, location: "I5 · Damocles", used: 0 },
  ]);
  expect(show.data.animals).toMatchObject([{ breed: "Draft horse" }]);
  expect(show.data.balance.gp).toBe(30);
  expect((await call("gear.read", player.base)).data.items).toHaveLength(1);
});
it("08.16 checks the actual shop, stock, visitor, purse and quantity on reads and writes", async () => {
  const { at, select, buy, player, save, details, dm } =
    await provisionerVisit();
  const shop = async (extra = {}) =>
    versioned("world.shop", { ...at, ...extra });
  const result = await shop();
  expect(result.data.stock).toEqual(
    expect.arrayContaining(
      ["e016", "e024", "e029", "e058", "e123", "e124", "e138"].map((id) =>
        expect.objectContaining({ id }),
      ),
    ),
  );
  for (const itemId of [
    "e007",
    "e020",
    "e063",
    "e090",
    "e129",
    "e136",
    "e148",
    "e156",
    "wagon",
  ]) {
    expect(result.data.stock.map((e: { id: string }) => e.id)).not.toContain(
      itemId,
    );
    expect((await versioned("world.quote", { ...select, itemId })).status).toBe(
      400,
    );
  }
  expect((await shop({ serviceId: "empty" })).data.stock).toEqual([]);
  expect((await shop({ serviceId: "rope" })).data.stock).toHaveLength(1);
  for (const extra of [
    { serviceId: "tavern" },
    { serviceId: "closed" },
    { serviceId: "hidden" },
    { serviceId: "invented" },
    { visit: 2 },
    { key: "wrong" },
    { sessionToken: dm },
    { characterId: "other-character" },
  ]) {
    expect((await shop(extra)).status).toBeGreaterThanOrEqual(400);
    expect(
      (await versioned("world.purchase", { ...buy, ...extra })).status,
    ).toBeGreaterThanOrEqual(400);
  }
  for (const extra of [
    { itemId: "e020" },
    { serviceId: "rope", itemId: "e016" },
    { quantity: 0 },
    { quantity: 0.5 },
    { quantity: 100000 },
    { itemId: "e007" },
    { accountId: "territory" },
  ]) {
    expect(
      (await versioned("world.quote", { ...select, ...extra })).status,
    ).toBeGreaterThanOrEqual(400);
  }
  for (const extra of [
    { itemId: "e016" },
    { quantity: 2 },
    { serviceId: "rope" },
    { quoteId: "fake" },
  ])
    expect(
      (await versioned("world.purchase", { ...buy, ...extra })).status,
    ).toBe(409);
  for (const e of [
    { type: "Tavern", stock: [] },
    { type: "Provisioner", stock: ["e020"] },
    { type: "Provisioner", stock: ["e007", "e007"] },
  ]) {
    expect(
      (
        await save(1, {
          ...details,
          panorama: { ...details.panorama, entries: [{ id: "stall", ...e }] },
        })
      ).status,
    ).toBe(400);
  }
  expect(
    (
      await save(1, {
        ...details,
        panorama: { ...details.panorama, open: false },
      })
    ).status,
  ).toBe(200);
  expect((await versioned("world.purchase", buy)).status).toBe(403);
  expect((await player.read()).data.balance.gp).toBe(10);
  expect((await call("gear.read", player.base)).data.revision).toBe(0);
});
it("08.16 makes change, charges once, records the source and restores the delivered gear", async () => {
  const { player, buy, quote, select } = await provisionerVisit();
  expect(quote).toMatchObject({
    amount: 4,
    coin: "sp",
    remaining: { gp: 9, sp: 16 },
    before: { weight: 10 },
    after: { weight: 100 },
  });
  sqlite.exec(
    "CREATE TRIGGER fail_shop BEFORE INSERT ON gear_events BEGIN SELECT raise(ABORT,'test'); END",
  );
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(
      (await versioned("world.purchase", buy)).status,
    ).toBeGreaterThanOrEqual(400);
  } finally {
    error.mockRestore();
    sqlite.exec("DROP TRIGGER fail_shop");
  }
  expect((await player.read()).data.balance.gp).toBe(10);
  const first = await versioned("world.purchase", buy);
  expect(first.status, JSON.stringify(first.data)).toBe(200);
  expect((await versioned("world.purchase", buy)).data.transactionId).toBe(
    first.data.transactionId,
  );
  expect(
    (await versioned("world.purchase", { ...buy, quantity: 2 })).status,
  ).toBe(409);
  expect(
    (await versioned("world.purchase", { ...buy, commandId: "repeat" })).status,
  ).toBe(409);
  const ledger = (await player.read()).data;
  expect(ledger.transactions[0]).toMatchObject({
    transactionId: first.data.transactionId,
    note: "The Copper Bell · Damocles",
    trace: { category: "purchase" },
    coins: { gp: -1, sp: 16 },
  });
  expect(ledger.balance).toEqual(quote.remaining);
  expect((await call("gear.read", player.base)).data).toMatchObject({
    purse: 25,
    revision: 1,
    items: [
      {
        id: first.data.transactionId,
        weight: 75,
        purchase: { price: 4, coin: "sp", entry: 2 },
      },
    ],
  });
  const arrows = { ...select, itemId: "e016", quantity: 2 };
  const pack = (await versioned("world.quote", arrows)).data;
  expect(pack.delivery).toContain("24 ×");
  expect(
    (
      await versioned("world.purchase", {
        ...arrows,
        quoteId: pack.quoteId,
        commandId: "ammo",
      })
    ).status,
  ).toBe(200);
  expect((await call("gear.read", player.base)).data.items[1].quantity).toBe(
    24,
  );
  const hash = sqlite
    .prepare(
      "SELECT payload_hash FROM command_receipts WHERE mutation_id='buy-rope'",
    )
    .get()!.payload_hash;
  expect(
    (
      await versioned("recovery.check", {
        ...player.base,
        reference: buy.commandId,
        requestHash: hash,
        originalAction: "world.purchase",
      })
    ).data.confirmed,
  ).toBe(true);
});
it("08.16 rejects an old quote after a gear edit and replays a receipt after leaving", async () => {
  const { player, select, buy, dm } = await provisionerVisit();
  const { characterId } = player.base;
  const edit = await versioned("gear.change", {
    ...player.base,
    commandId: "pack",
    expectedRevision: 0,
    change: {
      kind: "add",
      item: {
        name: "Spare kit",
        location: "carried",
        quantity: 1,
        weight: 50,
        kind: "Gear",
        bulk: 0,
        magic: 0,
        notes: "",
      },
    },
  });
  expect(edit.status).toBe(200);
  expect((await versioned("world.purchase", buy)).status).toBe(409);
  expect((await player.read()).data.balance.gp).toBe(10);
  const current = (await versioned("world.quote", select)).data;
  expect(current.after.weight).toBe(150);
  const updated = {
    ...buy,
    quoteId: current.quoteId,
    commandId: "second-offer",
  };
  const receipt = await versioned("world.purchase", updated);
  expect(receipt.status).toBe(200);
  expect(
    (
      await call("world.move", {
        sessionToken: dm,
        characterId,
        operation: "place",
        expectedVersion: 1,
        commandId: "exit",
        target: { hexId: "damocles/F5" },
      })
    ).status,
  ).toBe(200);
  expect((await versioned("world.purchase", updated)).data.transactionId).toBe(
    receipt.data.transactionId,
  );
  expect(
    (await versioned("world.purchase", { ...updated, commandId: "another" }))
      .status,
  ).toBe(403);
  expect((await call("gear.read", player.base)).data.revision).toBe(2);
});
it("08.16 keeps location notes private and exact across multiple stashes and intermittent retries", async () => {
  const { player: wallet, at } = await provisionerVisit(true, 6),
    other = await signin("other");
  await wallet.post(1, "income", { amount: 3, coin: "sp" });
  const list = async () => (await versioned("gear.storage", wallet.base)).data;
  const initial = await list();
  const move = {
    ...at,
    serviceId: "bank",
    commandId: "first",
    direction: "store",
    location: "Old gate",
    coins: { pp: 0, gp: 2, sp: 1, cp: 0 },
    revision: initial.revision,
    accountId: initial.accountId,
  };
  const post = (overrides = {}) =>
    versioned("gear.moveCoins", { ...move, ...overrides });
  expect((await post()).status).toBe(200);
  expect((await post({ commandId: "second", location: "Inn" })).status).toBe(
    409,
  );
  expect(
    (
      await post({
        commandId: "second",
        location: "Inn",
        revision: initial.revision + 1,
      })
    ).status,
  ).toBe(200);
  expect((await list()).locations).toHaveLength(2);
  expect((await post()).status).toBe(200);
  expect((await list()).balance).toEqual({ pp: 0, gp: 2, sp: 1, cp: 0 });
  const denied = await versioned("gear.storage", {
    ...wallet.base,
    sessionToken: other,
  });
  expect(denied.status).toBe(403);
  expect(JSON.stringify(denied.data)).not.toContain("Old gate");
  const stashId = sqlite
    .prepare("SELECT id FROM finance_accounts WHERE slot='storage:old gate'")
    .get()!.id;
  expect(
    (await post({ accountId: stashId, commandId: "wrong-slot", revision: 1 }))
      .status,
  ).toBe(403);
  expect((await wallet.post(4, "reverse", { id: 3 })).status).toBe(409);
  expect((await call("gear.read", wallet.base)).data.purse).toBe(3);
});
it("08.16 rolls back a sale on departure during payment", async () => {
  const { player, buy } = await provisionerVisit();
  beforeCommit(() =>
    sqlite.exec(
      "INSERT INTO geo_movements(character_id,version,actor_id,command_id,request_hash,operation,hex_id) VALUES ('player-character',2,'dm','leave-shop',hex(zeroblob(32)),'place','damocles/F5')",
    ),
  );
  expect((await versioned("world.purchase", buy)).status).toBe(403);
  expect((await player.read()).data.balance.gp).toBe(10);
  expect((await call("gear.read", player.base)).data.revision).toBe(0);
});
it("08.16 isolates separately noted coins, prevents spending or double retrieval, and invalidates old prices", async () => {
  const { player, buy, select, at } = await provisionerVisit(true);
  const list = async () => (await versioned("gear.storage", player.base)).data;
  const initial = await list();
  const coins = { pp: 0, gp: 8, sp: 0, cp: 0 };
  const move = {
    ...at,
    serviceId: "bank",
    commandId: "store",
    accountId: initial.accountId,
    revision: initial.revision,
    direction: "store",
    coins,
    location: "Vault under the stairs",
  };
  const post = (extra = {}) =>
    versioned("gear.moveCoins", { ...move, ...extra });
  for (const extra of [
    { coins: { ...coins, sp: 1 } },
    { location: " " },
    { coins: { ...coins, gp: -1 } },
    { coins: { gp: 1 } },
    { direction: "retrieve" },
    { accountId: "other" },
  ]) {
    expect((await post(extra)).status).toBeGreaterThanOrEqual(400);
  }
  const first = await post();
  expect(first.status, JSON.stringify(first.data)).toBe(200);
  expect((await post()).data.transferId).toBe(first.data.transferId);
  expect((await post({ location: "Tower" })).status).toBe(409);
  expect((await list()).locations).toEqual([
    { location: move.location, balance: coins },
  ]);
  expect((await call("gear.read", player.base)).data.purse).toBe(2);
  expect((await versioned("world.purchase", buy)).status).toBe(409);
  expect(
    (await versioned("world.quote", { ...select, itemId: "e138" })).status,
  ).toBe(409);
  expect(
    (await player.read()).data.accounts.filter(
      (a: { kind: string }) => a.kind === "character",
    ),
  ).toHaveLength(1);
  const take = {
    commandId: "take",
    revision: initial.revision + 1,
    direction: "retrieve",
    location: move.location.toUpperCase(),
  };
  expect((await post({ ...take, coins: { ...coins, gp: 9 } })).status).toBe(
    409,
  );
  expect((await post(take)).status).toBe(200);
  expect((await post(take)).status).toBe(200);
  expect((await list()).locations).toEqual([]);
  expect((await call("gear.read", player.base)).data.purse).toBe(10);
  expect((await player.read()).data.balance.gp).toBe(10);
});
it("08.16 lets only the verified personal bot change one shop, undo it, and preserve all other details", async () => {
  const { dm, details, siteId, buy } = await provisionerVisit();
  await draftFixture(dm);
  const tool = async (args: object, proof = true) => {
    const response = await worker.fetch(
      new Request("http://localhost:8788/campaign-bot/mcp", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + key412,
          "Content-Type": "application/json",
          ...(proof ? { "X-Campaign-Proof": crypto.randomUUID() } : {}),
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: {
            name: "provisionerStock",
            arguments: { grantRevision: 1, ...args },
          },
        }),
      }) as any,
      env,
    );
    const body = (await response.json()) as any;
    return body.result ?? body;
  };
  const list = { operation: "list", hexId: details.hexId };
  const replace = {
    operation: "replace",
    expectedVersion: 1,
    siteId,
    serviceId: "stall",
    stock: ["e144", "e016"],
  };
  expect((await tool(replace, false)).isError).toBe(true);
  expect((await tool({ ...replace, stock: ["e020"] })).isError).toBe(true);
  expect((await tool({ ...replace, serviceId: "tavern" })).isError).toBe(true);
  expect((await tool({ ...replace, open: true })).isError).toBe(true);
  const shops = (await tool(list)).structuredContent;
  expect(JSON.stringify(shops)).not.toContain("Never expose");
  expect(shops.shops[0].inherited).toBe(true);
  expect(shops.defaults.Stable).toContain("wagon");
  expect(shops.defaults.Provisioner).not.toContain("wagon");
  expect(shops.shops[0].stock).toContain("e030");
  expect(shops.shops[0].stock).not.toContain("e136");
  expect(shops.shops[0].stock).toEqual(shops.shops[0].localDefault);
  expect(
    shops.shops.find((s: { serviceId: string }) => s.serviceId === "stable"),
  ).toMatchObject({ inherited: true, stock: shops.defaults.Stable });
  expect(
    shops.shops.find((s: { serviceId: string }) => s.serviceId === "empty"),
  ).toMatchObject({ inherited: false, stock: [] });
  expect((await tool(replace)).structuredContent.version).toBe(2);
  expect((await tool(replace)).structuredContent.version).toBe(2);
  expect((await tool({ ...replace, stock: ["e103"] })).isError).toBe(true);
  expect((await versioned("world.purchase", buy)).status).toBe(403);
  const changed = (await tool(list)).structuredContent;
  expect(changed.shops[0].stock).toEqual(["e144", "e016"]);
  expect(
    changed.shops.find((s: { serviceId: string }) => s.serviceId === "rope")
      .stock,
  ).toEqual(["e124"]);
  expect(
    (
      await tool({
        operation: "reset",
        expectedVersion: 2,
        siteId,
        serviceId: "stall",
      })
    ).structuredContent.version,
  ).toBe(3);
  const reread = await call("world.sites", { sessionToken: dm, siteId });
  expect(reread.data.sites[0].panorama).toEqual(details.panorama);
  expect(reread.data.sites[0].notes).toBe(details.notes);
});
it("08.15 restricts printed settlement services to a current visit and closes a response racing a departure", async () => {
  const dm = await signin("dm"),
    sessionToken = await signin(),
    characterId = "player-character",
    hexId = "damocles/I5",
    siteId = "printed/I5";
  const details = {
    name: "Referee name",
    hexId,
    kind: "City",
    panorama: {
      open: true,
      culture: "Northern",
      entries: [{ id: "a", type: "Sage" }],
    },
  };
  expect(
    (
      await call("world.site.save", {
        sessionToken: dm,
        expectedVersion: 0,
        commandId: crypto.randomUUID(),
        siteId,
        details,
      })
    ).status,
  ).toBe(200);
  const move = (expectedVersion: number, target: Record<string, string>) =>
    call("world.move", {
      sessionToken: dm,
      characterId,
      expectedVersion,
      operation: "place",
      commandId: crypto.randomUUID(),
      target,
    });
  expect((await move(0, { hexId })).status).toBe(200);
  const args = { sessionToken, hexId, characterId };
  // 14.3 allows the printed settlement from a current regional visit,
  // but that key must not follow the player into a second visit.
  const regional = (await call("world.local", { ...args, visit: 1 })).data;
  expect(regional.settlements).toMatchObject([{ name: "Damocles" }]);
  expect(regional.circle).toBeUndefined();
  expect((await move(1, { hexId, siteId })).status).toBe(200);
  expect(
    (
      await call("world.settlement", {
        ...args,
        visit: 1,
        key: regional.settlements[0].key,
      })
    ).status,
  ).not.toBe(200);
  const door = (await call("world.local", { ...args, visit: 2 })).data
    .settlements[0];
  expect(door.name).toBe("Damocles");
  const view = () =>
    call("world.settlement", { ...args, visit: 2, key: door.key });
  expect((await view()).data.settlement).toMatchObject({
    scene: "City",
    culture: "Northern",
    name: "Damocles",
    entries: [{ type: "Sage" }, { type: "Moneychanger", automatic: true }],
  });
  beforeAccessConfirmation = () =>
    sqlite.exec(
      "INSERT INTO geo_movements(character_id,version,actor_id,command_id,request_hash,operation,hex_id) VALUES ('player-character',3,'dm','end-visit',hex(zeroblob(32)),'place','damocles/F5')",
    );
  const changed = await view();
  expect(changed.status).toBe(403);
  expect(JSON.stringify(changed.data)).not.toMatch(/Sage|Damocles/);
});
it("08.8 validates local map links, blocks stale publication and strips IDs from facts", async () => {
  const sessionToken = await signin("dm"),
    hexId = "damocles/M4",
    cellKey = "4.4";
  const details = {
    hexId,
    cellKey,
    name: "Fir Camp",
    kind: "Camp",
    notes: "secret notes",
  };
  const created = await call("world.site.save", {
    sessionToken,
    details,
    expectedVersion: 0,
    commandId: crypto.randomUUID(),
  });
  const directoryId = created.data.site.id;
  const site = {
    directoryId,
    landmark: "Camp",
    siteName: "Fir Camp",
    access: "private",
  };
  const change = (extra: Record<string, unknown>) =>
    call("world.editor.change", {
      sessionToken,
      hexId,
      expectedVersion: 0,
      operation: "save",
      base: 0,
      ...extra,
    });
  const draft = {
    cells: {
      [cellKey]: {
        terrain: "Forest",
        landmark: "Village",
        siteName: "Holly",
        sites: [site],
      },
    },
  };
  expect((await change({ hexId: "damocles/F5", draft })).status).toBe(409);
  expect(
    (await change({ draft: { cells: { "3.4": site, "4.4": site } } })).status,
  ).toBe(400);
  expect((await change({ draft })).status).toBe(200);
  expect(
    (await change({ operation: "publish", expectedVersion: 1 })).status,
  ).toBe(200);
  const editor = (await call("world.editor", { sessionToken, hexId })).data;
  expect(editor.published.cells[cellKey].sites[0]).toMatchObject(site);
  const facts = JSON.stringify(
    sqlite.prepare("SELECT * FROM geo_sight_facts").all(),
  );
  expect(facts).not.toContain(directoryId);
  expect(facts).not.toContain("secret notes");
  const base = editor.base;
  expect((await change({ draft, base, expectedVersion: 2 })).status).toBe(200);
  expect(
    (
      await call("world.site.save", {
        sessionToken,
        siteId: directoryId,
        details: { ...details, name: "Oak Camp" },
        expectedVersion: 1,
        commandId: crypto.randomUUID(),
      })
    ).status,
  ).toBe(200);
  expect(
    (await change({ operation: "publish", expectedVersion: 3, base })).status,
  ).toBe(409);
  expect(
    (await call("world.editor", { sessionToken, hexId })).data.draft,
  ).toEqual(draft);
});
it("08.2 migrates only unambiguous territories and resolves original records without rewriting them", () => {
  sqlite.close();
  sqlite = testDatabase("0048_campaign_drafts.sql");
  const add = sqlite.prepare(
    "INSERT INTO territories(id,character_id,active,data) VALUES(?,'player-character',?,json_object('hexNumber',?))",
  );
  add.run("other", 1, "AA10");
  add.run("gap", 1, "B3");
  add.run("blank", 1, "");
  add.run("inactive", 0, "N5");
  add.run("first", 1, "F5");
  add.run("duplicate", 1, " f5 ");
  sqlite.exec(`UPDATE territories SET data=json_set(data,'$.hexNumber',' m4 ') WHERE id='territory';
 INSERT INTO records(kind,id,character_id,territory_id,updated_at,data)
 VALUES ('scouting','s','player-character','territory','before','{"hexNumber":"4.4"}'),
 ('scouting','invalid','player-character','territory','before','{"hexNumber":"4.40"}'),
 ('custom','c','player-character','other','before','{"missionLocation":"4.4"}');`);
  const snapshot = () =>
    ["territories", "records", "revisions"].map((table) =>
      sqlite.prepare("SELECT * FROM " + table + " ORDER BY rowid").all(),
    );
  const before = snapshot();
  sqlite.exec(readFileSync("worker/migrations/0049_geography.sql", "utf8"));
  expect(snapshot()).toEqual(before);
  expect(
    sqlite.prepare("SELECT * FROM geo_territories ORDER BY territory_id").all(),
  ).toEqual([
    { territory_id: "other", hex_id: "damocles/AA10" },
    { territory_id: "territory", hex_id: "damocles/M4" },
  ]);
  const targets = () =>
    sqlite
      .prepare(
        "SELECT record_id,hex_id,cell_key FROM geo_legacy_records ORDER BY record_id",
      )
      .all();
  const linked = targets();
  expect(linked).toEqual([
    { record_id: "c", hex_id: "damocles/AA10", cell_key: null },
    { record_id: "hex-0", hex_id: "damocles/M4", cell_key: "4.4" },
    { record_id: "hex-1", hex_id: "damocles/M4", cell_key: "2.0" },
    { record_id: "hex-2", hex_id: "damocles/M4", cell_key: "3.0" },
    { record_id: "invalid", hex_id: "damocles/M4", cell_key: null },
    { record_id: "s", hex_id: "damocles/M4", cell_key: "4.4" },
  ]);
  sqlite.exec(`UPDATE territories SET data=json_set(data,'$.mapFileId','replacement','$.name','Rebuilt','$.hexNumber','AB3') WHERE id='territory';
 UPDATE characters SET player_id='other' WHERE id='player-character';
 UPDATE records SET data=json_set(data,'$.terrain','New terrain') WHERE kind='hex';
 INSERT INTO geo_local_maps(hex_id) VALUES('damocles/M4') ON CONFLICT(hex_id) DO NOTHING;`);
  expect(targets()).toEqual(linked);
  expect(sqlite.prepare("SELECT count(*) n FROM geo_cells").get()?.n).toBe(122);
  expect(sqlite.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
});

it("08.2 separates identical coordinates by campaign, region and parent and keeps sites independent of control", () => {
  const campaignId = sqlite.prepare("SELECT id FROM geo_campaign").get()?.id;
  const otherDB = testDatabase();
  try {
    expect(otherDB.prepare("SELECT id FROM geo_campaign").get()?.id).not.toBe(
      campaignId,
    );
  } finally {
    otherDB.close();
  }
  sqlite.exec(`INSERT INTO geo_regions VALUES('north','eordeweard','North');
 INSERT INTO geo_hexes VALUES('north-1','north','M4',0,1);
 INSERT INTO geo_local_maps(hex_id) VALUES('north-1'),('damocles/M4'),('damocles/F5');
 INSERT INTO geo_sites VALUES('a','north-1','4.4','keep','One'),('b','damocles/M4','4.4','keep','Two'),
 ('c','damocles/F5','4.4','ruin','Three'),('d','damocles/AB3',NULL,'village','Unplaced');
 UPDATE territories SET data=json_set(data,'$.hexNumber','M4');
 INSERT INTO geo_territories VALUES('territory','north-1');`);
  const grid = sqlite
    .prepare("SELECT row_no,slot,cell_key FROM geo_grid")
    .all();
  expect(grid).toHaveLength(61);
  for (const p of grid)
    expect(p.cell_key).toBe(localKey(Number(p.row_no), Number(p.slot)));
  expect(
    sqlite
      .prepare("SELECT count(*) n FROM geo_cells WHERE cell_key='4.4'")
      .get()?.n,
  ).toBe(3);
  expect(
    sqlite
      .prepare("SELECT count(*) n FROM geo_sites WHERE cell_key='4.4'")
      .get()?.n,
  ).toBe(3);
  for (const bad of ["0.0", "4.40", "2", "02.0", "8.8", "4-4", "4.4 "]) {
    expect(() =>
      sqlite.prepare("INSERT INTO geo_cells VALUES('north-1',?)").run(bad),
    ).toThrow();
    expect(() =>
      sqlite.prepare("UPDATE geo_sites SET cell_key=? WHERE id='a'").run(bad),
    ).toThrow();
  }
  for (const bad of ["m4", "M04", "1", "0.4", "M4X", "M0", "A-3"])
    expect(() =>
      sqlite
        .prepare("INSERT INTO geo_hexes VALUES('bad','north',?,0,4)")
        .run(bad),
    ).toThrow();
  expect(() =>
    sqlite.exec("UPDATE geo_sites SET cell_key='4.4' WHERE id='d'"),
  ).toThrow();
  expect(() =>
    sqlite.exec(
      "UPDATE geo_printed_labels SET site_id='a' WHERE hex_id='damocles/AB3'",
    ),
  ).toThrow();
  expect(() =>
    sqlite.exec("DELETE FROM geo_cells WHERE cell_key='4.4'"),
  ).toThrow();
  expect(() =>
    sqlite.exec("UPDATE geo_cells SET cell_key='0.1' WHERE cell_key='0.4'"),
  ).toThrow();
  expect(() =>
    sqlite.exec("INSERT INTO geo_hexes VALUES('collision','north','M4',0,3)"),
  ).toThrow();
  expect(() =>
    sqlite.exec("INSERT INTO geo_hexes VALUES('collision','north','A2',0,1)"),
  ).toThrow();
  sqlite.exec(`DELETE FROM geo_territories;
 UPDATE geo_sites SET name='Renamed' WHERE id='a';
 UPDATE settings SET value='Another name' WHERE key='campaignName';`);
  expect(sqlite.prepare("SELECT id FROM geo_campaign").get()?.id).toBe(
    campaignId,
  );
  expect(sqlite.prepare("SELECT * FROM geo_candidates").all()).toEqual([]);
  expect(
    sqlite.prepare("SELECT * FROM geo_sites WHERE id='a'").get(),
  ).toMatchObject({ hex_id: "north-1", cell_key: "4.4", name: "Renamed" });
});

it("09.2 shares the calendar before PC selection and excludes reminders and technical settings", async () => {
  const player = await signin(),
    dm = await signin("dm");
  const read = (sessionToken: string) =>
    versioned("world.calendar", { sessionToken }, "GET");
  expect((await read("")).status).toBe(401);
  expect((await versioned("world.calendar", { sessionToken: dm })).status).toBe(
    405,
  );
  // The API ignores extra query parameters. No client chooses the current instant.
  const forged = await versioned(
    "world.calendar",
    { sessionToken: player, year: 9999, asOf: 1, zone: "Pacific/Honolulu" },
    "GET",
  );
  expect(forged.data.today.year).not.toBe(9999);
  expect(forged.data.asOf).toBeGreaterThan(1);
  expect(forged.data.calendar.zone).toBe("America/New_York");
  sqlite.exec(`INSERT INTO settings VALUES('campaignTimeZone','Pacific/Honolulu'),('other','PRIVATE');
  UPDATE settings SET value=json_set(value,'$.secret','PRIVATE','$.holidays[0].notes','PRIVATE') WHERE key='world.calendar'`);
  const p = await read(player),
    d = await read(dm);
  expect(p.status).toBe(200);
  expect(d.data.calendar).toEqual(p.data.calendar);
  expect(p.data.calendar).toMatchObject({
    version: 1,
    zone: "America/New_York",
    epochYear: 2026,
    startYear: 131,
    era: "2E",
  });
  expect(p.data.calendar.holidays).toHaveLength(14);
  expect(
    p.data.calendar.holidays.every(
      (h: { description: string }) => h.description.length > 0,
    ),
  ).toBe(true);
  expect(JSON.stringify(p.data)).not.toMatch(
    /PRIVATE|Reminder|Date of Birth|Honolulu/,
  );
  expect(
    sqlite
      .prepare("SELECT value FROM settings WHERE key='campaignTimeZone'")
      .get(),
  ).toMatchObject({ value: "Pacific/Honolulu" });
  sqlite.exec(
    "UPDATE settings SET value=json_set(value,'$.months[0]',json_object('notes','PRIVATE')) WHERE key='world.calendar'",
  );
  const invalid = await read(player);
  expect(invalid.status).toBe(503);
  expect(JSON.stringify(invalid.data)).not.toContain("PRIVATE");
  sqlite.exec("UPDATE settings SET value='invalid' WHERE key='world.calendar'");
  expect((await read(player)).status).toBe(503);
  sqlite.exec("DELETE FROM settings WHERE key='world.calendar'");
  expect((await read(player)).status).toBe(503);
});

it("08.2 serves the common plate before character selection without revealing private layers or assignments", async () => {
  const player = await signin(),
    dm = await signin("dm");
  const read = (sessionToken: string) =>
    versioned("world.atlas", { sessionToken }, "GET");
  expect((await read("")).status).toBe(401);
  expect((await versioned("world.atlas", { sessionToken: dm })).status).toBe(
    405,
  );
  const result = await read(player);
  expect(result.status).toBe(200);
  const data = result.data;
  const hexes = savedHexes(data);
  expect(hexes.map(({ id, name, x, y }) => ({ id, name, x, y }))).toEqual(
    regionHexes,
  );
  expect(hexes.filter((h) => h.siteId)).toHaveLength(40);
  expect(hexes.find((h) => h.id === "M4")).toMatchObject({
    hexId: "damocles/M4",
    name: undefined,
  });
  expect(JSON.stringify(data).length).toBeLessThan(50000);
  sqlite.exec(`INSERT INTO geo_local_maps(hex_id) VALUES('damocles/M4');
 INSERT INTO geo_territories VALUES('territory','damocles/M4');
 INSERT INTO geo_sites VALUES('private','damocles/M4','4.4','keep','Private location');
 UPDATE geo_sites SET name='Unpublished name' WHERE hex_id='damocles/AB3';`);
  expect((await read(dm)).data).toEqual(data);
  expect((await read(player)).data).toEqual(data);
  sqlite.exec(
    "UPDATE geo_printed_labels SET caption='Shared label' WHERE hex_id='damocles/AB3'",
  );
  expect(
    savedHexes((await read(player)).data).find((h) => h.id === "AB3"),
  ).toMatchObject({ name: "Shared label", siteId: "printed/AB3" });
  expect(() => savedHexes({ ...data, hexes: data.hexes.slice(1) })).toThrow();
  expect(() =>
    savedHexes({ ...data, hexes: [data.hexes[1], ...data.hexes.slice(1)] }),
  ).toThrow();
  expect(() =>
    savedHexes({
      ...data,
      hexes: [{ ...data.hexes[0], column: 1 }, ...data.hexes.slice(1)],
    }),
  ).toThrow();
  sqlite.exec("DELETE FROM geo_printed_labels WHERE hex_id='damocles/AB3'");
  expect((await read(player)).status).toBe(503);
});

it("06.5 DM archives an account, restores separately, transfers the PC and revokes stale sessions", async () => {
  const sessionToken = await signin("dm"),
    old = await signin(),
    next = await signin("other");
  expect((await call("roster.list", { sessionToken: old })).status).toBe(403);
  const playerId = "player";
  const q = {
    sessionToken,
    playerId,
    reason: "Taking a break",
    confirmation: "Test player",
  };
  const read = async () =>
    (await call("roster.list", { sessionToken, playerId })).data;
  const initial = await read();
  const pc = initial.owners[0].characters[0];
  const save = {
    ...q,
    generation: initial.generation,
    commandId: "suspend",
    operation: "archive",
    changes: [{ id: pc.id, version: pc.version, action: "archive" }],
  };
  expect(
    (await call("roster.change", { ...save, sessionToken: old })).status,
  ).toBe(403);
  expect((await call("roster.change", { ...save, changes: [] })).status).toBe(
    400,
  );
  expect(
    (await call("roster.change", { ...save, confirmation: "Someone else" }))
      .status,
  ).toBe(400);
  const first = await call("roster.change", save);
  expect(first.status, JSON.stringify(first.data)).toBe(200);
  expect((await call("roster.change", save)).data).toEqual(first.data);
  expect(
    (await call("roster.change", { ...save, reason: "different" })).status,
  ).toBe(409);
  expect((await call("auth.session", { sessionToken: old })).status).toBe(401);
  expect((await read()).owners[0].state).toBe("archived");
  expect(
    (
      await call("roster.change", {
        ...q,
        commandId: "return",
        generation: 1,
        operation: "restore",
        changes: [],
      })
    ).status,
  ).toBe(200);
  const restored = await signin();
  expect(
    (await call("account-roster", { sessionToken: restored }, true)).data
      .characters,
  ).toHaveLength(0);
  expect((await call("auth.session", { sessionToken: old })).status).toBe(401);
  const transfer = {
    ...q,
    commandId: "transfer",
    operation: "delete",
    generation: 2,
    changes: [
      { id: pc.id, version: pc.version + 1, action: "reassign", to: "other" },
    ],
  };
  expect(
    (
      await call("roster.change", {
        ...transfer,
        changes: [{ ...transfer.changes[0], to: "dm" }],
      })
    ).status,
  ).toBe(409);
  expect((await call("roster.change", transfer)).status).toBe(200);
  const rosterAudit = await chroniclePage(sessionToken, "history", {
    area: "roster",
  });
  expect(rosterAudit.items).toHaveLength(3);
  expect(rosterAudit.items).toContainEqual(
    expect.objectContaining({
      title: "Player deleted",
      reason: q.reason,
      detail: expect.stringMatching(/reassign .*other/i),
    }),
  );
  expect((await call("auth.session", { sessionToken: restored })).status).toBe(
    401,
  );
  expect(
    (await call("account-roster", { sessionToken: next }, true)).data
      .characters,
  ).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ characterId: pc.id, playerId: "other" }),
    ]),
  );
  expect((await read()).owners).toEqual([]);
  expect(
    (
      await call("roster.change", {
        ...q,
        operation: "restore",
        changes: [],
        generation: 3,
        commandId: "no",
      })
    ).status,
  ).toBe(409);
});
it("06.5 refuses stale or funded deletion, preserves balances under archive and reassignment, and removes former access", async () => {
  const a = await walletSession(),
    sessionToken = await signin("dm"),
    recipient = await signin("other");
  expect((await a.post(0, "income")).status).toBe(200);
  const playerId = "player",
    id = "player-character";
  const command = {
    sessionToken,
    playerId,
    operation: "characters",
    reason: "Left the party",
    confirmation: "Test player",
  };
  const act = (
    action: string,
    generation: number,
    version: number,
    to?: string,
  ) =>
    call("roster.change", {
      ...command,
      commandId: action + generation,
      generation,
      changes: [{ id, version, action, to }],
    });
  expect((await act("delete", 0, 1)).status).toBe(409);
  expect((await act("archive", 0, 1)).status).toBe(200);
  expect((await a.read()).status).toBe(403);
  expect((await act("delete", 1, 2)).status).toBe(409);
  expect((await act("restore", 1, 2)).status).toBe(200);
  expect((await act("reassign", 1, 2, "other")).status).toBe(409);
  expect((await act("reassign", 2, 3, "other")).status).toBe(200);
  expect((await a.read()).status).toBe(403);
  const result = await call("finance.read", {
    sessionToken: recipient,
    characterId: id,
  });
  expect(result.status).toBe(200);
  expect(result.data.balance.gp).toBe(10);
});
it("06.5 refuses partial removal of a player if a PC has a commitment or a destination changes", async () => {
  const { dm, ok, request, approve, base } = await trainingFixture();
  const q = {
    sessionToken: dm,
    playerId: "player",
    generation: 0,
    operation: "delete",
    reason: "Leaving",
    confirmation: "Test player",
    commandId: "leave",
  };
  await ok({ kind: "start", slot: 1, amount: 2001 });
  const id = (await ok(request)).state.requests[0].id;
  await ok(approve(id), dm);
  const pc = (
    await call("roster.list", { sessionToken: dm, playerId: "player" })
  ).data.owners[0].characters[0];
  expect(pc.commitment).toBe("training");
  expect(
    (
      await call("roster.change", {
        ...q,
        changes: [{ id: pc.id, version: pc.version, action: "archive" }],
      })
    ).status,
  ).toBe(409);
  expect(
    (await call("auth.session", { sessionToken: base.sessionToken })).status,
  ).toBe(200);
  expect(
    sqlite.prepare("SELECT count(*) n FROM roster_changes").get(),
  ).toMatchObject({ n: 0 });
});
it("06.5 archives a PC after player deletion and requires an active new owner or permanent removal", async () => {
  const sessionToken = await signin("dm");
  const command = {
    sessionToken,
    playerId: "other",
    generation: 0,
    operation: "delete",
    reason: "Left campaign",
    confirmation: "Test other",
    commandId: "left",
    changes: [{ id: "other-character", action: "archive", version: 1 }],
  };
  expect((await call("roster.change", command)).status).toBe(200);
  const archives = async () =>
    (await call("roster.list", { sessionToken })).data.owners;
  expect(await archives()).toMatchObject([
    { state: "deleted", characters: [{ archived: true }] },
  ]);
  const act = (action: string) =>
    call("roster.change", {
      ...command,
      commandId: action,
      operation: "characters",
      generation: 1,
      changes: [{ id: "other-character", version: 2, action }],
    });
  expect((await act("restore")).status).toBe(400);
  expect((await act("delete")).status).toBe(200);
  expect(await archives()).toEqual([]);
  expect(
    sqlite
      .prepare("SELECT active FROM characters WHERE id='other-character'")
      .get(),
  ).toMatchObject({ active: 0 });
  expect(
    sqlite.prepare("SELECT count(*) n FROM roster_changes").get(),
  ).toMatchObject({ n: 2 });
});
checkMailApi(
  () => ({ sqlite, db: env.DB }),
  signin,
  versioned,
  call,
  beforeCommit,
  (fn) => {
    beforeAccessConfirmation = fn;
  },
);

it("validates site admin status independently of campaign role on each request", async () => {
  const playerToken = await signin("player");
  const dmToken = await signin("dm");
  expect(
    (await call("auth.session", { sessionToken: playerToken })).data
      .currentPlayer.isSiteAdmin,
  ).toBe(false);
  expect(
    (await call("site.admin.check", { sessionToken: playerToken })).status,
  ).toBe(403);
  expect(
    (await call("site.admin.check", { sessionToken: dmToken })).status,
  ).toBe(403);
  sqlite.prepare("UPDATE players SET site_admin=1 WHERE id=?").run("player");
  const session = await call("auth.session", { sessionToken: playerToken });
  expect(session.data.currentPlayer).toMatchObject({
    role: "player",
    isSiteAdmin: true,
  });
  expect(
    (await call("site.admin.check", { sessionToken: playerToken })).status,
  ).toBe(200);
  const login = await call("auth.login", {
    email: "player@example.test",
    password: "local-test-password",
  });
  expect(login.data.currentPlayer.isSiteAdmin).toBe(true);
  sqlite.prepare("UPDATE players SET site_admin=0 WHERE id=?").run("player");
  expect(
    (await call("site.admin.check", { sessionToken: playerToken })).status,
  ).toBe(403);
  expect(
    (await call("auth.session", { sessionToken: playerToken })).data
      .currentPlayer.isSiteAdmin,
  ).toBe(false);
  await call("auth.logout", { sessionToken: playerToken });
  expect(
    (await call("auth.session", { sessionToken: playerToken })).status,
  ).toBe(401);
  expect(
    (await call("site.admin.check", { sessionToken: playerToken })).status,
  ).toBe(401);
});

it("identifies active accounts by normalized email and keeps legacy account checks", async () => {
  const result = await call("auth.login", {
    email: "  PLAYER@EXAMPLE.TEST ",
    password: "local-test-password",
  });
  expect(result.status).toBe(200);
  expect(result.data.currentPlayer.playerId).toBe("player");
  expect(
    result.data.characters.every((row: any) => row.playerId === "player"),
  ).toBe(true);
  const invalid = [];
  for (const input of [
    { email: "missing@example.test", password: "local-test-password" },
    { email: "player@example.test", password: "wrong" },
    {
      playerId: "other",
      email: "player@example.test",
      password: "local-test-password",
    },
  ])
    invalid.push(await call("auth.login", input));
  sqlite.prepare("UPDATE players SET active=0 WHERE id='other'").run();
  invalid.push(
    await call("auth.login", {
      email: "other@example.test",
      password: "local-test-password",
    }),
  );
  for (const failure of invalid) {
    expect(failure.status).toBe(400);
    expect(failure.data.error).toBe("Incorrect email or password.");
    expect(failure.data.sessionToken).toBeUndefined();
  }
  expect(
    (
      await call("auth.login", {
        playerId: "player",
        email: "player@example.test",
        password: "local-test-password",
      })
    ).status,
  ).toBe(200);
});
it("shares throttling across normalized emails and old or new login requests", async () => {
  for (let index = 0; index < 10; index++)
    expect(
      (
        await call("auth.login", {
          ...(index % 2 ? { playerId: `different-id-${index}` } : {}),
          email: index % 2 ? "  PLAYER@EXAMPLE.TEST " : "player@example.test",
          password: "wrong",
        })
      ).status,
    ).toBe(400);
  expect(
    (
      await call("auth.login", {
        email: "player@example.test",
        password: "local-test-password",
      })
    ).status,
  ).toBe(429);
  const buckets = sqlite.prepare("SELECT key FROM login_attempts").all();
  expect(buckets).toHaveLength(1);
  expect(JSON.stringify(buckets)).not.toContain("player@example.test");
});
it("signs in existing sheet accounts and serves frontend-valid bootstrap/rosters/statuses", async () => {
  const sessionToken = await signin();
  for (const action of [
    "account-roster",
    "bootstrap",
    "journal-status",
    "retainer-status",
    "territory-status",
    "wallet",
    "sync-revisions",
  ]) {
    const result = await call(
      action,
      { sessionToken, characterId: "player-character" },
      true,
    );
    expect(result.status, action).toBe(200);
    expect(JSON.stringify(result.data)).not.toContain("DM secret");
  }
  const roster = await call("account-roster", { sessionToken }, true);
  expect(roster.data.characters).toHaveLength(1);
  expect(roster.data.players).toEqual([]);
  const bootstrap = await call(
    "bootstrap",
    { sessionToken, characterId: "player-character" },
    true,
  );
  expect(bootstrap.data.territories[0]).toMatchObject({
    name: "Test Territory",
    mapUrl: "/demo-territory-player.svg",
    poiMapUrl: "/demo-territory-details.svg",
  });
  expect(
    bootstrap.data.territoryHexes.map((row: any) => row.hexNumber),
  ).toEqual(["4.4"]);
});
it("03.6 shares canonical DM reveals automatically and preserves imported details", async () => {
  const player = await signin(),
    dm = await signin("dm");
  const update = {
    characterId: "player-character",
    territoryId: "territory",
    hexNumber: "2",
    mapX: 41,
    mapY: 40,
    dmRevealed: true,
  };
  expect(
    (await call("territory.hex.upsert", { sessionToken: player, ...update }))
      .status,
  ).toBe(403);
  const changed = await call("territory.hex.upsert", {
    sessionToken: dm,
    ...update,
  });
  expect(changed.status).toBe(200);
  expect(changed.data.hex.hexId).toBe("hex-1");
  expect(changed.data.hex.dmOnlyInformation).toBe("DM secret");
  expect(
    sqlite.prepare("SELECT count(*) AS n FROM records WHERE kind='hex'").get()!
      .n,
  ).toBe(3);
  const retry = await call("territory.hex.upsert", {
    sessionToken: dm,
    ...update,
  });
  expect(retry.data.hex.updatedAt).toBe(changed.data.hex.updatedAt);
  const status = await call(
    "territory-status",
    { sessionToken: player, characterId: "player-character" },
    true,
  );
  expect(status.data.territoryHexes).toHaveLength(2);
  expect(
    status.data.territoryHexes.find((row: any) => row.hexId === "hex-1")
      .isDiscovered,
  ).toBe(true);
  expect(JSON.stringify(status.data)).not.toMatch(/DM secret|reaction/);
  const revisions = await call(
    "sync-revisions",
    { sessionToken: player, characterId: "player-character" },
    true,
  );
  expect(revisions.data.revisions.territories).toBe(1);
});
it("03.6 publishes each journal change once, without a separate push, and rolls back when publishing fails", async () => {
  const player = await signin(),
    dm = await signin("dm"),
    characterId = "player-character";
  const count = async (sessionToken: string) =>
    (await call("sync-revisions", { sessionToken, characterId }, true)).data
      .revisions.journal;
  const input = {
    sessionToken: dm,
    characterId,
    clientMutationId: "auto-create",
    title: "Route",
    notes: "West",
  };
  const first = await call("journal.create", input);
  expect(first.status).toBe(200);
  expect((await call("journal.create", input)).data.entry.entryId).toBe(
    first.data.entry.entryId,
  );
  expect(await count(player)).toBe(1);
  const edit = {
    sessionToken: player,
    characterId,
    entryId: first.data.entry.entryId,
    expectedUpdatedAt: first.data.entry.updatedAt,
    title: "Route",
    notes: "East",
  };
  const changed = await call("journal.update", edit);
  expect(changed.status).toBe(200);
  expect((await call("journal.update", edit)).status).toBe(409);
  expect(await count(dm)).toBe(2);
  const remove = {
    ...edit,
    sessionToken: dm,
    expectedUpdatedAt: changed.data.entry.updatedAt,
  };
  sqlite.exec(
    "CREATE TRIGGER fail_publish BEFORE UPDATE ON revisions BEGIN SELECT RAISE(ABORT,'test failure'); END",
  );
  const fail = await call("journal.delete", remove);
  expect(fail.status).toBeGreaterThanOrEqual(400);
  expect(await count(player)).toBe(2);
  expect(
    (await call("journal-status", { sessionToken: player, characterId }, true))
      .data.journal[0].notes,
  ).toBe("East");
  sqlite.exec("DROP TRIGGER fail_publish");
  expect((await call("journal.delete", remove)).status).toBe(200);
  expect(await count(player)).toBe(3);
  expect(
    (await call("journal-status", { sessionToken: player, characterId }, true))
      .data.journal,
  ).toEqual([]);
});
it("03.6 rejects stale territory settings at the server and preserves the newer decision", async () => {
  const sessionToken = await signin(),
    dm = await signin("dm"),
    characterId = "player-character",
    territoryId = "territory";
  const read = async () =>
    (await call("territory-status", { sessionToken, characterId }, true)).data;
  const state = await read();
  const before = !!state.territories[0].payChurchTithe;
  const change = {
    characterId,
    territoryId,
    expectedTithe: before,
    payChurchTithe: !before,
  };
  expect(
    (await call("territory.tithe.update", { ...change, sessionToken: dm }))
      .status,
  ).toBe(200);
  expect(
    (
      await call("territory.tithe.update", {
        ...change,
        payChurchTithe: before,
        sessionToken,
      })
    ).status,
  ).toBe(409);
  expect((await read()).territories[0].payChurchTithe).toBe(!before);
  const hex = state.territoryHexes[0];
  expect(
    (
      await call("territory.fields.update", {
        characterId,
        territoryId,
        sessionToken,
        hexId: hex.hexId,
        cerealFields: 0,
        cottonFields: 0,
        pastureFields: 0,
        expectedFields: [999999, 0, 0],
      })
    ).status,
  ).toBe(409);
});
it("prevents cross-character reads and writes, including spoofed territory ownership", async () => {
  const sessionToken = await signin("other"),
    dm = await signin("dm");
  expect(
    (
      await call(
        "bootstrap",
        { sessionToken, characterId: "player-character" },
        true,
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await call("journal.create", {
        sessionToken,
        characterId: "player-character",
        title: "x",
        notes: "x",
        clientMutationId: "x",
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await call("territory.hex.upsert", {
        sessionToken: dm,
        characterId: "other-character",
        territoryId: "territory",
        hexNumber: "4",
        mapX: 0,
        mapY: 0,
      })
    ).status,
  ).toBe(400);
  expect(() =>
    sqlite
      .prepare(
        "INSERT INTO records(kind,id,character_id,territory_id,hex_key,updated_at,data) VALUES ('hex','wrong','other-character','territory','wrong','','{}')",
      )
      .run(),
  ).toThrow();
});
it("deduplicates journal creates and rejects stale updates/deletes", async () => {
  const sessionToken = await signin();
  const input = {
    sessionToken,
    characterId: "player-character",
    title: "Notes",
    category: "Travel",
    notes: "First",
    clientMutationId: "journal-retry",
  };
  const first = await call("journal.create", input),
    retry = await call("journal.create", input);
  expect(first.status).toBe(200);
  expect(retry.data.entry.entryId).toBe(first.data.entry.entryId);
  expect(
    (await call("journal.create", { ...input, notes: "Different" })).status,
  ).toBe(409);
  const edit = {
    ...input,
    entryId: first.data.entry.entryId,
    expectedUpdatedAt: first.data.entry.updatedAt,
    notes: "Second",
  };
  expect((await call("journal.update", edit)).status).toBe(200);
  expect((await call("journal.update", edit)).status).toBe(409);
  expect((await call("journal.delete", edit)).status).toBe(409);
  const latest = (
    await call(
      "journal-status",
      { sessionToken, characterId: "player-character" },
      true,
    )
  ).data.journal[0];
  expect(latest.notes).toBe("Second");
  expect(
    (
      await call("journal.delete", {
        ...edit,
        expectedUpdatedAt: latest.updatedAt,
      })
    ).status,
  ).toBe(200);
});
it("expires/revokes sessions and blocks unknown operations", async () => {
  const sessionToken = await signin();
  expect(
    (
      await call("not.a.real.action", {
        sessionToken,
        characterId: "player-character",
      })
    ).status,
  ).toBe(400);
  expect((await call("auth.logout", { sessionToken })).status).toBe(200);
  expect((await call("bootstrap", { sessionToken }, true)).status).toBe(401);
  const fresh = await signin();
  sqlite.exec("UPDATE sessions SET expires_at='2000-01-01T00:00:00.000Z'");
  expect(
    (await call("account-roster", { sessionToken: fresh }, true)).status,
  ).toBe(401);
});
it("enforces origin checks, malformed body checks and persistent login throttling", async () => {
  const blocked = await worker.fetch(
    new Request("http://localhost/", {
      headers: { Origin: "https://evil.invalid" },
    }) as any,
    env,
  );
  expect(blocked.status).toBe(403);
  const preflight = await worker.fetch(
    new Request("http://localhost/", {
      method: "OPTIONS",
      headers: { Origin: "http://localhost:5173" },
    }) as any,
    env,
  );
  expect(preflight.status).toBe(204);
  expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe(
    "http://localhost:5173",
  );
  const invalid = await worker.fetch(
    new Request("http://localhost/", { method: "POST", body: "null" }) as any,
    env,
  );
  expect(invalid.status).toBe(400);
  for (let i = 0; i < 10; i++)
    expect(
      (
        await call("auth.login", {
          playerId: "player",
          email: "player@example.test",
          password: "wrong",
        })
      ).status,
    ).toBe(400);
  expect(
    (
      await call("auth.login", {
        playerId: "player",
        email: "player@example.test",
        password: "local-test-password",
      })
    ).status,
  ).toBe(429);
});
it("blocks import of orphaned records, duplicate canonical hexes, malformed JSON and unsafe SQL", () => {
  const sheets = fixtureSheets();
  sheets.Journal.push({
    entryId: "orphan",
    characterId: "missing",
    playerId: "player",
    title: "x",
    notes: "x",
    category: "",
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
  });
  sheets["Territory Hexes"].push({
    ...sheets["Territory Hexes"][1],
    hexId: "duplicate",
    hexNumber: "2",
  });
  sheets.Territories[0].assetsJson = "{bad";
  const result = convertWorkbook(sheets);
  expect(result.sql).toBeNull();
  expect(result.errors).toEqual(
    expect.arrayContaining([
      expect.stringContaining("character does not exist"),
      expect.stringContaining("duplicate normalized hex"),
      expect.stringContaining("valid JSON array"),
    ]),
  );
  const good = fixtureSheets();
  good.Players[0].displayName = "Test'); DROP TABLE players; --";
  const safe = convertWorkbook(good);
  const clean = new DatabaseSync(":memory:");
  try {
    for (const file of readdirSync("worker/migrations")
      .filter((f) => f.endsWith(".sql"))
      .sort())
      clean.exec(readFileSync("worker/migrations/" + file, "utf8"));
    clean.exec(safe.sql);
    expect(clean.prepare("SELECT count(*) as n FROM players").get()!.n).toBe(3);
  } finally {
    clean.close();
  }
});

it("retains journal tombstones so old retries cannot recreate deleted entries", async () => {
  const sessionToken = await signin();
  const input = {
    sessionToken,
    characterId: "player-character",
    title: "Notes",
    notes: "Text",
    clientMutationId: "deleted-retry",
  };
  const created = await call("journal.create", input);
  const deletion = await call("journal.delete", {
    sessionToken,
    characterId: "player-character",
    entryId: created.data.entry.entryId,
    expectedUpdatedAt: created.data.entry.updatedAt,
  });
  expect(deletion.status).toBe(200);
  expect((await call("journal.create", input)).status).toBe(409);
  expect(
    (
      await call(
        "journal-status",
        { sessionToken, characterId: "player-character" },
        true,
      )
    ).data.journal,
  ).toEqual([]);
});
const readinessFields = {
  ...paperScores,
  currentHp: 0,
  maximumHp: 8,
  armorClass: 0,
  race: "Human",
  alignment: "Neutral",
};
checkKnowledge(
  () => sqlite,
  () => env.DB,
  async () => {
    await (await walletSession()).read();
  },
  signin,
  versioned,
  readinessFields,
  (fn) => {
    beforeAccessConfirmation = fn;
  },
  draftFixture,
  personal18,
);
checkPresence(
  () => ({ sqlite, db: env.DB }),
  signin,
  versioned,
  readinessFields,
  walletSession,
  (fn) => {
    beforeAccessConfirmation = fn;
  },
  beforeCommit,
);
it("04.3 returns only authorized character summaries and checks readiness without touching wallets or game records", async () => {
  env.DATABASE_WALLET = "true";
  const sessionToken = await signin(),
    dm = await signin("dm"),
    other = await signin("other");
  const characterId = "player-character";
  const snapshot = () =>
    [
      "finance_accounts",
      "ledger_entries",
      "account_events",
      "records",
      "campaign_clocks",
      "character_sheets",
      "command_receipts",
      "revisions",
    ].map((t) => sqlite.prepare("SELECT * FROM " + t).all());
  const before = snapshot();
  const probe = (token: string) =>
    call("character.availability", { sessionToken: token, characterId }, true);
  expect((await probe(other)).status).toBe(403);
  const first = (await probe(sessionToken)).data;
  expect(first.access).toMatchObject({
    sheet: true,
    wallet: true,
    journal: true,
    messages: true,
    mapAdventure: false,
  });
  expect(first.access.missing).toEqual(
    (await call("sheet.read", { sessionToken, characterId }, true)).data.sheet
      .missing,
  );
  expect(first.access.blockers[0]).toContain(first.name + " needs Strength");
  expect((await probe(dm)).data).toEqual(first);
  const roster = async (token: string) =>
    (await call("account-roster", { sessionToken: token }, true)).data
      .characters;
  const mine = await roster(sessionToken);
  expect(mine).toHaveLength(1);
  expect(mine[0]).toMatchObject({
    characterId,
    availability: first.availability,
  });
  expect(await roster(dm)).toHaveLength(2);
  expect(JSON.stringify(mine)).not.toMatch(
    /strength|constitution|currentHp|fields|commandId|source_id/,
  );
  expect(snapshot()).toEqual(before);
});
it("04.3 uses the saved sheet per character, including valid zeroes and independent DM review", async () => {
  const sessionToken = await signin(),
    dm = await signin("dm");
  const registration = await call("character.register", {
    ...registration42,
    sessionToken,
  });
  const { characterId } = registration.data.character;
  const get = async (id = characterId) =>
    (
      await call(
        "character.availability",
        { sessionToken, characterId: id },
        true,
      )
    ).data;
  expect((await get()).access.missing).toEqual([
    "Race",
    "Alignment",
    "Current HP",
    "Maximum HP",
    "AC",
  ]);
  const base = {
    sessionToken,
    characterId,
    section: "basics",
    commandId: "roster-save",
    expectedRevision: 1,
  };
  expect(
    (
      await call("sheet.update", {
        ...base,
        changes: {
          ...readinessFields,
          race: "Elf",
          strengthProfile: "Male",
          exceptionalStrength: 75,
        },
      })
    ).status,
  ).toBe(200);
  expect((await get()).access).toMatchObject({
    mapAdventure: true,
    missing: [],
    blockers: [],
  });
  expect((await get("player-character")).access.mapAdventure).toBe(false);
  expect(
    (
      await call("sheet.review", {
        characterId,
        sessionToken: dm,
        decision: "correction",
        expectedRevision: 2,
        commandId: "roster-review",
      })
    ).status,
  ).toBe(200);
  expect(await get()).toMatchObject({
    availability: { review: "correction" },
    access: { mapAdventure: true },
  });
  expect(
    (
      await call("sheet.update", {
        ...base,
        expectedRevision: 3,
        changes: { armorClass: null },
        commandId: "roster-clear",
      })
    ).status,
  ).toBe(200);
  expect((await get()).access).toMatchObject({
    mapAdventure: false,
    missing: ["AC"],
  });
});
it("04.3 rechecks adventure entry inside the write and preserves exclusive commitments until explicit release", async () => {
  const { authenticated, authorize } = await import("../permissions");
  const { mapAdventureGuard } = await import("../availability");
  const sessionToken = await signin(),
    characterId = "player-character";
  const actor = await authenticated(env.DB, sessionToken);
  const access = await authorize(env.DB, actor, "character.availability", {
    characterId,
  });
  const enter = async () =>
    access.batch([
      await mapAdventureGuard(access, "entry-check"),
      env.DB.prepare(
        "INSERT INTO character_commitments(character_id,kind,source_id,started_at) VALUES(?,'adventure','outing','2026-01-07')",
      ).bind(characterId),
      env.DB.prepare("DELETE FROM transaction_guards WHERE id='entry-check'"),
    ]);
  const get = async () =>
    (await call("character.availability", { sessionToken, characterId }, true))
      .data;
  await expect(enter()).rejects.toThrow();
  expect(sqlite.prepare("SELECT * FROM character_commitments").all()).toEqual(
    [],
  );
  const save = await call("sheet.update", {
    sessionToken,
    characterId,
    section: "basics",
    expectedRevision: 1,
    changes: readinessFields,
    commandId: "become-ready",
  });
  expect(save.status).toBe(200);
  expect((await get()).access.mapAdventure).toBe(true);
  sqlite.exec(
    "INSERT INTO character_commitments(character_id,kind,source_id,started_at,due_at) VALUES('player-character','training','private-course','2026-01-01','2026-01-03')",
  );
  const inTraining = await get();
  expect(inTraining).toMatchObject({
    availability: { commitment: { kind: "training", dueAt: "2026-01-03" } },
    access: {
      mapAdventure: false,
      missing: [],
      sheet: true,
      wallet: true,
      messages: true,
      journal: true,
    },
  });
  expect(JSON.stringify(inTraining)).not.toContain("private-course");
  await expect(enter()).rejects.toThrow();
  expect(
    (
      await call("character.delete", {
        sessionToken,
        characterId,
        expectedVersion: 1,
      })
    ).status,
  ).toBe(409);
  expect(() =>
    sqlite.exec("UPDATE character_commitments SET kind='adventure'"),
  ).toThrow();
  expect(() => sqlite.exec("DELETE FROM character_commitments")).toThrow();
  expect(() =>
    sqlite.exec(
      "INSERT INTO character_commitments(character_id,kind,source_id,started_at) VALUES('player-character','adventure','second','2026-01-04')",
    ),
  ).toThrow();
  sqlite.exec("UPDATE character_commitments SET released_at='2026-01-05'");
  expect(() =>
    sqlite.exec("UPDATE character_commitments SET released_at=NULL"),
  ).toThrow();
  await enter();
  expect(await get()).toMatchObject({
    access: { mapAdventure: false },
    availability: { commitment: { kind: "adventure" } },
  });
  expect(sqlite.prepare("SELECT * FROM transaction_guards").all()).toEqual([]);
});

it("04.6 stores only DM grants for the exact rule, invalidates changed inputs and checks the same revision at entry", async () => {
  const sessionToken = await signin(),
    dm = await signin("dm"),
    other = await signin("other");
  const characterId = "player-character";
  const { authenticated, authorize } = await import("../permissions");
  const { mapAdventureGuard } = await import("../availability");
  const { assessCharacter } = await import("../../shared/characterRules");
  const access = await authorize(
    env.DB,
    await authenticated(env.DB, sessionToken),
    "character.availability",
    { characterId },
  );
  const base = { sessionToken, characterId };
  const read = async () => (await call("sheet.read", base, true)).data.sheet;
  const available = async () =>
    (await call("character.availability", base, true)).data.access;
  const save = async (
    expectedRevision: number,
    changes: Record<string, unknown>,
    extra = {},
  ) =>
    call("sheet.update", {
      ...base,
      section: "basics",
      expectedRevision,
      commandId: "update-" + expectedRevision,
      changes,
      ...extra,
    });
  const bad = { ...readinessFields, strength: 8, constitution: 6 };
  expect((await save(1, bad)).status).toBe(200);
  const sheet = await read();
  const [strength, con] = assessCharacter(sheet.fields, sheet.classes).pending;
  expect(strength.code).toBe("entry-0-strength");
  expect(con.code).toBe("entry-0-constitution");
  expect(await available()).toMatchObject({
    missing: [],
    wallet: true,
    journal: true,
    mapAdventure: false,
  });
  await expect(mapAdventureGuard(access, "rejected")).rejects.toThrow();
  const grant = {
    ...base,
    sessionToken: dm,
    section: "exception",
    exception: { id: strength.id, grant: true },
    changes: {},
    expectedRevision: 2,
    commandId: "dm-str",
  };
  expect((await call("sheet.update", { ...grant, sessionToken })).status).toBe(
    403,
  );
  expect(
    (await call("sheet.update", { ...grant, sessionToken: other })).status,
  ).toBe(403);
  expect(
    (
      await call("sheet.update", {
        ...grant,
        exception: { id: "anything", grant: true },
      })
    ).status,
  ).toBe(400);
  expect(
    (await call("sheet.update", { ...grant, changes: { strength: 15 } }))
      .status,
  ).toBe(400);
  expect((await save(2, { exceptions: [con.id] })).status).toBe(400);
  expect(
    (await save(2, { strength: 10 }, { exception: grant.exception })).status,
  ).toBe(400);
  expect((await call("sheet.update", grant)).status).toBe(200);
  expect((await call("sheet.update", grant)).data.revision).toBe(3);
  expect((await read()).exceptions).toEqual([strength.id]);
  expect((await available()).mapAdventure).toBe(false);
  expect(
    (
      await call("sheet.update", {
        ...grant,
        commandId: "stale",
        exception: { id: con.id, grant: true },
      })
    ).status,
  ).toBe(409);
  expect((await save(3, { constitution: 8, carriedGear: "Rope" })).status).toBe(
    200,
  );
  expect((await read()).exceptions).toEqual([strength.id]);
  expect((await available()).mapAdventure).toBe(true);
  const roster = await call("account-roster", { sessionToken }, true);
  expect(JSON.stringify(roster.data.characters)).not.toMatch(
    /entry-0|rule_fields|constitution|exceptions/,
  );
  const checked = await mapAdventureGuard(access, "outdated");
  expect(
    (
      await call("sheet.update", {
        ...grant,
        expectedRevision: 4,
        commandId: "revoke",
        exception: { id: strength.id, grant: false },
      })
    ).status,
  ).toBe(200);
  await expect(access.batch([checked])).rejects.toThrow();
  expect((await available()).mapAdventure).toBe(false);
  expect(
    (
      await call("sheet.update", {
        ...grant,
        expectedRevision: 5,
        commandId: "again",
      })
    ).status,
  ).toBe(200);
  expect((await save(6, { strength: 7 })).status).toBe(200);
  expect((await read()).exceptions).toEqual([]);
  expect((await available()).mapAdventure).toBe(false);
  expect((await save(7, { strength: 8 })).status).toBe(200);
  expect((await available()).mapAdventure).toBe(false);
  expect(
    (
      await call("sheet.review", {
        characterId,
        sessionToken: dm,
        decision: "approved",
        commandId: "ordinary",
        expectedRevision: 8,
      })
    ).status,
  ).toBe(200);
  expect((await available()).mapAdventure).toBe(false);
});
it("04.6 confirms separate career stages and preserves the same purse, previous levels and legacy record", async () => {
  const sessionToken = await signin(),
    characterId = "player-character";
  const base = { sessionToken, characterId };
  const read = async () => (await call("sheet.read", base, true)).data.sheet;
  const original = await read();
  const purse = () =>
    sqlite
      .prepare("SELECT id FROM finance_accounts WHERE entity_id=?")
      .all(characterId);
  const originalAccounts = purse();
  const careers = {
    sequential: true,
    classes: [
      { label: "Fighter", level: 5 },
      { label: "Magic-User", level: 5 },
    ],
  };
  const save = {
    ...base,
    section: "basics",
    expectedRevision: 1,
    commandId: "profession",
    careers,
    changes: { ...readinessFields, intelligence: 17 },
  };
  expect(
    (
      await call("sheet.update", {
        ...save,
        careers: { ...careers, classes: [{ label: "Thief", level: 1 }] },
      })
    ).status,
  ).toBe(400);
  expect((await call("sheet.update", save)).status).toBe(200);
  expect((await call("sheet.update", save)).status).toBe(200);
  expect((await read()).classes).toMatchObject([
    { label: "Fighter", level: 5, kind: "single" },
    { label: "Magic-User", level: 5, kind: "single" },
  ]);
  expect(
    (await call("character.availability", base, true)).data.access.mapAdventure,
  ).toBe(true);
  const promoted = {
    ...careers,
    classes: [careers.classes[0], { label: "Magic-User", level: 6 }],
  };
  expect(
    (
      await call("sheet.update", {
        ...save,
        expectedRevision: 2,
        commandId: "promotion",
        careers: promoted,
        changes: {},
      })
    ).status,
  ).toBe(200);
  expect(
    (await call("account-roster", { sessionToken }, true)).data.characters[0],
  ).toMatchObject({
    class: "Fighter / Magic-User",
    classLevels: [5, 6],
    sheetRevision: 3,
  });
  expect(
    (
      await call("sheet.update", {
        ...save,
        expectedRevision: 3,
        commandId: "simultaneous",
        careers: { ...promoted, sequential: false },
        changes: {},
      })
    ).status,
  ).toBe(200);
  expect(
    (await call("character.availability", base, true)).data.access.mapAdventure,
  ).toBe(false);
  const old = sqlite
    .prepare(
      "SELECT label,level,kind FROM character_classes WHERE character_id=? AND revision=1",
    )
    .get(characterId);
  expect(old).toBeDefined();
  expect(original.classes[0]).toMatchObject(old!);
  expect(purse()).toEqual(originalAccounts);
});
const registration42 = {
  name: "Hilda",
  scores: paperScores,
  classes: [
    { label: "Fighter", level: 6 },
    { label: "Magic-User", level: 4 },
    { label: "Thief", level: 7 },
  ],
  exceptionalStrength: 100,
  clientMutationId: "register42",
};
const key412 = "synthetic-only-bot-key-0123456789-fill";
const delegateBot = (
  sessionToken: string,
  enabled = true,
  expectedRevision = 0,
  commandId = crypto.randomUUID() as string,
) =>
  versioned("chronicle.delegate", {
    sessionToken,
    enabled,
    expectedRevision,
    commandId,
  });
async function bot412(path = "changes", data: object = {}, key = key412) {
  const response = await worker.fetch(
    new Request("http://localhost:8788/campaign-bot/" + path, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
    }) as any,
    env,
  );
  return { status: response.status, data: (await response.json()) as any };
}
it("04.12 isolates the review queue, records exact DM feedback and preserves a correction across edits", async () => {
  const sessionToken = await signin(),
    dm = await signin("dm"),
    characterId = "player-character";
  const base = { characterId, sessionToken };
  const read = async (token = sessionToken) =>
    (await call("sheet.read", { ...base, sessionToken: token }, true)).data
      .sheet;
  const inbox = async (history = false) =>
    (await call("sheet.inbox", { sessionToken: dm, characterId, history }))
      .data;
  const save = (expectedRevision: number, changes: object) =>
    call("sheet.update", {
      ...base,
      commandId: "edit-" + expectedRevision,
      section: "basics",
      changes,
      expectedRevision,
    });
  expect((await call("sheet.inbox", { sessionToken })).status).toBe(403);
  expect((await inbox()).pending).toBe(0);
  expect((await save(1, readinessFields)).status).toBe(200);
  expect((await save(1, readinessFields)).status).toBe(200);
  const q = await inbox();
  expect(q).toMatchObject({
    pending: 1,
    sheetRevision: 2,
    events: [{ area: "sheet", state: "pending" }],
  });
  expect(q.events[0].summary).toContain("Strength");
  const review = {
    ...base,
    sessionToken: dm,
    commandId: "review-1",
    expectedRevision: 2,
    decision: "correction",
    details: {
      through: q.through,
      feedback: "Check AC",
      privateNote: "secret ruling",
    },
  };
  expect((await call("sheet.review", { ...review, sessionToken })).status).toBe(
    403,
  );
  expect(
    (
      await call("sheet.review", {
        ...review,
        details: { ...review.details, feedback: " " },
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await call("sheet.review", {
        ...review,
        details: { ...review.details, through: 0 },
      })
    ).status,
  ).toBe(409);
  const result = await call("sheet.review", review);
  expect(result.status, JSON.stringify(result.data)).toBe(200);
  expect(JSON.stringify(result.data)).not.toContain("secret ruling");
  expect((await call("sheet.review", review)).data).toEqual(result.data);
  expect(
    (
      await call("sheet.review", {
        ...review,
        details: { ...review.details, privateNote: "changed" },
      })
    ).status,
  ).toBe(409);
  expect((await read(dm)).reviewMessage.privateNote).toBe("secret ruling");
  expect((await read()).reviewMessage).toMatchObject({
    feedback: "Check AC",
    reviewedRevision: 2,
  });
  expect(JSON.stringify(await read())).not.toContain("secret ruling");
  expect((await inbox()).pending).toBe(0);
  const waiting = await dmPage(dm, "correction");
  expect(waiting.counts).toMatchObject({ review: 0, correction: 1 });
  expect(waiting.items[0]).toMatchObject({
    characterId,
    kind: "correction",
    revision: 3,
  });
  expect(JSON.stringify(waiting)).not.toContain("secret ruling");
  expect((await dmPage(dm)).items).toHaveLength(0);
  expect((await save(3, { armorClass: 2 })).status).toBe(200);
  expect((await dmPage(dm)).items[0]).toMatchObject({
    kind: "review",
    followUp: true,
    changes: 1,
  });
  expect((await dmPage(dm)).counts.correction).toBe(0);
  expect((await read()).reviewMessage.feedback).toBe("Check AC");
  const flagged = await inbox();
  expect(flagged.events[0]).toMatchObject({
    reason: "correction",
    state: "flagged",
  });
  env.CAMPAIGN_BOT_KEY = key412;
  await delegateBot(dm);
  const corrected = (await bot412()).data.changes[0];
  expect(corrected).toMatchObject({ reason: "correction", suggested: "flag" });
  expect((await bot412("review", botDecision(corrected))).status).toBe(403);
  expect(
    JSON.stringify((await call("account-roster", { sessionToken }, true)).data),
  ).not.toContain("secret ruling");
  const approve = {
    ...review,
    expectedRevision: 4,
    commandId: "approve",
    decision: "approved",
    details: {
      through: flagged.through,
      feedback: "Looks good",
      privateNote: "",
    },
  };
  expect((await call("sheet.review", approve)).status).toBe(200);
  expect((await read()).review).toBe("approved");
  expect((await inbox()).pending).toBe(0);
  expect((await inbox(true)).events).toHaveLength(2);
  const dir = mkdtempSync(join(tmpdir(), "review-"));
  try {
    const file = join(dir, "review.sql");
    writeFileSync(file, dump(sqlite));
    expect(
      verifyBackup(file, join(dir, "ok")).tables.sheet_review_details.rows,
    ).toBe(2);
    sqlite.exec(
      "DROP TRIGGER review_fixed; UPDATE sheet_review_details SET private_note='different'",
    );
    writeFileSync(file, dump(sqlite));
    expect(() => verifyBackup(file, join(dir, "bad"))).toThrow(/review/i);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
it("04.12 scopes Campaign Bot to exact, rule-checked alerts and catches cross-section races", async () => {
  const sessionToken = await signin(),
    dm = await signin("dm"),
    characterId = "player-character";
  const base = { characterId, sessionToken };
  const inbox = async (history = false) =>
    (await call("sheet.inbox", { sessionToken: dm, history })).data;
  const save = (expectedRevision: number, changes: object) =>
    call("sheet.update", {
      ...base,
      commandId: crypto.randomUUID(),
      section: "basics",
      changes,
      expectedRevision,
    });
  expect((await bot412()).status).toBe(503);
  env.CAMPAIGN_BOT_KEY = key412;
  expect((await bot412("changes", {}, "bad")).status).toBe(403);
  expect((await bot412("approve")).status).toBe(404);
  expect((await delegateBot(dm)).status).toBe(200);
  expect(
    (await save(1, { ...readinessFields, carriedGear: "private list" })).status,
  ).toBe(200);
  const activity = async () => (await bot412()).data.changes;
  const [first] = await activity();
  expect(first.suggested).toBe("clear");
  expect(JSON.stringify(first)).not.toContain("private list");
  const command = botDecision;
  const check = (ev: any, result = "clear") =>
    bot412("review", command(ev, result));
  expect(
    (await bot412("review", { ...command(first), decision: "approved" }))
      .status,
  ).toBe(400);
  expect(
    (
      await call("conditions.change", {
        ...base,
        commandId: "injured",
        change: injury411,
        sheetRevision: 2,
        expectedRevision: 0,
      })
    ).status,
  ).toBe(200);
  expect((await check(first)).status).toBe(409);
  expect(
    (
      await call("sheet.review", {
        ...base,
        sessionToken: dm,
        commandId: "changed",
        decision: "approved",
        expectedRevision: 2,
        details: { through: first.through, feedback: "", privateNote: "" },
      })
    ).status,
  ).toBe(409);
  const [again, injury] = await activity();
  expect((await check(again)).status).toBe(200);
  expect((await check(again)).status).toBe(200);
  expect((await check(again, "flag")).status).toBe(409);
  expect((await check(injury)).status).toBe(200);
  expect((await inbox()).pending).toBe(0);
  expect((await inbox(true)).events[0].state).toBe("automatic");
  expect((await call("sheet.read", base, true)).data.sheet).toMatchObject({
    revision: 2,
    review: null,
  });
  expect((await save(2, { strength: 6 })).status).toBe(200);
  const [conflict] = await activity();
  expect(conflict).toMatchObject({ suggested: "flag", reason: "rule" });
  expect((await check(conflict)).status).toBe(403);
  expect((await check(conflict, "flag")).status).toBe(200);
  expect(await activity()).toEqual([]);
  expect((await inbox()).events[0]).toMatchObject({
    state: "flagged",
    reason: "rule",
  });
  expect(
    (await call("character.availability", base, true)).data.access.mapAdventure,
  ).toBe(false);
  expect((await save(3, { strength: 18 })).status).toBe(200);
  const [fixed] = await activity();
  expect((await check(fixed)).status).toBe(200);
  expect((await inbox()).pending).toBe(1);
});
it("04.12 paginates a burst of edits and retains notification history after automatic clearance", async () => {
  const sessionToken = await signin(),
    dm = await signin("dm"),
    characterId = "player-character";
  env.CAMPAIGN_BOT_KEY = key412;
  expect((await delegateBot(await signin("dm"))).status).toBe(200);
  for (let i = 1; i <= 23; i++) {
    expect(
      (
        await call("sheet.update", {
          sessionToken,
          characterId,
          section: "basics",
          expectedRevision: i,
          changes: { currentHp: i },
          commandId: "burst-" + i,
        })
      ).status,
    ).toBe(200);
  }
  const read = async (before?: number) =>
    (
      await call("sheet.inbox", {
        sessionToken: dm,
        ...(before ? { before } : {}),
      })
    ).data;
  const page = await read();
  expect(page.events).toHaveLength(20);
  expect(page).toMatchObject({ pending: 23, more: true });
  const rest = await read(page.events.at(-1).id);
  expect(rest.events).toHaveLength(3);
  expect(new Set([...page.events, ...rest.events].map((e) => e.id)).size).toBe(
    23,
  );
  for (const count of [20, 3]) {
    const batch = (await bot412()).data.changes;
    expect(batch).toHaveLength(count);
    for (const change of batch) {
      expect(
        (await bot412("review", botDecision(change, change.suggested))).status,
      ).toBe(200);
    }
  }
  expect(await read()).toMatchObject({
    pending: 0,
    events: [],
    latest: { state: "automatic", id: page.events[0].id },
  });
});

const injury411 = {
  kind: "add",
  name: "Sprained ankle",
  source: "Fall",
  notes: "Keep off it",
  category: "Injury",
  blocks: false,
  scope: "",
  combine: false,
  adjustments: [{ target: "movement", mode: "add", value: -3 }],
  delay: 0,
  duration: null,
};
it("04.11 protects DM rulings and rechecks adventure restrictions even after a successful preview", async () => {
  const { authenticated, authorize } = await import("../permissions");
  const { mapAdventureGuard } = await import("../availability");
  const sessionToken = await signin(),
    dm = await signin("dm"),
    other = await signin("other"),
    characterId = "player-character";
  const base = { characterId, sessionToken };
  const read = (token = sessionToken) =>
    call("conditions.read", { ...base, sessionToken: token });
  const save = (expectedRevision: number, change: object, extra = {}) =>
    call("conditions.change", {
      ...base,
      expectedRevision,
      sheetRevision: 2,
      commandId: crypto.randomUUID(),
      change,
      ...extra,
    });
  const available = async () =>
    (await call("character.availability", base, true)).data;
  expect((await read()).data).toMatchObject({
    revision: 0,
    sheetRevision: 1,
    entries: [],
  });
  expect((await read(other)).status).toBe(403);
  expect(
    (
      await call("sheet.update", {
        ...base,
        commandId: "ready",
        expectedRevision: 1,
        section: "basics",
        changes: readinessFields,
      })
    ).status,
  ).toBe(200);
  const access = await authorize(
    env.DB,
    await authenticated(env.DB, sessionToken),
    "character.availability",
    { characterId },
  );
  const guard = await mapAdventureGuard(access, "before-condition");
  const injury = { ...injury411, privateNote: "Secret trap", blocks: true };
  expect((await save(0, injury411, { sessionToken: other })).status).toBe(403);
  expect((await save(0, injury411, { sheetRevision: 1 })).status).toBe(409);
  expect((await save(0, { ...injury411, blocks: true })).status).toBe(403);
  expect((await save(0, { ...injury411, privateNote: "test" })).status).toBe(
    403,
  );
  expect((await save(0, { ...injury411, by: "dm" })).status).toBe(400);
  const opt = { commandId: "apply", sessionToken: dm };
  const result = await save(0, injury, opt);
  expect(result.status, JSON.stringify(result.data)).toBe(200);
  const { id } = result.data.entries[0];
  expect((await save(0, injury, opt)).data).toEqual(
    expect.objectContaining({ revision: 1, entries: result.data.entries }),
  );
  expect((await save(0, injury411, opt)).status).toBe(409);
  expect((await read(dm)).data.entries[0].privateNote).toBe("Secret trap");
  expect((await read()).data.entries[0]).not.toHaveProperty("privateNote");
  expect(await available()).toMatchObject({
    access: { mapAdventure: false },
    availability: { conditionBlock: "Sprained ankle" },
  });
  expect(JSON.stringify(await available())).not.toContain("Secret trap");
  await expect(access.batch([guard])).rejects.toThrow();
  expect((await save(1, { kind: "end", id })).status).toBe(403);
  expect(
    (await save(1, { kind: "end", id }, { sessionToken: dm })).data.revision,
  ).toBe(2);
  expect((await available()).access.mapAdventure).toBe(true);
  expect((await read()).data.entries[0]).not.toHaveProperty("privateNote");
  const race = await Promise.all([save(2, injury411), save(2, injury411)]);
  expect(race.map((x) => x.status).sort()).toEqual([200, 409]);
  const playerEffect = (await read()).data.entries[0];
  expect(playerEffect.by).toBe("player");
  expect(
    (await save(3, { kind: "end", id: playerEffect.id })).data.revision,
  ).toBe(4);
  expect((await read()).data.sheetRevision).toBe(2);
});
it("04.11 uses server time for delayed effects and restores the rules used by a spell even after expiry", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const now = Date.now();
  vi.setSystemTime(now);
  const sessionToken = await signin(),
    dm = await signin("dm");
  const registered = await call("character.register", {
    sessionToken,
    clientMutationId: "priest411",
    name: "Priest",
    scores: { ...paperScores, strength: 14, wisdom: 16 },
    classes: [{ label: "Cleric", level: 11 }],
  });
  const characterId = registered.data.character.characterId;
  const base = { characterId, sessionToken };
  const available = async () =>
    (await call("character.availability", base, true)).data.availability;
  const add = {
    kind: "add",
    source: "Cleric",
    rank: 6,
    name: "Heal",
    book: "",
    notes: "",
    prepare: true,
  };
  const magic = (expectedRevision: number, change: object) =>
    call("magic.change", {
      ...base,
      commandId: crypto.randomUUID(),
      sheetRevision: 1,
      expectedRevision,
      change,
    });
  const effect = await call("conditions.change", {
    ...base,
    sessionToken: dm,
    expectedRevision: 0,
    sheetRevision: 1,
    commandId: "vision",
    change: {
      ...injury411,
      name: "Vision",
      category: "Spell",
      adjustments: [{ target: "wisdom", mode: "add", value: 1 }],
      delay: 1,
      duration: 1,
      blocks: true,
    },
  });
  expect(effect.status, JSON.stringify(effect.data)).toBe(200);
  expect((await available()).conditionBlock).toBeUndefined();
  expect((await magic(0, add)).status).toBe(400);
  vi.setSystemTime(now + 60000);
  expect((await available()).conditionBlock).toBe("Vision");
  const ready = await magic(0, add);
  expect(ready.status, JSON.stringify(ready.data)).toBe(200);
  const id = ready.data.entries[0].id;
  vi.setSystemTime(now + 120000);
  expect((await available()).conditionBlock).toBeUndefined();
  expect((await magic(1, { kind: "cast", id })).status).toBe(400);
  expect((await call("magic.read", base)).data.entries[0]).toMatchObject({
    ready: 1,
    spent: 0,
  });
  expect((await call("conditions.read", base)).data).toMatchObject({
    revision: 1,
    sheetRevision: 1,
    entries: [{ until: now + 120000 }],
  });
  vi.useRealTimers();
  const dir = mkdtempSync(join(tmpdir(), "conditions-"));
  try {
    const file = join(dir, "effects.sql");
    writeFileSync(file, dump(sqlite));
    expect(
      verifyBackup(file, join(dir, "verified")).tables.condition_events.rows,
    ).toBe(1);
    sqlite.exec(
      "DROP TRIGGER condition_fixed; UPDATE condition_events SET state=json_set(state,'$.name','bad') WHERE revision=1;",
    );
    writeFileSync(file, dump(sqlite));
    expect(() => verifyBackup(file, join(dir, "bad"))).toThrow(/condition/i);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
it("04.9 gates only Cleric magic, validates the current sheet and replays casts just once", async () => {
  const sessionToken = await signin(),
    dm = await signin("dm"),
    other = await signin("other");
  const registered = await call("character.register", {
    sessionToken,
    clientMutationId: "magus",
    name: "Priest",
    scores: { ...paperScores, strength: 15, wisdom: 16 },
    classes: [
      { label: "Cleric", level: 16 },
      { label: "Magic-User", level: 11 },
    ],
  });
  const characterId = registered.data.character.characterId;
  const base = { characterId, sessionToken };
  const read = (token = sessionToken) =>
    call("magic.read", { ...base, sessionToken: token });
  const write = (expectedRevision: number, change: object, extra = {}) =>
    call("magic.change", {
      ...base,
      sheetRevision: 1,
      expectedRevision,
      commandId: crypto.randomUUID(),
      change,
      ...extra,
    });
  const add = {
    kind: "add",
    source: "Cleric",
    rank: 6,
    name: "Heal",
    prepare: true,
    book: "",
    notes: "",
  };
  expect((await read()).data).toMatchObject({
    revision: 0,
    sheetRevision: 1,
    entries: [],
  });
  expect((await read(other)).status).toBe(403);
  expect((await write(0, add, { sessionToken: other })).status).toBe(403);
  expect((await write(0, add)).status).toBe(400);
  expect((await write(0, { ...add, source: "Druid" })).status).toBe(400);
  expect((await write(0, { ...add, rank: 5 })).status).toBe(400);
  expect(
    (await write(0, { ...add, rank: 5, name: "Raise Dead", ready: 100 }))
      .status,
  ).toBe(400);
  const result = await write(0, { ...add, rank: 5, name: "Raise Dead" });
  expect(result.status, JSON.stringify(result.data)).toBe(200);
  const { id } = result.data.entries[0];
  const cast = { kind: "cast", id };
  const request = { commandId: "one-cast" };
  expect((await write(1, cast, request)).data.entries[0]).toMatchObject({
    spent: 1,
    ready: 0,
  });
  expect((await write(1, cast, request)).data.revision).toBe(2);
  expect((await write(1, { kind: "prepare", id }, request)).status).toBe(409);
  expect((await write(1, cast)).status).toBe(409);
  expect((await write(2, cast)).status).toBe(400);
  expect((await read(dm)).data.entries[0]).toMatchObject({
    spent: 1,
    ready: 0,
  });
  const changeWis = (n: number, wisdom: number) =>
    call("sheet.update", {
      ...base,
      changes: { wisdom },
      section: "basics",
      expectedRevision: n,
      commandId: crypto.randomUUID(),
    });
  expect((await changeWis(1, 17)).status).toBe(200);
  expect((await write(2, add)).status).toBe(409);
  expect(
    (
      await write(
        2,
        { ...add, rank: 7, name: "Resurrection" },
        { sheetRevision: 2 },
      )
    ).status,
  ).toBe(400);
  const heal = await write(2, add, { sheetRevision: 2 });
  expect(heal.status, JSON.stringify(heal.data)).toBe(200);
  const healId = heal.data.entries[1].id;
  expect((await changeWis(2, 16)).status).toBe(200);
  expect(
    (await write(3, { kind: "cast", id: healId }, { sheetRevision: 3 })).status,
  ).toBe(400);
  expect((await read()).data.entries[1].ready).toBe(1);
  const fire = {
    ...add,
    source: "Magic-User",
    rank: 3,
    name: "Fireball",
    book: "Blue",
    notes: "p. 3",
  };
  const learned = await write(3, fire, { sheetRevision: 3 });
  const fireId = learned.data.entries[2].id;
  expect(
    (await write(4, { kind: "prepare", id: fireId }, { sheetRevision: 3 }))
      .status,
  ).toBe(200);
  expect(
    (await write(5, { kind: "cast", id: fireId }, { sheetRevision: 3 })).data
      .entries[2],
  ).toMatchObject({ ready: 1, spent: 1, book: "Blue", notes: "p. 3" });
  expect(
    (
      await write(
        6,
        { kind: "recover", id: fireId },
        { sessionToken: dm, sheetRevision: 3 },
      )
    ).data.entries[2].ready,
  ).toBe(2);
  expect(
    (await write(7, { kind: "remove", id: fireId }, { sheetRevision: 3 }))
      .status,
  ).toBe(400);
  const dir = mkdtempSync(join(tmpdir(), "magic-"));
  try {
    const file = join(dir, "spell.sql");
    writeFileSync(file, dump(sqlite));
    expect(
      verifyBackup(file, join(dir, "verified")).tables.magic_events.rows,
    ).toBe(7);
    sqlite.exec(
      "DROP TRIGGER magic_fixed; UPDATE magic_events SET state=json_set(state,'$.ready',1) WHERE revision=2;",
    );
    writeFileSync(file, dump(sqlite));
    expect(() => verifyBackup(file, join(dir, "invalid"))).toThrow(
      /spell history/i,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
it("04.9 atomically rejects a concurrent sheet revision and leaves no magic receipt", async () => {
  const sessionToken = await signin(),
    registration = await call("character.register", {
      sessionToken,
      ...registration42,
    });
  const characterId = registration.data.character.characterId;
  const base = {
    characterId,
    sessionToken,
    expectedRevision: 0,
    sheetRevision: 1,
    commandId: "race",
    change: {
      kind: "add",
      source: "Magic-User",
      rank: 1,
      name: "Light",
      book: "Old",
      notes: "",
      prepare: true,
    },
  };
  beforeCommit(() =>
    sqlite
      .prepare(
        "INSERT INTO character_sheets(character_id,revision,name,fields,source,actor_id,actor_role,command_id) VALUES(?,2,'Hilda','{}','sheet.update','player','player','elsewhere')",
      )
      .run(characterId),
  );
  expect((await call("magic.change", base)).status).toBe(409);
  expect(sqlite.prepare("SELECT 1 FROM magic_events").get()).toBeUndefined();
  expect(
    sqlite
      .prepare("SELECT 1 FROM command_receipts WHERE mutation_id='race'")
      .get(),
  ).toBeUndefined();
});
it("04.4 rolls back if a character is renamed to match immediately before the registration commits", async () => {
  const input = { ...registration42, sessionToken: await signin() };
  beforeCommit(() =>
    sqlite.exec(
      "UPDATE characters SET data=json_set(data,'$.name','Hilda') WHERE id='player-character'",
    ),
  );
  const result = await call("character.register", input);
  expect(result.status).toBe(409);
  expect((await call("character.register", input)).status).toBe(409);
  expect(
    sqlite
      .prepare("SELECT count(*) n FROM characters WHERE player_id='player'")
      .get()?.n,
  ).toBe(1);
  expect(
    sqlite.prepare("SELECT count(*) n FROM transaction_guards").get()?.n,
  ).toBe(0);
});
it("04.4 checks same names per owner, including racing registrations, DM submissions and exact retries", async () => {
  const sessionToken = await signin(),
    other = await signin("other"),
    dm = await signin("dm");
  const input = { ...registration42, sessionToken, name: "Éowyn Grey" };
  const requests = [
    input,
    { ...input, name: "e\u0301OWYN   grey", clientMutationId: "second44" },
  ];
  const results = await Promise.all(
    requests.map((r) => call("character.register", r)),
  );
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  const index = results.findIndex((r) => r.status === 200);
  const original = results[index].data.character;
  expect(
    (await call("character.register", requests[index])).data.character,
  ).toEqual(original);
  const differentOwner = await call("character.register", {
    ...input,
    sessionToken: other,
  });
  expect(differentOwner.status).toBe(200);
  expect(
    (
      await call(
        "sheet.read",
        { sessionToken: other, characterId: original.characterId },
        true,
      )
    ).status,
  ).toBe(403);
  const byDm = { ...input, sessionToken: dm, targetPlayerId: "player" };
  expect((await call("character.register", byDm)).status).toBe(403);
  const duplicate = { ...input, clientMutationId: "duplicate44" };
  expect(
    (
      await call("character.register", {
        ...duplicate,
        confirmedSameNameIds: [differentOwner.data.character.characterId],
      })
    ).status,
  ).toBe(409);
  const confirmed = {
    ...duplicate,
    confirmedSameNameIds: [original.characterId],
  };
  const second = await call("character.register", confirmed);
  expect(second.status).toBe(200);
  expect(second.data.character.characterId).not.toBe(original.characterId);
  expect((await call("character.register", confirmed)).data.character).toEqual(
    second.data.character,
  );
  expect(
    (
      await call("character.register", {
        ...confirmed,
        clientMutationId: "stale44",
      })
    ).status,
  ).toBe(409);
  const roster = (await call("account-roster", { sessionToken }, true)).data
    .characters;
  expect(roster.map((c: any) => c.characterId).sort()).toEqual(
    [
      "player-character",
      original.characterId,
      second.data.character.characterId,
    ].sort(),
  );
  for (const id of [original.characterId, second.data.character.characterId]) {
    expect(
      sqlite
        .prepare(
          "SELECT count(*) n FROM finance_accounts WHERE kind='character' AND entity_id=?",
        )
        .get(id)?.n,
    ).toBe(1);
    expect(
      (await call("sheet.read", { sessionToken, characterId: id }, true)).data
        .sheet,
    ).toMatchObject({ revision: 1, fields: paperScores });
  }
  expect(
    sqlite.prepare("SELECT count(*) n FROM transaction_guards").get()?.n,
  ).toBe(0);
});
it("04.2 round-trips the ordered careers and paper scores, keeps one purse, and protects the roster and old clients", async () => {
  const sessionToken = await signin(),
    other = await signin("other"),
    dm = await signin("dm");
  const input = { ...registration42, sessionToken };
  expect(
    (await call("character.register", { ...input, targetPlayerId: "other" }))
      .status,
  ).toBe(403);
  const created = await call("character.register", input);
  expect(created.status).toBe(200);
  const { characterId } = created.data.character;
  const read = (token = sessionToken) =>
    call("sheet.read", { characterId, sessionToken: token }, true);
  const original = (await read()).data.sheet;
  expect(original).toMatchObject({
    revision: 1,
    scoresAdjusted: true,
    fields: { ...paperScores, exceptionalStrength: 100 },
    missing: ["Race", "Alignment", "Current HP", "Maximum HP", "AC"],
  });
  expect(original.classes).toEqual(
    registration42.classes.map((c, i) => ({
      ...c,
      kind: "simultaneous",
      xp: null,
      slot: i + 1,
    })),
  );
  expect((await read(dm)).data.sheet).toEqual(original);
  expect((await read(other)).status).toBe(403);
  expect((await call("character.register", input)).data).toEqual(created.data);
  for (const patch of [
    { scores: { ...paperScores, dexterity: 17 } },
    { classes: [...input.classes].reverse() },
    { exceptionalStrength: 99 },
  ])
    expect(
      (await call("character.register", { ...input, ...patch })).status,
    ).toBe(409);
  expect(
    sqlite
      .prepare(
        "SELECT count(*) n FROM finance_accounts WHERE kind='character' AND entity_id=?",
      )
      .get(characterId)?.n,
  ).toBe(1);
  for (const action of ["account-roster", "player-roster"]) {
    const roster = (await call(action, { sessionToken }, true)).data.characters;
    expect(
      roster.find((c: any) => c.characterId === characterId),
    ).toMatchObject({ classLevels: [6, 4, 7], sheetRevision: 1 });
    expect(JSON.stringify(roster)).not.toMatch(
      /strength|exceptionalStrength|constitution|xp|fields/,
    );
  }
  const rename = {
    characterId,
    sessionToken,
    name: "New name",
    class: created.data.character.class,
    level: 6,
    expectedVersion: 1,
  };
  expect(
    (await call("character.update", { ...rename, class: "Other" })).status,
  ).toBe(409);
  expect((await call("character.update", rename)).status).toBe(200);
  expect((await read()).data.sheet).toEqual({
    ...original,
    name: "New name",
    identityVersion: 2,
    revision: 2,
  });
  const legacy = {
    sessionToken,
    name: "Old",
    class: "Cleric",
    level: 2,
    clientMutationId: "old-creation",
  };
  expect((await call("character.create", legacy)).status).toBe(400);
  const { digest } = await import("../permissions");
  sqlite
    .prepare(
      "UPDATE characters SET creation_player_id='player',creation_mutation_id='old-creation',creation_payload_hash=? WHERE id='player-character'",
    )
    .run(
      await digest(
        '{"class":"Cleric","level":2,"name":"Old","owner":"player"}',
      ),
    );
  expect(
    (await call("character.create", legacy)).data.character.characterId,
  ).toBe("player-character");
  expect(
    (await call("character.create", { ...legacy, scores: paperScores })).status,
  ).toBe(400);
});

it("04.2 rejects incomplete, invalid and forged data and rolls back the whole registration on a class failure", async () => {
  const sessionToken = await signin();
  const input = { ...registration42, sessionToken };
  for (const patch of [
    { scores: {} },
    { scores: { ...paperScores, constitution: undefined } },
    { scores: { ...paperScores, wisdom: 0 } },
    { scores: { ...paperScores, strength: 17 } },
    { exceptionalStrength: 101 },
    { race: "Human" },
    { classes: [] },
    { classes: [...input.classes, input.classes[0]] },
    { classes: [input.classes[0], input.classes[0]] },
    { classes: [{ label: "Fighter", level: 1.5 }] },
    { classes: [{ ...input.classes[0], xp: 44 }] },
    { scores: { ...paperScores, honor: 10 } },
    { dmOverride: true },
  ]) {
    expect(
      (await call("character.register", { ...input, ...patch })).status,
    ).toBe(400);
  }
  const counts = () =>
    sqlite
      .prepare(
        "SELECT (SELECT count(*) FROM characters) c,(SELECT count(*) FROM finance_accounts) a,(SELECT count(*) FROM character_sheets) s,(SELECT count(*) FROM character_classes) p",
      )
      .get();
  const before = counts();
  sqlite.exec(
    "CREATE TRIGGER broken_class BEFORE INSERT ON character_classes WHEN NEW.slot=3 BEGIN SELECT raise(ABORT,'simulated failure'); END;",
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect((await call("character.register", input)).status).toBe(500);
  expect(counts()).toEqual(before);
  sqlite.exec("DROP TRIGGER broken_class");
  expect((await call("character.register", input)).status).toBe(200);
});

it("04.4 keeps manual equipment and training lists private and independent of map requirements and wallet balances", async () => {
  const sessionToken = await signin(),
    dm = await signin("dm"),
    other = await signin("other"),
    characterId = "player-character";
  const lists = {
    weapons: "Longsword\nLongbow",
    armorAndShields: "Mail",
    carriedGear: "Lantern\nRope\n",
    otherEquipment: "Pack saddle",
    weaponProficiencies: "Longbow",
    secondarySkills: "Carpenter",
  };
  const read = async (token: string) =>
    (await call("sheet.read", { sessionToken: token, characterId }, true)).data
      .sheet;
  const before = await read(sessionToken);
  const wallet = () =>
    sqlite
      .prepare("SELECT * FROM finance_accounts WHERE entity_id=?")
      .all(characterId);
  const original = wallet();
  const update = {
    sessionToken,
    characterId,
    expectedRevision: 1,
    section: "basics",
    changes: lists,
    commandId: "gear44",
  };
  for (const carriedGear of [0, {}, ["Torch"], "a".repeat(4001), "  "])
    expect(
      (await call("sheet.update", { ...update, changes: { carriedGear } }))
        .status,
    ).toBe(400);
  expect(
    (await call("sheet.update", { ...update, sessionToken: other })).status,
  ).toBe(403);
  expect((await call("sheet.update", update)).status).toBe(200);
  expect((await call("sheet.update", update)).data.revision).toBe(2);
  expect(await read(dm)).toMatchObject({
    fields: lists,
    missing: before.missing,
    revision: 2,
  });
  expect(
    (await call("sheet.read", { sessionToken: other, characterId }, true))
      .status,
  ).toBe(403);
  expect(
    JSON.stringify((await call("account-roster", { sessionToken }, true)).data),
  ).not.toMatch(/Longbow|carriedGear|Carpenter/);
  expect(
    (
      await call("sheet.update", {
        ...update,
        commandId: "gear44b",
        expectedRevision: 2,
        changes: { weapons: null },
      })
    ).status,
  ).toBe(200);
  const after = await read(sessionToken);
  expect(after.fields.weapons).toBeUndefined();
  expect(after.fields.carriedGear).toBe(lists.carriedGear);
  expect(wallet()).toEqual(original);
});
it("04.2 preserves unknowns and zero, confirms exact retries, and invalidates a DM review when the sheet changes", async () => {
  const sessionToken = await signin(),
    dm = await signin("dm"),
    other = await signin("other"),
    characterId = "player-character";
  const read = async () =>
    (await call("sheet.read", { characterId, sessionToken }, true)).data.sheet;
  expect((await read()).fields).toEqual({});
  const before = (
    await call("sync-revisions", { sessionToken, characterId }, true)
  ).data.revisions;
  const command = {
    sessionToken,
    characterId,
    section: "basics",
    changes: {
      ...paperScores,
      currentHp: 0,
      maximumHp: 21,
      armorClass: 0,
      race: "Human",
      alignment: "Neutral",
    },
    expectedRevision: 1,
    commandId: "change42",
  };
  const save = (extra = {}) => call("sheet.update", { ...command, ...extra });
  expect((await save({ sessionToken: other })).status).toBe(403);
  for (const changes of [
    { xp: 1 },
    { level: 2 },
    { strength: null },
    { dexterity: 2.5 },
    { currentHp: 1, maximumHp: 0 },
    { strength: 14, exceptionalStrength: 2 },
    { playerId: "other" },
    { review: "approved" },
    { race: "" },
    { alignment: 2 },
    {},
  ])
    expect((await save({ changes })).status).toBe(400);
  const [one, two] = await Promise.all([save(), save()]);
  expect(one.status).toBe(200);
  expect(two.data).toEqual(one.data);
  expect(await read()).toMatchObject({
    fields: command.changes,
    missing: [],
    revision: 2,
  });
  expect((await save({ changes: { currentHp: null } })).status).toBe(409);
  expect(
    (await save({ commandId: "other-edit", sessionToken: dm })).status,
  ).toBe(409);
  const reference = sqlite
    .prepare(
      "SELECT payload_hash FROM command_receipts WHERE mutation_id='change42'",
    )
    .get()!;
  const check = {
    sessionToken,
    characterId,
    originalAction: "sheet.update",
    reference: command.commandId,
    requestHash: reference.payload_hash,
  };
  expect((await call("recovery.check", check)).data.confirmed).toBe(true);
  expect(
    (await call("recovery.check", { ...check, sessionToken: dm })).data
      .confirmed,
  ).toBe(false);
  const review = {
    sessionToken: dm,
    characterId,
    expectedRevision: 2,
    decision: "approved",
    commandId: "dm-review",
  };
  expect((await call("sheet.review", { ...review, sessionToken })).status).toBe(
    403,
  );
  expect(
    (await call("sheet.review", { ...review, expectedRevision: 1 })).status,
  ).toBe(409);
  expect((await call("sheet.review", review)).status).toBe(200);
  expect((await read()).review).toBe("approved");
  expect(
    (
      await save({
        commandId: "clear",
        expectedRevision: 3,
        changes: { armorClass: null, currentHp: -1 },
      })
    ).status,
  ).toBe(200);
  expect((await save()).data).toEqual(one.data);
  expect((await call("sheet.review", review)).data.revision).toBe(3);
  expect(await read()).toMatchObject({
    review: null,
    revision: 4,
    missing: ["AC"],
    fields: { currentHp: -1, maximumHp: 21 },
  });
  expect(
    (await call("sync-revisions", { sessionToken, characterId }, true)).data
      .revisions,
  ).toEqual({ ...before, sheet: 4 });
  expect(
    sqlite
      .prepare(
        "SELECT actor_id FROM character_sheets WHERE character_id=? AND revision=3",
      )
      .get(characterId)?.actor_id,
  ).toBe("dm");
  const imported = convertWorkbook(fixtureSheets());
  expect(() => sqlite.exec(imported.sql)).toThrow();
  expect((await read()).revision).toBe(4);
});
it("04.2 rechecks sheet ownership before committing and before disclosing reads", async () => {
  const sessionToken = await signin(),
    characterId = "player-character";
  const transfer = () => {
    sqlite.exec(
      "UPDATE characters SET player_id='other' WHERE id='player-character'",
    );
  };
  beforeCommit(transfer);
  expect(
    (
      await call("sheet.update", {
        characterId,
        sessionToken,
        commandId: "lost-access",
        section: "basics",
        expectedRevision: 1,
        changes: { strength: 15 },
      })
    ).status,
  ).toBe(403);
  expect(
    sqlite
      .prepare(
        "SELECT max(revision) n FROM character_sheets WHERE character_id=?",
      )
      .get(characterId)?.n,
  ).toBe(1);
  sqlite.exec(
    "UPDATE characters SET player_id='player' WHERE id='player-character'",
  );
  beforeAccessConfirmation = transfer;
  expect(
    (await call("sheet.read", { sessionToken, characterId }, true)).status,
  ).toBe(403);
});

it("06.4 limits both creation routes to the owning player and keeps existing PCs accessible to DMs", async () => {
  const dm = await signin("dm"),
    player = await signin();
  const before = sqlite.prepare("SELECT count(*) n FROM characters").get();
  for (const [sessionToken, targetPlayerId] of [
    [dm, undefined],
    [dm, "dm"],
    [dm, "player"],
    [player, "other"],
  ]) {
    const request = {
      sessionToken,
      targetPlayerId,
      clientMutationId: "blocked",
      name: "Blocked",
    };
    expect(
      (
        await call("character.register", {
          ...request,
          classes: [{ label: "Fighter", level: 1 }],
          scores: paperScores,
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call("character.create", {
          ...request,
          class: "Fighter",
          level: 1,
        })
      ).status,
    ).toBe(403);
  }
  expect(sqlite.prepare("SELECT count(*) n FROM characters").get()).toEqual(
    before,
  );
  expect(
    (
      await call(
        "sheet.read",
        { sessionToken: dm, characterId: "player-character" },
        true,
      )
    ).status,
  ).toBe(200);
});

it("supports character lifecycle and retains owner/history after soft deletion", async () => {
  const sessionToken = await signin(),
    dm = await signin("dm");
  expect(
    (
      await call("character.create", {
        sessionToken,
        targetPlayerId: "other",
        clientMutationId: "spoof",
        name: "Spoof",
        class: "Fighter",
        level: 1,
      })
    ).status,
  ).toBe(403);
  const created = await call("character.register", {
    sessionToken,
    clientMutationId: "new-hero",
    name: "New hero",
    classes: [{ label: "Cleric", level: 2 }],
    scores: paperScores,
  });
  expect(created.status).toBe(200);
  const characterId = created.data.character.characterId;
  expect(
    (await call("sheet.read", { sessionToken: dm, characterId }, true)).status,
  ).toBe(200);
  expect(
    (
      await call("character.update", {
        sessionToken,
        characterId,
        expectedVersion: created.data.character.version,
        name: "Updated hero",
        class: "Cleric",
        level: 3,
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await call("character.delete", {
        sessionToken,
        characterId,
        expectedVersion: 2,
      })
    ).status,
  ).toBe(200);
  expect(
    (await call("journal-status", { sessionToken, characterId }, true)).status,
  ).toBe(403);
  expect(
    sqlite
      .prepare("SELECT active FROM characters WHERE id = ?")
      .get(characterId)!.active,
  ).toBe(0);
  expect(
    (await call("account-roster", { sessionToken }, true)).data.characters,
  ).toHaveLength(1);
});

function holdJournalRead() {
  let release!: () => void, started!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const ready = new Promise<void>((resolve) => {
    started = resolve;
  });
  afterJournalRead = async () => {
    started();
    await held;
  };
  return { release, ready };
}
it("does not resurrect a journal entry when a stale update races a successful delete", async () => {
  const sessionToken = await signin();
  const created = await call("journal.create", {
    sessionToken,
    characterId: "player-character",
    clientMutationId: "delete-race",
    title: "Before",
    notes: "Before",
  });
  const input = {
    sessionToken,
    characterId: "player-character",
    entryId: created.data.entry.entryId,
    expectedUpdatedAt: created.data.entry.updatedAt,
  };
  const hold = holdJournalRead();
  const staleUpdate = call("journal.update", {
    ...input,
    title: "Stale",
    notes: "Stale",
  });
  await hold.ready;
  const deletion = await call("journal.delete", input);
  hold.release();
  expect(deletion.status).toBe(200);
  expect((await staleUpdate).status).toBe(409);
  const row = sqlite
    .prepare("SELECT updated_at,data FROM records WHERE id = ?")
    .get(input.entryId)!;
  expect(Date.parse(String(row.updated_at))).toBeGreaterThan(
    Date.parse(input.expectedUpdatedAt),
  );
  expect(JSON.parse(String(row.data)).updatedAt).toBe(row.updated_at);
  expect(
    (
      await call(
        "journal-status",
        { sessionToken, characterId: "player-character" },
        true,
      )
    ).data.journal,
  ).toEqual([]);
});
it("rejects a stale delete when a competing journal update commits first", async () => {
  const sessionToken = await signin();
  const created = await call("journal.create", {
    sessionToken,
    characterId: "player-character",
    clientMutationId: "update-race",
    title: "Before",
    notes: "Before",
  });
  const input = {
    sessionToken,
    characterId: "player-character",
    entryId: created.data.entry.entryId,
    expectedUpdatedAt: created.data.entry.updatedAt,
  };
  const hold = holdJournalRead();
  const staleDelete = call("journal.delete", input);
  await hold.ready;
  const edit = await call("journal.update", {
    ...input,
    title: "After",
    notes: "After",
  });
  hold.release();
  expect(edit.status).toBe(200);
  expect((await staleDelete).status).toBe(409);
  expect(
    (
      await call(
        "journal-status",
        { sessionToken, characterId: "player-character" },
        true,
      )
    ).data.journal[0].notes,
  ).toBe("After");
});
it("reveals from stale DM tabs only change visibility and stale hex edits are rejected", async () => {
  const sessionToken = await signin("dm");
  const input = {
    sessionToken,
    characterId: "player-character",
    territoryId: "territory",
    hexNumber: "2",
    mapX: 60,
    mapY: 70,
  };
  const original = JSON.parse(
    String(
      sqlite.prepare("SELECT data FROM records WHERE id='hex-1'").get()!.data,
    ),
  );
  const edit = await call("territory.hex.upsert", {
    ...input,
    title: "Current title",
    contents: "Current notes",
    expectedUpdatedAt: original.updatedAt,
  });
  expect(edit.status).toBe(200);
  const reveal = await call("territory.hex.upsert", {
    ...input,
    mapX: 1,
    mapY: 1,
    title: "Stale title",
    contents: "Stale notes",
    dmRevealed: true,
    revealOnly: true,
  });
  expect(reveal.status).toBe(200);
  expect(reveal.data.hex).toMatchObject({
    title: "Current title",
    contents: "Current notes",
    mapX: 60,
    mapY: 70,
    dmRevealed: true,
  });
  expect(Date.parse(reveal.data.hex.updatedAt)).toBeGreaterThan(
    Date.parse(edit.data.hex.updatedAt),
  );
  expect(
    (
      await call("territory.hex.upsert", {
        ...input,
        title: "Stale title",
        contents: "Stale notes",
        expectedUpdatedAt: original.updatedAt,
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await call("territory.hex.upsert", {
        ...input,
        title: "No version",
        contents: "No version",
      })
    ).status,
  ).toBe(409);
});
it("imports Excel calendar dates that the actual wallet recurrence function can use", async () => {
  const sheets = fixtureSheets();
  sheets["Recurring Expenses"] = [
    {
      scheduleId: "date",
      characterId: "player-character",
      label: "Monthly",
      pp: 0,
      gp: 1,
      sp: 0,
      cp: 0,
      frequency: "monthly",
      startDate: new Date("2026-01-02T00:00:00Z"),
      occurrenceCount: 0,
      active: true,
    },
  ];
  const converted = convertWorkbook(sheets);
  expect(converted.errors).toEqual([]);
  const destination = new DatabaseSync(":memory:");
  try {
    destination.exec(
      readFileSync("worker/migrations/0001_initial.sql", "utf8"),
    );
    destination.exec(converted.sql);
    const schedule = JSON.parse(
      String(
        destination
          .prepare("SELECT data FROM records WHERE kind='recurring'")
          .get()!.data,
      ),
    );
    expect(schedule.startDate).toBe("2026-01-02");

    expect(
      JSON.parse(
        String(
          destination
            .prepare("SELECT data FROM records WHERE kind='hex' LIMIT 1")
            .get()!.data,
        ),
      ).createdAt,
    ).toContain("T");
  } finally {
    destination.close();
  }
  sheets["Recurring Expenses"][0].startDate = "2026-02-31";
  expect(convertWorkbook(sheets).sql).toBeNull();
});
it("blocks importer payloads that would fail frontend record validation", () => {
  const sheets = fixtureSheets();
  sheets.Journal = [
    {
      entryId: "missing-notes",
      characterId: "player-character",
      playerId: "player",
      title: "Missing notes",
      category: "",
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    },
  ];
  sheets["Recurring Expenses"] = [
    {
      scheduleId: "count",
      characterId: "player-character",
      label: "Bad count",
      pp: 0,
      gp: 1,
      sp: 0,
      cp: 0,
      frequency: "monthly",
      startDate: "2026-01-01",
      occurrenceCount: -1,
      active: true,
    },
  ];
  const converted = convertWorkbook(sheets);
  expect(converted.sql).toBeNull();
  expect(converted.errors).toEqual(
    expect.arrayContaining([
      expect.stringContaining("Journal, row 2, notes"),
      expect.stringContaining("Recurring Expenses, row 2, occurrenceCount"),
    ]),
  );
  const noEmail = fixtureSheets();
  delete noEmail.Players[0].email;
  expect(convertWorkbook(noEmail).sql).toBeNull();
});
it("returns journals in newest-update order with a stable ID tie breaker", async () => {
  const at = "2026-01-01T00:00:00Z",
    later = "2026-10-01T00:00:00Z";
  for (const [id, date] of [
    ["a-old", at],
    ["z-new", later],
    ["b-new", later],
  ]) {
    const entry = {
      entryId: id,
      characterId: "player-character",
      playerId: "player",
      title: id,
      notes: id,
      category: "",
      createdAt: date,
      updatedAt: date,
    };
    sqlite
      .prepare(
        "INSERT INTO records(kind,id,character_id,updated_at,data) VALUES ('journal',?,'player-character',?,?)",
      )
      .run(id, date, JSON.stringify(entry));
  }
  const sessionToken = await signin();
  for (const action of ["journal-status", "bootstrap"])
    expect(
      (
        await call(
          action,
          { sessionToken, characterId: "player-character" },
          true,
        )
      ).data.journal.map((row: any) => row.entryId),
    ).toEqual(["b-new", "z-new", "a-old"]);
});
it("returns matching diagnostic references and sanitized server logs for unexpected D1 failures", async () => {
  const sessionToken = await signin();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  env.DB.prepare = () => {
    throw new Error(
      "D1_ERROR: no such table: sessions PRIVATE_TOKEN user@example.test secret SQL",
    );
  };
  const response = await worker.fetch(
    new Request(
      "http://localhost/?action=journal-status&characterId=player-character",
      { headers: { Authorization: "Bearer " + sessionToken } },
    ) as any,
    env,
  );
  const data: any = await response.json();
  expect(response.status).toBe(500);
  expect(data.code).toBe("internal_error");
  expect(response.headers.get("X-Request-ID")).toBe(data.requestId);
  expect(data.error).toContain(data.requestId);
  expect(log).toHaveBeenCalledWith(
    "campaign_request_failed",
    expect.objectContaining({
      requestId: data.requestId,
      action: "journal-status",
      failure: "database_schema",
      resource: "sessions",
    }),
  );
  expect(JSON.stringify([data, log.mock.calls])).not.toMatch(
    /PRIVATE_TOKEN|user@example.test|secret SQL/,
  );
  expect(JSON.stringify(log.mock.calls)).not.toContain(sessionToken);
});
it("provides machine-readable throttling errors and Retry-After metadata", async () => {
  for (let i = 0; i < 10; i++)
    await call("auth.login", {
      playerId: "player",
      email: "player@example.test",
      password: "wrong",
    });
  const response = await worker.fetch(
    new Request("http://localhost/", {
      method: "POST",
      headers: { Origin: "http://localhost:5173" },
      body: JSON.stringify({
        action: "auth.login",
        playerId: "player",
        email: "player@example.test",
        password: "wrong",
      }),
    }) as any,
    env,
  );
  expect(response.status).toBe(429);
  expect(((await response.json()) as any).code).toBe("rate_limited");
  expect(Number(response.headers.get("Retry-After"))).toBeGreaterThan(0);
  expect(Number(response.headers.get("Retry-After"))).toBeLessThanOrEqual(900);
  expect(response.headers.get("Access-Control-Expose-Headers")).toContain(
    "Retry-After",
  );
});

const backupTransaction = (id = 1, gp = 12) => ({
  id,
  transactionId: `local-${id}`,
  label: "Savings",
  kind: "income",
  coins: { pp: 0, gp, sp: 0, cp: 0 },
  timestamp: "Oct 15, 2026",
});
it("stores immutable wallet snapshots and retries the same request without replacing a newer backup", async () => {
  const sessionToken = await signin();
  const input = {
    sessionToken,
    characterId: "player-character",
    clientMutationId: "backup-one",
    expectedBackupId: "",
    transactions: [backupTransaction()],
    recurringExpenses: [],
  };
  const first = await call("wallet.backup.save", input);
  expect(first.status).toBe(200);
  expect(first.data).toMatchObject({
    transactionCount: 1,
    recurringExpenseCount: 0,
    isLatest: true,
  });
  // Object key order is irrelevant to the idempotency hash.
  const retry = await call("wallet.backup.save", {
    ...input,
    transactions: [
      { ...backupTransaction(), coins: { cp: 0, sp: 0, gp: 12, pp: 0 } },
    ],
  });
  expect(retry.data).toEqual(first.data);
  const second = await call("wallet.backup.save", {
    ...input,
    clientMutationId: "backup-two",
    expectedBackupId: first.data.backupId,
    transactions: [],
  });
  expect(second.status).toBe(200);
  expect((await call("wallet.backup.save", input)).data).toMatchObject({
    backupId: first.data.backupId,
    isLatest: false,
  });
  const changedRetry = await call("wallet.backup.save", {
    ...input,
    transactions: [backupTransaction(1, 99)],
  });
  expect(changedRetry.status).toBe(409);
  expect(
    sqlite.prepare("SELECT count(*) AS n FROM wallet_backups").get()!.n,
  ).toBe(2);
  const loaded = await call("wallet.backup.load", {
    sessionToken,
    characterId: "player-character",
  });
  expect(loaded.status).toBe(200);
  expect(loaded.data).toMatchObject({
    backupId: second.data.backupId,
    transactions: [],
    recurringExpenses: [],
  });
  expect(
    JSON.parse(
      String(
        sqlite
          .prepare("SELECT data FROM wallet_backups WHERE id=?")
          .get(first.data.backupId)!.data,
      ),
    ).transactions,
  ).toEqual(input.transactions);
});
it("enforces wallet backup ownership, DM access and soft deletion", async () => {
  const player = await signin(),
    other = await signin("other"),
    dm = await signin("dm");
  const input = {
    characterId: "player-character",
    clientMutationId: "owned",
    expectedBackupId: "",
    transactions: [backupTransaction()],
    recurringExpenses: [],
  };
  expect(
    (await call("wallet.backup.save", { ...input, sessionToken: other }))
      .status,
  ).toBe(403);
  expect(
    (
      await call("wallet.backup.load", {
        characterId: input.characterId,
        sessionToken: other,
      })
    ).status,
  ).toBe(403);
  expect(
    (await call("wallet.backup.save", { ...input, sessionToken: dm })).status,
  ).toBe(200);
  expect(
    (
      await call("wallet.backup.load", {
        characterId: input.characterId,
        sessionToken: player,
      })
    ).status,
  ).toBe(200);
  sqlite
    .prepare("UPDATE characters SET active=0 WHERE id=?")
    .run(input.characterId);
  expect(
    (
      await call("wallet.backup.load", {
        characterId: input.characterId,
        sessionToken: dm,
      })
    ).status,
  ).toBe(403);
  expect(
    sqlite.prepare("SELECT count(*) AS n FROM wallet_backups").get()!.n,
  ).toBe(1);
});
it("rejects invalid wallet snapshots atomically and locates the bad field without leaking values", async () => {
  const sessionToken = await signin();
  const input = {
    sessionToken,
    characterId: "player-character",
    clientMutationId: "safe",
    expectedBackupId: "",
    transactions: [backupTransaction()],
    recurringExpenses: [],
  };
  const saved = await call("wallet.backup.save", input);
  const bad = await call("wallet.backup.save", {
    ...input,
    clientMutationId: "bad",
    transactions: [
      {
        ...backupTransaction(),
        coins: { pp: 0, gp: "PRIVATE_INVALID_VALUE", sp: 0, cp: 0 },
      },
    ],
  });
  expect(bad.status).toBe(400);
  expect(bad.data.error).toContain("transactions[0].coins.gp");
  expect(JSON.stringify(bad.data)).not.toContain("PRIVATE_INVALID_VALUE");
  for (const transactions of [
    [backupTransaction(), backupTransaction()],
    [{ ...backupTransaction(), note: { secret: true } }],
  ]) {
    expect(
      (
        await call("wallet.backup.save", {
          ...input,
          clientMutationId: "bad-duplicate",
          transactions,
        })
      ).status,
    ).toBe(400);
  }
  expect(
    (
      await call("wallet.backup.save", {
        ...input,
        clientMutationId: undefined,
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await call("wallet.backup.load", {
        sessionToken,
        characterId: input.characterId,
      })
    ).data.backupId,
  ).toBe(saved.data.backupId);
  expect(
    sqlite.prepare("SELECT count(*) AS n FROM wallet_backups").get()!.n,
  ).toBe(1);
});
it("reports a missing wallet backup and sanitizes an invalid stored snapshot", async () => {
  const sessionToken = await signin();
  const input = { sessionToken, characterId: "player-character" };
  const missing = await call("wallet.backup.load", input);
  expect(missing.status).toBe(404);
  expect(missing.data).toMatchObject({ code: "not_found" });
  await call("wallet.backup.save", {
    ...input,
    clientMutationId: "bad-store",
    expectedBackupId: "",
    transactions: [],
    recurringExpenses: [],
  });
  sqlite.prepare("UPDATE wallet_backups SET data=?").run(
    JSON.stringify({
      transactions: [{ note: "PRIVATE_SAVED_DATA" }],
      recurringExpenses: [],
    }),
  );
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const corrupt = await call("wallet.backup.load", input);
  expect(corrupt.status).toBe(500);
  expect(corrupt.data.requestId).toBeTruthy();
  expect(JSON.stringify([corrupt.data, log.mock.calls])).not.toContain(
    "PRIVATE_SAVED_DATA",
  );
});

it("rejects stale and missing wallet versions, including competing saves from two devices", async () => {
  const sessionToken = await signin();
  const input = {
    sessionToken,
    characterId: "player-character",
    expectedBackupId: "",
    transactions: [backupTransaction()],
    recurringExpenses: [],
  };
  const results = await Promise.all([
    call("wallet.backup.save", { ...input, clientMutationId: "device-a" }),
    call("wallet.backup.save", {
      ...input,
      clientMutationId: "device-b",
      transactions: [],
    }),
  ]);
  expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
  const winner = results.find((result) => result.status === 200)!;
  const loaded = await call("wallet.backup.load", {
    sessionToken,
    characterId: input.characterId,
  });
  expect(loaded.data.backupId).toBe(winner.data.backupId);
  expect(
    sqlite.prepare("SELECT count(*) AS n FROM wallet_backups").get()!.n,
  ).toBe(1);
  expect(
    (
      await call("wallet.backup.save", {
        ...input,
        expectedBackupId: undefined,
        clientMutationId: "missing-version",
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await call("wallet.backup.save", {
        ...input,
        clientMutationId: "stale-version",
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await call("wallet.backup.save", {
        ...input,
        expectedBackupId: winner.data.backupId,
        clientMutationId: "reviewed-version",
      })
    ).status,
  ).toBe(200);
});
it("creates one character for concurrent/retried requests and rejects reused keys with different details", async () => {
  const sessionToken = await signin();
  const input = {
    sessionToken,
    name: "Retry hero",
    classes: [{ label: "Fighter", level: 1 }],
    scores: paperScores,
    clientMutationId: "create-once",
  };
  const [first, retry] = await Promise.all([
    call("character.register", input),
    call("character.register", input),
  ]);
  expect(first.status).toBe(200);
  expect(retry.status).toBe(200);
  expect(first.data.character).toEqual(retry.data.character);
  expect(first.data.character.version).toBe(1);
  expect(
    sqlite
      .prepare(
        "SELECT count(*) AS n FROM characters WHERE creation_mutation_id=?",
      )
      .get("create-once")!.n,
  ).toBe(1);
  expect(
    (await call("character.register", { ...input, name: "Different hero" }))
      .status,
  ).toBe(409);
  expect(
    (
      await call("character.register", {
        ...input,
        clientMutationId: undefined,
      })
    ).status,
  ).toBe(400);
  const id = first.data.character.characterId;
  await call("character.update", {
    sessionToken,
    characterId: id,
    name: "Renamed",
    class: "Fighter",
    level: 2,
    expectedVersion: 1,
  });
  expect(
    (await call("character.register", input)).data.character,
  ).toMatchObject({
    name: "Renamed",
    version: 2,
  });
  await call("character.delete", {
    sessionToken,
    characterId: id,
    expectedVersion: 2,
  });
  expect((await call("character.register", input)).status).toBe(409);
  expect(
    sqlite.prepare("SELECT active FROM characters WHERE id=?").get(id)!.active,
  ).toBe(0);
});
it("rejects stale character edits/deletions and exposes current versions through the roster", async () => {
  const sessionToken = await signin();
  const input = {
    sessionToken,
    characterId: "player-character",
    name: "New name",
    class: "Fighter",
    level: 1,
    expectedVersion: 1,
  };
  const changed = await call("character.update", input);
  expect(changed.status).toBe(200);
  expect(changed.data.character.version).toBe(2);
  expect(
    (await call("character.update", { ...input, name: "Old name", level: 2 }))
      .status,
  ).toBe(409);
  expect(
    (await call("character.update", { ...input, expectedVersion: undefined }))
      .status,
  ).toBe(400);
  expect(
    (
      await call("character.delete", {
        sessionToken,
        characterId: input.characterId,
        expectedVersion: 1,
      })
    ).status,
  ).toBe(409);
  const roster = await call("account-roster", { sessionToken }, true);
  expect(roster.data.characters[0]).toMatchObject({
    name: "New name",
    level: 1,
    version: 2,
  });
  expect(
    (await call("character.update", { ...input, expectedVersion: 2, level: 2 }))
      .data.character,
  ).toMatchObject({ name: "New name", version: 3, level: 2 });
});
it("repairs older local map fixtures while preserving assigned maps and real campaigns", () => {
  const repair = readFileSync("scripts/repair-d1-fixture-maps.sql", "utf8");
  const removeMaps = () =>
    sqlite
      .prepare(
        "UPDATE territories SET data=json_remove(data,'$.mapUrl','$.mapFileName','$.poiMapUrl','$.poiMapFileName') WHERE id='territory'",
      )
      .run();
  const territory = () =>
    JSON.parse(
      String(
        sqlite
          .prepare("SELECT data FROM territories WHERE id='territory'")
          .get()!.data,
      ),
    );
  removeMaps();
  sqlite.exec(repair);
  expect(territory().mapUrl).toBe("/demo-territory-player.svg");
  expect(territory().name).toBe("Test Territory");
  sqlite
    .prepare(
      "UPDATE territories SET data=json_set(data,'$.mapUrl','/my-map.svg') WHERE id='territory'",
    )
    .run();
  sqlite.exec(repair);
  expect(territory().mapUrl).toBe("/my-map.svg");
  removeMaps();
  sqlite
    .prepare(
      "UPDATE settings SET value='Actual campaign' WHERE key='campaignName'",
    )
    .run();
  sqlite.exec(repair);
  expect(territory().mapUrl).toBeUndefined();
  expect(sqlite.prepare("SELECT count(*) AS n FROM characters").get()!.n).toBe(
    2,
  );
});

it("11.2 protects loyalty on reads, writes, roster edits and stale saves", async () => {
  const player = await signin(),
    dm = await signin("dm"),
    force = await createForce(player);
  const address = {
    characterId: "player-character",
    retainerId: force.retainerId,
  };
  const read = (sessionToken = dm) =>
    versioned("loyalty.read", { ...address, sessionToken });
  const save = (expectedVersion: number, base: number, sessionToken = dm) =>
    versioned("loyalty.save", {
      ...address,
      sessionToken,
      expectedVersion,
      base,
      since: "",
      note: "Private river rescue",
    });
  expect((await read(player)).status).toBe(403);
  expect((await save(0, 90, player)).status).toBe(403);
  expect((await read()).data.profile).toMatchObject({
    base: 50,
    version: 0,
    note: "",
  });
  expect((await save(0, 101)).status).toBe(400);
  const trained = await versioned("sheet.update", {
    sessionToken: player,
    characterId: address.characterId,
    section: "basics",
    expectedRevision: 1,
    changes: { ...readinessFields, charisma: 15 },
    commandId: "initial-scores",
  });
  expect(trained.status, JSON.stringify(trained.data)).toBe(200);
  const saved = await save(0, 63);
  expect(saved.status, JSON.stringify(saved.data)).toBe(200);
  expect(saved.data).toMatchObject({
    charisma: 15,
    charismaAdjustment: 15,
    hired: "2026-10-01",
  });
  expect(saved.data.profile.version).toBe(1);
  expect((await save(0, 80)).status).toBe(409);
  expect((await save(1, 69)).status).toBe(200);
  expect(
    (
      await versioned("loyalty.read", {
        ...address,
        sessionToken: dm,
        characterId: "other-character",
      })
    ).status,
  ).toBe(403);
  sqlite
    .prepare(
      "UPDATE records SET data=json_set(data,'$.name','New name','$.landService','exempt') WHERE kind='retainer' AND id=?",
    )
    .run(force.retainerId);
  expect((await read()).data).toMatchObject({
    name: "New name",
    kind: "pledged",
    reference: { service: 10 },
    profile: { version: 2, base: 69, note: "Private river rescue" },
  });
  const status = await versioned(
    "retainer-status",
    { characterId: address.characterId, sessionToken: player },
    "GET",
  );
  expect(status.status).toBe(200);
  expect(JSON.stringify(status.data)).not.toMatch(/loyalty|river rescue/i);
  beforeAccessConfirmation = () =>
    sqlite
      .prepare(
        "UPDATE records SET data=json_set(data,'$.active',0) WHERE kind='retainer' AND id=?",
      )
      .run(force.retainerId);
  const removed = await read();
  expect(removed.status).toBe(403);
  expect(JSON.stringify(removed.data)).not.toContain("Private river rescue");
  expect((await read()).status).toBe(403);
  expect((await save(2, 99)).status).toBe(403);
});
it("13.1 keeps situations private, commits only on opening and releases the solo PC on conclusion", async () => {
  const dm = await signin("dm"),
    sessionToken = await signin(),
    other = await signin("other"),
    characterId = "player-character";
  const pc = { sessionToken, characterId };
  const desk = { sessionToken: dm };
  const scene = {
    title: "Dusk at the monastery",
    body: "A lantern flares.",
    prompt: "What do you do?",
    location: "M4",
    cue: "Secret trigger",
    notes: "Secret keeper",
  };
  const draft = {
    ...desk,
    id: "gate",
    expectedVersion: 0,
    scene,
    state: "draft",
  };
  const ok = async (action: string, input: Record<string, unknown>) => {
    const r = await versioned(action, input);
    expect(r.status, action + JSON.stringify(r.data).slice(0, 300)).toBe(200);
    return r.data;
  };
  expect((await versioned("adventure.desk", { sessionToken })).status).toBe(
    403,
  );
  expect(
    (await versioned("adventure.prepare", { ...draft, sessionToken })).status,
  ).toBe(403);
  await ok("adventure.prepare", draft);
  expect((await versioned("adventure.prepare", draft)).status).toBe(409);
  expect((await ok("adventure.desk", desk)).drafts).toMatchObject([
    { scene, version: 1 },
  ]);
  const list = (token: string) =>
    ok("chat.list", { sessionToken: token, view: "active" });
  expect((await list(sessionToken)).items).toEqual([]);
  const opening = {
    ...desk,
    id: "gate",
    expectedVersion: 1,
    scene,
    commandId: "open-gate",
    characterId,
    ownerId: "player",
  };
  expect(
    (await versioned("adventure.open", { ...opening, sessionToken })).status,
  ).toBe(403);
  expect((await versioned("adventure.open", opening)).status).toBe(409);
  expect(sqlite.prepare("SELECT * FROM character_commitments").all()).toEqual(
    [],
  );
  expect(
    (
      await call("sheet.update", {
        ...pc,
        section: "basics",
        expectedRevision: 1,
        changes: readinessFields,
        commandId: "become-ready",
      })
    ).status,
  ).toBe(200);
  expect(
    (await versioned("adventure.open", { ...opening, expectedVersion: 0 }))
      .status,
  ).toBe(409);
  const { thread } = await ok("adventure.open", opening);
  expect((await ok("adventure.open", opening)).thread).toBe(thread);
  expect((await ok("adventure.desk", desk)).drafts).toEqual([]);
  expect(
    (
      await versioned("adventure.open", {
        ...opening,
        id: "new",
        expectedVersion: 0,
        commandId: "other",
      })
    ).status,
  ).toBe(409);
  expect(
    sqlite
      .prepare("SELECT source_id,due_at,released_at FROM character_commitments")
      .all(),
  ).toEqual([{ source_id: thread, due_at: null, released_at: null }]);
  const chat = { ...pc, thread },
    ref = { ...chat, ...desk };
  expect((await list(sessionToken)).items).toMatchObject([
    { thread, unread: true, speaker: scene.title },
  ]);
  expect((await list(other)).items).toEqual([]);
  expect(
    (
      await versioned("chat.read", {
        ...chat,
        sessionToken: other,
        characterId: "other-character",
      })
    ).status,
  ).toBe(403);
  const page = await ok("chat.read", chat);
  expect(page).toMatchObject({
    adventure: true,
    lines: [{ body: "A lantern flares.\n\nWhat do you do?" }],
  });
  expect(JSON.stringify(page)).not.toContain("Secret");
  expect((await ok("chat.read", ref)).preparation.notes).toBe(scene.notes);
  const end = {
    ...chat,
    expectedRevision: 1,
    commandId: "end",
    kind: "end",
    body: "",
  };
  expect((await versioned("chat.send", end)).status).toBe(403);
  await ok("chat.send", {
    ...chat,
    expectedRevision: 1,
    commandId: "respond",
    kind: "say",
    body: "I climb.",
  });
  expect((await list(dm)).unread).toBe(1);
  await ok("chat.send", {
    ...ref,
    expectedRevision: 2,
    commandId: "reply",
    kind: "reply",
    body: "You reach the roof.",
  });
  await ok("chat.send", { ...end, ...desk, expectedRevision: 3 });
  expect(
    sqlite
      .prepare("SELECT * FROM character_commitments WHERE released_at IS NULL")
      .all(),
  ).toEqual([]);
  expect((await list(sessionToken)).active).toBe(1);
  await ok("chat.seen", { ...chat, revision: 4 });
  expect((await list(sessionToken)).active).toBe(0);
  expect((await ok("chat.read", chat)).lines).toHaveLength(4);
  await ok("adventure.open", {
    ...opening,
    id: "new",
    expectedVersion: 0,
    commandId: "other",
  });
});

async function monasteryParty() {
  const dm = await signin("dm"),
    sessionToken = await signin(),
    other = await signin("other");
  const a = { sessionToken, characterId: "player-character" },
    b = { sessionToken: other, characterId: "other-character" };
  const create = await call("character.register", {
    name: "Hilda",
    scores: { ...paperScores, strength: 16 },
    classes: [{ label: "Fighter", level: 1 }],
    clientMutationId: "register-hilda",
    sessionToken,
  });
  const extra = {
    sessionToken,
    characterId: create.data.character.characterId,
  };
  const run = async (
    action: string,
    input: Record<string, unknown>,
    expected = 200,
  ) => {
    const result = await versioned(action, input);
    expect(
      result.status,
      action + JSON.stringify(result.data).slice(0, 230),
    ).toBe(expected);
    return result.data;
  };
  const group = "group-13";
  const join = (pc: string) =>
    sqlite
      .prepare(
        "INSERT INTO geo_party_members(character_id,party_id,token,joined_ms) VALUES(?,?,?,5)",
      )
      .run(pc, group, crypto.randomUUID());
  sqlite
    .prepare("INSERT INTO geo_party_groups(id,leader) VALUES(?,?)")
    .run(group, a.characterId);
  join(a.characterId);
  join(b.characterId);
  join(extra.characterId);
  const desk = async () => run("adventure.desk", { sessionToken: dm });
  const member = (who: typeof a, ownerId = "player") => ({
    id: who.characterId,
    ownerId,
  });
  const party = {
    id: group,
    revision: (await desk()).characters.find(
      (c: { id: string }) => c.id === a.characterId,
    ).partyRevision,
    members: [member(a), member(b, "other")],
  };
  const input = {
    sessionToken: dm,
    characterId: a.characterId,
    ownerId: "player",
    commandId: "enter",
    id: "gate",
    expectedVersion: 0,
    scene: {
      title: "Gate",
      body: "A voice calls.",
      prompt: "Who answers?",
      notes: "Secret",
      location: "M4",
      cue: "Hidden",
    },
    party,
  };
  const open = (p: typeof party, expected = 409) =>
    run("adventure.open", { ...input, party: p }, expected);
  const ready = async (pc: typeof a) => {
    const res = await call("sheet.update", {
      ...pc,
      section: "basics",
      expectedRevision: 1,
      changes:
        pc === extra ? { ...readinessFields, strength: 16 } : readinessFields,
      commandId: crypto.randomUUID(),
    });
    expect(res.status, JSON.stringify(res.data).slice(0, 200)).toBe(200);
  };
  await ready(a);
  return {
    dm,
    sessionToken,
    other,
    a,
    b,
    extra,
    run,
    member,
    party,
    opening: input,
    open,
    ready,
    desk,
  };
}

it("14.8 leaders propose the entire party, with a fresh roster check at review", async () => {
  const { a, b, extra, dm, ready, run, opening } = await monasteryParty();
  const desk = { sessionToken: dm },
    board = (sessionToken: string) =>
      run("adventure.requests", { sessionToken });
  const leader = (await board(a.sessionToken)).characters.find(
    (p: any) => p.id === a.characterId,
  );
  expect(leader.party.names).toHaveLength(3);
  expect((await board(b.sessionToken)).characters[0].party).toBeUndefined();
  const request = {
    ...a,
    partyStamp: leader.party.stamp,
    commandId: "request-abbey",
    title: "The abbey",
    proposal: "Search the ruins.",
  };
  await run("adventure.request", { ...request, ...b }, 409);
  const { id } = await run("adventure.request", request);
  expect((await run("adventure.request", request)).id).toBe(id);
  expect((await board(b.sessionToken)).requests).toHaveLength(0);
  expect(JSON.stringify((await board(a.sessionToken)).requests)).not.toContain(
    "ownerId",
  );
  expect((await board(dm)).requests[0].participants).toHaveLength(3);
  expect((await run("chat.list", { ...desk, view: "badge" })).requests).toBe(1);
  await run(
    "adventure.decline",
    { ...a, id, reason: "No", commandId: "decline" },
    403,
  );
  await ready(b);
  await ready(extra);
  const approval = { ...opening, id };
  const { thread } = await run("adventure.open", approval);
  expect((await run("adventure.open", approval)).thread).toBe(thread);
  expect((await board(dm)).requests).toHaveLength(0);
  expect(
    (
      await run("chat.list", {
        ...desk,
        view: "active",
        search: "Gate",
        forCharacter: extra.characterId,
      })
    ).items[0].thread,
  ).toBe(thread);
  expect(
    (await run("chat.list", { ...desk, view: "active", search: "not here" }))
      .items,
  ).toHaveLength(0);
  await run(
    "adventure.decline",
    {
      ...desk,
      id,
      characterId: a.characterId,
      commandId: "late",
      reason: "No",
    },
    409,
  );
});
it("14.8 a request does not commit anyone and cannot open with a changed party", async () => {
  const { a, dm, b, run, opening } = await monasteryParty();
  const partyStamp = (
    await run("adventure.requests", { sessionToken: a.sessionToken })
  ).characters.find((p: any) => p.id === a.characterId).party.stamp;
  const { id } = await run("adventure.request", {
    ...a,
    title: "Cave",
    proposal: "Go down.",
    partyStamp,
    commandId: "cave",
  });
  sqlite
    .prepare("DELETE FROM geo_party_members WHERE character_id=?")
    .run(b.characterId);
  await run("adventure.open", { ...opening, id }, 409);
  await run("adventure.decline", {
    sessionToken: dm,
    id,
    characterId: a.characterId,
    reason: "Regroup",
    commandId: "decline",
  });
  expect(
    (await run("adventure.requests", { sessionToken: a.sessionToken }))
      .requests[0].reason,
  ).toBe("Regroup");
});
it("13.10 protects a turn from a simultaneous post and checks ownership before returning private data", async () => {
  const { a, b, party, ready, run, open, dm } = await monasteryParty();
  await ready(b);
  const { thread } = await open(party, 200);
  const action = {
    ...a,
    thread,
    commandId: "answer",
    kind: "say",
    body: "I ask the sentry.",
    expectedRevision: 1,
  };
  // Another login posts after the Worker read the head, before the batch.
  const interleave = (revision: number, priv: boolean) =>
    beforeCommit(() => {
      sqlite
        .prepare(
          `INSERT INTO adventure_lines(thread,revision,opening,player_id,actor_id,kind,body,speaking_pc,private_pc)
  SELECT thread,?,opening,'other','other','say',?,'other-character',? FROM adventure_lines WHERE thread=? AND revision=1`,
        )
        .run(
          revision,
          priv ? "My secret." : "I wait.",
          priv ? b.characterId : null,
          thread,
        );
    });
  interleave(2, false);
  await run("chat.send", action, 409);
  expect((await run("chat.read", { ...a, thread })).lines.at(-1).body).toBe(
    "I wait.",
  );
  // A hidden reply on a different account cannot change the sender's cursor.
  interleave(3, true);
  const post = { ...action, expectedRevision: 2 };
  const ack = await run("chat.send", post);
  expect(ack.revision).toBe(3);
  expect(await run("chat.send", post)).toEqual(ack);
  const page = await run("chat.read", { ...a, thread });
  expect(page.lines.map((l: Row) => l.revision)).toEqual([1, 2, 3]);
  expect(JSON.stringify(page)).not.toContain("My secret.");
  expect(
    (await run("chat.read", { ...a, thread, sessionToken: dm })).revision,
  ).toBe(4);
  const loseAccess = () =>
    sqlite.exec(
      "UPDATE characters SET player_id='player' WHERE id='other-character'",
    );
  beforeAccessConfirmation = loseAccess;
  const denied = await run("chat.read", { ...b, thread }, 403);
  expect(JSON.stringify(denied)).not.toContain("My secret.");
  await run("chat.read", { ...a, characterId: b.characterId, thread }, 403);
});

it("13.10 releases a future party on Eastern midnight after a DST change and tracks the ending per reader", async () => {
  const { a, b, party, ready, run, open, dm } = await monasteryParty();
  await ready(b);
  const { thread } = await open(party, 200);
  const ending = {
    ...a,
    sessionToken: dm,
    thread,
    expectedRevision: 1,
    totals: {
      date: "2040-03-12",
      ending: "Home.",
      xp: 0,
      coins: { pp: 0, gp: 0, sp: 0, cp: 0 },
      treasure: "",
    },
  };
  const { review } = await run("adventure.preview", ending);
  await run("adventure.finish", {
    ...ending,
    review,
    commandId: "end-on-monday",
  });
  const active = async (pc: typeof a) =>
    (await run("chat.list", { sessionToken: pc.sessionToken, view: "active" }))
      .items;
  expect(await active(a)).toHaveLength(1);
  await run("chat.seen", { ...a, thread, revision: 2 });
  expect(await active(a)).toHaveLength(0);
  expect(await active(b)).toHaveLength(1);
  await run("adventure.return", {
    ...b,
    thread,
    commandId: "pick",
    hexId: "damocles/I5",
  });
  const status = async (pc: typeof a) =>
    (await versioned("character.availability", pc, "GET")).data.availability;
  const until = Date.parse("2040-03-12T04:00:00Z");
  expect((await status(a)).timeLock.until).toBe(until);
  expect((await status(b)).timeLock.until).toBe(until);
  // Advance the application clock without expiring the synthetic logins.
  sqlite
    .prepare("UPDATE sessions SET expires_at=?")
    .run("2041-01-01T00:00:00.000Z");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(until - 1);
  expect((await status(b)).timeLock.day).toBe(ending.totals.date);
  vi.setSystemTime(until);
  expect((await status(a)).timeLock).toBeFalsy();
  expect((await status(b)).timeLock).toBeFalsy();
});

it("13.9 splits XP once across the original party, keeps treasure manual and lets players discuss returns", async () => {
  const { a, b, extra, dm, party, ready, run, open, desk } =
    await monasteryParty();
  await ready(b);
  const sheet = async (pc: typeof a) =>
    (await call("sheet.read", pc, true)).data.sheet;
  for (const pc of [a, b]) {
    const book = (await call("progress.read", pc)).data;
    if ((await sheet(pc)).classes[0].xp == null) {
      const r = await call("progress.change", {
        ...pc,
        sheetRevision: book.sheetRevision,
        expectedRevision: book.revision,
        commandId: crypto.randomUUID(),
        change: { kind: "start", slot: 1, amount: 0 },
      });
      expect(r.status, JSON.stringify(r.data)).toBe(200);
    }
  }
  const baseline = (await sheet(a)).classes[0].xp;
  const { thread } = await open(party, 200);
  sqlite
    .prepare("DELETE FROM geo_party_members WHERE character_id=?")
    .run(b.characterId);
  const totals = {
    date: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
    ending: "The bell is safe.",
    coins: { pp: 1, gp: 33, sp: 4, cp: 0 },
    xp: 101,
    treasure: "A silver cup",
  };
  const input = { ...a, sessionToken: dm, thread, expectedRevision: 1, totals };
  const read = (pc: typeof a) => run("chat.read", { ...pc, thread });
  await run("adventure.preview", { ...input, ...a }, 403);
  await run(
    "adventure.preview",
    { ...input, totals: { ...totals, date: "2000-01-01" } },
    400,
  );
  const { summary, review } = await run("adventure.preview", input);
  expect(summary.shares).toHaveLength(2);
  expect(summary.shares).toMatchObject([{ xp: 50 }, { xp: 50 }]);
  expect((await sheet(a)).classes[0].xp).toBe(baseline);
  const finish = { ...input, commandId: "finish", review };
  await run(
    "adventure.finish",
    { ...finish, totals: { ...totals, xp: 200 } },
    409,
  );
  await run("sheet.update", {
    ...b,
    section: "basics",
    commandId: "edit-between-reviews",
    expectedRevision: (await sheet(b)).revision,
    changes: { maximumHp: 12, currentHp: 11 },
  });
  await run("adventure.finish", finish, 409);
  expect((await sheet(a)).classes[0].xp).toBe(baseline);
  finish.review = (await run("adventure.preview", input)).review;
  expect((await desk()).active).toHaveLength(1);
  const inventory = await run("gear.read", a);
  // Fail at the last share, after the release and XP statements. There
  // must be no partial award or receipt, and the review must be reusable.
  const beforeFailure = await sheet(b);
  sqlite.exec(`CREATE TEMP TRIGGER interrupted_grant BEFORE INSERT ON adventure_shares
    WHEN new.character_id='player-character' BEGIN SELECT raise(ABORT,'Interrupted award constraint'); END;`);
  try {
    await run("adventure.finish", finish, 409);
    expect((await sheet(a)).classes[0].xp).toBe(baseline);
    expect(await sheet(b)).toEqual(beforeFailure);
    expect((await read(b)).revision).toBe(1);
    expect((await desk()).active).toHaveLength(1);
    expect(
      sqlite
        .prepare(
          "SELECT count(*) n FROM character_commitments WHERE source_id=? AND released_at IS NULL",
        )
        .get(thread)?.n,
    ).toBe(2);
    expect(
      sqlite.prepare("SELECT count(*) n FROM adventure_returns").get()?.n,
    ).toBe(0);
  } finally {
    sqlite.exec("DROP TRIGGER interrupted_grant");
  }
  const result = await run("adventure.finish", finish);
  expect(await run("adventure.finish", finish)).toEqual(result);
  await run("adventure.finish", { ...finish, commandId: "finish-again" }, 409);
  expect((await sheet(a)).classes[0].xp).toBe(baseline + 50);
  expect(await run("gear.read", a)).toEqual(inventory);
  expect((await read(b)).conclusion).toEqual(summary);
  expect((await desk()).active).toEqual([]);
  const discuss = {
    ...a,
    thread,
    commandId: "split",
    body: "You keep the cup.",
    expectedRevision: 2,
  };
  await run("adventure.discuss", { ...discuss, ...extra }, 403);
  await run("adventure.discuss", discuss);
  expect((await read(b)).lines.at(-1).body).toBe(discuss.body);
  expect((await read(b)).kind).toBe("end");
  await run("adventure.discuss", {
    ...discuss,
    sessionToken: dm,
    commandId: "reply-about-cup",
    expectedRevision: 3,
    body: "The cup is worth 10 gp.",
  });
  expect((await read(a)).lines.at(-1).body).toBe("The cup is worth 10 gp.");
  expect((await desk()).active).toEqual([]);
  const dest = { ...a, thread, commandId: "home", hexId: "damocles/M4" };
  await run("adventure.return", { ...dest, ...extra }, 403);
  await run("adventure.return", { ...dest, hexId: "unknown" }, 400);
  const move = await run("adventure.return", dest);
  expect(await run("adventure.return", dest)).toEqual(move);
  await run(
    "adventure.return",
    { ...dest, commandId: "different", hexId: "damocles/I2" },
    409,
  );
  expect((await read(a)).returnOptions).toEqual([]);
  expect((await run("world.location", a)).current.hexId).toBe(dest.hexId);
  expect(
    (await versioned("character.availability", a, "GET")).data.availability
      .timeLock.day,
  ).toBe(totals.date);
  await run("adventure.return", {
    ...dest,
    ...b,
    commandId: "stay",
    hexId: null,
  });
  expect(
    (await versioned("character.availability", b, "GET")).data.availability
      .timeLock.day,
  ).toBe(totals.date);
  expect((await read(b)).returnOptions).toEqual([]);
});

it("13.8 separates referee notes from chat cursors, NPC speech and party responses", async () => {
  const { dm, a, b, ready, party, open, desk, run } = await monasteryParty();
  await ready(b);
  const { thread } = await open(party, 200);
  const ref = { ...a, thread, sessionToken: dm };
  const read = (who: typeof a) => run("chat.read", { ...who, thread });
  const notes = {
    sessionToken: dm,
    thread,
    expectedVersion: 0,
    notes: "The key is hidden upstairs.",
  };
  await run("adventure.notes", { ...notes, sessionToken: a.sessionToken }, 403);
  await run("adventure.notes", { ...notes, notes: "x".repeat(4001) }, 400);
  expect((await read(ref)).refereeNotes).toEqual({ version: 0, notes: "" });
  await run("adventure.notes", notes);
  await run("adventure.notes", { ...notes, notes: "Old tab" }, 409);
  const updated = await run("chat.read", { ...ref, since: 1, notesVersion: 0 });
  expect(updated).toMatchObject({
    revision: 1,
    refereeNotes: { version: 1, notes: notes.notes },
  });
  expect(
    (await run("chat.read", { ...ref, since: 1, notesVersion: 1 })).unchanged,
  ).toBe(true);
  expect(
    (await run("chat.read", { ...a, thread, since: 1, notesVersion: 0 }))
      .unchanged,
  ).toBe(true);
  const speech = {
    ...ref,
    commandId: "speak",
    expectedRevision: 1,
    kind: "reply",
    body: "Good evening.",
    npcName: "  Brother Tom  ",
  };
  await run("chat.send", { ...speech, ...a, kind: "say" }, 400);
  await run("chat.send", { ...speech, npcName: "New\nline" }, 400);
  await run("chat.send", { ...speech, sceneTurn: { operation: "ask" } }, 400);
  await run(
    "chat.send",
    { ...speech, body: "", dice: { operation: "roll", expression: "d6" } },
    400,
  );
  await run("chat.send", speech);
  await run("chat.send", speech);
  for (const who of [a, b]) {
    const page = await read(who);
    expect(page).not.toHaveProperty("refereeNotes");
    expect(JSON.stringify(page)).not.toContain(notes.notes);
    expect(page.revision).toBe(2);
    expect(page.lines.at(-1)).toMatchObject({
      npcName: "Brother Tom",
      body: speech.body,
    });
  }
  await run("chat.send", {
    ...speech,
    commandId: "aside",
    kind: "whisper",
    body: "Keep quiet.",
    expectedRevision: 2,
  });
  expect((await read(b)).revision).toBe(2);
  expect((await read(a)).lines.at(-1)).toMatchObject({
    npcName: "Brother Tom",
    privateWith: a.characterId,
  });
  expect((await desk()).active).toMatchObject([
    {
      thread,
      responses: { lastPostAt: null },
      pendingRolls: 0,
      reviewRoll: false,
      playerPosted: false,
    },
  ]);
  await run("chat.send", {
    ...a,
    thread,
    kind: "say",
    expectedRevision: 3,
    commandId: "answer",
    body: "I follow him.",
  });
  expect((await desk()).active).toMatchObject([
    {
      thread,
      responses: { lastPostAt: expect.any(Number) },
      playerPosted: true,
    },
  ]);
  await run("chat.send", {
    ...ref,
    kind: "end",
    expectedRevision: 4,
    commandId: "end",
    body: "",
  });
  await run("adventure.notes", { ...notes, expectedVersion: 1 }, 409);
  expect((await read(ref)).refereeNotes.notes).toBe(notes.notes);
  expect((await desk()).active).toEqual([]);
});

it("13.2 freezes a reviewed party subset, shares one conversation and releases only participating PCs", async () => {
  const {
    dm,
    sessionToken,
    other,
    a,
    b,
    extra,
    run,
    member,
    party,
    open,
    ready,
    desk,
  } = await monasteryParty();
  await open(party);
  expect(sqlite.prepare("SELECT * FROM adventure_scenes").all()).toEqual([]);
  await ready(b);
  await open({ ...party, members: [member(a), member(a)] });
  await open({ ...party, members: [member(a), member(b)] });
  await open({
    ...party,
    members: [member(a), { id: "stranger", ownerId: "other" }],
  });
  await open({ ...party, revision: party.revision - 1 });
  beforeCommit(() =>
    sqlite
      .prepare("UPDATE geo_party_groups SET revision=revision+1 WHERE id=?")
      .run(party.id),
  );
  await open(party);
  expect(sqlite.prepare("SELECT * FROM character_commitments").all()).toEqual(
    [],
  );
  party.revision++;
  const { thread } = await open(party, 200);
  sqlite
    .prepare("DELETE FROM geo_party_members WHERE character_id=?")
    .run(b.characterId);
  expect((await open(party, 200)).thread).toBe(thread);
  expect((await desk()).active).toHaveLength(1);
  expect(
    sqlite
      .prepare("SELECT * FROM character_commitments WHERE released_at IS NULL")
      .all(),
  ).toHaveLength(2);
  const chat = (pc: typeof a) => ({ ...pc, thread });
  const list = (token: string) =>
    run("chat.list", { sessionToken: token, view: "active" });
  for (const token of [dm, sessionToken, other])
    expect((await list(token)).items).toHaveLength(1);
  await run("chat.read", chat(extra), 403);
  await run(
    "chat.send",
    {
      ...chat(extra),
      body: "Intrude",
      kind: "say",
      commandId: "trespass",
      expectedRevision: 1,
    },
    403,
  );
  const page = await run("chat.read", chat(b));
  expect(page.participants).toHaveLength(2);
  expect(JSON.stringify(page)).not.toContain("Secret");
  await run("chat.seen", { ...chat(a), revision: 1 });
  const say = (pc: typeof a, expectedRevision: number, body: string) =>
    run("chat.send", {
      ...chat(pc),
      expectedRevision,
      kind: "say",
      body,
      commandId: crypto.randomUUID(),
    });
  await say(b, 1, "I answer.");
  expect((await list(sessionToken)).unread).toBe(1);
  expect((await list(other)).unread).toBe(0);
  await say(a, 2, "I listen.");
  const ref = { ...chat(a), sessionToken: dm };
  expect((await run("chat.read", chat(b))).lines.slice(1)).toMatchObject([
    { characterId: b.characterId, mine: true },
    { characterId: a.characterId, mine: false },
  ]);
  expect((await list(dm)).items).toHaveLength(1);
  await run("chat.send", {
    ...ref,
    expectedRevision: 3,
    commandId: "finish",
    kind: "end",
    body: "",
  });
  expect(
    sqlite
      .prepare("SELECT * FROM character_commitments WHERE released_at IS NULL")
      .all(),
  ).toEqual([]);
  await run("chat.seen", { ...chat(a), revision: 4 });
  expect((await list(sessionToken)).active).toBe(0);
  expect((await list(other)).active).toBe(1);
  expect((await run("chat.read", chat(b))).kind).toBe("end");
});

it("13.3 keeps private turns out of other players' polls, receipts, badges, paging and history", async () => {
  const { dm, a, b, extra, run, party, open, ready } = await monasteryParty();
  await ready(b);
  const { thread } = await open(party, 200);
  const player = { ...a, thread },
    companion = { ...b, thread },
    referee = { ...player, sessionToken: dm };
  const list = () =>
    run("chat.list", { sessionToken: b.sessionToken, view: "active" });
  await run("chat.seen", { ...companion, revision: 1 });
  const before = await list();
  const privateTurn = {
    ...player,
    expectedRevision: 1,
    commandId: "secret",
    kind: "whisper",
    body: "I palm the key.",
  };
  await run("chat.send", { ...privateTurn, characterId: b.characterId }, 403);
  await run(
    "chat.send",
    { ...privateTurn, characterId: extra.characterId },
    403,
  );
  await run("chat.send", { ...privateTurn, ...referee, kind: "declare" }, 400);
  const receipt = await run("chat.send", privateTurn);
  expect(await run("chat.send", privateTurn)).toEqual(receipt);
  expect((await run("chat.read", referee)).lines.at(-1)).toMatchObject({
    privateWith: a.characterId,
    characterId: a.characterId,
    body: privateTurn.body,
  });
  await run("chat.send", {
    ...referee,
    expectedRevision: 2,
    commandId: "reply",
    kind: "whisper",
    body: "The key is warm.",
    note: "Private ruling notes.",
  });
  expect(await list()).toEqual(before);
  expect(await run("chat.read", { ...companion, since: 1 })).toMatchObject({
    unchanged: true,
  });
  await run("chat.seen", { ...companion, revision: 2 }, 400);
  const personal = await run("chat.read", player);
  expect(personal.lines.at(-1)).toMatchObject({
    privateWith: a.characterId,
    body: "The key is warm.",
  });
  expect(JSON.stringify(personal)).not.toContain("ruling notes");
  const act = {
    ...companion,
    expectedRevision: 1,
    kind: "declare",
    commandId: "door",
    body: "I bar the door.",
  };
  expect(await run("chat.send", act)).toMatchObject({ revision: 2 });
  await run("chat.send", { ...act, commandId: "stale" }, 409);
  const shown = await run("chat.read", companion);
  expect(shown.revision).toBe(2);
  expect(shown.lines).toMatchObject([
    { revision: 1 },
    {
      revision: 2,
      characterId: b.characterId,
      mine: true,
      declaration: true,
      body: act.body,
    },
  ]);
  expect((await run("chat.read", referee)).lines.at(-1)).toMatchObject({
    revision: 4,
    declaration: true,
    body: act.body,
  });
  await run("chat.send", {
    ...referee,
    kind: "reply",
    expectedRevision: 4,
    body: "A knock.",
    commandId: "knock",
  });
  expect((await list()).items[0]).toMatchObject({ unread: true, revision: 3 });
  await run("chat.seen", { ...companion, revision: 3 });
  expect((await list()).unread).toBe(0);
  // Interleave private and shared narration across the page boundary.
  const insert =
    sqlite.prepare(`INSERT INTO adventure_lines(thread,revision,opening,player_id,actor_id,kind,body,private_pc)
      SELECT thread,?,opening,player_id,actor_id,'reply',?,? FROM adventure_lines WHERE thread=? AND revision=1`);
  for (let i = 6; i <= 65; i++)
    insert.run(
      i,
      i % 2 ? "Public" : "Secret",
      i % 2 ? null : a.characterId,
      thread,
    );
  await run("chat.send", {
    ...referee,
    kind: "end",
    expectedRevision: 65,
    commandId: "end",
    body: "",
  });
  const last = await run("chat.read", companion);
  expect(last).toMatchObject({ revision: 34, kind: "end", more: true });
  expect(last.lines).toHaveLength(30);
  const first = await run("chat.read", {
    ...companion,
    before: last.lines[0].revision,
  });
  expect(first.more).toBe(false);
  expect(first.lines).toHaveLength(4);
  expect(JSON.stringify([first, last])).not.toMatch(/key|Secret|privateWith/);
  await run("chat.seen", { ...companion, revision: 34 });
  expect((await list()).active).toBe(0);
  expect((await run("chat.read", player)).revision).toBe(66);
});

it("13.4 keeps a solo or acting leader when the usual party leader is absent", async () => {
  const { dm, a, b, extra, run, opening, ready, member, party } =
    await monasteryParty();
  await ready(b);
  await ready(extra);
  await run("adventure.open", { ...opening, leaderId: b.characterId }, 400);
  const group = {
    ...opening,
    characterId: b.characterId,
    ownerId: "other",
    party: { ...party, members: [member(b, "other"), member(extra)] },
  };
  await run("adventure.open", { ...group, leaderId: a.characterId }, 400);
  const { thread } = await run("adventure.open", {
    ...group,
    leaderId: extra.characterId,
  });
  const ref = { sessionToken: dm, characterId: b.characterId, thread };
  expect((await run("chat.read", ref)).scene.leaderId).toBe(extra.characterId);
  expect(
    (await run("chat.read", { ...b, thread })).scene.clock,
  ).toBeUndefined();
  expect(
    (await run("chat.read", { ...extra, thread })).scene.clock.question,
  ).toBe(opening.scene.prompt);
  const solo = await run("adventure.open", {
    ...opening,
    party: undefined,
    id: "solo",
    commandId: "solo",
    scene: { ...opening.scene, prompt: "" },
  });
  const single = { ...a, thread: solo.thread };
  expect((await run("chat.read", single)).scene).toEqual({
    number: 1,
    leaderId: a.characterId,
  });
  await run("chat.send", {
    ...single,
    sessionToken: dm,
    kind: "reply",
    commandId: "ask",
    body: "What now?",
    expectedRevision: 1,
    sceneTurn: { operation: "ask" },
  });
  expect((await run("chat.read", single)).scene.clock.question).toBe(
    "What now?",
  );
});

it("13.4 keeps one leader clock while the referee judges the conversation", async () => {
  const { dm, a, b, extra, run, party, open, ready, member } =
    await monasteryParty();
  await ready(b);
  await ready(extra);
  const { thread } = await open(
    { ...party, members: [...party.members, member(extra)] },
    200,
  );
  const chat = { ...a, thread },
    other = { ...b, thread },
    ref = { ...chat, sessionToken: dm };
  const read = (who = ref) => run("chat.read", who);
  const actions = () =>
    run("decisions.list", { sessionToken: dm, filter: "chat" });
  const send = (
    expectedRevision: number,
    body: string,
    sceneTurn?: Record<string, unknown>,
    expected = 200,
  ) =>
    run(
      "chat.send",
      {
        ...ref,
        expectedRevision,
        kind: "reply",
        body,
        sceneTurn,
        commandId: crypto.randomUUID(),
      },
      expected,
    );

  const page = await read();
  const due = page.lines[0].at + 86400000;
  const clock = { question: "Who answers?", due, lastPostAt: null };
  expect(page.scene).toEqual({ number: 1, leaderId: a.characterId, clock });
  expect((await read(chat)).scene).toEqual(page.scene);
  expect((await read(other)).scene.clock).toBeUndefined();
  expect((await actions()).items).toHaveLength(0);
  const ask = { operation: "ask" },
    rule = { operation: "rule" };
  await send(
    1,
    "Target a companion",
    { ...ask, targets: [b.characterId] },
    400,
  );
  await send(1, "Bypass", { ...rule, confirmEarly: true }, 400);
  await run(
    "chat.send",
    {
      ...ref,
      kind: "whisper",
      body: "Private?",
      commandId: "wrong-audience",
      expectedRevision: 1,
      sceneTurn: ask,
    },
    400,
  );
  await run(
    "chat.send",
    {
      ...chat,
      kind: "say",
      body: "Ask?",
      commandId: "wrong-actor",
      expectedRevision: 1,
      sceneTurn: ask,
    },
    400,
  );
  await run("chat.send", {
    ...other,
    kind: "say",
    body: "I wait.",
    commandId: "wait",
    expectedRevision: 1,
  });
  await run("chat.send", {
    ...extra,
    thread,
    kind: "say",
    body: "I look around.",
    commandId: "look",
    expectedRevision: 2,
  });
  await send(3, "A bird calls.");
  expect((await read()).scene.clock).toEqual(clock);
  await send(4, "Too early", rule, 409);
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(due - 1);
    expect((await actions()).items).toHaveLength(0);
    await send(4, "A moment too soon", rule, 409);
    vi.setSystemTime(due);
    expect((await actions()).items[0].title).toContain("Leader overdue");
    expect((await read()).revision).toBe(4);
    const advance = {
      ...ref,
      kind: "reply",
      commandId: "move-on",
      expectedRevision: 4,
      body: "A guard steps out. What now?",
      sceneTurn: { ...rule, askNext: true },
    };
    expect(await run("chat.send", advance)).toEqual(
      await run("chat.send", advance),
    );
  } finally {
    vi.useRealTimers();
  }
  const next = await read();
  expect(next.scene.number).toBe(2);
  expect(next.scene.clock.question).toContain("guard");
  const publicScene = (await read(other)).scene;
  await run("chat.send", {
    ...chat,
    kind: "whisper",
    expectedRevision: 5,
    body: "Which guard?",
    commandId: "clarify",
  });
  expect((await read(other)).scene).toEqual(publicScene);
  expect((await read(other)).revision).toBe(5);
  const posted = (await read()).scene.clock;
  expect(posted.due).toBe(next.scene.clock.due);
  expect(posted.lastPostAt).toBeGreaterThanOrEqual(next.lines.at(-1).at);
  expect((await actions()).items[0].title).toContain("Leader posted");
  expect(
    (await run("chat.list", { sessionToken: dm, view: "active" })).items[0]
      .responses,
  ).toEqual({ due: posted.due, lastPostAt: posted.lastPostAt });
  await send(6, "The guard at the tower.");
  expect((await read()).scene.clock).toEqual(posted);
  await run("chat.send", {
    ...chat,
    kind: "say",
    expectedRevision: 7,
    body: "We go inside.",
    commandId: "enter-tower",
  });
  await send(8, "The gate opens.", rule);
  expect((await read()).scene).toEqual({ number: 3, leaderId: a.characterId });
  expect((await actions()).items).toHaveLength(0);
  await send(9, "Where do you go?", ask);
  expect((await read()).scene.clock.lastPostAt).toBeNull();
});

it("13.5 gives the named PC and referee one shared result and keeps voluntary dice separate from a leader post", async () => {
  const { a, b, extra, ready, member, dm, party, run, open } =
    await monasteryParty();
  await ready(b);
  await ready(extra);
  const { thread } = await open(
    { ...party, members: [...party.members, member(extra)] },
    200,
  );
  const ref = { ...a, sessionToken: dm };
  const read = (who = ref) => run("chat.read", { ...who, thread });
  const send = (
    who: typeof a,
    expectedRevision: number,
    dice: Record<string, unknown>,
    status = 200,
    commandId = crypto.randomUUID() as string,
  ) =>
    run(
      "chat.send",
      {
        ...who,
        thread,
        kind: who === ref ? "reply" : "say",
        expectedRevision,
        dice,
        body: "",
        commandId,
      },
      status,
    );
  const request = {
    operation: "request",
    characterId: a.characterId,
    purpose: "Climb the tower",
    expression: "2d6 + 3",
  };
  await send(a, 1, request, 403);
  await send(ref, 1, { ...request, characterId: "unknown" }, 403);
  await send(ref, 1, { ...request, expression: "0d6" }, 400);
  await send(ref, 1, { ...request, purpose: "" }, 400);
  await send(ref, 1, request);
  const page = await read(b);
  const req = page.rollRequests[0];
  expect(req).toMatchObject({
    kind: "request",
    characterId: a.characterId,
    purpose: request.purpose,
    expression: "2d6+3",
    modifier: 3,
    private: false,
  });
  expect(page.lines.at(-1).dice).toEqual(req);
  const fulfill = { operation: "fulfill", requestId: req.requestId };
  await send(b, 2, fulfill, 403);
  await send(extra, 2, fulfill, 403);
  await send(a, 2, { ...fulfill, expression: "1d100" }, 400);
  await send(a, 2, { ...fulfill, total: 99 }, 400);
  const voluntary = {
    operation: "roll",
    expression: "d20-1",
    purpose: "Listen",
  };
  await send(a, 2, { ...voluntary, characterId: extra.characterId }, 403);
  await send(a, 2, { ...voluntary, visibility: "referee" }, 403);
  await send(a, 2, voluntary);
  const pending = await read();
  expect(pending.scene.clock.lastPostAt).toBeNull();
  expect(pending.rollRequests).toEqual([req]);
  expect(
    (await run("adventure.desk", { sessionToken: dm })).active,
  ).toMatchObject([{ thread, pendingRolls: 1, reviewRoll: true }]);
  expect(pending.lines.at(-1).dice).toMatchObject({
    kind: "roll",
    private: false,
    expression: "1d20-1",
    modifier: -1,
    characterId: a.characterId,
  });
  const save = () => send(a, 3, fulfill, 200, "roll-once");
  expect(await save()).toEqual(await save());
  await send(ref, 3, fulfill, 409);
  await send(ref, 4, fulfill, 409);
  const result = (await read()).lines.at(-1);
  expect(result.dice.faces).toHaveLength(2);
  expect(result.dice.faces.every((n: number) => n >= 1 && n <= 6)).toBe(true);
  expect(result.dice.total).toBe(
    result.dice.faces[0] + result.dice.faces[1] + 3,
  );
  expect((await read(b)).lines.at(-1).dice).toEqual(result.dice);
  expect((await read(a)).rollRequests).toEqual([]);
  expect(
    (await run("decisions.list", { sessionToken: dm, filter: "chat" })).items[0]
      .title,
  ).toContain("Roll to review");
  await send(ref, 4, request);
  const second = (await read()).rollRequests[0];
  await send(ref, 5, { operation: "fulfill", requestId: second.requestId });
  const rolled = (await read(b)).lines.at(-1);
  expect(rolled.fromPlayer).toBe(false);
  expect(rolled.body).toContain("DM rolled for");
  expect(rolled.dice.characterId).toBe(a.characterId);
  expect(rolled.dice.private).toBe(false);
  await send(a, 6, { operation: "fulfill", requestId: second.requestId }, 409);
});

it("13.5 hides referee dice from player reads and closes unused rolls on advance and conclusion", async () => {
  const { a, b, ready, dm, party, run, open } = await monasteryParty();
  await ready(b);
  const { thread } = await open(party, 200);
  const ref = { ...a, thread, sessionToken: dm };
  const read = (who = ref) => run("chat.read", who);
  const send = (
    expectedRevision: number,
    change: Record<string, unknown>,
    status = 200,
  ) =>
    run(
      "chat.send",
      {
        ...ref,
        kind: "reply",
        expectedRevision,
        body: "",
        commandId: crypto.randomUUID(),
        ...change,
      },
      status,
    );
  const list = () =>
    run("chat.list", { sessionToken: a.sessionToken, view: "active" });
  const request = {
    operation: "request",
    characterId: b.characterId,
    expression: "1d100",
    purpose: "Find traps",
  };
  await run("chat.send", {
    ...a,
    thread,
    commandId: "act",
    kind: "say",
    body: "I search the wall.",
    expectedRevision: 1,
  });
  const before = await list();
  await send(2, {
    dice: {
      operation: "roll",
      characterId: a.characterId,
      purpose: "Secret door",
      expression: "d6",
    },
  });
  expect((await read()).lines.at(-1).dice.private).toBe(true);
  expect(await list()).toEqual(before);
  expect((await run("chat.read", { ...b, thread, since: 2 })).unchanged).toBe(
    true,
  );
  await send(3, { dice: request });
  const pending = (await read()).rollRequests[0];
  expect((await read({ ...a, thread })).revision).toBe(3);
  await send(4, {
    sceneTurn: { operation: "rule" },
    body: "The corridor opens.",
  });
  expect((await read()).rollRequests).toEqual([]);
  await send(
    5,
    { dice: { operation: "fulfill", requestId: pending.requestId } },
    409,
  );
  await send(5, { dice: request });
  await send(6, { kind: "end" });
  expect((await read()).rollRequests).toEqual([]);
  const transcript = await read({ ...b, thread });
  expect(transcript.lines.map((l: { revision: number }) => l.revision)).toEqual(
    [1, 2, 3, 4, 5, 6],
  );
  expect(JSON.stringify(transcript)).not.toContain("Secret door");
  expect(
    JSON.stringify(await run("chat.read", { ...a, thread, before: 4 })),
  ).not.toContain("Secret door");
  await send(7, { dice: request }, 409);
});

async function embassy() {
  const dm = await signin("dm"),
    sessionToken = await signin(),
    characterId = "player-character",
    base = { sessionToken, characterId };
  const ok = async (action: string, input: Record<string, unknown>) => {
    const res = await versioned(action, input);
    expect(res.status, action + JSON.stringify(res.data).slice(0, 300)).toBe(
      200,
    );
    return res.data;
  };
  const faction = {
    name: "Council",
    description: "Ferry owners",
    hex: "I5",
    headquarters: "Harbor",
    leader: "Duke",
    members: [{ pc: characterId, rank: "Councillor", represent: true }],
    office: "",
    lands: ["territory"],
    secret: true,
    notes: "hidden objectives",
  };
  const save = (id: string, expectedVersion: number, edit: unknown) =>
    ok("diplomacy.save", { sessionToken: dm, id, expectedVersion, edit });
  await save("council", 0, { kind: "faction", value: faction });
  const mine = () => ok("diplomacy.mine", base);
  return { dm, base, faction, save, mine, ok };
}
it("12.1 keeps links separate from readership and replaces terms without changing ownership", async () => {
  const { dm, base, faction, save, mine, ok } = await embassy();
  const other = {
    sessionToken: await signin("other"),
    characterId: "other-character",
  };
  expect(
    (await versioned("diplomacy.desk", { sessionToken: base.sessionToken }))
      .status,
  ).toBe(403);
  const terms = {
    title: "Loan",
    parties: "Two friends",
    body: "100 gp",
    start: "2025-02-01",
    expires: "2025-05-01",
    status: "Active",
    remind: true,
    lands: ["territory"],
    factions: ["council"],
    groups: ["council"],
    readers: [],
    pcs: [other.characterId],
    npcs: [],
    notes: "private price",
  };
  await save("loan", 0, { kind: "terms", value: terms });
  const book = await mine();
  expect(book.capacities.map((c: any) => c.id)).toContain("faction:council");
  expect(book.terms[0]).toMatchObject({
    body: "100 gp",
    notes: "",
    pcs: [],
    lands: ["territory"],
  });
  expect(JSON.stringify(book)).not.toMatch(/hidden objectives|private price/);
  expect(await ok("diplomacy.mine", other)).toMatchObject({
    factions: [],
    terms: [],
  });
  expect(
    (
      await versioned("diplomacy.save", {
        sessionToken: dm,
        id: "loan",
        expectedVersion: 0,
        edit: { kind: "terms", value: terms },
      })
    ).status,
  ).toBe(409);
  await save("council", 1, {
    kind: "faction",
    value: { ...faction, members: [] },
  });
  expect(await mine()).toMatchObject({ factions: [], terms: [] });
  await save("loan", 1, {
    kind: "terms",
    value: { ...terms, status: "Broken", readers: [other.characterId] },
  });
  expect((await ok("diplomacy.mine", other)).terms[0]).toMatchObject({
    status: "Broken",
    lands: [],
    factions: [],
  });
  expect(
    (await ok("diplomacy.desk", { sessionToken: dm })).changes.length,
  ).toBe(4);
});
it("12.1 verifies personal presence, creates one private audience and links its negotiated terms", async () => {
  const { dm, base, save, mine, ok } = await embassy();
  const request = { faction: "council", capacity: "self", body: "A truce?" };
  const send = {
    ...base,
    request,
    commandId: "ask",
    origin: "I5",
    destination: "I5",
  };
  expect((await versioned("diplomacy.send", send)).status).toBe(400);
  await ok("world.move", {
    sessionToken: dm,
    characterId: base.characterId,
    expectedVersion: 0,
    operation: "place",
    commandId: "place",
    target: { hexId: "damocles/I5", siteId: "printed/I5" },
  });
  const { id } = await ok("diplomacy.send", send);
  expect((await ok("diplomacy.send", send)).id).toBe(id);
  expect(
    (await ok("decisions.list", { sessionToken: dm, filter: "audience" }))
      .items[0].mission,
  ).toBe(id);
  await save(id, 1, {
    kind: "mission",
    op: "grant",
    message: "Yes, for one month.",
  });
  expect(
    (await ok("decisions.list", { sessionToken: dm, filter: "audience" }))
      .items,
  ).toEqual([]);
  const thread = "audience:" + id;
  expect((await ok("chat.read", { ...base, thread })).revision).toBe(2);
  await ok("chat.send", {
    ...base,
    thread,
    expectedRevision: 2,
    commandId: "accept",
    kind: "say",
    body: "Agreed",
  });
  expect(
    (await ok("decisions.list", { sessionToken: dm, filter: "chat" })).items[0]
      .thread,
  ).toBe(thread);
  const source = { kind: "chat", characterId: base.characterId, thread };
  await save("truce", 0, {
    kind: "terms",
    value: {
      source,
      title: "Truce",
      parties: "Both",
      body: "One month",
      start: "2026-01-01",
      expires: "",
      status: "Active",
      remind: false,
      lands: [],
      factions: [],
      groups: [],
      readers: [base.characterId],
      pcs: [],
      npcs: [],
      notes: "",
    },
  });
  expect((await mine()).terms[0].source).toBeUndefined();
  const letter = await ok("mail.send", {
    sessionToken: base.sessionToken,
    commandId: "diplomat",
    from: { voice: "character", characterId: base.characterId },
    to: { dm: true },
    body: "Could we extend this?",
    subject: "Truce",
  });
  const terms = (await ok("diplomacy.desk", { sessionToken: dm })).terms[0];
  const link = {
    kind: "letter",
    thread: letter.threadId,
    messageId: letter.messageId,
  };
  await save("truce", 1, { kind: "terms", value: { ...terms, source: link } });
  expect(
    (await ok("diplomacy.desk", { sessionToken: dm })).terms[0].source,
  ).toEqual(link);
  await save(id, 2, { kind: "mission", op: "finish", message: "Truce signed" });
  expect((await mine()).missions[0]).toMatchObject({ report: "Truce signed" });
});
it("12.1 quotes walking time and reserves a single envoy until released", async () => {
  const { dm, base, save, mine, ok } = await embassy();
  await ok("world.move", {
    sessionToken: dm,
    characterId: base.characterId,
    expectedVersion: 0,
    operation: "place",
    commandId: "place",
    target: { hexId: "damocles/M4" },
  });
  const { retainer } = await ok("retainer.create", {
    ...base,
    commandId: "hire",
    type: "individual",
    name: "Edmund",
    role: "Scout",
    amount: 4,
    costCoin: "gp",
    wageFrequency: "monthly",
    hiringDate: "2026-10-01",
  });
  const request = {
    faction: "council",
    capacity: "faction:council",
    body: "Audience",
    retainer: retainer.retainerId,
    authority: "Negotiator",
    instructions: "Private",
  };
  const q = await ok("diplomacy.quote", { ...base, request });
  expect(q.miles).toBeGreaterThan(0);
  const send = {
    ...base,
    request,
    commandId: "dispatch",
    origin: q.origin,
    destination: q.destination,
  };
  const force = await createForce(base.sessionToken);
  const { id } = await ok("diplomacy.send", send);
  expect((await ok("diplomacy.send", send)).id).toBe(id);
  const book = await mine();
  expect(book.missions).toHaveLength(1);
  expect(book.missions[0].departed).toBeLessThan(book.missions[0].arrival);
  expect(book.envoys).toHaveLength(1);
  expect(book.envoys[0]).toMatchObject({ role: "Scout", origin: "M4" });
  expect(book.envoys[0].busy).toBeTruthy();
  expect(book.forces).toEqual([{ id: force.retainerId, free: 30 }]);
  expect(
    (await versioned("diplomacy.send", { ...send, commandId: "second" }))
      .status,
  ).toBe(400);
  expect(
    (
      await versioned("diplomacy.save", {
        sessionToken: dm,
        id,
        expectedVersion: 1,
        edit: { kind: "mission", op: "grant", message: "Early" },
      })
    ).status,
  ).toBe(409);
  await save(id, 1, { kind: "mission", op: "release", message: "Recalled" });
  expect((await mine()).envoys[0].busy).toBe("");
});
async function createForce(sessionToken: string, men = 30) {
  const result = await call("retainer.create", {
    sessionToken,
    characterId: "player-character",
    type: "force",
    name: "Scouts",
    role: "Footman, light",
    amount: 30,
    costCoin: "gp",
    wageFrequency: "monthly",
    hiringDate: "2026-10-01",
    roster: [{ soldierType: "Footman, light", men }],
  });
  expect(result.status, JSON.stringify(result.data)).toBe(200);
  return result.data.retainer;
}
it("migrates scouting start, completion, player result reveal and dismissal without repeating population", async () => {
  const sessionToken = await signin(),
    dm = await signin("dm");
  const force = await createForce(sessionToken);
  sqlite.exec(
    "INSERT INTO geo_local_maps(hex_id) VALUES('damocles/M4'); INSERT INTO geo_territories VALUES('territory','damocles/M4'); UPDATE records SET data=json_set(data,'$.hexPopulationValue',100,'$.potentialHostileEncounterPopulation',0) WHERE kind='hex' AND id='hex-1'",
  );
  const start = await call("scouting.start", {
    sessionToken,
    characterId: "player-character",
    territoryId: "territory",
    hexNumber: "2",
    mapX: 41,
    mapY: 40,
    allocations: [
      { retainerId: force.retainerId, soldierType: "Footman, light", men: 10 },
    ],
    clientMissionId: "local-start",
    commandId: "start-key",
  });
  expect(start.status, JSON.stringify(start.data)).toBe(200);
  expect(start.data.mission).not.toHaveProperty("startedAt");
  const missionId = start.data.mission.missionId;
  expect(
    (
      await call("scouting.complete-test", {
        sessionToken,
        characterId: "player-character",
        missionId,
      })
    ).status,
  ).toBe(403);
  const complete = await call("scouting.complete-test", {
    sessionToken: dm,
    characterId: "player-character",
    missionId,
    commandId: "complete-key",
  });
  expect(complete.status, JSON.stringify(complete.data)).toBe(200);
  const before = await call(
    "territory-status",
    { sessionToken, characterId: "player-character" },
    true,
  );
  expect(before.data.territoryHexes).toHaveLength(1);
  const seen = await call("scouting.view-results", {
    sessionToken,
    characterId: "player-character",
    missionId,
    commandId: "view-key",
  });
  expect(seen.status, JSON.stringify(seen.data)).toBe(200);
  const after = await call(
    "territory-status",
    { sessionToken, characterId: "player-character" },
    true,
  );
  expect(after.data.territoryHexes).toHaveLength(2);
  expect(after.data.territories[0].population).toBe(100);
  expect(after.data.territories[0].workforce).toMatchObject({
    labor: 0,
    pending: true,
  });
  expect(
    sqlite
      .prepare(
        "SELECT json_extract(data,'$.population') AS n FROM territories WHERE id='territory'",
      )
      .get(),
  ).toMatchObject({ n: 0 });
  expect(JSON.stringify(after.data)).not.toContain("DM secret");
  const retry = await call("scouting.complete-test", {
    sessionToken: dm,
    characterId: "player-character",
    missionId,
    commandId: "complete-key",
  });
  expect(retry.data).toEqual(complete.data);
  expect(
    (
      await call("scouting.dismiss", {
        sessionToken,
        characterId: "player-character",
        missionId,
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await call("scouting.view-results", {
        sessionToken: await signin("other"),
        characterId: "player-character",
        missionId,
      })
    ).status,
  ).toBe(403);
});
it("08.7b shares force reservations with timed scouting and protects deployed soldiers", async () => {
  const sessionToken = await signin(),
    characterId = "player-character",
    hexId = "damocles/M4";
  const force = await createForce(sessionToken, 20);
  const at = { sessionToken, characterId, hexId, visit: 1 };
  expect(
    (
      await call("world.move", {
        sessionToken: await signin("dm"),
        characterId,
        operation: "place",
        target: { hexId },
        expectedVersion: 0,
        commandId: "place",
      })
    ).status,
  ).toBe(200);
  const read = async () => (await call("world.local", at)).data;
  const available = (await read()).forces.find(
    (r: { retainerId: string }) => r.retainerId === force.retainerId,
  );
  expect(available.men).toBe(20);
  const start = {
    ...at,
    cellKey: "3.4",
    operation: "start",
    personal: false,
    allocations: [{ ...available, men: 10 }],
    commandId: "map-ten",
  };
  expect((await call("world.scout", start)).status).toBe(200);
  const timed = {
    sessionToken,
    characterId,
    territoryId: "territory",
    hexNumber: "2",
    mapX: 41,
    mapY: 40,
    allocations: [
      {
        retainerId: force.retainerId,
        soldierType: available.soldierType,
        men: 20,
      },
    ],
    commandId: "timed",
  };
  expect((await call("scouting.start", timed)).status).toBe(409);
  expect(
    (
      await call("retainer.delete", {
        sessionToken,
        characterId,
        retainerId: force.retainerId,
        expectedUpdatedAt: force.updatedAt,
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await call("world.scout", {
        ...at,
        cellKey: "3.4",
        operation: "end",
        orderId: (await read()).orders[0].id,
        commandId: "recall",
      })
    ).status,
  ).toBe(200);
  expect((await call("scouting.start", timed)).status).toBe(200);
  expect(
    (await call("world.scout", { ...start, commandId: "second" })).status,
  ).toBe(409);
});
it("rejects reused command IDs, duplicate allocations and overcommitted troops", async () => {
  const sessionToken = await signin(),
    force = await createForce(sessionToken, 20);
  const input = {
    sessionToken,
    characterId: "player-character",
    territoryId: "territory",
    hexNumber: "2",
    mapX: 41,
    mapY: 40,
    allocations: [
      { retainerId: force.retainerId, soldierType: "Footman, light", men: 20 },
    ],
    commandId: "same-start",
  };
  const first = await call("scouting.start", input);
  expect(first.status, JSON.stringify(first.data)).toBe(200);
  expect((await call("scouting.start", input)).data).toEqual(first.data);
  expect(
    (await call("scouting.start", { ...input, hexNumber: "3" })).status,
  ).toBe(409);
  expect(
    (
      await call("scouting.start", {
        ...input,
        hexNumber: "3",
        commandId: "new-start",
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await call("retainer.delete", {
        sessionToken,
        characterId: "player-character",
        retainerId: force.retainerId,
        expectedUpdatedAt: force.updatedAt,
      })
    ).status,
  ).toBe(409);
});
it("saves territory edits, journals and wallet actions with original ownership intact", async () => {
  const sessionToken = await signin();
  const territory = await call("territory.create", {
    sessionToken,
    characterId: "player-character",
    name: "New Territory",
  });
  expect(territory.status, JSON.stringify(territory.data)).toBe(200);
  const territoryId = territory.data.territory.territoryId;
  expect(
    (
      await call("territory.management.update", {
        sessionToken,
        characterId: "player-character",
        territoryId,
        population: 42,
        assets: [],
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await call("territory.delete", {
        sessionToken,
        characterId: "player-character",
        territoryId,
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await call("territory.delete", {
        sessionToken: await signin("dm"),
        characterId: "player-character",
        territoryId,
      })
    ).status,
  ).toBe(200);
  const tx = await call("transaction.create", {
    sessionToken,
    characterId: "player-character",
    type: "expense",
    label: "Test",
    gp: 5,
    commandId: "tx-key",
  });
  expect(tx.status, JSON.stringify(tx.data)).toBe(200);
  expect(tx.data.transaction.gp).toBe(-5);
  expect(
    (
      await call("transaction.delete", {
        sessionToken,
        characterId: "player-character",
        transactionId: tx.data.transaction.transactionId,
      })
    ).status,
  ).toBe(200);
  const schedule = await call("recurring.create", {
    sessionToken,
    characterId: "player-character",
    label: "Supplies",
    gp: 2,
    frequency: "monthly",
    startDate: "2026-10-19",
  });
  expect(schedule.status, JSON.stringify(schedule.data)).toBe(200);
  expect(
    (
      await call("recurring.cancel", {
        sessionToken,
        characterId: "player-character",
        scheduleId: schedule.data.schedule.scheduleId,
      })
    ).status,
  ).toBe(200);
});

it("migrates registration, one-time password setup and recovery with session revocation", async () => {
  env.REGISTRATION_PLAYER_KEY = "synthetic-setup-key";
  const registered = await call("auth.register", {
    displayName: "New player",
    email: "new@example.test",
    setupPassword: "synthetic-setup-key",
  });
  expect(registered.status, JSON.stringify(registered.data)).toBe(200);
  const initialLogin = await call("auth.login", {
    email: "NEW@EXAMPLE.TEST",
    password: "synthetic-setup-key",
  });
  expect(initialLogin.status).toBe(200);
  expect(initialLogin.data.mustChangePassword).toBe(true);
  expect(initialLogin.data.passwordChangeToken).toBeTruthy();
  const changed = await call("auth.password.change", {
    passwordChangeToken: registered.data.passwordChangeToken,
    newPassword: "new-secret-password",
    recoveryQuestion: "What is the test word?",
    recoveryAnswer: "Test answer",
  });
  expect(changed.status, JSON.stringify(changed.data)).toBe(200);
  const playerId = changed.data.currentPlayer.playerId;
  const replay = await call("auth.password.change", {
    passwordChangeToken: registered.data.passwordChangeToken,
    newPassword: "another-password",
    recoveryQuestion: "A recovery question",
    recoveryAnswer: "answer",
  });
  expect(replay.status).toBe(401);
  expect(
    (
      await call("auth.recovery.question", {
        email: "  NEW@EXAMPLE.TEST ",
      })
    ).data.recoveryQuestion,
  ).toBe("What is the test word?");
  expect(
    (
      await call("auth.recovery.question", {
        playerId,
        email: "new@example.test",
      })
    ).data.recoveryQuestion,
  ).toBe("What is the test word?");
  expect(
    (
      await call("auth.recovery.question", {
        email: "missing@example.test",
      })
    ).status,
  ).toBe(400);
  // A stale or tampered legacy selection must never reset a different account.
  expect(
    (
      await call("auth.recovery.reset", {
        playerId: "other",
        email: "new@example.test",
        recoveryAnswer: "test answer",
        newPassword: "blocked-password",
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await call("auth.recovery.reset", {
        email: "new@example.test",
        recoveryAnswer: "wrong",
        newPassword: "replacement-password",
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await call("auth.recovery.reset", {
        email: " NEW@EXAMPLE.TEST ",
        recoveryAnswer: "  TEST answer ",
        newPassword: "replacement-password",
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await call(
        "account-roster",
        { sessionToken: changed.data.sessionToken },
        true,
      )
    ).status,
  ).toBe(401);
  const loggedIn = await call("auth.login", {
    email: "new@example.test",
    password: "replacement-password",
  });
  expect(loggedIn.status, JSON.stringify(loggedIn.data)).toBe(200);
  expect(
    sqlite
      .prepare("SELECT password_hash FROM players WHERE id=?")
      .get(playerId)!.password_hash,
  ).toMatch(/^pbkdf2:/);
  expect(JSON.stringify(loggedIn.data)).not.toMatch(
    /recoveryAnswer|passwordHash|passwordSalt/,
  );
});
it("migrates DM settings, keeps webhook secrets private and enables custom orders", async () => {
  const dm = await signin("dm"),
    sessionToken = await signin();
  expect(
    (await call("campaign.update", { sessionToken, campaignName: "Blocked" }))
      .status,
  ).toBe(403);
  expect(
    (
      await call("campaign.update", {
        sessionToken: dm,
        campaignName: "New campaign",
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await call("discord.webhook.update", {
        sessionToken: dm,
        targetPlayerId: "player",
        webhookUrl: "http://localhost/internal",
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await call("discord.webhook.update", {
        sessionToken: dm,
        targetPlayerId: "player",
        webhookUrl:
          "https://discord.com/api/webhooks/12345678901234567/synthetic-token",
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await call("discord.thread.update", {
        sessionToken: dm,
        characterId: "player-character",
        threadId: "12345678901234567",
      })
    ).status,
  ).toBe(200);
  const roster = await call("account-roster", { sessionToken }, true);
  expect(roster.data.currentPlayer.discordWebhookConfigured).toBe(true);
  expect(roster.data.characters[0].discordConfigured).toBe(true);
  expect(JSON.stringify(roster.data)).not.toContain("synthetic-token");
  const settingsHistory = await chroniclePage(dm, "history", {
    area: "campaign",
  });
  expect(settingsHistory.items).toContainEqual(
    expect.objectContaining({
      title: "Discord thread changed",
      detail: "Configured",
    }),
  );
  expect(JSON.stringify(settingsHistory)).not.toMatch(
    /webhooks\/|synthetic-token|12345678901234567/,
  );
  const force = await createForce(sessionToken);
  const mission = await call("mission.custom.create", {
    sessionToken,
    characterId: "player-character",
    territoryId: "territory",
    objective: "Patrol",
    missionLocation: "Forest",
    startDate: new Date().toISOString().slice(0, 10),
    durationDays: 2,
    allocations: [
      { retainerId: force.retainerId, soldierType: "Footman, light", men: 10 },
    ],
  });
  expect(mission.status, JSON.stringify(mission.data)).toBe(200);
  expect(
    sqlite.prepare("SELECT COUNT(*) AS n FROM notification_outbox").get()!.n,
  ).toBe(1);
  expect(
    (
      await call("player.access.update", {
        sessionToken: dm,
        targetPlayerId: "player",
        territoriesEnabled: false,
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await call("territory.create", {
        sessionToken,
        characterId: "player-character",
        name: "Blocked",
      })
    ).status,
  ).toBe(403);
});
it("serves D1 maps and portraits, preserves versions and prevents cross-character uploads", async () => {
  const dm = await signin("dm"),
    sessionToken = await signin();
  const file = {
    fileName: "map.png",
    mimeType: "image/png",
    base64: btoa(String.fromCharCode(137, 80, 78, 71, 13, 10, 26, 10)),
  };
  const input = {
    sessionToken: dm,
    characterId: "player-character",
    territoryId: "territory",
    ...file,
    commandId: "map-upload",
  };
  const uploaded = await call("territory.map.upload", input);
  expect(uploaded.status, JSON.stringify(uploaded.data)).toBe(200);
  expect(uploaded.data.territory.mapFileId).toMatch(/^d1:/);
  expect((await call("territory.map.upload", input)).data).toEqual(
    uploaded.data,
  );
  expect(sqlite.prepare("SELECT count(*) AS n FROM media_files").get()!.n).toBe(
    1,
  );
  const image = await worker.fetch(
    new Request(uploaded.data.territory.mapUrl) as any,
    env,
  );
  expect(image.status).toBe(200);
  expect(image.headers.get("Content-Type")).toBe("image/png");
  expect(
    (
      await call("character.portrait.upload", {
        sessionToken: await signin("other"),
        characterId: "player-character",
        ...file,
      })
    ).status,
  ).toBe(403);
  const portrait = await call("character.portrait.upload", {
    sessionToken,
    characterId: "player-character",
    ...file,
    commandId: "portrait",
  });
  expect(portrait.status, JSON.stringify(portrait.data)).toBe(200);
  expect(portrait.data.character.version).toBe(2);
  expect(portrait.data.character.portraitUrl).toContain("/files/");
  const retrieve = () =>
    worker.fetch(new Request(portrait.data.character.portraitUrl) as any, env);
  const visible = await retrieve();
  expect(visible.status).toBe(200);
  expect(visible.headers.get("Cache-Control")).toContain("no-store");
  sqlite.exec("UPDATE characters SET active=0 WHERE id='player-character'");
  expect((await retrieve()).status).toBe(404);
  sqlite.exec("UPDATE characters SET active=1 WHERE id='player-character'");
  expect(
    (
      await call("character.portrait.delete", {
        sessionToken,
        characterId: "player-character",
      })
    ).status,
  ).toBe(200);
});
const jobCharacter = "player-character";
function jobRecord(kind: string, id?: string) {
  const row = sqlite
    .prepare("SELECT data FROM records WHERE kind=? AND (? IS NULL OR id=?)")
    .get(kind, id ?? null, id ?? null);
  return row && JSON.parse(String(row.data));
}
function jobCount(
  table: "notification_outbox" | "command_receipts" | "transaction_guards",
) {
  return sqlite.prepare("SELECT count(*) AS n FROM " + table).get()!.n;
}
function jobRevision() {
  return (
    sqlite
      .prepare(
        "SELECT revision FROM revisions WHERE tab='territories' AND character_id=?",
      )
      .get(jobCharacter)?.revision ?? 0
  );
}
async function patrol() {
  const sessionToken = await signin();
  const force = await createForce(sessionToken);
  return {
    sessionToken,
    characterId: jobCharacter,
    territoryId: "territory",
    hexNumber: "2",
    mapX: 41,
    mapY: 40,
    commandId: "patrol-start",
    clientMissionId: "local-order",
    allocations: [
      { retainerId: force.retainerId, soldierType: "Footman, light", men: 10 },
    ],
  };
}
function onlyPatrolOwner() {
  sqlite.exec("UPDATE characters SET active=0 WHERE id='other-character'");
}

it("09.12 holds a linked territory dungeon and blocks result opening even after the DM closes the patrol", async () => {
  vi.setSystemTime(new Date("2027-01-11T13:00:00Z"));
  onlyPatrolOwner();
  const input = await patrol();
  const dm = await signin("dm");
  const hexId = "damocles/M4";
  sqlite.exec(`INSERT INTO geo_local_maps(hex_id) VALUES('damocles/M4');
    INSERT INTO geo_territories VALUES('territory','damocles/M4');
    UPDATE records SET data=json_set(data,'$.potentialHostileEncounterPopulation',0) WHERE kind='hex' AND id='hex-1';`);
  vi.spyOn(Math, "random").mockReturnValue(0);
  expect((await call("scouting.start", input)).status).toBe(200);
  const { trip, missionId } = jobRecord("scouting");
  const fact =
    sqlite.prepare(`INSERT INTO geo_sight_facts(hex_id,cell_key,actor_id,description,activity,observable,terrain,discovery,saved_ms)
  VALUES('damocles/M4','2.0','dm','Patrol map','',0,?,?,?)`);
  fact.run(
    "Forest",
    JSON.stringify({
      mode: "private",
      landmark: "Dungeon",
      siteName: "Lost tomb",
    }),
    trip.searched,
  );
  fact.run("Plain", JSON.stringify({ mode: "visit" }), trip.searched + 1);
  vi.setSystemTime(trip.due + 1000);
  await tick(env.DB);
  await tick(env.DB);
  expect(jobRecord("scouting").status).toBe("review");
  const attempt = () =>
    call("scouting.view-results", {
      characterId: jobCharacter,
      sessionToken: input.sessionToken,
      missionId,
      commandId: crypto.randomUUID(),
    });
  expect((await attempt()).status).not.toBe(200);
  const queue = async () =>
    (await call("decisions.list", { sessionToken: dm, filter: "scout" })).data
      .items;
  const pending = await queue();
  expect(pending).toHaveLength(1);
  expect(pending[0].title).toContain("Dungeon");
  const order = (await call("world.local", { hexId, sessionToken: dm })).data
    .orders[0];
  expect(order.searchFact.discovery.siteName).toBe("Lost tomb");
  const close = await call("world.scout", {
    sessionToken: dm,
    characterId: jobCharacter,
    orderId: order.id,
    operation: "end",
    hexId,
    cellKey: "2.0",
    commandId: "close-patrol",
  });
  expect(close.status, JSON.stringify(close.data)).toBe(200);
  expect(await queue()).toEqual([]);
  expect(jobRecord("scouting").status).toBe("closed");
  expect((await attempt()).status).not.toBe(200);
  expect(sqlite.prepare("SELECT 1 FROM geo_discovery_scouts").all()).toEqual(
    [],
  );
  expect(
    sqlite
      .prepare("SELECT 1 FROM notice_events WHERE topic='scouting.ready'")
      .all(),
  ).toEqual([]);
  expect(
    sqlite
      .prepare("SELECT 1 FROM geo_sight_memory WHERE source='Scouting'")
      .all(),
  ).toEqual([]);
});

it("09.12 times a remote patrol from the holding and pins the map on the search date, even after a late return job", async () => {
  vi.setSystemTime(new Date("2027-01-11T13:00:00Z"));
  onlyPatrolOwner();
  const input = await patrol();
  sqlite.exec(`INSERT INTO geo_local_maps(hex_id) VALUES('damocles/M4');
    INSERT INTO geo_territories VALUES('territory','damocles/M4');
    UPDATE records SET data=json_set(data,'$.potentialHostileEncounterPopulation',0) WHERE kind='hex' AND id='hex-1';`);
  vi.spyOn(Math, "random").mockReturnValue(0);
  const order = await call("scouting.start", {
    ...input,
    trip: { due: 1, origin: "2.0" },
  });
  expect(order.status, JSON.stringify(order.data)).toBe(200);
  expect(order.data.mission).toMatchObject({
    scoutPhase: "Traveling out",
    milesOut: 12,
  });
  expect(order.data.mission).not.toHaveProperty("trip");
  const { trip } = jobRecord("scouting");
  expect(trip).toMatchObject({
    origin: "4.4",
    milesPerDay: 18,
    arrival: Date.parse("2027-01-11T19:00:00Z"),
    searched: Date.parse("2027-01-12T19:00:00Z"),
    due: Date.parse("2027-01-13T16:00:00Z"),
  });
  const fact =
    sqlite.prepare(`INSERT INTO geo_sight_facts(hex_id,cell_key,actor_id,description,activity,observable,terrain,discovery,saved_ms)
  VALUES('damocles/M4','2.0','dm','Map details','',0,?,'{"mode":"scout"}',?)`);
  fact.run("Forest", trip.searched - 1);
  fact.run("Plain", trip.searched + 1);
  vi.setSystemTime(trip.due - 1);
  await tick(env.DB);
  expect(jobRecord("scouting").status).toBe("active");
  vi.setSystemTime(trip.due + 86400000);
  await tick(env.DB);
  expect(jobRecord("scouting").status).toBe("completed");
  expect(
    sqlite
      .prepare(
        "SELECT terrain FROM geo_discovery_scouts s JOIN geo_sight_facts f ON f.id=s.fact_id",
      )
      .all(),
  ).toEqual([{ terrain: "Forest" }]);
});

it("03.7 ignores backdating and client rolls and saves the mission, assignments and notice in one batch", async () => {
  vi.setSystemTime(new Date("2027-01-14T12:00:00Z"));
  const input = {
    ...(await patrol()),
    startedAt: "2000-01-01T00:00:00Z",
    durationDays: 1,
    completesAt: "2000-01-02T00:00:00Z",
  };
  const oldNotice = await call("scouting.notify-start", {
    ...input,
    commandId: "legacy-alert",
  });
  expect(oldNotice.status).toBe(200);
  expect(jobCount("notification_outbox")).toBe(0);
  const before = jobCount("command_receipts");
  sqlite.exec(
    "CREATE TRIGGER fail_notice BEFORE INSERT ON notification_outbox BEGIN SELECT RAISE(ABORT,'synthetic failure'); END",
  );
  expect((await call("scouting.start", input)).status).toBe(500);
  expect(jobRecord("scouting")).toBeUndefined();
  expect(jobCount("command_receipts")).toBe(before);
  expect(jobCount("transaction_guards")).toBe(0);
  sqlite.exec("DROP TRIGGER fail_notice");
  vi.spyOn(Math, "random").mockReturnValue(0.9);
  const started = await call("scouting.start", input);
  expect(started.status, JSON.stringify(started.data)).toBe(200);
  expect(started.data.mission).not.toHaveProperty("completesAt");
  const saved = jobRecord("scouting");
  expect(saved).toMatchObject({
    clientMissionId: "local-order",
    startedAt: "2027-01-14T12:00:00.000Z",
    durationDays: 3,
    // 07:00 ET order, 08:00 muster, four hours each way and three search days.
    completesAt: "2027-01-17T21:00:00.000Z",
    trip: expect.objectContaining({
      origin: "4.4",
      miles: 12,
      milesPerDay: 27,
      departure: Date.parse("2027-01-14T13:00:00Z"),
      arrival: Date.parse("2027-01-14T17:00:00Z"),
      searched: Date.parse("2027-01-17T17:00:00Z"),
    }),
    status: "active",
    allocations: [expect.objectContaining({ men: 10 })],
  });
  expect((await call("scouting.start", input)).data).toEqual(started.data);
  expect(
    (
      await call("scouting.start", {
        ...input,
        commandId: "other",
        hexNumber: "3",
      })
    ).status,
  ).toBe(409);
  await call("scouting.notify-start", { ...input, commandId: "late-alert" });
  expect(jobCount("notification_outbox")).toBe(1);
  expect(
    sqlite.prepare("SELECT id,status FROM notification_outbox").get(),
  ).toMatchObject({ id: "scouting:" + saved.missionId, status: "pending" });
  const dm = await signin("dm");
  const view = await call(
    "territory-status",
    { sessionToken: dm, characterId: jobCharacter },
    true,
  );
  expect(view.data.scoutingMissions[0].completesAt).toBe(saved.completesAt);
  await call("scouting.complete-due", {
    sessionToken: input.sessionToken,
    characterId: jobCharacter,
    missionId: saved.missionId,
  });
  expect(jobRecord("scouting").status).toBe("active");
});

it("03.7 settles an overdue patrol once across closed sessions, overlapping ticks and a late DM command", async () => {
  vi.setSystemTime(new Date("2027-01-10T05:00:00Z"));
  onlyPatrolOwner();
  const order = await patrol();
  sqlite.exec(
    "UPDATE records SET data=json_set(data,'$.hexPopulationValue',100,'$.potentialHostileEncounterPopulation',0) WHERE id='hex-1'",
  );
  const result = await call("scouting.start", order);
  expect(result.status).toBe(200);
  const deadline = Date.parse(jobRecord("scouting").completesAt);
  sqlite.exec("DELETE FROM sessions");
  vi.setSystemTime(deadline - 1);
  await tick(env.DB);
  const before = jobRevision();
  expect(jobRecord("scouting").status).toBe("active");
  // Closing January and resolving the patrol must not add people or fields.
  vi.setSystemTime(new Date("2027-02-03T12:00:00Z"));
  const dispatch = () =>
    worker.scheduled({ scheduledTime: 0 } as ScheduledController, env);
  await Promise.all([dispatch(), dispatch(), dispatch()]);
  const resolved = jobRecord("scouting");
  expect(resolved).toMatchObject({ status: "completed", populationAdded: 0 });
  expect(jobRecord("hex", "hex-1").hexPopulationValue).toBe(100);
  expect(jobRecord("hex", "hex-1").fieldsInitializedAt).toBeFalsy();
  expect(jobRevision()).toBe(Number(before) + 1);
  await tick(env.DB);
  await call("scouting.complete-test", {
    sessionToken: await signin("dm"),
    characterId: jobCharacter,
    missionId: resolved.missionId,
  });
  await tick(env.DB);
  expect(jobRecord("scouting")).toEqual(resolved);
  expect(
    sqlite
      .prepare("SELECT json_extract(data,'$.population') n FROM territories")
      .get()?.n,
  ).toBe(0);
  expect(jobRevision()).toBe(Number(before) + 1);
  expect(jobCount("notification_outbox")).toBe(1);
  const reload = await call(
    "bootstrap",
    { sessionToken: await signin(), characterId: jobCharacter },
    true,
  );
  expect(reload.data.scoutingMissions[0].status).toBe("completed");
  expect(reload.data.scoutingMissions[0]).not.toHaveProperty("durationDays");
  expect(JSON.stringify(reload.data)).not.toContain("DM secret");
});

it("03.7 applies scouting casualties once and keeps the original encounter after a retry", async () => {
  onlyPatrolOwner();
  const order = await patrol();
  expect((await call("scouting.start", order)).status).toBe(200);
  sqlite.exec(`UPDATE records SET data=json_set(data,'$.potentialHostileEncounterPopulation',20) WHERE id='hex-1';
    UPDATE records SET data=json_set(data,'$.completesAt','2000-01-01T00:00:00Z') WHERE kind='scouting'`);
  // Encounter, hostile reaction, target, hit, scout and enemy morale, casualties, serjeant.
  const rolls = [0, 0, 0, 0.99, 0, 0.99, 0.25, 0.99];
  const random = vi
    .spyOn(Math, "random")
    .mockImplementation(() => rolls.shift() ?? 0.9);
  await Promise.all([tick(env.DB), tick(env.DB)]);
  const first = jobRecord("scouting");
  expect(first).toMatchObject({
    status: "failed",
    scoutsKilled: 3,
    survivors: 7,
  });
  expect(jobRecord("retainer").roster[0].men).toBe(27);
  random.mockClear();
  await tick(env.DB);
  expect(random).not.toHaveBeenCalled();
  expect(jobRecord("scouting")).toEqual(first);
  expect(jobRecord("retainer").roster[0].men).toBe(27);
});

it("03.7 refuses a stale runner's commit, cursor and heartbeat after a replacement takes over", async () => {
  onlyPatrolOwner();
  const order = await patrol();
  sqlite.exec(`INSERT INTO notification_outbox(id,character_id,event,data,next_attempt_at,created_at)
    VALUES('scouting-start:player-character:local-order','player-character','scouting','{}','2000','2000')`);
  expect((await call("scouting.start", order)).status).toBe(200);
  expect(jobCount("notification_outbox")).toBe(1);
  sqlite.exec(
    "UPDATE records SET data=json_set(data,'$.completesAt','2000-01-01T00:00:00Z') WHERE kind='scouting'",
  );
  beforeCommit(() =>
    sqlite.exec(
      "UPDATE settings SET value=json_set(value,'$.runId','replacement') WHERE key='backend.scheduler'",
    ),
  );
  await tick(env.DB);
  expect(jobRecord("scouting").status).toBe("active");
  expect(
    sqlite.prepare("SELECT value FROM settings WHERE key='jobCursor'").get(),
  ).toBeUndefined();
  expect(
    sqlite
      .prepare(
        "SELECT json_extract(value,'$.outcome') state FROM settings WHERE key='backend.scheduler'",
      )
      .get()?.state,
  ).toBe("running");
  expect(jobCount("transaction_guards")).toBe(0);
});

it("03.7 keeps the DM's settlement if Complete Mission wins a race with the scheduler", async () => {
  onlyPatrolOwner();
  const order = await patrol(),
    dm = await signin("dm");
  const missionId = (await call("scouting.start", order)).data.mission
    .missionId;
  sqlite.exec(`UPDATE records SET data=json_set(data,'$.hexPopulationValue',20) WHERE id='hex-1';
    UPDATE records SET data=json_set(data,'$.completesAt','2000-01-01T00:00:00Z') WHERE kind='scouting'`);
  const before = Number(jobRevision()),
    batch = env.DB.batch;
  let completed;
  env.DB.batch = async (statements) => {
    env.DB.batch = batch;
    completed = await call("scouting.complete-test", {
      sessionToken: dm,
      characterId: jobCharacter,
      missionId,
    });
    return batch(statements);
  };
  await tick(env.DB);
  expect(completed).toMatchObject({ status: 200 });
  await tick(env.DB);
  expect(jobRevision()).toBe(before + 1);
  expect(
    sqlite
      .prepare("SELECT json_extract(data,'$.population') n FROM territories")
      .get()?.n,
  ).toBe(0);
  expect(jobRecord("hex", "hex-1").hexPopulationValue).toBe(20);
});

it("09.14 preserves older date-only orders in their original zone and starts new ones at Eastern midnight", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-03-11T11:00Z"));
  onlyPatrolOwner();
  sqlite.exec(
    "INSERT INTO settings VALUES('campaignTimeZone','Pacific/Honolulu')",
  );
  const { sessionToken, characterId, territoryId, allocations } =
    await patrol();
  const result = await call("mission.custom.create", {
    sessionToken,
    characterId,
    territoryId,
    allocations,
    objective: "Guard",
    missionLocation: "Tower",
    durationDays: 2,
    startDate: "2027-03-14",
  });
  expect(result.status, JSON.stringify(result.data)).toBe(200);
  expect(result.data.mission.startsAt).toBe("2027-03-14T05:00:00.000Z");
  const dm = await signin("dm");
  sqlite.exec(
    "UPDATE records SET data=json_remove(data,'$.startsAt','$.completesAt') WHERE kind='custom'",
  );
  await tick(env.DB);
  const saved = jobRecord("custom");
  expect(saved.startsAt).toBe("2027-03-14T10:00:00.000Z");
  expect(saved.completesAt).toBe("2027-03-16T10:00:00.000Z");
  sqlite.exec("UPDATE settings SET value='UTC' WHERE key='campaignTimeZone'");
  await tick(env.DB);
  expect((await datesFor(dm, "missions")).items).toMatchObject([
    {
      kind: "order",
      starts: true,
      at: Date.parse(saved.startsAt),
      returnMs: Date.parse(saved.completesAt),
    },
  ]);
});
it("03.7 catches up scheduled and finished orders in the campaign zone without Discord or a connected browser", async () => {
  vi.setSystemTime(new Date("2027-03-11T11:00:00Z"));
  onlyPatrolOwner();
  sqlite.exec(
    "INSERT INTO settings VALUES('campaignTimeZone','America/New_York')",
  );
  const { sessionToken, characterId, territoryId, allocations } =
    await patrol();
  const order = {
    characterId,
    territoryId,
    sessionToken,
    allocations,
    objective: "Guard",
    missionLocation: "Tower",
    durationDays: 2,
    startDate: "2027-03-14",
  };
  for (const invalid of [
    { startDate: "2027-03-10" },
    { durationDays: 0 },
    { durationDays: 366 },
  ]) {
    expect(
      (await call("mission.custom.create", { ...order, ...invalid })).status,
    ).toBe(400);
  }
  const created = await call("mission.custom.create", order);
  expect(created.status, JSON.stringify(created.data)).toBe(200);
  expect(created.data.mission.status).toBe("scheduled");
  sqlite.exec("DELETE FROM sessions");
  vi.setSystemTime(new Date("2027-03-14T04:59:59Z"));
  await tick(env.DB);
  expect(jobRecord("custom").status).toBe("scheduled");
  const before = jobRevision();
  vi.setSystemTime(new Date("2027-03-18T13:00:00Z"));
  await tick(env.DB);
  await tick(env.DB);
  expect(jobRecord("custom")).toMatchObject({
    status: "completed",
    startedAt: "2027-03-14T05:00:00.000Z",
    completedAt: "2027-03-16T05:00:00.000Z",
  });
  expect(jobRevision()).toBe(Number(before) + 1);
  expect(jobCount("notification_outbox")).toBe(1);
  expect(
    sqlite.prepare("SELECT status,attempts FROM notification_outbox").get(),
  ).toMatchObject({ status: "pending", attempts: 0 });
});

it("10.3 carries fractional growth over leap day, recovers missed months once, and rolls back with the checkpoint", async () => {
  onlyPatrolOwner();
  // This active holding imports food. A reserve alone cannot support growth.
  sqlite.exec("DELETE FROM geo_initial_holds WHERE hex_id='damocles/M4'");
  vi.setSystemTime(new Date("2028-01-15T12:00:00Z"));
  sqlite.exec(`INSERT INTO geo_local_maps(hex_id) VALUES('damocles/M4');
     INSERT INTO geo_territories VALUES('territory','damocles/M4');
     UPDATE records SET data=json_set(data,'$.hexPopulationValue',600,'$.taxablePopulation',300,'$.cottonFields',6) WHERE id='hex-0';`);
  const latest = () =>
    sqlite
      .prepare(
        "SELECT id,through_month AS m,json_extract(state,'$.cells.\"4.4\".residents') AS n, json_extract(state,'$.cells.\"4.4\".taxable') AS tax FROM geo_census_log ORDER BY id DESC LIMIT 1",
      )
      .get();
  await tick(env.DB);
  expect(latest()).toMatchObject({ m: "2027-12", n: 600, tax: 300 });
  // An actual, dated annual grain delivery, independent of the legacy cotton.
  sqlite.exec(`UPDATE settings SET value=json_set(value,
      '$.flows',json_array(json_object('day',json_extract(value,'$.day'),'amount',240000)),
      '$.owner.trade',json_array(json_object('day',json_extract(value,'$.day'),'amount',240000)))
    WHERE key LIKE 'jobs.household.%'`);
  vi.setSystemTime(new Date("2028-02-29T04:59:59Z"));
  await tick(env.DB);
  expect(latest()).toMatchObject({ m: "2028-01", n: 600, tax: 300 });
  const before = latest();
  sqlite.exec(
    "CREATE TRIGGER stop_month BEFORE UPDATE ON settings WHEN NEW.key LIKE 'jobs.population.%' BEGIN SELECT RAISE(ABORT,'test'); END",
  );
  vi.setSystemTime(new Date("2028-02-29T05:00:01Z"));
  await tick(env.DB);
  expect(latest()).toEqual(before);
  sqlite.exec("DROP TRIGGER stop_month");
  await tick(env.DB);
  expect(latest()).toMatchObject({ m: "2028-02", n: 601, tax: 301 });
  vi.setSystemTime(new Date("2028-07-01T12:00:00Z"));
  await tick(env.DB);
  const recovered = latest();
  expect(recovered).toMatchObject({ m: "2028-06", n: 603, tax: 302 });
  await tick(env.DB);
  vi.setSystemTime(new Date("2028-02-02T12:00:00Z"));
  await tick(env.DB);
  expect(latest()).toEqual(recovered);
  expect(jobRecord("hex", "hex-0")).toMatchObject({
    hexPopulationValue: 600,
    cottonFields: 6,
  });
});
it("03.7 checkpoints missed month ends and development atomically, including rollback and clock reversal", async () => {
  onlyPatrolOwner();
  vi.setSystemTime(new Date("2028-02-29T04:59:59Z"));
  sqlite.exec(`INSERT INTO settings VALUES('campaignTimeZone','America/New_York');
    UPDATE records SET data=json_set(data,'$.hexPopulationValue',17,'$.cerealFields',2,'$.pastureFields',1,'$.fieldCapacity',4,'$.fieldExpansionCompletesAt','2028-03-02T14:00:00Z') WHERE id='hex-0';
    UPDATE records SET data=json_set(data,'$.farmlandSettlementHexId','hex-0','$.farmlandCompletesAt','2028-03-03T14:00:00Z') WHERE id='hex-1'`);
  const checkpoint = () =>
    sqlite
      .prepare(
        "SELECT value FROM settings WHERE key='jobs.population.player-character'",
      )
      .get()?.value;
  await tick(env.DB);
  expect(checkpoint()).toBe("2028-01");
  expect(jobRecord("hex", "hex-0").hexPopulationValue).toBe(17);
  vi.setSystemTime(new Date("2028-03-06T14:00:00Z"));
  const before = jobRevision();
  sqlite.exec(
    "CREATE TRIGGER fail_marker BEFORE UPDATE ON settings WHEN NEW.key LIKE 'jobs.population.%' BEGIN SELECT RAISE(ABORT,'test'); END",
  );
  await tick(env.DB);
  expect(checkpoint()).toBe("2028-01");
  expect(jobRevision()).toBe(before);
  expect(jobRecord("hex", "hex-0").fieldCapacity).toBe(4);
  sqlite.exec("DROP TRIGGER fail_marker");
  await tick(env.DB);
  expect(checkpoint()).toBe("2028-02");
  expect(jobRecord("hex", "hex-0")).toMatchObject({
    fieldCapacity: 16,
    hexPopulationValue: 17,
  });
  expect(jobRecord("hex", "hex-1").farmlandCompletedAt).toBeTruthy();
  expect(jobRecord("hex", "hex-1").lastPopulationUpdateMonth).toBeFalsy();
  sqlite.exec(
    "UPDATE records SET data=json_set(data,'$.cerealFields',1) WHERE id='hex-0'",
  );
  await tick(env.DB);
  vi.setSystemTime(new Date("2027-12-31T18:00:00Z"));
  await tick(env.DB);
  expect(jobRevision()).toBe(Number(before) + 1);
  expect(checkpoint()).toBe("2028-02");
  vi.setSystemTime(new Date("2028-07-01T14:00:00Z"));
  await tick(env.DB);
  await tick(env.DB);
  expect(checkpoint()).toBe("2028-06");
  expect(jobRecord("hex", "hex-0")).toMatchObject({
    fieldCapacity: 16,
    hexPopulationValue: 17,
  });
  expect(jobRevision()).toBe(Number(before) + 1);
});

it("03.7 expires an abandoned lease, skips inactive characters and wraps the cursor without an empty tick", async () => {
  vi.setSystemTime(new Date("2027-01-10T12:00:01Z"));
  sqlite.exec(
    `INSERT INTO settings VALUES('backend.scheduler',json_object('outcome','running','lastStartedAt','2027-01-10T12:00:00.000Z','runId','stale'))`,
  );
  const cursor = () =>
    sqlite.prepare("SELECT value FROM settings WHERE key='jobCursor'").get()
      ?.value;
  await tick(env.DB);
  expect(cursor()).toBeUndefined();
  vi.setSystemTime(new Date("2027-01-10T12:02:01Z"));
  await tick(env.DB);
  expect(cursor()).toBe("other-character");
  await tick(env.DB);
  expect(cursor()).toBe(jobCharacter);
  await tick(env.DB);
  expect(cursor()).toBe("other-character");
  onlyPatrolOwner();
  await tick(env.DB);
  await tick(env.DB);
  expect(cursor()).toBe(jobCharacter);
});

it("03.9 starts and finishes a due custom order without moving the regular cursor past its turn", async () => {
  vi.setSystemTime(new Date("2027-04-01T12:00:00Z"));
  const { sessionToken, characterId, territoryId, allocations } =
    await patrol();
  const response = await call("mission.custom.create", {
    sessionToken,
    characterId,
    territoryId,
    allocations,
    objective: "Guard",
    missionLocation: "Tower",
    durationDays: 2,
    startDate: "2027-04-03",
  });
  expect(response.status).toBe(200);
  const cursor = () =>
    sqlite.prepare("SELECT value FROM settings WHERE key='jobCursor'").get()
      ?.value;
  await tick(env.DB);
  expect(cursor()).toBe("other-character");
  expect(jobRecord("custom").status).toBe("scheduled");
  await tick(env.DB);
  expect(cursor()).toBe(jobCharacter);
  vi.setSystemTime(new Date("2027-04-03T12:00:00Z"));
  await tick(env.DB);
  expect(cursor()).toBe("other-character");
  expect(jobRecord("custom").status).toBe("active");
  await tick(env.DB);
  vi.setSystemTime(new Date("2027-04-06T12:00:00Z"));
  await tick(env.DB);
  expect(cursor()).toBe("other-character");
  expect(jobRecord("custom").status).toBe("completed");
  expect(jobCount("notification_outbox")).toBe(1);
});

it("03.9 skips disabled owners and reserves failed missions for their regular retry", async () => {
  vi.setSystemTime(new Date("2027-01-10T12:00:00Z"));
  expect((await call("scouting.start", await patrol())).status).toBe(200);
  vi.setSystemTime(new Date("2027-01-20T12:00:00Z"));
  sqlite.exec("UPDATE players SET active=0 WHERE id='player'");
  await tick(env.DB);
  expect(jobRecord("scouting").status).toBe("active");
  sqlite.exec(`UPDATE players SET active=1 WHERE id='player';
    INSERT INTO settings VALUES('jobs.failure.player-character','processing_error');
    UPDATE settings SET value='player-character' WHERE key='jobCursor'`);
  await tick(env.DB);
  expect(jobRecord("scouting").status).toBe("active");
  await tick(env.DB);
  expect(jobRecord("scouting").status).toBe("completed");
  expect(
    sqlite
      .prepare(
        "SELECT value FROM settings WHERE key='jobs.failure.player-character'",
      )
      .get(),
  ).toBeUndefined();
});

it("runs scheduled mission completion exactly once and leaves wallet collection to the owner", async () => {
  const sessionToken = await signin();
  const force = await createForce(sessionToken);
  const started = await call("scouting.start", {
    sessionToken,
    characterId: "player-character",
    territoryId: "territory",
    hexNumber: "3",
    mapX: 30,
    mapY: 40,
    allocations: [
      { retainerId: force.retainerId, soldierType: "Footman, light", men: 10 },
    ],
  });
  expect(started.status, JSON.stringify(started.data)).toBe(200);
  sqlite.exec(
    "UPDATE records SET data=json_set(data,'$.completesAt','2000-01-01T00:00:00.000Z') WHERE kind='scouting'",
  );
  const { runScheduled } = await import("../scheduled");
  await runScheduled(env.DB);
  await runScheduled(env.DB);
  await runScheduled(env.DB);
  const rows = sqlite
    .prepare("SELECT data FROM records WHERE kind='scouting'")
    .all();
  expect(JSON.parse(String(rows[0].data)).status).toBe("completed");
  expect(
    sqlite
      .prepare("SELECT COUNT(*) AS n FROM records WHERE kind='transaction'")
      .get()!.n,
  ).toBe(0);
});

it("rejects stale snapshots atomically and never commits half a game operation", async () => {
  const { loadGameContext, commitGame } = await import("../game");
  const player = {
    playerId: "player",
    role: "player",
    territoriesEnabled: true,
  };
  const snapshot = await loadGameContext(env.DB, player, "player-character");
  const before = JSON.parse(JSON.stringify(snapshot.context.sheets));
  snapshot.context.sheets.Territories[0].population = 123;
  sqlite.exec(
    "UPDATE records SET data=json_set(data,'$.title','Concurrent DM edit') WHERE id='hex-1' AND kind='hex'",
  );
  await expect(
    commitGame(
      env.DB,
      snapshot.context,
      before,
      snapshot.clock,
      "player-character",
      player,
    ),
  ).rejects.toMatchObject({ status: 409 });
  expect(
    JSON.parse(
      String(
        sqlite
          .prepare("SELECT data FROM territories WHERE id='territory'")
          .get()!.data,
      ),
    ).population,
  ).toBe(0);
  expect(
    sqlite.prepare("SELECT COUNT(*) AS n FROM transaction_guards").get()!.n,
  ).toBe(0);
  const fresh = await loadGameContext(env.DB, player, "player-character");
  const baseline = JSON.parse(JSON.stringify(fresh.context.sheets));
  fresh.context.sheets.Territories[0].population = 321;
  fresh.context.sheets["Territory Hexes"][0].title = "Should roll back";
  sqlite.exec(
    "CREATE TRIGGER reject_hex BEFORE UPDATE ON records WHEN NEW.kind='hex' BEGIN SELECT RAISE(ABORT,'synthetic storage failure'); END;",
  );
  await expect(
    commitGame(
      env.DB,
      fresh.context,
      baseline,
      fresh.clock,
      "player-character",
      player,
    ),
  ).rejects.toThrow();
  expect(
    JSON.parse(
      String(
        sqlite
          .prepare("SELECT data FROM territories WHERE id='territory'")
          .get()!.data,
      ),
    ).population,
  ).toBe(0);
});
it("preserves recruitment offers, accepts and denies them once, and limits resets to the DM", async () => {
  const sessionToken = await signin(),
    dm = await signin("dm");
  vi.spyOn(Math, "random").mockReturnValue(0.12);
  const rolled = await call("territory.recruitment.roll", {
    sessionToken,
    characterId: "player-character",
    territoryId: "territory",
  });
  expect(rolled.status, JSON.stringify(rolled.data)).toBe(200);
  const offerId = rolled.data.offer.offerId;
  const again = await call("territory.recruitment.roll", {
    sessionToken,
    characterId: "player-character",
    territoryId: "territory",
  });
  expect(again.data.offer.offerId).toBe(offerId);
  expect(
    (
      await call("territory.recruitment.deny", {
        sessionToken,
        characterId: "player-character",
        territoryId: "territory",
        offerId,
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await call("territory.recruitment.reset", {
        sessionToken,
        characterId: "player-character",
        territoryId: "territory",
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await call("territory.recruitment.reset", {
        sessionToken: dm,
        characterId: "player-character",
        territoryId: "territory",
      })
    ).status,
  ).toBe(200);
});
it("08.2 reimports a linked workbook without moving cells or changing hex IDs, and rejects a wrong cell before upload", async () => {
  sqlite.exec(`INSERT INTO geo_local_maps(hex_id) VALUES('damocles/M4');
 INSERT INTO geo_territories VALUES('territory','damocles/M4');`);
  const rows = sqlite
    .prepare("SELECT cell_key FROM geo_grid")
    .all()
    .map(({ cell_key }) => ({
      hexNumber: cell_key,
      terrain: "Grass",
      inhabitants: "",
      dungeon: "",
      settlement: "",
      settlementName: "",
      details: "",
      reaction: "Neutral",
      dmOnlyInformation: "",
      hexPopulationValue: 0,
      potentialHostileEncounterPopulation: 0,
    }));
  const input = {
    sessionToken: await signin("dm"),
    characterId: "player-character",
    territoryId: "territory",
    fileName: "map.xlsx",
    mimeType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    base64: btoa("PKsynthetic"),
    rows,
  };
  const load = () =>
    sqlite
      .prepare(
        "SELECT record_id,hex_id,cell_key FROM geo_legacy_records WHERE kind='hex' ORDER BY record_id",
      )
      .all();
  const before = load();
  expect(
    (
      await call("territory.workbook.import", {
        ...input,
        rows: [{ ...rows[0], hexNumber: "8.8" }, ...rows.slice(1)],
      })
    ).status,
  ).toBe(400);
  expect(sqlite.prepare("SELECT count(*) AS n FROM media_files").get()?.n).toBe(
    0,
  );
  expect(load()).toEqual(before);
  expect((await call("territory.workbook.import", input)).status).toBe(200);
  const first = load();
  expect(first).toHaveLength(61);
  expect(first).toEqual(expect.arrayContaining(before));
  expect(
    first.every((row) => row.hex_id === "damocles/M4" && row.cell_key),
  ).toBe(true);
  expect(
    (
      await call("territory.workbook.import", {
        ...input,
        rows: rows.map((r) => ({ ...r, terrain: "Hills" })).reverse(),
      })
    ).status,
  ).toBe(200);
  expect(load()).toEqual(first);
  expect(
    sqlite
      .prepare(
        "SELECT count(*) n FROM records WHERE kind='hex' AND json_extract(data,'$.terrain')='Hills'",
      )
      .get()?.n,
  ).toBe(61);
});
it("10.3 validates a territory workbook's private groups and reviews a change to the taxable count alone", async () => {
  sqlite.exec(`INSERT INTO geo_local_maps(hex_id) VALUES('damocles/M4');
 INSERT INTO geo_territories VALUES('territory','damocles/M4');`);
  const sessionToken = await signin("dm");
  const upload = (
    taxable: number,
    wrongTotal = false,
    establishedFields: unknown = true,
  ) =>
    call("territory.workbook.import", {
      sessionToken,
      characterId: "player-character",
      territoryId: "territory",
      fileName: "test.xlsx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      base64: btoa("PKsynthetic"),
      rows: sqlite
        .prepare("SELECT cell_key FROM geo_grid")
        .all()
        .map(({ cell_key }) => ({
          hexNumber: cell_key,
          terrain: "Plain",
          inhabitants: "",
          dungeon: "",
          settlement: "",
          settlementName: "",
          details: "",
          reaction: "",
          dmOnlyInformation: "",
          hexPopulationValue: null,
          potentialHostileEncounterPopulation: 0,
          ...(cell_key === "4.4"
            ? {
                establishedFields,
                hexPopulationValue: wrongTotal ? 120 : 100,
                taxablePopulation: taxable,
                settlement: "Village",
                settlementName: "Vale",
                potentialHostileEncounterPopulation: 20,
                populationGroups: [
                  {
                    siteName: "Vale",
                    kind: "Taxable residents",
                    count: taxable,
                  },
                  {
                    group: "Druid Circle",
                    kind: "Tax-exempt residents",
                    count: 100 - taxable,
                  },
                  { group: "Bandits", kind: "Hostiles", count: 20 },
                ],
              }
            : {}),
        })),
    });
  const inspect = async () =>
    (
      await call("world.holdingReview", {
        sessionToken,
        territoryId: "territory",
      })
    ).data;
  expect((await upload(60, true)).status).toBe(400);
  expect((await upload(60, false, "invalid")).status).toBe(400);
  expect((await upload(60)).status).toBe(200);
  expect((await inspect()).capacity.fields).toMatchObject({
    cereal: 48000,
    cotton: 8000,
    pasture: 24000,
  });
  expect((await inspect()).workforce).toMatchObject({
    residents: 100,
    taxable: 60,
    labor: 30,
  });
  expect((await upload(0)).status).toBe(200);
  const parcel = (await inspect()).parcels.find((p: any) => p.key === "4.4");
  expect(parcel.review.census).toMatchObject({
    conflict: true,
    incoming: 100,
    incomingTaxable: 0,
  });
  expect(parcel.review.legacyGroups).toHaveLength(3);
  expect(parcel.review.legacyTaxable).toBe(60);
  expect((await inspect()).capacity.sites).toHaveLength(1);
  expect((await upload(0, false, false)).status).toBe(200);
  expect((await inspect()).capacity.sites).toHaveLength(0);
});
it("validates all territory-workbook rows before uploading or committing and bulk-imports 61 hexes", async () => {
  const sessionToken = await signin("dm");
  const rows = Array.from({ length: 61 }, (_, i) => ({
    hexNumber: `${Math.floor(i / 9) + 1}.${(i % 9) + 1}`,
    terrain: "Plains",
    inhabitants: "",
    dungeon: "",
    settlement: "",
    settlementName: "",
    details: "Imported",
    reaction: "Neutral",
    dmOnlyInformation: "Private",
    hexPopulationValue: 0,
    potentialHostileEncounterPopulation: 0,
  }));
  const input = {
    sessionToken,
    characterId: "player-character",
    territoryId: "territory",
    fileName: "territory.xlsx",
    mimeType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    base64: btoa("PKsynthetic-file"),
    rows,
  };
  expect(
    (
      await call("territory.workbook.import", {
        ...input,
        rows: [rows[0], rows[0]],
      })
    ).status,
  ).toBe(400);
  expect(sqlite.prepare("SELECT count(*) AS n FROM media_files").get()!.n).toBe(
    0,
  );
  const result = await call("territory.workbook.import", input);
  expect(result.status, JSON.stringify(result.data)).toBe(200);
  expect(result.data.hexes.length).toBeGreaterThanOrEqual(61);
  const returnedHex = result.data.hexes[0];
  expect(returnedHex.updatedAt).toBe(
    sqlite
      .prepare("SELECT updated_at FROM records WHERE kind='hex' AND id=?")
      .get(returnedHex.hexId)!.updated_at,
  );
  expect(sqlite.prepare("SELECT count(*) AS n FROM media_files").get()!.n).toBe(
    1,
  );
  expect(sqlite.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
});
it("retries Discord rate limits through a durable lease without exposing credentials or mentioning members", async () => {
  const { deliverNotifications } = await import("../notifications");
  const now = new Date().toISOString();
  sqlite
    .prepare("INSERT INTO discord_webhooks VALUES(?,?)")
    .run(
      "player",
      "https://discord.com/api/webhooks/12345678901234567/synthetic-token",
    );
  sqlite
    .prepare(
      "INSERT INTO notification_outbox(id,character_id,event,data,next_attempt_at,created_at) VALUES(?,?,?,?,?,?)",
    )
    .run(
      "notice",
      "player-character",
      "journal",
      JSON.stringify({ title: "Entry", notes: "Hello @everyone" }),
      now,
      now,
    );
  const send = vi
    .fn()
    .mockResolvedValueOnce(
      new Response("", { status: 429, headers: { "Retry-After": "30" } }),
    )
    .mockResolvedValueOnce(new Response("{}", { status: 200 }));
  await deliverNotifications(env.DB, send as typeof fetch);
  expect(
    sqlite.prepare("SELECT status FROM notification_outbox").get()!.status,
  ).toBe("pending");
  sqlite.exec(
    "UPDATE notification_outbox SET next_attempt_at='2000-01-01T00:00:00.000Z'",
  );
  await deliverNotifications(env.DB, send as typeof fetch);
  await deliverNotifications(env.DB, send as typeof fetch);
  expect(send).toHaveBeenCalledTimes(2);
  expect(JSON.parse(send.mock.calls[1][1].body).allowed_mentions).toEqual({
    parse: [],
  });
  expect(
    sqlite.prepare("SELECT status FROM notification_outbox").get()!.status,
  ).toBe("sent");
});

it("migrates field allocation and paid development with stable payment events and season checks", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-15T12:00:00Z"));
  try {
    const sessionToken = await signin();
    sqlite.exec(
      "UPDATE records SET data=json_set(data,'$.hexPopulationValue',100,'$.settlement','Village','$.settlementName','Home','$.cerealFields',2,'$.pastureFields',0,'$.cottonFields',0,'$.fieldCapacity',2,'$.fieldsInitializedAt','2026-11-01T00:00:00Z') WHERE id='hex-0' AND kind='hex'",
    );
    const allocate = await call("territory.fields.update", {
      sessionToken,
      characterId: "player-character",
      territoryId: "territory",
      hexId: "hex-0",
      cerealFields: 2,
      pastureFields: 0,
      cottonFields: 0,
    });
    expect(allocate.status, JSON.stringify(allocate.data)).toBe(200);
    const input = {
      sessionToken,
      characterId: "player-character",
      territoryId: "territory",
      hexId: "hex-0",
      walletBalance: { pp: 0, gp: 1000, sp: 0, cp: 0 },
      commandId: "expand-fields",
    };
    const expanded = await call("territory.fields.expand", input);
    expect(expanded.status, JSON.stringify(expanded.data)).toBe(200);
    expect(expanded.data.transaction.gp).toBe(-200);
    expect(jobRecord("hex", "hex-0").fieldExpansionCompletesAt).toBe(
      "2027-03-15T11:00:00.000Z",
    );
    expect((await call("territory.fields.expand", input)).data).toEqual(
      expanded.data,
    );
    expect(
      sqlite
        .prepare("SELECT COUNT(*) AS n FROM records WHERE kind='transaction'")
        .get()!.n,
    ).toBe(0);
    expect(
      (
        await call("territory.fields.update", {
          ...input,
          hexId: "hex-1",
          cerealFields: 0,
          pastureFields: 0,
          cottonFields: 0,
          commandId: "hidden-fields",
        })
      ).status,
    ).toBe(403);
  } finally {
    vi.useRealTimers();
  }
});

function linkRecruitmentHolding() {
  sqlite.exec(
    "INSERT OR IGNORE INTO geo_local_maps(hex_id) VALUES('damocles/I5'); INSERT INTO geo_territories VALUES('territory','damocles/I5')",
  );
}

it("recruits a fighting force once and returns one stable local-wallet equipment payment", async () => {
  linkRecruitmentHolding();
  sqlite.exec(
    "INSERT INTO geo_movements(character_id,version,actor_id,command_id,request_hash,operation,hex_id) VALUES ('player-character',1,'dm','recruit-at-home',hex(zeroblob(32)),'place','damocles/I5')",
  );
  const sessionToken = await signin();
  vi.spyOn(Math, "random").mockReturnValue(0.3);
  const rolled = await call("territory.recruitment.roll", {
    sessionToken,
    characterId: "player-character",
    territoryId: "territory",
  });
  expect(rolled.data.offer.soldierType).toBe("footman, light");
  const input = {
    sessionToken,
    characterId: "player-character",
    territoryId: "territory",
    offerId: rolled.data.offer.offerId,
    newForceName: "New recruits",
    equipment: [
      { name: "Sword, short", quantityPerSoldier: 1, amount: 10, coin: "gp" },
    ],
    walletBalance: { pp: 0, gp: 10000, sp: 0, cp: 0 },
    commandId: "recruit-once",
  };
  const hired = await call("territory.recruitment.complete", input);
  expect(hired.status, JSON.stringify(hired.data)).toBe(200);
  expect(hired.data.offer.status).toBe("recruited");
  expect(hired.data.retainer.men).toBe(rolled.data.offer.quantity);
  expect(hired.data.transaction.gp).toBe(-10 * rolled.data.offer.quantity);
  expect((await call("territory.recruitment.complete", input)).data).toEqual(
    hired.data,
  );
  expect(
    sqlite
      .prepare("SELECT count(*) AS n FROM records WHERE kind='retainer'")
      .get()!.n,
  ).toBe(1);
  expect(
    sqlite
      .prepare("SELECT count(*) AS n FROM records WHERE kind='transaction'")
      .get()!.n,
  ).toBe(0);
});
it("promotes stranded scouts once, restores troop availability and returns a stable fee event", async () => {
  const sessionToken = await signin(),
    force = await createForce(sessionToken, 10);
  const allocation = {
    retainerId: force.retainerId,
    soldierType: "Footman, light",
    rosterGroupId: force.roster[0].rosterGroupId,
    men: 10,
    strandedMen: 9,
  };
  const mission = {
    missionId: "stranded-mission",
    characterId: "player-character",
    territoryId: "territory",
    hexNumber: "2",
    mapX: 40,
    mapY: 40,
    men: 10,
    allocations: [allocation],
    status: "failed",
    strandedMen: 9,
    promotionFeeGp: 10,
  };
  sqlite
    .prepare(
      "INSERT INTO records(kind,id,character_id,territory_id,updated_at,data) VALUES('scouting',?,'player-character','territory',?,?)",
    )
    .run(mission.missionId, new Date().toISOString(), JSON.stringify(mission));
  sqlite
    .prepare(
      "UPDATE records SET data=json_set(data,'$.roster[0].missingSerjeants',1) WHERE kind='retainer' AND id=?",
    )
    .run(force.retainerId);
  const input = {
    sessionToken,
    characterId: "player-character",
    missionId: mission.missionId,
    walletBalance: { pp: 0, gp: 100, sp: 0, cp: 0 },
    commandId: "promote-once",
  };
  const promoted = await call("scouting.promote-serjeants", input);
  expect(promoted.status, JSON.stringify(promoted.data)).toBe(200);
  expect(promoted.data.transaction.gp).toBe(-10);
  expect(promoted.data.mission.strandedMen).toBe(0);
  expect((await call("scouting.promote-serjeants", input)).data).toEqual(
    promoted.data,
  );
  expect(
    JSON.parse(
      String(
        sqlite
          .prepare("SELECT data FROM records WHERE kind='retainer' AND id=?")
          .get(force.retainerId)!.data,
      ),
    ).roster[0].missingSerjeants,
  ).toBe(0);
  expect(
    sqlite
      .prepare("SELECT count(*) AS n FROM records WHERE kind='transaction'")
      .get()!.n,
  ).toBe(0);
});

it("uses the campaign timezone for custom mission dates across daylight-saving boundaries", async () => {
  const { createRuleContext } = await import("../ruleContext");
  const rules = createRuleContext({
    sheets: {},
    player: {},
    timeZone: "America/New_York",
    notifications: [],
  });
  expect(rules.Utilities.calendarMidnight("2026-11-01").toISOString()).toBe(
    "2026-11-01T04:00:00.000Z",
  );
  expect(rules.Utilities.calendarMidnight("2026-11-02").toISOString()).toBe(
    "2026-11-02T05:00:00.000Z",
  );
  expect(() => rules.Utilities.calendarMidnight("2026-02-30")).toThrow();
});

it("stores a maximum-size multipart image within the Free query cap and rejects incomplete or corrupted content", async () => {
  const sessionToken = await signin("dm");
  const bytes = Buffer.alloc(5 * 1024 * 1024, 65);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  queryCount = 0;
  const upload = await call("territory.map.upload", {
    sessionToken,
    characterId: "player-character",
    territoryId: "territory",
    fileName: "large.png",
    mimeType: "image/png",
    base64: bytes.toString("base64"),
  });
  expect(upload.status, JSON.stringify(upload.data)).toBe(200);
  expect(queryCount).toBeLessThanOrEqual(50);
  const id = upload.data.territory.mapFileId.slice(3);
  expect(
    sqlite
      .prepare("SELECT count(*) AS n FROM media_file_parts WHERE file_id=?")
      .get(id)!.n,
  ).toBe(14);
  const getImage = () =>
    worker.fetch(new Request(upload.data.territory.mapUrl) as any, env);
  expect(
    Buffer.from(await (await getImage()).arrayBuffer()).equals(bytes),
  ).toBe(true);
  sqlite
    .prepare(
      "UPDATE media_file_parts SET data=substr(data,1,length(data)-4)||'AAAA' WHERE file_id=? AND part=1",
    )
    .run(id);
  const corrupt = await getImage();
  expect(corrupt.status).toBe(500);
  expect(((await corrupt.json()) as any).error).toMatch(/integrity check/);
  sqlite
    .prepare("DELETE FROM media_file_parts WHERE file_id=? AND part=1")
    .run(id);
  const incomplete = await getImage();
  expect(incomplete.status).toBe(500);
  expect(((await incomplete.json()) as any).error).toMatch(/incomplete/);
}, 30000);

it("rolls back a partial file replacement together with its reference and retry receipt", async () => {
  const sessionToken = await signin("dm");
  const bytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const input = {
    sessionToken,
    characterId: "player-character",
    territoryId: "territory",
    fileName: "map.png",
    mimeType: "image/png",
    base64: bytes.toString("base64"),
  };
  const old = await call("territory.map.upload", input);
  sqlite.exec(
    "CREATE TRIGGER simulate_file_failure BEFORE INSERT ON media_file_parts WHEN NEW.part=1 BEGIN SELECT RAISE(ABORT,'synthetic file write failure'); END",
  );
  const large = Buffer.alloc(600000, 65);
  large.set(bytes);
  const replacement = {
    ...input,
    base64: large.toString("base64"),
    commandId: "retry-file",
  };
  expect((await call("territory.map.upload", replacement)).status).toBe(500);
  expect(sqlite.prepare("SELECT count(*) AS n FROM media_files").get()!.n).toBe(
    1,
  );
  expect(
    sqlite
      .prepare(
        "SELECT count(*) AS n FROM command_receipts WHERE mutation_id='retry-file'",
      )
      .get()!.n,
  ).toBe(0);
  const territory = JSON.parse(
    String(
      sqlite.prepare("SELECT data FROM territories WHERE id='territory'").get()!
        .data,
    ),
  );
  expect(territory.mapFileId).toBe(old.data.territory.mapFileId);
  const image = await worker.fetch(
    new Request(old.data.territory.mapUrl) as any,
    env,
  );
  expect(Buffer.from(await image.arrayBuffer())).toEqual(bytes);
  sqlite.exec("DROP TRIGGER simulate_file_failure");
  expect((await call("territory.map.upload", replacement)).status).toBe(200);
  expect(sqlite.prepare("SELECT count(*) AS n FROM media_files").get()!.n).toBe(
    1,
  );
  expect(
    (await worker.fetch(new Request(old.data.territory.mapUrl) as any, env))
      .status,
  ).toBe(404);
});

it("enforces the upload budget while allowing replacements and frees deleted territory files", async () => {
  const { FILE_STORAGE_BUDGET } = await import("../fileStorage");
  const sessionToken = await signin("dm");
  const input = {
    sessionToken,
    characterId: "player-character",
    territoryId: "territory",
    fileName: "map.png",
    mimeType: "image/png",
    base64: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).toString("base64"),
  };
  expect((await call("territory.map.upload", input)).status).toBe(200);
  sqlite
    .prepare(
      "INSERT INTO media_files(id,character_id,category,name,mime_type,created_at,storage,encoded_length) VALUES('quota-fixture','player-character','test','test','image/png','2026-10-19','d1',?)",
    )
    .run(FILE_STORAGE_BUDGET - input.base64.length);
  const blocked = await call("territory.poi-map.upload", input);
  expect(blocked.status).toBe(413);
  expect(blocked.data.error).toMatch(/storage is full/);
  expect((await call("territory.map.upload", input)).status).toBe(200);
  expect(
    (
      await call("territory.delete", {
        sessionToken,
        characterId: "player-character",
        territoryId: "territory",
      })
    ).status,
  ).toBe(200);
  expect(
    sqlite.prepare("SELECT count(*) AS n FROM media_file_parts").get()!.n,
  ).toBe(0);
  expect(sqlite.prepare("SELECT id FROM media_files").all()).toEqual([
    { id: "quota-fixture" },
  ]);
});

it("restricts backend status to the DM and reports missing migrations without requiring those tables for authentication", async () => {
  const dm = await signin("dm"),
    player = await signin();
  expect(
    (await call("backend.status", { sessionToken: player }, true)).status,
  ).toBe(403);
  const status = await call("backend.status", { sessionToken: dm }, true);
  expect(status.status).toBe(200);
  expect(status.data.schema.ready).toBe(true);
  expect(status.data.schema.appliedMigrations).toBeNull();
  expect(status.data.scheduler.outcome).toBeNull();
  expect(status.data.storage.encodedBytes).toBe(0);
  expect(JSON.stringify(status.data)).not.toMatch(
    /passwordHash|sessionToken|webhookUrl|local-test-password/,
  );
  sqlite.exec("DROP TABLE discord_webhooks");
  const missing = await call("backend.status", { sessionToken: dm }, true);
  expect(missing.status).toBe(200);
  expect(missing.data.schema.ready).toBe(false);
  expect(missing.data.schema.missing).toContain("discord_webhooks");
  expect(missing.data.storage).toBeNull();
});

it("03.8 checks the complete schema and detects a missing late migration on a restored copy", async () => {
  const sessionToken = await signin("dm");
  const check = async () =>
    (await call("backend.status", { sessionToken }, true)).data;
  const clean = await check();
  // Compare the manifest against the independent, freshly migrated fixture.
  const objects = sqlite
    .prepare(
      "SELECT count(*) n FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'",
    )
    .get()!.n;
  const migrations = readdirSync("worker/migrations").filter((file) =>
    file.endsWith(".sql"),
  );
  expect(clean.schema).toMatchObject({
    ready: true,
    requiredObjects: objects,
    migrationCount: migrations.length,
    changed: [],
  });
  sqlite.exec("CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY,name TEXT)");
  for (const file of migrations.filter((n) => !n.startsWith("0023_")))
    sqlite.prepare("INSERT INTO d1_migrations(name) VALUES(?)").run(file);
  sqlite.exec(
    "INSERT INTO d1_migrations(name) VALUES('private-migration-notes')",
  );
  const history = await check();
  expect(history.schema).toMatchObject({
    ready: false,
    pendingMigrations: ["0023_posting_origins.sql"],
    unknownMigrations: 1,
  });
  expect(JSON.stringify(history)).not.toContain("private-migration-notes");
  sqlite.exec(`DROP TABLE d1_migrations; DROP VIEW ledger_provenance; DROP INDEX obligations_creditor;
    DROP VIEW open_dm_reminders; DROP TRIGGER geo_directory_fixed;
    DROP TRIGGER posting_origin_insert;
    CREATE TRIGGER posting_origin_insert AFTER INSERT ON ledger_entries BEGIN SELECT 'private-definition'; END;`);
  const drift = await check();
  expect(drift.schema.ready).toBe(false);
  expect(drift.schema.changed).toContain("posting_origin_insert");
  expect(drift.schema.missing).toEqual(
    expect.arrayContaining([
      "ledger_provenance",
      "obligations_creditor",
      "open_dm_reminders",
      "geo_directory_fixed",
    ]),
  );
  expect(JSON.stringify(drift)).not.toContain("private-definition");
  expect(drift.diagnostics).toBeNull();
  expect(drift.scheduler).toBeNull();
});

it("03.8 ignores unrelated success until the failing character recovers and keeps status read-only", async () => {
  const sessionToken = await signin("dm");
  const check = async () => {
    const writes = () => sqlite.prepare("SELECT total_changes() n").get()!.n;
    const before = writes();
    const response = await call("backend.status", { sessionToken }, true);
    expect(response.status, JSON.stringify(response.data)).toBe(200);
    expect(writes()).toBe(before);
    return response.data;
  };
  sqlite.exec(
    "CREATE TRIGGER fail_once BEFORE INSERT ON transaction_guards BEGIN SELECT RAISE(ABORT,'private failure'); END",
  );
  await tick(env.DB);
  expect((await check()).diagnostics.jobs.retrying).toBe(1);
  sqlite.exec("DROP TRIGGER fail_once");
  await tick(env.DB);
  const next = await check();
  expect(next.scheduler.outcome).toBe("ok");
  expect(next.diagnostics.jobs.retrying).toBe(1);
  expect(JSON.stringify(next)).not.toContain("private failure");
  await tick(env.DB);
  expect((await check()).diagnostics.jobs.retrying).toBe(0);
});

it("03.8 detects an inconsistent ledger and missing document parts without exposing or rewriting either", async () => {
  const a = await walletSession();
  expect(
    (await a.post(0, "income", { amount: 89763, label: "Private reward" }))
      .status,
  ).toBe(200);
  const sessionToken = await signin("dm");
  const read = async () =>
    (await call("backend.status", { sessionToken }, true)).data;
  const clean = await read();
  expect(clean.diagnostics.recovery.accountMismatches).toBe(0);
  expect(clean.diagnostics.saves.finance).toBeTruthy();
  sqlite.exec(`UPDATE account_totals SET gp=89764 WHERE gp=89763;
    INSERT INTO club_documents(id,title,filename,encoded_data,created_at,created_by,part_count,encoded_length)
      VALUES('d','Private title','private-file.txt','','2027-01-01','dm',2,20)`);
  const issue = await read();
  expect(issue.diagnostics.recovery).toMatchObject({
    accountMismatches: 1,
    incompleteFiles: 1,
  });
  expect(JSON.stringify(issue)).not.toMatch(
    /Private reward|Private title|private-file|89763|89764/,
  );
  expect(
    sqlite.prepare("SELECT max(gp) gp FROM account_totals").get()?.gp,
  ).toBe(89764);
});

it("03.8 reports overdue work, server saves and backup warnings without releasing payloads or repairing records", async () => {
  vi.setSystemTime(new Date("2028-05-18T12:00:00Z"));
  const order = await patrol(),
    sessionToken = await signin("dm");
  expect((await call("scouting.start", order)).status).toBe(200);
  sqlite.exec(`UPDATE records SET data=json_set(data,'$.completesAt','2028-05-17T09:00:00Z') WHERE kind='scouting';
    UPDATE records SET data=json_set(data,'$.farmlandCompletesAt','2028-05-17T10:00:00Z','$.fieldExpansionCompletesAt','invalid') WHERE id='hex-1';
    INSERT INTO settings VALUES('jobs.population.player-character','2028-01');
    INSERT INTO settings VALUES('backend.scheduler','{"runId":"private-token","outcome":"ok","lastStartedAt":"2028-05-17T12:00:00.000Z","lastFinishedAt":"2028-05-17T12:00:01.000Z","failureCount":0,"lastFailureCategory":"private-data","lastFailureCharacterId":"private-value","extra":"private-row"}');
    INSERT INTO transaction_guards VALUES('orphaned',1)`);
  const result = await call("backend.status", { sessionToken }, true);
  expect(result.status).toBe(200);
  expect(result.data.diagnostics.jobs).toMatchObject({
    scoutingDue: 1,
    projectsDue: 1,
    ordersDue: 0,
    populationDue: 1,
    invalidDeadlines: 1,
    oldestDueAt: "2028-05-17T09:00:00.000Z",
  });
  expect(result.data.diagnostics.saves.territories).toBe(
    "2028-05-18T12:00:00.000Z",
  );
  expect(result.data.diagnostics.saves.receipts).toBeTruthy();
  expect(result.data.diagnostics.recovery).toEqual({
    openGuards: 1,
    accountMismatches: 0,
    incompleteFiles: 0,
    foreignKeys: 0,
  });
  expect(JSON.stringify(result.data)).not.toMatch(
    /private-|patrol-start|DM secret|local-order|Footman|runId/,
  );
  expect(jobRecord("scouting").status).toBe("active");
  expect(jobCount("transaction_guards")).toBe(1);
  sqlite.exec(
    "UPDATE settings SET value='malformed' WHERE key='backend.scheduler'",
  );
  expect(
    (await call("backend.status", { sessionToken }, true)).data.diagnostics.jobs
      .invalidHeartbeat,
  ).toBe(true);
  await tick(env.DB);
  expect(
    (await call("backend.status", { sessionToken }, true)).data.diagnostics.jobs
      .invalidHeartbeat,
  ).toBe(false);
});

it("reports pending migration history and accurate notification and upload counts", async () => {
  const sessionToken = await signin("dm");
  sqlite.exec(
    "CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY,name TEXT); INSERT INTO d1_migrations VALUES(1,'0001_initial.sql')",
  );
  const pending = await call("backend.status", { sessionToken }, true);
  expect(pending.data.schema.ready).toBe(false);
  expect(pending.data.schema.pendingMigrations).toContain(
    "0006_d1_file_storage.sql",
  );
  sqlite.exec("DROP TABLE d1_migrations");
  const now = new Date().toISOString();
  for (const state of ["pending", "pending", "failed", "blocked", "sent"])
    sqlite
      .prepare(
        "INSERT INTO notification_outbox(id,character_id,event,data,status,next_attempt_at,created_at) VALUES(?,'player-character','journal','{}',?,?,?)",
      )
      .run(crypto.randomUUID(), state, now, now);
  const result = await call("backend.status", { sessionToken }, true);
  expect(result.data.notifications).toEqual({
    pending: 2,
    failed: 1,
    blocked: 1,
    oldestPendingAt: now,
  });
});

it("persists successful and partial scheduled runs for DM diagnostics", async () => {
  const sessionToken = await signin("dm");
  const { runScheduled } = await import("../scheduled");
  await runScheduled(env.DB);
  const good = await call("backend.status", { sessionToken }, true);
  expect(good.data.scheduler.outcome).toBe("ok");
  expect(good.data.scheduler.lastSucceededAt).toBeTruthy();
  sqlite.exec(
    "UPDATE settings SET value='other-character' WHERE key='jobCursor'",
  );
  // Force a domain failure for the next character without breaking heartbeat storage.
  sqlite.exec(
    "CREATE TRIGGER synthetic_clock_failure BEFORE INSERT ON transaction_guards BEGIN SELECT RAISE(ABORT,'synthetic scheduled failure'); END",
  );
  await runScheduled(env.DB);
  const failed = await call("backend.status", { sessionToken }, true);
  expect(failed.data.scheduler.outcome).toBe("partial");
  expect(failed.data.scheduler.failureCount).toBe(1);
  expect(failed.data.scheduler.lastSucceededAt).toBe(
    good.data.scheduler.lastSucceededAt,
  );
  expect(failed.data.scheduler.lastFailureCharacterId).toBeTruthy();
  expect(failed.data.scheduler.lastFinishedAt).toBeTruthy();
});

it("bounds scheduled notification work within the Free query budget", async () => {
  const now = new Date().toISOString();
  sqlite.exec(
    "INSERT INTO discord_webhooks VALUES('player','https://discord.com/api/webhooks/123456789012345678/synthetic-test-token')",
  );
  sqlite.exec(
    "UPDATE characters SET data=json_set(data,'$.discordThreadId','123456789012345679') WHERE id='player-character'",
  );
  for (let i = 0; i < 10; i++)
    sqlite
      .prepare(
        "INSERT INTO notification_outbox(id,character_id,event,data,next_attempt_at,created_at) VALUES(?,'player-character','journal','{}',?,?)",
      )
      .run("notice-" + i, now, now);
  const send = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json({ id: "synthetic" }));
  const { runScheduled } = await import("../scheduled");
  queryCount = 0;
  await runScheduled(env.DB, send);
  expect(queryCount).toBeLessThanOrEqual(50);
  expect(send).toHaveBeenCalledTimes(2);
  expect(
    sqlite
      .prepare(
        "SELECT count(*) AS n FROM notification_outbox WHERE status='sent'",
      )
      .get()!.n,
  ).toBe(2);
});

it("restricts club document uploads to site admins and reads to authenticated members", async () => {
  const playerToken = await signin("player");
  const dmToken = await signin("dm");
  const document = {
    title: "Club Rules",
    filename: "rules.pdf",
    base64: btoa("%PDF-1.4\nexample"),
  };
  expect((await call("documents.list")).status).toBe(401);
  expect(
    (await call("documents.upload", { ...document, sessionToken: dmToken }))
      .status,
  ).toBe(403);
  sqlite.prepare("UPDATE players SET site_admin=1 WHERE id=?").run("dm");
  expect(
    (
      await call("documents.upload", {
        ...document,
        base64: btoa("not a PDF"),
        sessionToken: dmToken,
      })
    ).status,
  ).toBe(400);
  const uploaded = await call("documents.upload", {
    ...document,
    sessionToken: dmToken,
  });
  expect(uploaded.status).toBe(200);
  const id = uploaded.data.document.id;
  expect(
    (await call("documents.list", { sessionToken: playerToken })).data
      .documents,
  ).toEqual([expect.objectContaining({ id, title: "Club Rules" })]);
  expect((await call("documents.read", { id })).status).toBe(401);
  expect(
    (await call("documents.read", { id, sessionToken: playerToken })).data
      .document.encoded_data,
  ).toBe(document.base64);
  sqlite.prepare("UPDATE players SET site_admin=0 WHERE id=?").run("dm");
  expect(
    (await call("documents.upload", { ...document, sessionToken: dmToken }))
      .status,
  ).toBe(403);
});

it("stores larger PDFs in parts and preserves legacy documents", async () => {
  const adminToken = await signin("dm");
  const memberToken = await signin("player");
  sqlite.prepare("UPDATE players SET site_admin=1 WHERE id=?").run("dm");
  const bytes = Buffer.alloc(2_300_000, 65);
  bytes.write("%PDF-1.4");
  const encoded = bytes.toString("base64");
  const upload = await call("documents.upload", {
    sessionToken: adminToken,
    title: "Club pamphlet",
    filename: "pamphlet.pdf",
    base64: encoded,
  });
  expect(upload.status).toBe(200);
  const id = upload.data.document.id;
  expect(
    sqlite
      .prepare(
        "SELECT count(*) AS count FROM club_document_parts WHERE document_id=?",
      )
      .get(id)!.count,
  ).toBeGreaterThan(1);
  const read = await call("documents.read", { sessionToken: memberToken, id });
  expect(read.data.document.encoded_data).toBe(encoded);
  const legacy = Buffer.from("%PDF-old").toString("base64");
  sqlite
    .prepare(
      "INSERT INTO club_documents(id,title,filename,encoded_data,created_at,created_by) VALUES(?,?,?,?,?,?)",
    )
    .run("legacy", "Old rules", "old.pdf", legacy, "2026-01-01", "dm");
  expect(
    (await call("documents.read", { sessionToken: memberToken, id: "legacy" }))
      .data.document.encoded_data,
  ).toBe(legacy);
  sqlite
    .prepare("DELETE FROM club_document_parts WHERE document_id=? AND part=0")
    .run(id);
  expect(
    (await call("documents.read", { sessionToken: memberToken, id })).status,
  ).toBe(500);
});

it("rejects documents larger than 5 MiB", async () => {
  const token = await signin("dm");
  sqlite.prepare("UPDATE players SET site_admin=1 WHERE id=?").run("dm");
  const exact = Buffer.alloc(5 * 1024 * 1024, 65);
  exact.write("%PDF-1.4");
  const maxUpload = await call("documents.upload", {
    sessionToken: token,
    title: "Maximum",
    filename: "max.pdf",
    base64: exact.toString("base64"),
  });
  expect(maxUpload.status).toBe(200);
  expect(
    (
      await call("documents.read", {
        sessionToken: token,
        id: maxUpload.data.document.id,
      })
    ).data.document.encoded_data,
  ).toBe(exact.toString("base64"));
  const bytes = Buffer.alloc(5 * 1024 * 1024 + 1, 65);
  bytes.write("%PDF-1.4");
  expect(
    (
      await call("documents.upload", {
        sessionToken: token,
        title: "Oversize",
        filename: "large.pdf",
        base64: bytes.toString("base64"),
      })
    ).status,
  ).toBe(400);
});

it("allows only site admins to delete documents and releases their stored parts", async () => {
  const admin = await signin("dm");
  const member = await signin("player");
  sqlite.prepare("UPDATE players SET site_admin=1 WHERE id=?").run("dm");
  const uploaded = await call("documents.upload", {
    sessionToken: admin,
    title: "Rules",
    filename: "rules.pdf",
    base64: Buffer.from("%PDF-1.4 document").toString("base64"),
  });
  const id = uploaded.data.document.id;
  expect((await call("documents.delete", { id })).status).toBe(401);
  expect(
    (await call("documents.delete", { id, sessionToken: member })).status,
  ).toBe(403);
  expect(
    (await call("documents.read", { id, sessionToken: member })).status,
  ).toBe(200);
  expect(
    (await call("documents.delete", { id, sessionToken: admin })).status,
  ).toBe(200);
  expect(
    sqlite
      .prepare(
        "SELECT count(*) AS n FROM club_document_parts WHERE document_id=?",
      )
      .get(id)!.n,
  ).toBe(0);
  expect(
    (await call("documents.read", { id, sessionToken: member })).status,
  ).toBe(404);
  expect(
    (await call("documents.delete", { id, sessionToken: admin })).status,
  ).toBe(404);
  sqlite.prepare("UPDATE players SET site_admin=0 WHERE id=?").run("dm");
  expect(
    (await call("documents.delete", { id, sessionToken: admin })).status,
  ).toBe(403);
});

it("updates only the authenticated member profile after password verification", async () => {
  const token = await signin("player");
  const fields = {
    displayName: "Updated Player",
    email: "NEW@example.test",
    currentPassword: "local-test-password",
  };
  expect((await call("auth.profile.update", fields)).status).toBe(401);
  expect(
    (
      await call("auth.profile.update", {
        ...fields,
        sessionToken: token,
        currentPassword: "wrong",
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await call("auth.profile.update", {
        ...fields,
        sessionToken: token,
        email: "bad",
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await call("auth.profile.update", {
        ...fields,
        sessionToken: token,
        email: "dm@example.test",
      })
    ).status,
  ).toBe(409);
  const result = await call("auth.profile.update", {
    ...fields,
    sessionToken: token,
    playerId: "dm",
  });
  expect(result.status).toBe(200);
  expect(result.data.currentPlayer).toMatchObject({
    displayName: "Updated Player",
    email: "new@example.test",
  });
  const current = await call("auth.session", { sessionToken: token });
  expect(current.data.currentPlayer).toMatchObject({
    displayName: "Updated Player",
    email: "new@example.test",
  });
  expect(
    (
      await call("auth.login", {
        email: "new@example.test",
        password: "local-test-password",
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await call("auth.login", {
        email: "player@example.test",
        password: "local-test-password",
      })
    ).status,
  ).toBe(400);
});

it("restricts site role management to site administrators and keeps campaign roles separate", async () => {
  const playerToken = await signin("player");
  const dmToken = await signin("dm");
  for (const token of [playerToken, dmToken]) {
    expect(
      (await call("site.users.list", { sessionToken: token })).status,
    ).toBe(403);
    expect(
      (
        await call("site.users.update", {
          sessionToken: token,
          userId: "player",
          isSiteAdmin: true,
          isReferee: true,
          clubRole: "officer",
        })
      ).status,
    ).toBe(403);
  }
  sqlite.prepare("UPDATE players SET site_admin=1 WHERE id='dm'").run();
  const list = await call("site.users.list", { sessionToken: dmToken });
  expect(list.status).toBe(200);
  expect(
    list.data.users.find((user: any) => user.id === "player"),
  ).toMatchObject({
    isSiteAdmin: false,
    isReferee: false,
    clubRole: "player",
    campaignRole: "player",
  });
  expect(JSON.stringify(list.data)).not.toMatch(
    /password_salt|password_hash|recoveryAnswer/,
  );
  expect(
    (
      await call("site.users.update", {
        sessionToken: dmToken,
        userId: "dm",
        isSiteAdmin: false,
        isReferee: false,
        clubRole: "player",
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await call("site.users.update", {
        sessionToken: dmToken,
        userId: "player",
        isSiteAdmin: false,
        isReferee: "true",
        clubRole: "player",
      })
    ).status,
  ).toBe(400);
  const changed = await call("site.users.update", {
    sessionToken: dmToken,
    userId: "player",
    isSiteAdmin: false,
    isReferee: true,
    clubRole: "officer",
  });
  expect(changed.status).toBe(200);
  expect(changed.data.user).toMatchObject({
    isReferee: true,
    clubRole: "officer",
    campaignRole: "player",
  });
  const session = await call("auth.session", { sessionToken: playerToken });
  expect(session.data.currentPlayer).toMatchObject({
    role: "player",
    isReferee: true,
  });
  expect(
    (
      await call("campaign.update", {
        sessionToken: playerToken,
        campaignName: "No",
      })
    ).status,
  ).toBe(403);
  const granted = await call("site.users.update", {
    sessionToken: dmToken,
    userId: "player",
    isSiteAdmin: true,
    isReferee: true,
    clubRole: "player",
  });
  expect(granted.status).toBe(200);
  expect(
    (await call("site.users.list", { sessionToken: playerToken })).status,
  ).toBe(200);
  sqlite.prepare("UPDATE players SET site_admin=0 WHERE id='player'").run();
  expect(
    (await call("site.users.list", { sessionToken: playerToken })).status,
  ).toBe(403);
});

it("allows admins to create, use once, and revoke expiring setup keys", async () => {
  const playerToken = await signin("player");
  const adminToken = await signin("dm");
  sqlite.prepare("UPDATE players SET site_admin=1 WHERE id='dm'").run();
  const expiresAt = new Date(Date.now() + 86400000).toISOString();
  expect(
    (await call("site.keys.list", { sessionToken: playerToken })).status,
  ).toBe(403);
  expect(
    (await call("site.keys.create", { sessionToken: playerToken, expiresAt }))
      .status,
  ).toBe(403);
  expect(
    (
      await call("site.keys.create", {
        sessionToken: adminToken,
        expiresAt: new Date(Date.now() - 1000).toISOString(),
      })
    ).status,
  ).toBe(400);
  const created = await call("site.keys.create", {
    sessionToken: adminToken,
    expiresAt,
  });
  expect(created.status).toBe(200);
  const secret = created.data.secret as string;
  expect(secret.length).toBeGreaterThanOrEqual(32);
  const stored = sqlite
    .prepare("SELECT * FROM member_setup_keys WHERE id=?")
    .get(created.data.key.id) as any;
  expect(JSON.stringify(stored)).not.toContain(secret);
  const listed = await call("site.keys.list", { sessionToken: adminToken });
  expect(listed.data.keys).toHaveLength(1);
  expect(JSON.stringify(listed.data)).not.toContain(secret);
  const duplicate = await call("auth.register", {
    displayName: "Member",
    email: "player@example.test",
    setupPassword: secret,
  });
  expect(duplicate.status).toBe(409);
  const registered = await call("auth.register", {
    displayName: "Member",
    email: "new-member@example.test",
    setupPassword: secret,
  });
  expect(registered.status).toBe(200);
  expect(registered.data.mustChangePassword).toBe(true);
  expect(
    (
      await call("auth.register", {
        displayName: "Other",
        email: "other-new@example.test",
        setupPassword: secret,
      })
    ).status,
  ).toBe(400);
  expect(
    (await call("site.keys.list", { sessionToken: adminToken })).data.keys.find(
      (key: any) => key.id === created.data.key.id,
    ).status,
  ).toBe("used");
  const expired = await call("site.keys.create", {
    sessionToken: adminToken,
    expiresAt,
  });
  sqlite
    .prepare("UPDATE member_setup_keys SET expires_at=? WHERE id=?")
    .run(new Date(Date.now() - 1000).toISOString(), expired.data.key.id);
  expect(
    (
      await call("auth.register", {
        displayName: "Expired",
        email: "expired@example.test",
        setupPassword: expired.data.secret,
      })
    ).status,
  ).toBe(400);
  expect(
    (await call("site.keys.list", { sessionToken: adminToken })).data.keys.find(
      (key: any) => key.id === expired.data.key.id,
    ).status,
  ).toBe("expired");
  const second = await call("site.keys.create", {
    sessionToken: adminToken,
    expiresAt,
  });
  expect(
    (
      await call("site.keys.revoke", {
        sessionToken: playerToken,
        keyId: second.data.key.id,
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await call("site.keys.revoke", {
        sessionToken: adminToken,
        keyId: second.data.key.id,
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await call("auth.register", {
        displayName: "Revoked",
        email: "revoked@example.test",
        setupPassword: second.data.secret,
      })
    ).status,
  ).toBe(400);
  expect(
    (await call("site.keys.list", { sessionToken: adminToken })).data.keys.find(
      (key: any) => key.id === second.data.key.id,
    ).status,
  ).toBe("revoked");
  expect(
    (
      await call("site.keys.delete", {
        sessionToken: playerToken,
        keyId: second.data.key.id,
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await call("site.keys.delete", {
        sessionToken: adminToken,
        keyId: second.data.key.id,
      })
    ).status,
  ).toBe(200);
  expect(
    (await call("site.keys.list", { sessionToken: adminToken })).data.keys.some(
      (key: any) => key.id === second.data.key.id,
    ),
  ).toBe(false);
});

it("enforces schedule permissions, capacity, and attendance separately from sign-ups", async () => {
  const playerToken = await signin("player");
  const dmToken = await signin("dm");
  sqlite.prepare("UPDATE players SET is_referee=1 WHERE id='dm'").run();
  const game = {
    sessionDate: "2099-01-01",
    startingTime: "18:30",
    ruleSystem: "AD&D 1e",
    referee: "DM",
    venue: "Club",
    maxPlayers: 1,
  };
  expect(
    (await call("club.schedule.create", { ...game, sessionToken: playerToken }))
      .status,
  ).toBe(403);
  const created = await call("club.schedule.create", {
    ...game,
    sessionToken: dmToken,
  });
  expect(created.status).toBe(200);
  const gameId = created.data.id;
  expect(
    (await call("club.schedule.signup", { gameId, sessionToken: playerToken }))
      .status,
  ).toBe(200);
  expect(
    (await call("club.schedule.list", { sessionToken: dmToken })).data.games[0]
      .players[0].attended,
  ).toBe(true);
  expect(
    (
      await call("club.schedule.attendance", {
        gameId,
        playerId: "player",
        attended: false,
        sessionToken: dmToken,
      })
    ).status,
  ).toBe(200);
  expect(
    (await call("club.schedule.list", { sessionToken: dmToken })).data.games[0]
      .players[0].attended,
  ).toBe(false);

  expect(
    (await call("club.schedule.signup", { gameId, sessionToken: dmToken }))
      .status,
  ).toBe(409);
  expect(
    (
      await call("club.schedule.update", {
        ...game,
        gameId,
        maxPlayers: 0,
        sessionToken: dmToken,
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await call("club.schedule.attendance", {
        gameId,
        playerId: "player",
        attended: true,
        sessionToken: playerToken,
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await call("club.schedule.attendance", {
        gameId,
        playerId: "player",
        attended: true,
        sessionToken: dmToken,
      })
    ).status,
  ).toBe(200);
  const managerList = await call("club.schedule.list", {
    sessionToken: dmToken,
  });
  expect(managerList.data.games[0].players[0].attended).toBe(true);
  const publicList = await call("club.schedule.list", {}, true);
  expect(publicList.data.games[0]).toMatchObject({
    signupCount: 1,
    players: [],
  });
  expect(
    (
      await call("club.schedule.withdraw", {
        gameId,
        sessionToken: playerToken,
      })
    ).status,
  ).toBe(200);
  expect(
    (await call("club.schedule.signup", { gameId, sessionToken: dmToken }))
      .status,
  ).toBe(200);
  expect(
    (await call("club.schedule.delete", { gameId, sessionToken: playerToken }))
      .status,
  ).toBe(403);
  expect(
    (await call("club.schedule.delete", { gameId, sessionToken: dmToken }))
      .status,
  ).toBe(200);
});

it("lets only referees and administrators add active members to games", async () => {
  const playerToken = await signin("player");
  const dmToken = await signin("dm");
  sqlite.prepare("UPDATE players SET is_referee=1 WHERE id='dm'").run();
  const created = await call("club.schedule.create", {
    sessionToken: dmToken,
    sessionDate: "2099-01-01",
    startingTime: "18:30",
    ruleSystem: "AD&D 1e",
    referee: "DM",
    venue: "Club",
    maxPlayers: 1,
  });
  const gameId = created.data.id;
  expect(
    (
      await call("club.schedule.addPlayer", {
        gameId,
        playerId: "player",
        sessionToken: playerToken,
      })
    ).status,
  ).toBe(403);
  expect(
    (await call("club.schedule.list", { sessionToken: playerToken })).data
      .members,
  ).toBeUndefined();
  const roster = await call("club.schedule.list", { sessionToken: dmToken });
  expect(
    roster.data.members.find((member: any) => member.id === "player"),
  ).toBeTruthy();
  expect(roster.data.members[0].email).toBeUndefined();
  expect(
    (
      await call("club.schedule.addPlayer", {
        gameId,
        playerId: "player",
        sessionToken: dmToken,
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await call("club.schedule.addPlayer", {
        gameId,
        playerId: "dm",
        sessionToken: dmToken,
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await call("club.schedule.update", {
        gameId,
        sessionToken: dmToken,
        sessionDate: "2099-01-01",
        startingTime: "19:00",
        ruleSystem: "AD&D 1e",
        referee: "DM",
        venue: "Club",
        maxPlayers: 1,
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await call("club.schedule.addPlayer", {
        gameId,
        playerId: "player",
        sessionToken: dmToken,
      })
    ).status,
  ).toBe(409);
  sqlite
    .prepare("UPDATE club_games SET session_date='2000-01-01' WHERE id=?")
    .run(gameId);
  expect(
    (
      await call("club.schedule.addPlayer", {
        gameId,
        playerId: "dm",
        sessionToken: dmToken,
      })
    ).status,
  ).toBe(409);
  const past = await call("club.schedule.list", { sessionToken: dmToken });
  expect(past.data.games[0].players).toHaveLength(2);
  expect(
    past.data.games[0].players.every((member: any) => member.attended),
  ).toBe(true);
});

it("records named guests separately and includes them in attendance and capacity", async () => {
  const playerToken = await signin("player");
  const dmToken = await signin("dm");
  sqlite.prepare("UPDATE players SET is_referee=1 WHERE id='dm'").run();
  const created = await call("club.schedule.create", {
    sessionToken: dmToken,
    sessionDate: "2099-01-01",
    startingTime: "18:30",
    ruleSystem: "AD&D 1e",
    referee: "DM",
    venue: "Club",
    maxPlayers: 1,
  });
  const gameId = created.data.id;
  expect(
    (
      await call("club.schedule.addGuest", {
        gameId,
        firstName: "Pat",
        lastName: "Smith",
        sessionToken: playerToken,
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await call("club.schedule.addGuest", {
        gameId,
        firstName: "Pat",
        lastName: " ",
        sessionToken: dmToken,
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await call("club.schedule.addGuest", {
        gameId,
        firstName: "Pat",
        lastName: "Smith",
        sessionToken: dmToken,
      })
    ).status,
  ).toBe(200);
  const list = await call("club.schedule.list", { sessionToken: dmToken });
  expect(list.data.games[0].signupCount).toBe(1);
  expect(list.data.games[0].players[0]).toMatchObject({
    name: "Pat Smith",
    isGuest: true,
    attended: true,
  });
  const guestId = list.data.games[0].players[0].id;
  expect(
    (await call("club.schedule.signup", { gameId, sessionToken: playerToken }))
      .status,
  ).toBe(409);
  expect(
    (
      await call("club.schedule.attendance", {
        gameId,
        guestId,
        attended: false,
        sessionToken: playerToken,
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await call("club.schedule.attendance", {
        gameId,
        guestId,
        attended: false,
        sessionToken: dmToken,
      })
    ).status,
  ).toBe(200);
  const updated = await call("club.schedule.list", { sessionToken: dmToken });
  expect(updated.data.games[0].players[0].attended).toBe(false);
  expect(
    sqlite
      .prepare("SELECT COUNT(*) AS total FROM players WHERE id=?")
      .get(guestId),
  ).toMatchObject({ total: 0 });
});

it("manages guest keys and binds each reusable key to one guest", async () => {
  const playerToken = await signin("player");
  const adminToken = await signin("dm");
  sqlite.prepare("UPDATE players SET site_admin=1 WHERE id='dm'").run();
  expect(
    (
      await call("site.guestKeys.create", {
        expiresAt: null,
        sessionToken: playerToken,
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await call("site.guestKeys.create", {
        expiresAt: "2000-01-01T00:00:00.000Z",
        sessionToken: adminToken,
      })
    ).status,
  ).toBe(400);
  const created = await call("site.guestKeys.create", {
    expiresAt: null,
    sessionToken: adminToken,
  });
  expect(created.status).toBe(200);
  const secret = created.data.secret,
    keyId = created.data.key.id;
  const gameFields = {
    sessionDate: "2099-05-01",
    startingTime: "18:00",
    ruleSystem: "AD&D 1e",
    referee: "DM",
    venue: "Club",
    maxPlayers: 2,
    sessionToken: adminToken,
  };
  const firstGame = (await call("club.schedule.create", gameFields)).data.id;
  const secondGame = (
    await call("club.schedule.create", {
      ...gameFields,
      sessionDate: "2099-05-02",
    })
  ).data.id;
  const first = {
    guestKey: secret,
    firstName: "Pat",
    lastName: "Smith",
    gameId: firstGame,
  };
  expect((await call("guest.schedule.signup", first)).status).toBe(200);
  expect((await call("guest.schedule.signup", first)).status).toBe(409);
  expect(
    (
      await call("guest.schedule.signup", {
        ...first,
        gameId: secondGame,
        firstName: "Other",
      })
    ).status,
  ).toBe(409);
  expect(
    (await call("guest.schedule.signup", { ...first, gameId: secondGame }))
      .status,
  ).toBe(200);
  const keys = await call("site.guestKeys.list", { sessionToken: adminToken });
  expect(keys.data.keys[0]).toMatchObject({
    id: keyId,
    firstName: "Pat",
    lastName: "Smith",
    expiresAt: null,
    status: "active",
  });
  expect(JSON.stringify(keys.data)).not.toContain(secret);
  expect(
    (
      await call("guest.schedule.withdraw", {
        guestKey: secret,
        gameId: firstGame,
      })
    ).status,
  ).toBe(200);
  expect(
    (await call("site.guestKeys.revoke", { keyId, sessionToken: adminToken }))
      .status,
  ).toBe(200);
  expect((await call("guest.schedule.signup", first)).status).toBe(409);
  expect(
    (
      await call("guest.schedule.withdraw", {
        guestKey: secret,
        gameId: secondGame,
      })
    ).status,
  ).toBe(409);
  expect(
    (await call("club.schedule.list", {}, true)).data.games.find(
      (game: any) => game.id === secondGame,
    ).signupCount,
  ).toBe(1);
});

it("corrects a guest name and lets a referee remove a signup while protecting admin actions", async () => {
  const admin = await signin("dm");
  const member = await signin("player");
  sqlite.prepare("UPDATE players SET site_admin=1 WHERE id='dm'").run();
  const key = await call("site.guestKeys.create", {
    sessionToken: admin,
    expiresAt: null,
  });
  const game = await call("club.schedule.create", {
    sessionToken: admin,
    sessionDate: "2099-06-01",
    startingTime: "18:00",
    ruleSystem: "AD&D 1e",
    referee: "DM",
    venue: "Club",
    maxPlayers: 1,
  });
  const signup = {
    guestKey: key.data.secret,
    gameId: game.data.id,
    firstName: "Pat",
    lastName: "Smth",
  };
  expect((await call("guest.schedule.signup", signup)).status).toBe(200);
  const update = {
    sessionToken: member,
    keyId: key.data.key.id,
    firstName: "Pat",
    lastName: "Smith",
  };
  expect((await call("site.guestKeys.updateName", update)).status).toBe(403);
  expect(
    (
      await call("site.guestKeys.updateName", {
        ...update,
        sessionToken: admin,
      })
    ).status,
  ).toBe(200);
  const list = await call("club.schedule.list", { sessionToken: admin });
  const guest = list.data.games.find((item: any) => item.id === game.data.id)
    .players[0];
  expect(guest.name).toBe("Pat Smith");
  expect(
    (
      await call("club.schedule.removePlayer", {
        sessionToken: member,
        gameId: game.data.id,
        guestId: guest.id,
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await call("club.schedule.removePlayer", {
        sessionToken: admin,
        gameId: game.data.id,
        guestId: guest.id,
      })
    ).status,
  ).toBe(200);
  expect(
    (await call("guest.schedule.signup", { ...signup, lastName: "Smith" }))
      .status,
  ).toBe(200);
});

it("does not bind a key when a game is full and rejects expired keys", async () => {
  const admin = await signin("dm");
  sqlite.prepare("UPDATE players SET site_admin=1 WHERE id='dm'").run();
  const key = await call("site.guestKeys.create", {
    sessionToken: admin,
    expiresAt: null,
  });
  const game = await call("club.schedule.create", {
    sessionToken: admin,
    sessionDate: "2099-06-01",
    startingTime: "18:00",
    ruleSystem: "AD&D 1e",
    referee: "DM",
    venue: "Club",
    maxPlayers: 1,
  });
  await call("club.schedule.addGuest", {
    sessionToken: admin,
    gameId: game.data.id,
    firstName: "Other",
    lastName: "Guest",
  });
  const signup = {
    guestKey: key.data.secret,
    gameId: game.data.id,
    firstName: "Pat",
    lastName: "Smith",
  };
  expect((await call("guest.schedule.signup", signup)).status).toBe(409);
  expect(
    sqlite
      .prepare("SELECT first_name FROM guest_access_keys WHERE id=?")
      .get(key.data.key.id),
  ).toMatchObject({ first_name: null });
  sqlite
    .prepare(
      "UPDATE guest_access_keys SET expires_at='2000-01-01T00:00:00.000Z' WHERE id=?",
    )
    .run(key.data.key.id);
  sqlite
    .prepare("DELETE FROM club_game_guests WHERE game_id=?")
    .run(game.data.id);
  expect((await call("guest.schedule.signup", signup)).status).toBe(409);
});

it("uses the Eastern calendar date for games near midnight UTC", async () => {
  const { clubToday } = await import("../clubSchedule");
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date("2026-12-15T02:00:00.000Z"));
    expect(clubToday()).toBe("2026-12-14");
  } finally {
    vi.useRealTimers();
  }
});

it("allows more than ten guest actions from a shared network", async () => {
  for (let index = 0; index < 11; index++) {
    const response = await call("guest.schedule.signup", {
      guestKey: "invalid",
      gameId: "game",
    });
    expect(response.status).toBe(400);
  }
});

it("saves a profile last name while older clients preserve it", async () => {
  const sessionToken = await signin("player");
  const fields = {
    sessionToken,
    displayName: "Pat",
    email: "player@example.test",
    currentPassword: "local-test-password",
  };
  const saved = await call("auth.profile.update", {
    ...fields,
    lastName: "  Smith  ",
  });
  expect(saved.status).toBe(200);
  expect(saved.data.currentPlayer.lastName).toBe("Smith");
  expect(
    (await call("auth.session", { sessionToken })).data.currentPlayer.lastName,
  ).toBe("Smith");
  expect(
    (await call("auth.profile.update", { ...fields, lastName: "x".repeat(81) }))
      .status,
  ).toBe(400);
  expect(
    (await call("auth.profile.update", fields)).data.currentPlayer.lastName,
  ).toBe("Smith");
  expect(
    (await call("auth.profile.update", { ...fields, lastName: "" })).data
      .currentPlayer.lastName,
  ).toBe("");
});

it("only reveals profile last names in schedule details to managers", async () => {
  const admin = await signin("dm");
  const member = await signin("player");
  sqlite.prepare("UPDATE players SET site_admin=1 WHERE id='dm'").run();
  expect(
    (
      await call("auth.profile.update", {
        sessionToken: member,
        displayName: "Pat",
        lastName: "Smith",
        email: "player@example.test",
        currentPassword: "local-test-password",
      })
    ).status,
  ).toBe(200);
  const game = await call("club.schedule.create", {
    sessionToken: admin,
    sessionDate: "2099-06-01",
    startingTime: "18:00",
    ruleSystem: "AD&D 1e",
    referee: "DM",
    venue: "Club",
    maxPlayers: 3,
  });
  await call("club.schedule.signup", {
    sessionToken: member,
    gameId: game.data.id,
  });
  const managerList = await call("club.schedule.list", { sessionToken: admin });
  const memberList = await call("club.schedule.list", { sessionToken: member });
  expect(
    managerList.data.games.find((item: any) => item.id === game.data.id)
      .players[0].lastName,
  ).toBe("Smith");
  expect(
    memberList.data.games.find((item: any) => item.id === game.data.id)
      .players[0].lastName,
  ).toBeUndefined();
});

it("shows guest key hints only to schedule managers and distinguishes manual signups", async () => {
  const admin = await signin("dm");
  const member = await signin("player");
  sqlite.prepare("UPDATE players SET site_admin=1 WHERE id='dm'").run();
  const permanent = await call("site.guestKeys.create", {
    sessionToken: admin,
    expiresAt: null,
  });
  const temporary = await call("site.guestKeys.create", {
    sessionToken: admin,
    expiresAt: "2099-01-01T00:00:00.000Z",
  });
  const game = await call("club.schedule.create", {
    sessionToken: admin,
    sessionDate: "2099-06-01",
    startingTime: "18:00",
    ruleSystem: "AD&D 1e",
    referee: "DM",
    venue: "Club",
    maxPlayers: 5,
  });
  expect(
    (
      await call("guest.schedule.signup", {
        guestKey: permanent.data.secret,
        gameId: game.data.id,
        firstName: "Pat",
        lastName: "Smith",
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await call("guest.schedule.signup", {
        guestKey: temporary.data.secret,
        gameId: game.data.id,
        firstName: "Sam",
        lastName: "Jones",
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await call("club.schedule.addGuest", {
        sessionToken: admin,
        gameId: game.data.id,
        firstName: "Manual",
        lastName: "Guest",
      })
    ).status,
  ).toBe(200);
  const adminList = await call("club.schedule.list", { sessionToken: admin });
  const guests = adminList.data.games.find(
    (item: any) => item.id === game.data.id,
  ).players;
  expect(
    guests.find((item: any) => item.name === "Pat Smith").guestKey,
  ).toEqual({
    id: permanent.data.key.id,
    hint: permanent.data.secret.slice(-4),
    permanent: true,
  });
  expect(
    guests.find((item: any) => item.name === "Sam Jones").guestKey,
  ).toEqual({
    id: temporary.data.key.id,
    hint: temporary.data.secret.slice(-4),
    permanent: false,
  });
  expect(
    guests.find((item: any) => item.name === "Manual Guest").guestKey,
  ).toBeNull();
  expect(JSON.stringify(adminList.data)).not.toContain(permanent.data.secret);
  const memberList = await call("club.schedule.list", { sessionToken: member });
  expect(
    memberList.data.games
      .find((item: any) => item.id === game.data.id)
      .players.every((item: any) => item.guestKey === undefined),
  ).toBe(true);
});

async function walletSession(id = "player") {
  env.DATABASE_WALLET = "true";
  const sessionToken = await signin(id);
  const base = { sessionToken, characterId: "player-character" };
  return {
    read: () => call("finance.read", base),
    post: (
      version: number,
      kind: string,
      fields: Record<string, unknown> = {},
    ) =>
      call("finance.post", {
        ...base,
        version,
        kind,
        commandId: crypto.randomUUID(),
        label: "Test",
        amount: 10,
        coin: "gp",
        ...fields,
      }),
    base,
  };
}
it("04.8 keeps gear private, versioned, separate from coins and recoverable", async () => {
  const a = await walletSession();
  const base = a.base;
  const read = () => call("gear.read", base);
  expect((await read()).data).toMatchObject({
    revision: 0,
    purse: null,
    items: [],
  });
  const item = catalogGear(catalogById.get("e016")!);
  const add = {
    ...base,
    commandId: "arrows",
    expectedRevision: 0,
    change: { kind: "add", item },
  };
  const created = await call("gear.change", add);
  expect(created.status, JSON.stringify(created.data)).toBe(200);
  const { id } = created.data.items[0];
  expect((await call("gear.change", add)).data.revision).toBe(1);
  expect(
    (await call("gear.change", { ...add, commandId: "later" })).status,
  ).toBe(409);
  expect(
    (
      await call("gear.change", {
        ...add,
        commandId: "forge",
        expectedRevision: 1,
        change: { kind: "add", item: { ...item, id } },
      })
    ).status,
  ).toBe(400);
  for (const action of ["gear.read", "gear.change"]) {
    expect(
      (
        await call(action, {
          ...(action === "gear.read" ? base : add),
          characterId: "other-character",
        })
      ).status,
    ).toBe(403);
  }
  const dm = await signin("dm");
  const use = {
    ...base,
    sessionToken: dm,
    commandId: "used",
    expectedRevision: 1,
    change: { kind: "use", id, quantity: 2 },
  };
  expect((await call("gear.change", use)).data.items[0].quantity).toBe(10);
  expect((await read()).data).toMatchObject({
    revision: 2,
    purse: null,
    items: [{ id, quantity: 10, weight: 2 }],
  });
  expect(
    (
      await call("gear.change", {
        ...use,
        commandId: "over",
        expectedRevision: 2,
        change: { ...use.change, quantity: 11 },
      })
    ).status,
  ).toBe(400);
});
it("04.8 purchases deliver once, roll back as a unit, and survive verified restore", async () => {
  const a = await walletSession();
  const book = (await a.post(0, "income", { amount: 1100 })).data;
  const order = {
    accountId: book.accountId,
    amount: 1000,
    itemId: "e144",
    quantity: 2,
    commandId: "plates",
  };
  const buy = (extra = {}) => a.post(1, "purchase", { ...order, ...extra });
  for (const extra of [
    { amount: 30 },
    { coin: "sp" },
    { quantity: -1 },
    { itemId: "e500" },
    { itemId: "e020", amount: 0 },
  ])
    expect((await buy(extra)).status).toBe(400);
  expect((await buy({ accountId: "wrong" })).status).toBeGreaterThanOrEqual(
    400,
  );
  expect((await a.post(1, "expense", order)).status).toBe(400);
  const read = async () => (await call("gear.read", a.base)).data;
  expect(await read()).toMatchObject({ purse: 1100, revision: 0 });
  sqlite.exec(
    "CREATE TRIGGER refuse_delivery BEFORE INSERT ON gear_events BEGIN SELECT raise(ABORT,'test'); END",
  );
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    expect((await buy()).status).toBeGreaterThanOrEqual(400);
  } finally {
    error.mockRestore();
  }
  expect(await read()).toMatchObject({ purse: 1100, revision: 0 });
  sqlite.exec("DROP TRIGGER refuse_delivery");
  const result = await buy();
  expect(result.status, JSON.stringify(result.data)).toBe(200);
  expect((await buy()).data.balance.gp).toBe(100);
  expect((await buy({ quantity: 1, amount: 500 })).status).toBe(409);
  expect((await buy({ commandId: "stale" })).status).toBe(409);
  const tx = result.data.transactions[0];
  expect((await a.post(2, "reverse", { id: tx.id })).status).toBe(409);
  expect(await read()).toMatchObject({
    revision: 1,
    purse: 100,
    items: [
      {
        id: tx.transactionId,
        catalogId: "e144",
        quantity: 2,
        location: "stored",
        purchase: { quantity: 2, price: 1000, coin: "gp", entry: tx.id },
      },
    ],
  });
  const change = (expectedRevision: number, change: object) =>
    call("gear.change", {
      ...a.base,
      expectedRevision,
      change,
      commandId: crypto.randomUUID(),
    });
  expect((await change(1, { kind: "coins", carried: 101 })).status).toBe(400);
  expect((await change(1, { kind: "coins", carried: 55 })).status).toBe(400);
  expect(
    (await change(1, { kind: "coins", carried: null })).data.carried,
  ).toBeNull();
  expect(
    (await change(2, { kind: "remove", id: tx.transactionId })).data.items,
  ).toEqual([]);
  expect((await read()).purse).toBe(100);
  const dir = mkdtempSync(join(tmpdir(), "gear-"));
  try {
    const file = join(dir, "gear.sql");
    writeFileSync(file, dump(sqlite));
    expect(
      verifyBackup(file, join(dir, "verified")).tables.gear_events.rows,
    ).toBe(3);
    sqlite.exec(
      "DROP TRIGGER gear_fixed;UPDATE gear_events SET state=json_set(state,'$.purchase.price',3) WHERE kind='purchase'; CREATE TRIGGER gear_fixed BEFORE UPDATE ON gear_events BEGIN SELECT raise(ABORT,'Append a gear event'); END",
    );
    writeFileSync(file, dump(sqlite));
    expect(() => verifyBackup(file, join(dir, "invalid"))).toThrow(
      /gear|purchase/i,
    );
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});
it("persists coins across sessions and prevents duplicate and stale postings", async () => {
  const a = await walletSession();
  const first = await a.post(0, "income", { commandId: "test" });
  expect(first.status, JSON.stringify(first.data)).toBe(200);
  expect(
    (await a.post(0, "income", { commandId: "test" })).data.transactions,
  ).toHaveLength(1);
  expect(
    (await a.post(0, "income", { commandId: "test", amount: 3 })).status,
  ).toBe(409);
  const b = await walletSession();
  expect((await b.read()).data.balance.gp).toBe(10);
  expect((await b.post(0, "expense")).status).toBe(409);
  expect((await b.post(1, "expense", { amount: 11 })).status).toBe(409);
  const spent = await b.post(1, "expense", { amount: 1, coin: "sp" });
  expect(spent.data.balance).toEqual({ pp: 0, gp: 9, sp: 19, cp: 0 });
  expect((await a.read()).data.transactions).toHaveLength(2);
  expect((await a.post(2, "income", { amount: 0.5 })).status).toBe(400);
  expect(
    (await a.post(2, "import", { transactions: [], recurringExpenses: [] }))
      .status,
  ).toBe(409);
  expect((await call("wallet.backup.save", a.base)).status).toBe(409);
  expect((await (await walletSession("other")).read()).status).toBe(403);
});
it("transfers coins atomically, rejects foreign territories, preserves reversals", async () => {
  const a = await walletSession();
  await a.post(0, "income");
  const t = { territoryId: "territory", amount: 6 };
  expect((await a.post(1, "deposit", { territoryId: "missing" })).status).toBe(
    409,
  );
  const deposit = await a.post(1, "deposit", t);
  expect(deposit.data.balance.gp).toBe(4);
  expect(deposit.data.treasuries.territory.gp).toBe(6);
  expect((await a.post(2, "withdraw", { ...t, amount: 7 })).status).toBe(409);
  const withdrawal = await a.post(2, "withdraw", { ...t, amount: 1 });
  expect(withdrawal.data.balance.gp).toBe(5);
  expect(
    (await a.post(3, "reverse", { id: deposit.data.transactions[0].id }))
      .status,
  ).toBe(409);
  const reversed = await a.post(3, "reverse", {
    id: withdrawal.data.transactions[0].id,
  });
  expect(reversed.data.treasuries.territory.gp).toBe(6);
  expect(reversed.data.transactions).toHaveLength(4);
  expect(
    (await a.post(4, "reverse", { id: withdrawal.data.transactions[0].id }))
      .status,
  ).toBe(409);
  expect(() => sqlite.exec("DELETE FROM account_events")).toThrow(/permanent/);
});
it("keeps manually scheduled charges in D1 and applies each occurrence once", async () => {
  const a = await walletSession();
  await a.post(0, "income");
  const result = await a.post(1, "schedule", {
    frequency: "monthly",
    startDate: campaignDay(),
    amount: 2,
  });
  expect(result.status, JSON.stringify(result.data)).toBe(200);
  const b = await walletSession();
  const saved = (await b.read()).data;
  expect(saved.balance.gp).toBe(8);
  expect(saved.recurringExpenses[0].occurrenceCount).toBe(1);
  expect(saved.transactions[0].trace).toMatchObject({
    origin: "recurring",
    initiator: "system",
    scheduleId: saved.recurringExpenses[0].scheduleId,
  });
  expect(
    (
      await b.post(saved.version, "cancel", {
        scheduleId: saved.recurringExpenses[0].scheduleId,
      })
    ).data.recurringExpenses,
  ).toEqual([]);
  expect((await a.read()).data.transactions).toHaveLength(2);
});
it("charges field work from D1 in the same batch, ignoring a forged purse", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-15T12:00:00Z"));
  try {
    const a = await walletSession();
    sqlite.exec(
      "UPDATE records SET data=json_set(data,'$.hexPopulationValue',100,'$.settlement','Village','$.settlementName','Home','$.cerealFields',2,'$.pastureFields',0,'$.cottonFields',0,'$.fieldCapacity',2,'$.fieldsInitializedAt','2026-11-01T00:00:00Z') WHERE id='hex-0' AND kind='hex'",
    );
    const input = {
      ...a.base,
      territoryId: "territory",
      hexId: "hex-0",
      walletBalance: { pp: 0, gp: 9999, sp: 0, cp: 0 },
      commandId: "project",
    };
    expect((await call("territory.fields.expand", input)).status).not.toBe(200);
    await a.post(0, "income", { amount: 300 });
    const built = await call("territory.fields.expand", input);
    expect(built.status, JSON.stringify(built.data)).toBe(200);
    expect((await a.read()).data.transactions[0].trace).toMatchObject({
      origin: "game",
      category: "development",
      action: "territory.fields.expand",
      recordId: "hex-0",
      initiator: "player",
    });
    await call("territory.fields.expand", input);
    expect((await a.read()).data.balance.gp).toBe(100);
  } finally {
    vi.useRealTimers();
  }
});

it("opens the latest saved wallet exactly once and keeps the older records separate", async () => {
  const sessionToken = await signin();
  const characterId = "player-character";
  const tx = {
    id: 8,
    transactionId: "opening-transaction",
    label: "Prior savings",
    kind: "income",
    timestamp: "2026-10-13T00:00:00Z",
    coins: { pp: 1, gp: 2, sp: 3, cp: 4 },
  };
  const saved = await call("wallet.backup.save", {
    sessionToken,
    characterId,
    expectedBackupId: "",
    clientMutationId: "backup-test",
    transactions: [tx],
    recurringExpenses: [],
  });
  expect(saved.status).toBe(200);
  sqlite.exec(
    "INSERT INTO records(kind,id,character_id,data,updated_at) VALUES('transaction','old','player-character',json_object('gp',99),'2026-10-01T00:00:00Z')",
  );
  const a = await walletSession();
  expect((await a.read()).data.balance).toEqual(tx.coins);
  await a.post(0, "income");
  const reloaded = (await a.read()).data;
  expect(reloaded.balance).toEqual({ ...tx.coins, gp: 12 });
  expect(reloaded.transactions.map((t: any) => t.label)).toEqual([
    "Test",
    "Prior savings",
  ]);
  expect(
    sqlite.prepare("SELECT COUNT(*) AS n FROM wallet_backups").get()!.n,
  ).toBe(1);
});
it("allows a one-time device import, never a second import over database entries", async () => {
  const a = await walletSession();
  const file = {
    transactions: [
      {
        id: 1,
        label: "Exported",
        kind: "income",
        timestamp: "Dec 12, 2026",
        coins: { pp: 0, gp: 12, sp: 0, cp: 0 },
      },
    ],
    recurringExpenses: [],
  };
  expect((await a.post(0, "import", file)).status).toBe(200);
  expect((await a.post(1, "import", file)).status).toBe(409);
  expect((await a.read()).data.balance.gp).toBe(12);
});

it("keeps a treasury and its ledger with the territory across a change of control", async () => {
  const { loadAccount } = await import("../financialAccounts");
  const a = await walletSession();
  const start = (await a.read()).data;
  const treasury = start.accounts.find((x: any) => x.kind === "territory");
  expect(treasury.id).not.toBe(start.accountId);
  expect(treasury.revision).toBe(0);
  await a.post(0, "income");
  const tx = {
    territoryId: "territory",
    amount: 6,
    accountId: start.accountId,
    counterpartyId: treasury.id,
  };
  expect(
    (await a.post(1, "deposit", { ...tx, counterpartyId: start.accountId }))
      .status,
  ).toBe(403);
  expect((await a.post(1, "deposit", tx)).status).toBe(200);
  const source = await loadAccount(env.DB, start.accountId);
  const dest = await loadAccount(env.DB, treasury.id);
  expect(source.balance.gp).toBe(4);
  expect(
    sqlite
      .prepare(
        "SELECT count(*) n FROM account_events x JOIN account_events y USING(operation_id) WHERE x.account_id=? AND y.account_id=? AND y.counterparty_id=x.account_id AND x.counterparty_id=y.account_id",
      )
      .get(source.id, dest.id)?.n,
  ).toBe(1);
  expect(dest.balance.gp).toBe(6);
  // Simulate a handover in a disposable DB, without unrelated hex ownership.
  sqlite.exec(
    "DELETE FROM records WHERE territory_id='territory'; UPDATE territories SET character_id='other-character' WHERE id='territory'",
  );
  expect((await a.read()).data.accounts).toHaveLength(1);
  expect((await a.post(2, "withdraw", tx)).status).not.toBe(200);
  const sessionToken = await signin("other");
  const next = await call("finance.read", {
    sessionToken,
    characterId: "other-character",
  });
  expect(next.data.treasuries.territory.gp).toBe(6);
  expect(next.data.accounts.find((x: any) => x.kind === "territory").id).toBe(
    treasury.id,
  );
  expect(next.data.balance.gp).toBe(0);
  const withdraw = await call("finance.post", {
    sessionToken,
    characterId: "other-character",
    version: 0,
    kind: "withdraw",
    territoryId: "territory",
    counterpartyId: treasury.id,
    amount: 2,
    coin: "gp",
    commandId: "new-owner",
    label: "Withdraw",
  });
  expect(withdraw.data.balance.gp).toBe(2);
  expect((await loadAccount(env.DB, treasury.id)).balance.gp).toBe(4);
  expect((await a.read()).data.balance.gp).toBe(4);
});
it("provisions independent funds without granting the browser access to them", async () => {
  const { ensureAccount, loadAccount, accountPosting } =
    await import("../financialAccounts");
  const one = await ensureAccount(env.DB, "faction", "order");
  expect((await ensureAccount(env.DB, "faction", "order")).id).toBe(one.id);
  const second = await ensureAccount(
    env.DB,
    "faction",
    "order",
    "reserve",
    "Reserve",
  );
  expect(second.id).not.toBe(one.id);
  const first = await loadAccount(env.DB, one.id);
  await accountPosting(env.DB, first, "dm", "seed", "hash", {
    transactions: [{ coins: { pp: 0, gp: 8, sp: 0, cp: 0 } }],
  }).run();
  expect((await loadAccount(env.DB, one.id)).balance.gp).toBe(8);
  expect((await loadAccount(env.DB, second.id)).balance.gp).toBe(0);
  const a = await walletSession();
  expect((await a.post(0, "income", { accountId: one.id })).status).toBe(403);
  expect(JSON.stringify((await a.read()).data)).not.toContain(one.id);
  expect(() =>
    sqlite
      .prepare("UPDATE finance_accounts SET entity_id='new' WHERE id=?")
      .run(one.id),
  ).toThrow(/permanent/);
});
it("rejects a stale treasury revision without committing either half", async () => {
  const { loadAccount, accountPosting, ensureAccount } =
    await import("../financialAccounts");
  const a = await walletSession();
  const initial = (await a.post(0, "income")).data;
  const wallet = await loadAccount(env.DB, initial.accountId);
  const t = await ensureAccount(env.DB, "territory", "territory");
  const stale = await loadAccount(env.DB, t.id);
  await accountPosting(env.DB, stale, "dm", "seed", "hash", {
    transactions: [{ coins: { pp: 0, gp: 1, sp: 0, cp: 0 } }],
  }).run();
  const failed = accountPosting(
    env.DB,
    wallet,
    "player",
    "hold",
    "hash",
    {
      transactions: [
        { kind: "expense", coins: { pp: 0, gp: -2, sp: 0, cp: 0 } },
      ],
    },
    stale,
  );
  await expect(failed.run()).rejects.toThrow(/unique/i);
  expect((await loadAccount(env.DB, wallet.id)).balance.gp).toBe(10);
  expect((await loadAccount(env.DB, t.id)).balance.gp).toBe(1);
});

it("migrates the 0015 purse and transfer history once without changing command or coin values", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    const files = readdirSync("worker/migrations")
      .filter((x) => x.endsWith(".sql"))
      .sort();
    const apply = (name: string) =>
      db.exec(readFileSync("worker/migrations/" + name, "utf8"));
    files.filter((f) => f < "0016").forEach(apply);
    db.exec(convertWorkbook(fixtureSheets()).sql);
    const add = db.prepare(
      "INSERT INTO finance_events VALUES('player-character',?,'player',?,'hash','2026-12-01',?)",
    );
    const tx = (gp: number, treasuryId?: string) => ({
      label: "Saved",
      kind: gp > 0 ? "income" : "expense",
      coins: { pp: 0, gp, sp: 0, cp: 0 },
      treasuryId,
    });
    add.run(
      0,
      "opening",
      JSON.stringify({ transactions: [tx(1000)], recurringExpenses: [] }),
    );
    add.run(
      1,
      "wallet:1",
      JSON.stringify({ transactions: [tx(-90, "territory")] }),
    );
    add.run(
      2,
      "wallet:2",
      JSON.stringify({ transactions: [tx(30, "territory")] }),
    );
    files.filter((f) => f >= "0016").forEach(apply);
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    const sums = db
      .prepare(
        "SELECT kind,SUM(json_extract(changes,'$.transactions[0].coins.gp')) gp FROM account_events JOIN finance_accounts ON account_id=id GROUP BY kind ORDER BY kind",
      )
      .all();
    expect(
      db
        .prepare(
          "SELECT kind,gp FROM account_totals JOIN finance_accounts ON account_id=id ORDER BY kind",
        )
        .all(),
    ).toEqual(sums);
    expect(
      db
        .prepare(
          "SELECT origin,initiator FROM traced_ledger WHERE seq=2 AND gp=910",
        )
        .get(),
    ).toEqual({ origin: "transfer", initiator: "unknown" });
    expect(sums).toEqual([
      { kind: "character", gp: 940 },
      { kind: "territory", gp: 60 },
    ]);
    expect(
      db
        .prepare(
          "SELECT changes FROM account_events WHERE command_id='wallet:1'",
        )
        .get(),
    ).toEqual(
      db.prepare("SELECT changes FROM finance_events WHERE version=1").get(),
    );
    expect(() => add.run(3, "later", "{}")).toThrow(/read-only/);
  } finally {
    db.close();
  }
});

it("pages 10,001 entries by posting order, then posts and reverses across pages", async () => {
  const a = await walletSession();
  const transactions = Array.from({ length: 10001 }, (_, i) => ({
    id: i + 1,
    label: i % 100 === 0 ? "Coastal job" : "Test",
    kind: "income",
    coins: { pp: 0, gp: 1, sp: 0, cp: 0 },
  }));
  const first = await a.post(0, "import", {
    transactions,
    recurringExpenses: [],
  });
  expect(first.status, JSON.stringify(first.data.error)).toBe(200);
  expect(first.data.transactions).toHaveLength(50);
  expect(first.data.total).toBe(10001);
  const filtered = await call("finance.history", {
    ...a.base,
    accountId: first.data.accountId,
    version: 1,
    page: 2,
    filter: { origin: "import", query: "COASTAL" },
  });
  expect(filtered.data.total).toBe(101);
  expect(filtered.data.transactions[0]).toMatchObject({
    id: 10001,
    runningBalance: { gp: 1 },
    trace: { origin: "import", sequence: 1 },
  });
  expect(filtered.data.balance.gp).toBe(10001);
  expect(first.data.balance.gp).toBe(10001);
  const accountId = first.data.accountId;
  const page = (page: number, version = 1) =>
    call("finance.history", { ...a.base, accountId, page, version });
  expect((await page(-1)).status).toBe(400);
  expect((await page(201)).status).toBe(400);
  for (let i = 0; i <= 200; i++) {
    const response = await page(i);
    expect(
      response.data.transactions.map((t: any) => [t.id, t.runningBalance.gp]),
    ).toEqual(
      transactions.slice(i * 50, i * 50 + 50).map((t) => [t.id, 10002 - t.id]),
    );
  }
  const next = await a.post(1, "expense", { amount: 2 });
  expect(next.data.transactions[0].id).toBe(10002);
  expect((await page(1)).status).toBe(409);
  const reversed = await a.post(2, "reverse", { id: 10001 });
  expect(reversed.data.balance.gp).toBe(9998);
  expect((await page(200, 3)).data.transactions.at(-1).reversed).toBe(true);
  expect((await a.post(3, "reverse", { id: 10001 })).status).toBe(409);
  expect((await a.read()).data.total).toBe(10003);
}, 30000);
it("rolls back interrupted transfers and guards funded characters", async () => {
  const a = await walletSession();
  await a.post(0, "income");
  const remove = () =>
    call("character.delete", { ...a.base, expectedVersion: 1 });
  expect((await remove()).status).toBe(409);
  sqlite.exec(
    "CREATE TRIGGER interrupt BEFORE INSERT ON account_events WHEN NEW.command_id LIKE 'mirror:%' BEGIN SELECT RAISE(ABORT,'constraint interruption'); END",
  );
  const transfer = { territoryId: "territory", commandId: "retry-transfer" };
  expect((await a.post(1, "deposit", transfer)).status).toBe(409);
  expect((await a.read()).data.balance.gp).toBe(10);
  sqlite.exec("DROP TRIGGER interrupt");
  const results = await Promise.all([
    a.post(1, "deposit", transfer),
    a.post(1, "deposit", { ...transfer, commandId: "racer" }),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  const saved = (await a.read()).data;
  expect(saved.balance.gp).toBe(0);
  expect(saved.treasuries.territory.gp).toBe(10);
  expect((await remove()).status).toBe(409);
  await a.post(2, "withdraw", { territoryId: "territory" });
  await a.post(3, "expense");
  expect((await remove()).status).toBe(200);
});
it("clamps short months without drifting the original recurring day", () => {
  expect(
    recurringOccurrenceDate("2024-01-31", "monthly", 1)
      ?.toISOString()
      .slice(0, 10),
  ).toBe("2024-02-29");
  expect(
    recurringOccurrenceDate("2024-01-31", "monthly", 2)
      ?.toISOString()
      .slice(0, 10),
  ).toBe("2024-03-31");
  expect(
    recurringOccurrenceDate("2024-02-29", "annually", 1)
      ?.toISOString()
      .slice(0, 10),
  ).toBe("2025-02-28");
});

it("continues past 5,000 individual events with bounded reads and a stable opening balance", async () => {
  const a = await walletSession();
  const { accountId } = (await a.read()).data;
  const insert = sqlite.prepare(
    "INSERT INTO account_events VALUES(?,?,?,NULL,'player',?,'hash','2026-01-01',?)",
  );
  sqlite.exec("BEGIN");
  for (let id = 1; id <= 5000; id++) {
    insert.run(
      accountId,
      id,
      "event-" + id,
      "wallet:" + id,
      JSON.stringify({
        transactions: [
          {
            id,
            label: "Reward",
            kind: "income",
            coins: { pp: 0, gp: 1, sp: 0, cp: 0 },
          },
        ],
      }),
    );
  }
  sqlite.exec("COMMIT");
  const next = await a.post(5000, "deposit", {
    territoryId: "territory",
    amount: 7,
  });
  expect(next.status).toBe(200);
  expect(next.data.total).toBe(5001);
  expect(next.data.balance.gp).toBe(4993);
  expect(next.data.treasuries.territory.gp).toBe(7);
  expect(next.data.transactions[0].runningBalance.gp).toBe(4993);
  expect(next.data.transactions[1].runningBalance.gp).toBe(5000);
  const oldest = await call("finance.history", {
    ...a.base,
    accountId,
    version: 5001,
    page: 100,
  });
  expect(oldest.data.transactions).toHaveLength(1);
  expect(oldest.data.transactions[0].runningBalance.gp).toBe(1);
  expect(oldest.data.balance.gp).toBe(4993);
});

async function sharedTreasury() {
  const owner = await walletSession();
  const dm = await walletSession("dm");
  const guest = {
    sessionToken: await signin("other"),
    characterId: "other-character",
  };
  const first = (await owner.read()).data;
  const treasury = (data: any) =>
    data.accounts.find((a: any) => a.kind === "territory");
  const id = treasury(first).id;
  const read = async () => (await call("finance.read", guest)).data;
  const post = (
    version: number,
    kind: string,
    fields: Record<string, unknown> = {},
  ) =>
    call("finance.post", {
      ...guest,
      version,
      kind,
      label: "Shared",
      amount: 3,
      coin: "gp",
      territoryId: "territory",
      counterpartyId: id,
      commandId: crypto.randomUUID(),
      ...fields,
    });
  const grant = async (
    permission: string,
    fields: Record<string, unknown> = {},
  ) => {
    const accessRevision = treasury((await dm.read()).data)?.access.revision;
    return call("finance.access", {
      ...dm.base,
      permission,
      accessRevision,
      treasuryAccountId: id,
      granteeId: guest.characterId,
      commandId: crypto.randomUUID(),
      ...fields,
    });
  };
  return { owner, dm, guest, id, first, treasury, read, post, grant };
}
it("10.2 keeps delegated treasury access separate from control of land", async () => {
  const { grant, guest, read, treasury, owner } = await sharedTreasury();
  sqlite.exec(`INSERT OR IGNORE INTO geo_local_maps(hex_id) VALUES('damocles/M4');
    INSERT INTO geo_territories VALUES('territory','damocles/M4');`);
  expect((await grant("both")).status).toBe(200);
  expect(treasury(await read()).access.permission).toBe("both");
  const address = { territoryId: "territory", hexId: "damocles/M4" };
  expect(
    (await call("world.holding", { ...owner.base, ...address })).status,
  ).toBe(200);
  const denied = await call("world.holding", { ...guest, ...address });
  expect(denied.status).toBe(404);
  expect(denied.data.parcels).toBeUndefined();
  expect(denied.data.treasury).toBeUndefined();
});
it("limits delegation to a DM, active recipients and the selected territory account", async () => {
  const { grant, owner, guest, first, treasury, read, id } =
    await sharedTreasury();
  expect(treasury(first).access).toEqual({
    name: "Test Territory",
    permission: "owner",
    revision: 0,
    grants: [],
  });
  expect(treasury(await read())).toBeUndefined();
  for (const sessionToken of [owner.base.sessionToken, guest.sessionToken]) {
    expect((await grant("both", { sessionToken })).status).toBe(403);
  }
  expect((await grant("owner")).status).toBe(400);
  expect(
    (await grant("view", { granteeId: owner.base.characterId })).status,
  ).toBe(400);
  expect((await grant("both", { granteeId: "missing" })).status).toBe(409);
  expect(
    (await grant("view", { treasuryAccountId: first.accountId })).status,
  ).toBe(409);
  expect(
    (
      await grant("withdraw", {
        characterId: guest.characterId,
        granteeId: owner.base.characterId,
      })
    ).status,
  ).toBe(409);
  const request = { commandId: "grant", accessRevision: 0 };
  const saved = await grant("view", request);
  expect(saved.status, JSON.stringify(saved.data)).toBe(200);
  expect(saved.data.version).toBe(first.version);
  expect(treasury(saved.data).access.grants[0].characterId).toBe(
    guest.characterId,
  );
  expect((await grant("view", request)).status).toBe(200);
  expect((await grant("withdraw", request)).status).toBe(409);
  expect((await grant("both", { accessRevision: 0 })).status).toBe(409);
  const visible = await read();
  expect(treasury(visible).id).toBe(id);
  expect(treasury(visible).access).toEqual({
    name: "Test Territory",
    permission: "view",
  });
  expect(JSON.stringify(visible)).not.toContain(first.accountId);
  expect(
    (
      await call("finance.read", {
        ...guest,
        characterId: owner.base.characterId,
      })
    ).status,
  ).toBe(403);
  expect((await grant("none")).status).toBe(200);
  expect((await grant("view", request)).status).toBe(200);
  expect(treasury(await read())).toBeUndefined();
  expect(
    sqlite
      .prepare(
        "SELECT actor_id,permission FROM account_access_events ORDER BY seq",
      )
      .all(),
  ).toEqual([
    { actor_id: "dm", permission: "view" },
    { actor_id: "dm", permission: "none" },
  ]);
  expect(() => sqlite.exec("DELETE FROM account_access_events")).toThrow(
    /permanent/,
  );
});
it("checks delegated deposits, withdrawals and reversals against the direction of money", async () => {
  const { owner, read, post, grant } = await sharedTreasury();
  await owner.post(0, "income");
  await owner.post(1, "deposit", { territoryId: "territory" });
  await post(0, "income", {
    counterpartyId: undefined,
    territoryId: undefined,
  });
  await grant("view");
  expect((await read()).treasuries.territory.gp).toBe(10);
  expect((await post(1, "withdraw", { permission: "owner" })).status).toBe(403);
  expect((await post(1, "deposit")).status).toBe(403);
  await grant("deposit");
  const saved = await post(1, "deposit");
  expect(saved.status, JSON.stringify(saved.data)).toBe(200);
  const id = saved.data.transactions[0].id;
  expect((await post(2, "reverse", { id })).status).toBe(403);
  expect((await post(2, "withdraw")).status).toBe(403);
  await grant("withdraw");
  expect((await post(2, "reverse", { id })).status).toBe(200);
  expect((await post(3, "deposit")).status).toBe(403);
  const taken = await post(3, "withdraw");
  expect(taken.data.balance.gp).toBe(6);
  expect(
    (await post(4, "reverse", { id: taken.data.transactions[0].id })).status,
  ).toBe(403);
  await grant("both");
  expect(
    (await post(4, "reverse", { id: taken.data.transactions[0].id })).status,
  ).toBe(200);
  expect((await owner.read()).data.treasuries.territory.gp).toBe(10);
  expect((await owner.read()).data.total).toBe(2);
  await grant("none");
  expect((await post(5, "withdraw")).status).not.toBe(200);
  expect((await read()).treasuries).toEqual({});
});
it("rechecks authority at commit when a DM revokes during a transfer", async () => {
  const { owner, post, grant, read } = await sharedTreasury();
  await owner.post(0, "income");
  await owner.post(1, "deposit", { territoryId: "territory" });
  await grant("both");
  await read();
  const batch = env.DB.batch;
  env.DB.batch = async (statements) => {
    env.DB.batch = batch;
    expect((await grant("none")).status).toBe(200);
    return batch(statements);
  };
  expect((await post(0, "withdraw")).status).toBe(409);
  expect((await read()).balance.gp).toBe(0);
  expect((await owner.read()).data.treasuries.territory.gp).toBe(10);
});
it("retires grants after reassignment or deactivation and enforces territory eligibility", async () => {
  const { grant, read, treasury } = await sharedTreasury();
  sqlite.exec(
    "UPDATE players SET data=json_set(data,'$.territoriesEnabled',0) WHERE id='other'",
  );
  expect((await grant("view")).status).toBe(409);
  sqlite.exec(
    "UPDATE players SET data=json_set(data,'$.territoriesEnabled',1) WHERE id='other'",
  );
  await grant("both");
  sqlite.exec(
    "UPDATE players SET data=json_set(data,'$.territoriesEnabled',0) WHERE id='other'",
  );
  expect(treasury(await read())).toBeUndefined();
  sqlite.exec(
    "UPDATE players SET data=json_set(data,'$.territoriesEnabled',1) WHERE id='other'",
  );
  sqlite.exec(
    "UPDATE characters SET active=0 WHERE id='other-character';UPDATE characters SET active=1 WHERE id='other-character'",
  );
  expect(treasury(await read())).toBeUndefined();
  expect((await grant("both")).status).toBe(200);
  sqlite.exec(
    "DELETE FROM records WHERE territory_id='territory'; UPDATE territories SET character_id='other-character' WHERE id='territory'; UPDATE territories SET character_id='player-character' WHERE id='territory'",
  );
  expect(treasury(await read())).toBeUndefined();
  expect(
    sqlite
      .prepare(
        "SELECT count(*) n FROM account_access_events WHERE permission='none' AND actor_id IS NULL",
      )
      .get()?.n,
  ).toBe(2);
});

it("cannot delete a treasury funded by a delegate during the deletion request", async () => {
  const { dm, grant, post, owner } = await sharedTreasury();
  expect((await grant("deposit")).status).toBe(200);
  expect(
    (
      await post(0, "income", {
        counterpartyId: undefined,
        territoryId: undefined,
      })
    ).status,
  ).toBe(200);
  const batch = env.DB.batch;
  env.DB.batch = async (statements) => {
    env.DB.batch = batch;
    expect((await post(1, "deposit")).status).toBe(200);
    return batch(statements);
  };
  const deleted = await call("territory.delete", {
    ...dm.base,
    territoryId: "territory",
  });
  expect(deleted.status, JSON.stringify(deleted.data)).toBe(409);
  expect((await owner.read()).data.treasuries.territory.gp).toBe(3);
  expect(
    sqlite.prepare("SELECT count(*) n FROM current_account_grants").get()?.n,
  ).toBe(1);
});

async function paymentSetup() {
  const a = await walletSession();
  const b = {
    sessionToken: await signin("other"),
    characterId: "other-character",
  };
  const read = async () => (await call("finance.read", b)).data;
  const initial = (await a.post(0, "income", { amount: 12 })).data;
  const receiver = await read();
  const treasury = initial.accounts.find((x: any) => x.kind === "territory");
  const body = {
    ...a.base,
    accountId: initial.accountId,
    sourceId: initial.accountId,
    sourceRevision: 2,
    destinationId: receiver.accountId,
    destinationName: "Test other",
    coins: { pp: 0, gp: 4, sp: 0, cp: 0 },
    note: "Provisions",
    commandId: "payment",
  };
  const pay = (fields: Record<string, unknown> = {}) =>
    call("finance.transfer", { ...body, ...fields });
  return { a, b, read, initial, receiver, treasury, body, pay };
}
it("searches active PC names without opening wallets and posts the first receipt once", async () => {
  const a = await walletSession();
  const initial = (await a.post(0, "income", { amount: 12 })).data;
  const search = (query: string) =>
    call("finance.recipients", { ...a.base, query, offset: 0 });
  expect((await search(" ")).status).toBe(400);
  expect((await search("Test player")).data.matches).toEqual([]);
  const result = await search("OTH");
  expect(result.status, JSON.stringify(result.data)).toBe(200);
  const [other] = result.data.matches;
  expect(result.data.matches).toEqual([
    { id: expect.any(String), name: "Test other" },
  ]);
  const revision = () =>
    sqlite
      .prepare("SELECT count(*) n FROM account_events WHERE account_id=?")
      .get(other.id)!.n;
  expect(revision()).toBe(0);
  const send = (name: string) =>
    call("finance.transfer", {
      ...a.base,
      accountId: initial.accountId,
      sourceId: initial.accountId,
      sourceRevision: 2,
      destinationId: other.id,
      destinationName: name,
      coins: { pp: 0, gp: 4, sp: 0, cp: 0 },
      commandId: "first-receipt",
    });
  expect((await send("Old name")).status).toBe(409);
  expect(revision()).toBe(0);
  const posted = await send(other.name);
  expect(posted.status, JSON.stringify(posted.data)).toBe(200);
  expect((await send(other.name)).status).toBe(200);
  expect(revision()).toBe(2);
  const read = await call("finance.read", {
    sessionToken: await signin("other"),
    characterId: "other-character",
  });
  expect(read.data.balance.gp).toBe(4);
  sqlite.exec("UPDATE players SET active=0 WHERE id=\x27other\x27");
  expect((await search("oth")).data.matches).toEqual([]);
});
it("uses a private code or authorized roster to resolve only active initialized purses", async () => {
  const a = await walletSession();
  const id = sqlite
    .prepare(
      "SELECT id FROM finance_accounts WHERE entity_id='other-character'",
    )
    .get()!.id;
  const lookup = (values: Record<string, unknown>) =>
    call("finance.recipient", { ...a.base, ...values });
  expect((await lookup({ code: id })).status).toBe(403);
  const b = {
    sessionToken: await signin("other"),
    characterId: "other-character",
  };
  await call("finance.read", b);
  expect((await lookup({ recipientCharacterId: b.characterId })).status).toBe(
    403,
  );
  expect((await lookup({ code: id })).data).toEqual({
    ok: true,
    characterId: a.base.characterId,
    recipient: { id, name: "Test other" },
  });
  expect(
    (
      await lookup({
        sessionToken: await signin("dm"),
        recipientCharacterId: b.characterId,
      })
    ).data.recipient.id,
  ).toBe(id);
  sqlite.exec("UPDATE players SET active=0 WHERE id='other'");
  expect((await lookup({ code: id })).status).toBe(403);
});
it("moves exact mixed coins once with independent IDs, paired receipts and no unilateral reversal", async () => {
  const { a, b, read, initial, pay } = await paymentSetup();
  await a.post(1, "income", { coin: "sp", amount: 6 });
  const mixed = { sourceRevision: 3, coins: { pp: 0, gp: 3, sp: 2, cp: 0 } };
  const sent = await pay(mixed);
  expect(sent.status, JSON.stringify(sent.data)).toBe(200);
  expect(sent.data.balance).toEqual({ pp: 0, gp: 9, sp: 4, cp: 0 });
  const received = await read();
  expect(received.balance).toEqual(mixed.coins);
  expect(received.transactions[0]).toMatchObject({
    id: 1,
    kind: "income",
    label: "From Test player",
    note: "Provisions",
    transferId: sent.data.transferId,
  });
  expect(sent.data.transactions[0]).toMatchObject({
    id: 3,
    kind: "expense",
    label: "To Test other",
    transferId: sent.data.transferId,
  });
  expect(JSON.stringify(received)).not.toContain(initial.accountId);
  expect((await pay(mixed)).data.transferId).toBe(sent.data.transferId);
  expect((await pay({ ...mixed, note: "Changed" })).status).toBe(409);
  expect(
    sqlite
      .prepare("SELECT count(*) n FROM account_events WHERE operation_id=?")
      .get(sent.data.transferId)?.n,
  ).toBe(2);
  expect((await a.post(3, "reverse", { id: 3 })).status).toBe(409);
  expect(
    (
      await call("finance.post", {
        ...b,
        kind: "reverse",
        version: 1,
        id: 1,
        commandId: "reverse",
      })
    ).status,
  ).toBe(409);
  expect((await read()).total).toBe(1);
});
it("rejects invalid destinations, unauthorized sources, counterfeit denominations and overspending", async () => {
  const { initial, receiver, body, pay, read } = await paymentSetup();
  for (const invalid of [
    {
      sourceId: receiver.accountId,
      destinationId: initial.accountId,
      destinationName: "Test player",
    },
    { destinationId: initial.accountId },
    { destinationId: "missing" },
    { destinationName: "Another" },
    { sourceRevision: 0 },
    ...[-1, 0, 1.2, 13, Number.MAX_SAFE_INTEGER].map((gp) => ({
      coins: { ...body.coins, gp },
    })),
    { coins: { ...body.coins, ep: 1 } },
    { coins: { ...body.coins, cp: 1 } },
    { coins: { gp: 1 } },
  ]) {
    expect([403, 400, 409]).toContain((await pay(invalid)).status);
  }
  expect((await read()).total).toBe(0);
});
it("rolls back a failed credit, then accepts only one competing spend", async () => {
  const { read, pay, a } = await paymentSetup();
  sqlite.exec(
    "CREATE TRIGGER interrupt BEFORE INSERT ON account_events WHEN NEW.command_id LIKE 'mirror:%' BEGIN SELECT RAISE(ABORT,'constraint interruption'); END",
  );
  expect((await pay()).status).toBe(409);
  expect((await a.read()).data.balance.gp).toBe(12);
  sqlite.exec("DROP TRIGGER interrupt");
  const results = await Promise.all([pay(), pay({ commandId: "racer" })]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  expect((await read()).balance.gp).toBe(4);
  expect((await a.read()).data.balance.gp).toBe(8);
});
it("delivers to a treasury once, charging the rounded fee only on the coins sent", async () => {
  const { a, treasury, pay } = await paymentSetup();
  await a.post(1, "income", { coin: "cp", amount: 1 });
  const order = {
    sourceRevision: 3,
    destinationId: treasury.id,
    destinationName: treasury.access.name + " treasury",
    coins: { pp: 0, gp: 4, sp: 0, cp: 1 },
    delivery: { feeCp: 81, destinationRevision: treasury.revision },
  };
  expect((await pay({ ...order, delivery: undefined })).status).toBe(409);
  expect(
    (await pay({ ...order, delivery: { ...order.delivery, feeCp: 80 } }))
      .status,
  ).toBe(409);
  expect(
    (
      await pay({
        ...order,
        delivery: { ...order.delivery, destinationRevision: 99 },
      })
    ).status,
  ).toBe(409);
  expect(
    (await pay({ ...order, coins: { pp: 0, gp: 0, sp: 0, cp: 1 } })).status,
  ).toBe(400);
  sqlite.exec(
    "CREATE TRIGGER interrupt BEFORE INSERT ON account_events WHEN NEW.command_id LIKE 'delivery-fee:%' BEGIN SELECT RAISE(ABORT,'constraint interruption'); END",
  );
  expect((await pay(order)).status).toBe(409);
  const unchanged = (await a.read()).data;
  expect(unchanged.balance).toMatchObject({ gp: 12, cp: 1 });
  expect(unchanged.treasuries.territory).toEqual(treasury.balance);
  sqlite.exec("DROP TRIGGER interrupt");
  const paid = await pay(order);
  expect(paid.status, JSON.stringify(paid.data)).toBe(200);
  expect(paid.data.balance).toEqual({ pp: 0, gp: 8, sp: 0, cp: 0 });
  expect(paid.data.transactions[0].note).toContain(
    "Delivery fee (10%) 8 sp 1 cp",
  );
  expect((await pay(order)).data.transferId).toBe(paid.data.transferId);
  expect((await a.read()).data.treasuries.territory).toEqual({
    pp: 0,
    gp: 3,
    sp: 12,
    cp: 0,
  });
});
it("checks deposit rights before treasury delivery and rejects a fee on a PC transfer", async () => {
  const { a, b, treasury, pay, receiver } = await paymentSetup();
  const { grant } = await sharedTreasury();
  const delivery = { feeCp: 80, destinationRevision: treasury.revision };
  expect((await pay({ delivery })).status).toBe(400);
  await grant("withdraw");
  const deposit = {
    ...b,
    accountId: receiver.accountId,
    sourceId: receiver.accountId,
    destinationId: treasury.id,
    destinationName: treasury.access.name + " treasury",
    delivery,
  };
  expect((await pay(deposit)).status).toBe(403);
  expect((await a.read()).data.treasuries.territory).toEqual(treasury.balance);
});
it("excludes a paused holding even when the owner has reviewed the delivery", async () => {
  const { a, treasury, pay } = await paymentSetup();
  sqlite.exec(
    "INSERT OR IGNORE INTO geo_local_maps(hex_id) VALUES('damocles/M4'); INSERT INTO geo_territories VALUES('territory','damocles/M4');",
  );
  const record = (await a.read()).data.accounts.find(
    (x: any) => x.id === treasury.id,
  );
  expect(record.access.onHold).toBe(true);
  expect(
    (
      await pay({
        destinationId: treasury.id,
        destinationName: treasury.access.name + " treasury",
        delivery: { feeCp: 80, destinationRevision: treasury.revision },
      })
    ).status,
  ).toBe(403);
  expect((await a.read()).data.balance.gp).toBe(12);
});
it("blocks direct withdrawals even with grants and keeps the treasury ledger private", async () => {
  const { a, b, initial, receiver, treasury, pay, read } = await paymentSetup();
  await a.post(1, "deposit", { amount: 8, territoryId: "territory" });
  const { grant } = await sharedTreasury();
  await grant("deposit");
  const withdraw = {
    ...b,
    accountId: receiver.accountId,
    sourceId: treasury.id,
    sourceRevision: 1,
    destinationId: initial.accountId,
    destinationName: "Test player",
  };
  expect((await pay(withdraw)).status).toBe(403);
  await grant("withdraw");
  const sent = await pay(withdraw);
  expect(sent.status).toBe(403);
  expect(
    (await a.post(2, "withdraw", { territoryId: "territory", amount: 4 }))
      .status,
  ).toBe(200);
  expect((await read()).balance.gp).toBe(0);
  const history = { treasuryAccountId: treasury.id, revision: 2, page: 0 };
  expect(
    (await call("finance.treasuryHistory", { ...b, ...history })).status,
  ).toBe(403);
  const ledger = await call("finance.treasuryHistory", {
    ...a.base,
    ...history,
  });
  expect(ledger.data.transactions[0]).toMatchObject({
    label: "Test",
    coins: { gp: -4 },
    runningBalance: { gp: 4 },
  });
  expect((await a.read()).data.balance.gp).toBe(8);
  sqlite.exec(
    "INSERT INTO territories(id,character_id,active,data) VALUES('keep','player-character',1,'{\"name\":\"Keep\"}')",
  );
  const next = (await a.read()).data.accounts.find(
    (x: any) => x.entityId === "keep",
  );
  const between = {
    ...withdraw,
    destinationId: next.id,
    destinationName: "Keep treasury",
    commandId: "between",
    sourceRevision: 2,
  };
  expect((await pay(between)).status).toBe(403);
  expect(
    (await pay({ ...between, ...a.base, accountId: initial.accountId })).status,
  ).toBe(403);
  expect((await a.read()).data.treasuries.keep.gp).toBe(0);
  expect((await a.read()).data.balance.gp).toBe(8);
});
it("rechecks recipient eligibility before committing a payment", async () => {
  const { pay, a } = await paymentSetup();
  const batch = env.DB.batch;
  env.DB.batch = async (statements) => {
    env.DB.batch = batch;
    sqlite.exec("UPDATE characters SET active=0 WHERE id='other-character'");
    return batch(statements);
  };
  expect((await pay()).status).toBe(409);
  expect((await a.read()).data.balance.gp).toBe(12);
});

it("credits the recipient without running their scheduled expenses on another player's request", async () => {
  const { pay, b, read, receiver } = await paymentSetup();
  const scheduled = await call("finance.post", {
    ...b,
    version: 0,
    commandId: "schedule",
    kind: "schedule",
    coin: "gp",
    amount: 2,
    frequency: "monthly",
    startDate: campaignDay(),
    label: "Fee",
  });
  expect(scheduled.data.unpaid).toBe(true);
  expect((await pay()).status).toBe(200);
  expect(
    sqlite
      .prepare("SELECT gp,entries FROM account_totals WHERE account_id=?")
      .get(receiver.accountId),
  ).toEqual({ gp: 4, entries: 1 });
  expect((await read()).balance.gp).toBe(2);
  expect((await read()).total).toBe(2);
});

function queuedEvent(sessionToken: string, id: string, extra: object = {}) {
  return {
    sessionToken,
    commandId: id,
    record: {
      id,
      revision: 0,
      characterId: "player-character",
      playerId: "player",
      answerId: null,
      title: "Toll",
      situation: "Secret encounter",
      notes: "DM only",
      location: "Secret hex",
      outcome: "Pay the toll",
      fee: null,
    },
    publish: true,
    schedule: {
      timing: { firstMs: Date.now() + 3600000, zone: "UTC" },
      ...extra,
    },
  };
}
it("06.8 commits individual outcomes, HP and capped XP once and rolls back every participant on a stale preview", async () => {
  const { dm, base, b, ok, sheet } = await trainingFixture();
  const first = await sheet();
  const hp = async (expectedRevision: number, currentHp: number) =>
    call("sheet.update", {
      ...base,
      expectedRevision,
      commandId: crypto.randomUUID(),
      section: "basics",
      changes: { currentHp, maximumHp: 12 },
    });
  expect((await hp(first.revision, 9)).status).toBe(200);
  await ok({ kind: "start", slot: 1, amount: 1999 });
  const { record } = queuedEvent(dm, "event-party");
  const effect = { hp: -3, xp: 30, slot: 1 };
  const secondary = {
    playerId: "other",
    characterId: b.characterId,
    outcome: "Private second result",
    fee: {
      payee: "Remove from play",
      destination: null,
      coins: { gp: 0, sp: 1, cp: 0, pp: 0 },
    },
  };
  const request = {
    sessionToken: dm,
    commandId: "party",
    record: { ...record, effect, others: [secondary] },
    publish: true,
  };
  const preview = (sessionToken = dm) =>
    versioned("rulings.preview", {
      sessionToken,
      playerId: "player",
      characterId: base.characterId,
      effect,
    });
  const prepare = async () => {
    const r = await preview();
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    const { sheetRevision, progressRevision, summary } = r.data;
    return {
      ...request,
      record: {
        ...request.record,
        preview: { sheetRevision, progressRevision, summary },
      },
    };
  };
  expect((await preview(base.sessionToken)).status).toBe(403);
  expect((await versioned("rulings.save", request)).status).toBe(409);
  const stale = await prepare();
  expect(stale.record.preview.summary).toContain("28 XP lost");
  expect((await hp((await sheet()).revision, 8)).status).toBe(200);
  expect((await versioned("rulings.save", stale)).status).toBe(409);
  const ready = await prepare();
  const send = () => versioned("rulings.save", ready);
  const effectCount = () =>
    sqlite.prepare("SELECT count(*) n FROM ruling_effects").get()?.n;
  sqlite.exec(
    "CREATE TRIGGER stop_last BEFORE INSERT ON ruling_participants BEGIN SELECT raise(ABORT,'constraint interruption'); END",
  );
  expect((await send()).status).toBe(409);
  expect((await sheet()).fields.currentHp).toBe(8);
  expect((await sheet()).classes[0].xp).toBe(1999);
  expect(effectCount()).toBe(0);
  expect(sqlite.prepare("SELECT * FROM ruling_events").all()).toHaveLength(0);
  sqlite.exec("DROP TRIGGER stop_last");
  const sent = await send();
  expect(sent.status, JSON.stringify(sent.data)).toBe(200);
  expect((await send()).data).toEqual(sent.data);
  expect((await sheet()).fields.currentHp).toBe(5);
  expect((await sheet()).classes[0].xp).toBe(2001);
  expect(effectCount()).toBe(1);
  const drafts = await chroniclePage(dm, "drafts");
  expect(drafts.items).toMatchObject([
    {
      sourceId: record.id,
      people: [{ outcome: record.outcome }, { outcome: secondary.outcome }],
    },
  ]);
  expect(JSON.stringify(drafts)).not.toMatch(
    /Secret encounter|DM only|Secret hex/,
  );
  const source = drafts.items[0];
  const editEvent = (people: object[]) =>
    versioned("chronicle.save", {
      sessionToken: dm,
      kind: "entry",
      id: source.id,
      commandId: "rescue-edits",
      expectedRevision: 1,
      day: source.day,
      worldDay: "",
      title: source.title,
      body: "",
      state: "approved",
      people,
    });
  expect((await editEvent(source.people.slice(0, 1))).status).toBe(400);
  expect((await editEvent([...source.people].reverse())).status).toBe(400);
  const amended = [
    source.people[0],
    { ...source.people[1], outcome: "Recap for the DM" },
  ];
  expect((await editEvent(amended)).status).toBe(200);
  expect((await editEvent(amended)).status).toBe(200);
  expect((await chroniclePage(dm, "log")).items).toMatchObject([
    { revision: 2, people: amended },
  ]);
  expect((await chroniclePage(dm, "drafts")).items).toHaveLength(0);
  const feedPreview = (
    await versioned("chronicle.bot", { sessionToken: dm, after: 0 })
  ).data.preview;
  expect(feedPreview.events).toEqual([
    {
      id: expect.stringMatching(/^log-\d+$/),
      revision: 2,
      title: source.title,
      day: source.day,
      worldDay: "",
      summary: "",
      outcomes: amended.map(({ name, outcome }: any) => ({ name, outcome })),
    },
  ]);
  expect(JSON.stringify(feedPreview)).not.toMatch(
    /Secret encounter|DM only|Secret hex|private second result|player-character|bill|remove from play/i,
  );
  const audit = await chroniclePage(dm, "history");
  expect(JSON.stringify(audit)).toContain("Current HP · 8 → 5");
  expect(JSON.stringify(audit)).toContain("Ruling bill issued");
  expect(
    sqlite
      .prepare("SELECT * FROM ruling_events WHERE bill_id IS NOT NULL")
      .all(),
  ).toHaveLength(1);
  for (const [actor, own, hidden] of [
    [base.sessionToken, record.outcome, secondary.outcome],
    [b.sessionToken, secondary.outcome, record.outcome],
  ]) {
    const results = (await notices(actor)).filter(
      (x: any) => x.subject === record.title,
    );
    expect(results).toHaveLength(1);
    const body = await noticeText(actor, results[0]);
    expect(body).toContain(own);
    expect(body).not.toContain(hidden);
    expect(body).not.toContain(record.notes);
  }
  const history = await versioned("rulings.list", {
    sessionToken: dm,
    state: "resolved",
    offset: 0,
  });
  expect(history.data.items).toMatchObject([
    {
      preview: ready.record.preview,
      others: [{ ...secondary, billStatus: "open" }],
    },
  ]);
});
it("06.8 previews healing and level loss, validates the HP limit and preserves linked commands on restore", async () => {
  const { dm, base, ok, sheet } = await trainingFixture();
  const first = await sheet();
  const initial = await call("sheet.update", {
    ...base,
    expectedRevision: first.revision,
    commandId: crypto.randomUUID(),
    section: "basics",
    changes: { currentHp: 5, maximumHp: 10 },
  });
  expect(initial.status).toBe(200);
  await ok({ kind: "start", slot: 1, amount: 2001 });
  await ok({ kind: "adjust", slot: 1, amount: 2, dmReason: "From paper" }, dm);
  const { record } = queuedEvent(dm, "event-removal");
  const effect = { xp: -1, hp: 5, slot: 1 };
  const preview = (hp: number) =>
    versioned("rulings.preview", {
      sessionToken: dm,
      playerId: "player",
      characterId: base.characterId,
      effect: { ...effect, hp },
    });
  expect((await preview(6)).status).toBe(400);
  const checked = await preview(5);
  expect(checked.status, JSON.stringify(checked.data)).toBe(200);
  const { sheetRevision, progressRevision, summary } = checked.data;
  expect((await sheet()).classes[0]).toMatchObject({ level: 2, xp: 2001 });
  expect((await sheet()).fields.currentHp).toBe(5);
  const response = await versioned("rulings.save", {
    sessionToken: dm,
    commandId: "remove",
    record: {
      ...record,
      effect,
      preview: { sheetRevision, progressRevision, summary },
    },
    publish: true,
  });
  expect(response.status, JSON.stringify(response.data)).toBe(200);
  expect((await sheet()).classes[0]).toMatchObject({ level: 1, xp: 2000 });
  expect((await sheet()).fields.currentHp).toBe(10);
  const dir = mkdtempSync(join(tmpdir(), "ruling-"));
  try {
    const file = join(dir, "ruling.sql");
    writeFileSync(file, dump(sqlite));
    expect(verifyBackup(file, join(dir, "ok")).tables.ruling_effects.rows).toBe(
      1,
    );
    const keep = sqlite
      .prepare("SELECT sql FROM sqlite_master WHERE name='campaign_entry_keep'")
      .get();
    sqlite.exec(
      "SAVEPOINT missing_draft; DROP TRIGGER campaign_entry_keep; DELETE FROM campaign_entries; " +
        keep?.sql,
    );
    writeFileSync(file, dump(sqlite));
    expect(() => verifyBackup(file, join(dir, "nodraft"))).toThrow(
      /campaign log history/i,
    );
    sqlite.exec("ROLLBACK TO missing_draft; RELEASE missing_draft");
    const trigger = sqlite
      .prepare("SELECT sql FROM sqlite_master WHERE name='ruling_effect_fixed'")
      .get();
    sqlite.exec(
      "DROP TRIGGER ruling_effect_fixed; UPDATE ruling_effects SET hp_command='missing'; " +
        trigger?.sql,
    );
    writeFileSync(file, dump(sqlite));
    expect(() => verifyBackup(file, join(dir, "bad"))).toThrow(
      /event resolution history/i,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
it("06.8 blocks duplicate participants and automatic stat changes, releases a group once and rechecks each owner", async () => {
  const { b } = await paymentSetup(),
    dm = await signin("dm");
  const q = queuedEvent(dm, "event-group-schedule", {
    timing: {
      firstMs: Date.now() + 3600000,
      zone: "UTC",
      repeat: { every: 1, unit: "week" },
    },
  });
  const extra = {
    characterId: b.characterId,
    playerId: "other",
    outcome: "Other news",
    fee: {
      coins: { pp: 0, gp: 1, sp: 0, cp: 0 },
      payee: "Remove from play",
      destination: null,
    },
  };
  const save = (others: object[]) =>
    versioned("rulings.save", { ...q, record: { ...q.record, others } });
  expect((await save([extra, extra])).status).toBe(400);
  expect(
    (await save([{ ...extra, effect: { xp: 10, hp: 0, slot: 1 } }])).status,
  ).toBe(400);
  expect((await save([extra])).status).toBe(200);
  const list = async () =>
    (await versioned("events.list", { sessionToken: dm, id: q.record.id })).data
      .events[0];
  expect((await list()).preview.others[0].body).toContain(extra.outcome);
  const release = (expectedVersion: number) =>
    versioned("events.change", {
      sessionToken: dm,
      id: q.record.id,
      expectedVersion,
      operation: "now",
    });
  expect((await release(1)).status).toBe(200);
  expect((await release(1)).status).toBe(409);
  expect((await release(2)).status).toBe(200);
  sqlite.exec(
    "UPDATE characters SET player_id='player' WHERE id='other-character'",
  );
  expect((await list()).blocked).toBe(true);
  expect((await release(3)).status).toBe(409);
  expect(
    (await chroniclePage(dm, "drafts")).items.map((e: any) => e.people.length),
  ).toEqual([2, 2]);
  expect(
    sqlite.prepare("SELECT * FROM ruling_events WHERE published=1").all(),
  ).toHaveLength(4);
  expect(
    sqlite
      .prepare("SELECT * FROM ruling_events WHERE bill_id IS NOT NULL")
      .all(),
  ).toHaveLength(2);
});
it("06.8 gives completed and failed scouting reports one private follow-up each", async () => {
  const dm = await signin("dm");
  for (const status of ["completed", "failed"]) {
    sqlite
      .prepare(
        "INSERT INTO records(kind,id,character_id,territory_id,updated_at,data) VALUES('scouting',?,'player-character','territory','now',?)",
      )
      .run(
        status,
        JSON.stringify({
          status,
          hexNumber: 2,
          missionOutcome: "Hidden clue",
          resultsViewedAt: "earlier",
        }),
      );
    sqlite
      .prepare(
        "INSERT INTO notice_events(player_id,character_id,territory_id,topic,source_id,revision,payload) VALUES('player','player-character','territory','scouting.ready',?,1,'{}')",
      )
      .run(status);
  }
  expect((await dmPage(dm)).counts.ruling).toBe(2);
  const list = (state: string) =>
    versioned("rulings.list", { sessionToken: dm, state, offset: 0 });
  const record = (await list("needs")).data.items[0];
  expect(record.situation).toContain("Hidden clue");
  const close = {
    sessionToken: dm,
    record: { ...record, notes: "Secret" },
    closeOnly: true,
    publish: true,
    commandId: "private",
  };
  expect((await versioned("rulings.save", close)).status).toBe(200);
  expect((await versioned("rulings.save", close)).status).toBe(200);
  expect((await dmPage(dm)).counts.ruling).toBe(1);
  expect((await list("resolved")).data.items[0].notes).toBe("Secret");
  expect((await chroniclePage(dm, "drafts")).items).toEqual([]);
  const closed = await chroniclePage(dm, "history", { area: "events" });
  expect(closed.items[0].title).toContain("closed privately");
  expect(JSON.stringify(closed)).not.toMatch(/Hidden clue|Secret/);
  expect(
    sqlite.prepare("SELECT * FROM notice_events WHERE topic='ruling'").all(),
  ).toHaveLength(0);
});
it("06.5 protects scheduled PCs on both deletion paths without disclosing the event to a player", async () => {
  const dm = await signin("dm"),
    player = await signin();
  const event = queuedEvent(dm, "event-preserve");
  expect((await versioned("rulings.save", event)).status).toBe(200);
  const read = async () =>
    (await call("roster.list", { sessionToken: dm, playerId: "player" })).data;
  const initial = await read();
  const pc = initial.owners[0].characters[0];
  expect(pc.deleteBlock).toMatch(/scheduled events/);
  const remove = () =>
    call("character.delete", {
      sessionToken: player,
      characterId: pc.id,
      expectedVersion: pc.version,
    });
  const denied = await remove();
  expect(denied.status).toBe(409);
  expect(JSON.stringify(denied.data)).not.toMatch(
    /schedule|event-preserve|secret|toll/i,
  );
  expect(
    (
      await call("roster.change", {
        sessionToken: dm,
        playerId: "player",
        reason: "Close PC",
        confirmation: pc.name,
        generation: initial.generation,
        operation: "characters",
        commandId: "remove-scheduled",
        changes: [{ id: pc.id, version: pc.version, action: "delete" }],
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await versioned("events.change", {
        sessionToken: dm,
        id: event.record.id,
        expectedVersion: 1,
        operation: "cancel",
      })
    ).status,
  ).toBe(200);
  expect((await read()).owners[0].characters[0].deleteBlock).toBe("");
  expect((await remove()).status).toBe(200);
});
async function chroniclePage(
  sessionToken: string,
  section: string,
  extra: object = {},
) {
  const result = await versioned("chronicle.list", {
    sessionToken,
    section,
    ...extra,
  });
  expect(result.status, JSON.stringify(result.data)).toBe(200);
  return result.data;
}
function botDecision(
  { grantRevision, id, through, sheetRevision }: any,
  result = "clear",
) {
  return { grantRevision, id, through, sheetRevision, result };
}
it("07.7 keeps the private proposal contract aligned with MCP and exposes no bot approval tool", async () => {
  const { draftTool } = await import("../botDraftSchema");
  const api = JSON.parse(
    readFileSync("docs/architecture/campaign-bot.openapi.json", "utf8"),
  );
  const operation = api.paths["/campaign-bot/drafts"].post;
  expect(operation.requestBody.content["application/json"].schema).toEqual(
    draftTool.inputSchema,
  );
  expect(operation.parameters).toContainEqual(
    expect.objectContaining({
      in: "header",
      name: "X-Campaign-Proof",
      required: true,
    }),
  );
  await draftFixture(await signin("dm"));
  const rpc = (name: string) =>
    bot412("mcp", {
      id: 1,
      jsonrpc: "2.0",
      method: "tools/call",
      params: { name, arguments: {} },
    });
  expect((await rpc("drafts.change")).data.error.code).toBe(-32602);
  expect((await rpc("approveDraft")).data.error.code).toBe(-32602);
  expect((await rpc("prepareDraft")).data.result.isError).toBe(true);
  expect(sqlite.prepare("SELECT count(*) n FROM bot_drafts").get()?.n).toBe(0);
});
async function personal18(path: string, input: object, proof = true) {
  const response = await worker.fetch(
    new Request("http://localhost:8788/campaign-bot/" + path, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + key412,
        "Content-Type": "application/json",
        ...(proof ? { "X-Campaign-Proof": crypto.randomUUID() } : {}),
      },
      body: JSON.stringify({ grantRevision: 1, ...input }),
    }) as any,
    env,
  );
  return { status: response.status, data: (await response.json()) as any };
}
it("08.18 verifies chat access and answers once, without approval, mail, notes or private identity leakage", async () => {
  const { start, pc, referee, reply } = await chatVisit();
  await draftFixture(referee.sessionToken);
  expect((await versioned("chat.send", start)).status).toBe(200);
  expect((await bot412("work")).data.repliesPending).toBe(true);
  const query = { topic: "chat", recordId: pc.thread };
  const read = await personal18("lookup", query);
  expect(read.data.data).toMatchObject({
    npc: "Bram Reed",
    revision: 1,
    awaitingReply: true,
    lines: [{ body: start.body, sender: "player" }],
  });
  const input = {
    commandId: "direct",
    thread: pc.thread,
    turn: 1,
    channel: "chat",
    body: "Follow the river.",
  };
  const respond = (extra = {}) => personal18("reply", { ...input, ...extra });
  expect((await personal18("reply", input, false)).status).toBe(403);
  expect((await respond({ npc: "forged" })).status).toBe(400);
  expect((await respond({ grantRevision: 9 })).status).toBe(403);
  expect((await respond({ turn: 5 })).status).toBe(409);
  const sent = await respond();
  expect(sent.status, JSON.stringify(sent.data)).toBe(200);
  expect(sent.data.revision).toBe(2);
  expect((await respond()).data).toEqual(sent.data);
  expect((await respond({ body: "changed" })).status).toBe(409);
  expect((await respond({ commandId: "second" })).status).toBe(409);
  expect((await versioned("chat.send", reply)).status).toBe(409);
  const dmView = await versioned("chat.read", referee);
  expect(dmView.data.lines[1]).toMatchObject({ bot: true, body: input.body });
  const player = (await versioned("chat.read", pc)).data;
  expect(player.lines).toHaveLength(2);
  expect(JSON.stringify(player)).not.toMatch(
    /bot|profile|strangers|apron|private plans/i,
  );
  expect((await bot412("work")).data.repliesPending).toBeUndefined();
  expect(
    (await personal18("lookup", { topic: "chats" })).data.data.items[0].bot,
  ).toBe(true);
  const history = await chroniclePage(referee.sessionToken, "history", {
    search: "Campaign Bot",
  });
  expect(
    history.items.some(
      (r: any) => r.title === "NPC reply" && r.actor === "Campaign Bot",
    ),
  ).toBe(true);
  expect(JSON.stringify(history)).not.toContain(input.body);
  expect(
    (await respond({ commandId: "close", end: true, turn: 2, body: "" }))
      .status,
  ).toBe(200);
  expect((await personal18("lookup", query)).data.data.closed).toBe(true);
  expect(
    (await personal18("lookup", { topic: "chats", filter: "past" })).data.data
      .items[0].thread,
  ).toBe(pc.thread);
  expect((await respond({ commandId: "closed", turn: 3 })).status).toBe(409);
  expect(sqlite.prepare("SELECT count(*) n FROM bot_drafts").get()?.n).toBe(0);
});
it("08.18 lets the DM answer first, hides their note, then accepts a fresh bot turn until access changes", async () => {
  const { start, pc, referee, reply } = await chatVisit();
  await draftFixture(referee.sessionToken);
  const post = (turn: number) =>
    personal18("reply", {
      commandId: "direct" + turn,
      thread: pc.thread,
      turn,
      channel: "chat",
      body: "Very well.",
      end: true,
    });
  await versioned("chat.send", start);
  await versioned("chat.send", reply);
  expect((await post(1)).status).toBe(409);
  expect((await post(2)).status).toBe(409);
  const log = await personal18("lookup", {
    topic: "chat",
    recordId: pc.thread,
  });
  expect(log.data.data.lines[1].sender).toBe("dm");
  expect(JSON.stringify(log.data)).not.toContain(reply.note);
  expect(
    (
      await versioned("chat.send", {
        ...pc,
        commandId: "more",
        kind: "say",
        expectedRevision: 2,
        body: "The East Road.",
      })
    ).status,
  ).toBe(200);
  beforeCommit(() =>
    sqlite.exec(
      "INSERT INTO bot_delegations(revision,actor_id,command_id,enabled) VALUES(2,'dm','off',0)",
    ),
  );
  expect((await post(3)).status).toBe(403);
  expect((await versioned("chat.read", referee)).data.lines).toHaveLength(3);
  expect(sqlite.prepare("SELECT count(*) n FROM bot_actions").get()?.n).toBe(0);
});
it("08.18 sends a reply to the paired DM's latest incoming letter, preserves identity and closes races in both directions", async () => {
  const dm = await signin("dm"),
    player = await signin();
  const { propose, preview, approve } = await draftFixture(dm);
  const send = async () =>
    (
      await versioned("mail.send", {
        sessionToken: player,
        commandId: crypto.randomUUID(),
        from: { voice: "character", characterId: "player-character" },
        to: { dm: true },
        subject: "Well",
        body: "Visit?",
      })
    ).data;
  const { threadId, messageId } = await send();
  const ref = await propose({
    kind: "reply",
    threadId,
    replyTo: messageId,
    body: "Earlier draft",
  });
  const { reviewKey } = await preview(ref);
  const reply = {
    thread: threadId,
    turn: messageId,
    commandId: "letter18",
    channel: "letter",
    body: "After dusk.",
  };
  expect((await personal18("reply", { ...reply, releaseMs: 99 })).status).toBe(
    400,
  );
  const sent = await personal18("reply", reply);
  expect(sent.status, JSON.stringify(sent.data)).toBe(200);
  expect((await personal18("reply", reply)).data).toEqual(sent.data);
  expect(
    (await personal18("reply", { ...reply, commandId: "dup" })).status,
  ).toBe(409);
  expect((await approve(ref, reviewKey)).status).toBe(409);
  const manual = (ids: any) =>
    versioned("mail.reply", {
      sessionToken: dm,
      commandId: crypto.randomUUID(),
      threadId: ids.threadId,
      replyTo: ids.messageId,
      body: "DM response",
    });
  expect((await manual({ threadId, messageId })).status).toBe(409);
  const read = (sessionToken: string) =>
    versioned("mail.thread", { sessionToken, threadId });
  const pc = (await read(player)).data;
  expect(pc.messages).toHaveLength(2);
  expect(pc.messages[0]).toMatchObject({
    body: reply.body,
    replyTo: messageId,
  });
  expect(pc.messages[0].bot).toBeUndefined();
  const inbox = (await read(dm)).data;
  expect(inbox.needsReply).toBeUndefined();
  expect(inbox.messages[0].bot).toBe(true);
  expect(inbox.messages[1].botAnswered).toBe(true);
  const another = await send();
  expect((await manual(another)).status).toBe(200);
  expect(
    (
      await personal18("reply", {
        ...reply,
        thread: another.threadId,
        turn: another.messageId,
        commandId: "late",
      })
    ).status,
  ).toBe(409);
});
it("08.18 saves only validated map changes to the existing private draft, alerts the DM once and leaves publication to the editor", async () => {
  const dm = await signin("dm"),
    hexId = "damocles/F5";
  await draftFixture(dm);
  const editor = () => versioned("world.editor", { sessionToken: dm, hexId });
  const old = (await editor()).data;
  const modify = (operation: string, expectedVersion: number, draft?: object) =>
    versioned("world.editor.change", {
      sessionToken: dm,
      hexId,
      base: old.base,
      operation,
      expectedVersion,
      draft,
    });
  const original = {
    cells: {
      "4.4": { notes: "Private field", terrain: "Plain" },
      "3.4": { terrain: "Forest" },
    },
  };
  expect((await modify("save", old.version, original)).status).toBe(200);
  const kit = (await personal18("lookup", { topic: "map", recordId: hexId }))
    .data.data;
  expect(kit.version).toBe(old.version + 1);
  expect(Object.keys(kit.kit.existing.cells)).toHaveLength(61);
  expect(JSON.stringify(kit)).not.toContain("Private field");
  const changes = {
    hexId,
    format: "campaign-map/v1",
    cells: { "4.4": { fields: true } },
    paths: [{ kind: "road", from: "4.4", to: "3.4", present: true }],
  };
  const input = {
    commandId: "save",
    expectedVersion: kit.version,
    base: kit.base,
    changes,
  };
  const save = (extra = {}) => personal18("map-draft", { ...input, ...extra });
  expect(
    (
      await save({
        changes: { ...changes, paths: [], cells: { "4.4": { fields: false } } },
      })
    ).status,
  ).toBe(400);
  expect((await save({ operation: "publish" })).status).toBe(400);
  expect(
    (
      await save({
        changes: { ...changes, cells: { "0.0": { fields: true } } },
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await save({
        changes: { ...changes, cells: { "4.4": { notes: "overwrite" } } },
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await save({
        changes: { ...changes, paths: [{ ...changes.paths[0], to: "6.4" }] },
      })
    ).status,
  ).toBe(400);
  expect((await save({ base: kit.base + 1 })).status).toBe(409);
  const sent = await save();
  expect(sent.status, JSON.stringify(sent.data)).toBe(200);
  expect((await save()).data).toEqual(sent.data);
  expect((await save({ commandId: "stale" })).status).toBe(409);
  const updated = (await editor()).data;
  expect(updated.botDraft).toBe(true);
  expect(updated.draft.cells["4.4"]).toMatchObject(original.cells["4.4"]);
  expect(updated.draft.cells["3.4"].drawing).toBeGreaterThan(0);
  expect(updated.published).toEqual(old.published);
  const notices = sqlite
    .prepare(
      "SELECT id,thread_id,notice_for,body FROM mail_messages WHERE source_kind='bot.map'",
    )
    .all();
  expect(notices).toHaveLength(1);
  expect(notices[0].notice_for).toBe("dm");
  expect(
    sqlite
      .prepare("SELECT subject FROM mail_threads WHERE id=?")
      .get(notices[0].thread_id)?.subject,
  ).toBe("AI Assistant edited map draft");
  expect(notices[0].body).toContain("4.4");
  expect(notices[0].body).not.toContain("Private field");
  const notice = (sessionToken: string) =>
    versioned("mail.notice", {
      sessionToken,
      threadId: notices[0].thread_id,
      messageId: notices[0].id,
    });
  expect((await notice(dm)).data.status.label).toContain("ready for review");
  expect((await notice(await signin())).status).toBe(404);
  expect((await modify("publish", updated.version)).status).toBe(200);
  expect((await notice(dm)).data.status.label).toContain("changed since");
  expect(
    sqlite
      .prepare(
        "SELECT count(*) n FROM mail_messages WHERE source_kind='bot.map'",
      )
      .get()?.n,
  ).toBe(1);
  expect((await editor()).data.published.cells["4.4"].drawing).toBeGreaterThan(
    0,
  );
});
it("08.18 keeps the NPC mask and answers only the latest outstanding message from the player", async () => {
  const dm = await signin("dm"),
    player = await signin();
  await draftFixture(dm);
  const opening = await versioned("mail.send", {
    sessionToken: dm,
    from: { voice: "mask", name: "The river guide" },
    to: { characterId: "player-character", playerId: "player" },
    subject: "The ford",
    body: "Which day?",
    commandId: "mask",
  });
  const { threadId, messageId } = opening.data;
  await couriersArrive(sqlite, env.DB);
  sqlite.exec("UPDATE mail_rates SET foot=0,version=version+1");
  const ask = async (body: string) => {
    const result = (
      await versioned("mail.reply", {
        postage: { method: "foot", price: 0 },
        sessionToken: player,
        threadId,
        replyTo: messageId,
        commandId: crypto.randomUUID(),
        body,
      })
    ).data.messageId;
    await couriersArrive(sqlite, env.DB);
    return result;
  };
  const answer = (turn: number) =>
    personal18("reply", {
      channel: "letter",
      thread: threadId,
      turn,
      commandId: "npc" + turn,
      method: "mounted",
      body: "The boat is ready.",
    });
  const older = await ask("Friday?"),
    latest = await ask("Saturday?");
  expect((await answer(older)).status).toBe(409);
  const thread = async () =>
    (await personal18("lookup", { topic: "thread", recordId: threadId })).data
      .data;
  expect((await thread()).needsReply).toBe(latest);
  expect((await answer(latest)).status).toBe(200);
  expect(
    sqlite
      .prepare(
        "SELECT method FROM mail_postage ORDER BY message_id DESC LIMIT 1",
      )
      .get()?.method,
  ).toBe("mounted");
  expect(
    (
      await versioned("mail.thread", { sessionToken: player, threadId })
    ).data.messages.some((m: any) => m.body === "The boat is ready."),
  ).toBe(false);
  await couriersArrive(sqlite, env.DB);
  expect((await thread()).messages[0]).toMatchObject({
    bot: true,
    replyTo: latest,
    sender: { name: "The river guide" },
  });
  const playerRead = (
    await versioned("mail.thread", { sessionToken: player, threadId })
  ).data;
  expect(playerRead.messages[0].sender.name).toBe("The river guide");
  expect(JSON.stringify(playerRead)).not.toContain("bot");
  const last = await ask("Thanks!");
  expect(
    (
      await versioned("mail.dismiss", {
        sessionToken: dm,
        threadId,
        messageId: last,
      })
    ).status,
  ).toBe(200);
  expect((await answer(last)).status).toBe(409);
});
it("08.18 leaves neither partial map changes nor alerts when another edit or usage pause wins", async () => {
  const dm = await signin("dm"),
    hexId = "damocles/F5";
  await draftFixture(dm);
  const change = {
    commandId: "edit",
    expectedVersion: 0,
    base: 0,
    changes: {
      hexId,
      format: "campaign-map/v1",
      cells: { "4.4": { terrain: "Plain" } },
    },
  };
  const save = () => personal18("map-draft", change);
  const noWrites = () => {
    expect(
      sqlite
        .prepare(
          "SELECT count(*) n FROM mail_messages WHERE source_kind='bot.map'",
        )
        .get()?.n,
    ).toBe(0);
    expect(sqlite.prepare("SELECT count(*) n FROM bot_actions").get()?.n).toBe(
      0,
    );
  };
  const pause = () =>
    sqlite
      .prepare(
        "INSERT OR REPLACE INTO settings(key,value) VALUES('backend.botSync',?)",
      )
      .run(JSON.stringify({ grantRevision: 1, retryAt: Date.now() + 90000 }));
  beforeCommit(pause);
  expect((await save()).status).toBe(409);
  noWrites();
  sqlite.exec("DELETE FROM settings WHERE key='backend.botSync'");
  beforeCommit(() =>
    sqlite.exec(
      `INSERT INTO geo_editor_maps(hex_id,version,stamp,actor_id,base,draft) VALUES('damocles/F5',1,'competing','dm',0,'{"cells":{"4.4":{"terrain":"Forest"}}}')`,
    ),
  );
  expect((await save()).status).toBe(409);
  noWrites();
  expect(
    (await versioned("world.editor", { sessionToken: dm, hexId })).data.draft
      .cells["4.4"].terrain,
  ).toBe("Forest");
});
it("08.18 advertises the same private map, conversation and reply inputs in the OpenAPI contract and MCP", async () => {
  const { mapTool, replyTool } = await import("../botActions");
  const { lookupTool } = await import("../botLookupSchema");
  const api = JSON.parse(
    readFileSync("docs/architecture/campaign-bot.openapi.json", "utf8"),
  );
  for (const [path, tool] of [
    ["reply", replyTool],
    ["map-draft", mapTool],
    ["lookup", lookupTool],
  ] as const) {
    const op = api.paths["/campaign-bot/" + path].post;
    expect(op.operationId).toBe(tool.name);
    expect(op.requestBody.content["application/json"].schema).toEqual(
      tool.inputSchema,
    );
    expect(op.parameters).toContainEqual(
      expect.objectContaining({
        in: "header",
        name: "X-Campaign-Proof",
        required: true,
      }),
    );
  }
});
async function draftFixture(dm: string) {
  env.CAMPAIGN_BOT_KEY = key412;
  env.CAMPAIGN_BOT_CALLER = {
    fetch: async () => new Response(null, { status: 204 }),
  } as unknown as Fetcher;
  expect((await delegateBot(dm)).status).toBe(200);
  const propose = async (draft: object, expected = 200) => {
    const response = await worker.fetch(
      new Request("http://localhost:8788/campaign-bot/drafts", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + key412,
          "Content-Type": "application/json",
          "X-Campaign-Proof": crypto.randomUUID(),
        },
        body: JSON.stringify({
          grantRevision: 1,
          commandId: crypto.randomUUID(),
          draft,
        }),
      }) as any,
      env,
    );
    const data = (await response.json()) as any;
    expect(response.status, JSON.stringify(data)).toBe(expected);
    return { sessionToken: dm, id: data.id, expectedRevision: data.revision };
  };
  const preview = async (ref: object) => {
    const { status, data } = await versioned("drafts.preview", { ...ref });
    expect(status, JSON.stringify(data)).toBe(200);
    return data;
  };
  const approve = (ref: object, reviewKey: string) =>
    versioned("drafts.change", {
      ...ref,
      commandId: crypto.randomUUID(),
      operation: "approve",
      reviewKey,
    });
  return { propose, preview, approve };
}
it("07.7 previews individual bills and sheet effects and rolls everything back if the draft cannot close", async () => {
  const { dm, base, b, ok, sheet } = await trainingFixture();
  const { propose, preview, approve } = await draftFixture(dm);
  const hp = async (currentHp: number) =>
    call("sheet.update", {
      ...base,
      commandId: crypto.randomUUID(),
      expectedRevision: (await sheet()).revision,
      section: "basics",
      changes: { currentHp, maximumHp: 12 },
    });
  expect((await hp(9)).status).toBe(200);
  await ok({ kind: "start", slot: 1, amount: 1999 });
  const ref = await propose({
    kind: "ruling",
    title: "Toll",
    recipients: [
      {
        characterId: base.characterId,
        playerId: "player",
        outcome: "Injured",
        effect: { hp: -3, xp: 30, slot: 1 },
        fee: null,
      },
      {
        characterId: b.characterId,
        playerId: "other",
        outcome: "Ticket",
        fee: {
          destination: null,
          payee: "Remove from play",
          coins: { pp: 0, gp: 0, sp: 1, cp: 0 },
        },
      },
    ],
  });
  const first = await preview(ref);
  expect(first.messages).toHaveLength(2);
  expect(first.messages[0].body).toContain("28 XP lost");
  expect(first.messages[1].body).toContain("1 sp");
  expect(first.messages[1].body).not.toContain("Injured");
  const count = (table: string) =>
    sqlite.prepare("SELECT count(*) n FROM " + table).get()?.n;
  expect(count("obligations")).toBe(0);
  expect((await sheet()).fields.currentHp).toBe(9);
  expect((await hp(8)).status).toBe(200);
  expect((await approve(ref, first.reviewKey)).status).toBe(409);
  const ready = await preview(ref);
  sqlite.exec(
    "CREATE TRIGGER stop_approval BEFORE INSERT ON bot_drafts WHEN NEW.state='approved' BEGIN SELECT raise(ABORT,'Campaign draft changed'); END",
  );
  expect((await approve(ref, ready.reviewKey)).status).toBe(409);
  expect((await sheet()).fields.currentHp).toBe(8);
  expect((await sheet()).classes[0].xp).toBe(1999);
  expect(count("open_bot_drafts")).toBe(1);
  for (const table of ["ruling_events", "obligations", "campaign_entries"])
    expect(count(table)).toBe(0);
  sqlite.exec("DROP TRIGGER stop_approval");
  const result = await approve(ref, ready.reviewKey);
  expect(result.status, JSON.stringify(result.data)).toBe(200);
  expect((await sheet()).fields.currentHp).toBe(5);
  expect((await sheet()).classes[0].xp).toBe(2001);
  expect(count("open_bot_drafts")).toBe(0);
  expect(count("obligations")).toBe(1);
  expect(count("campaign_entries")).toBe(1);
  expect((await approve(ref, ready.reviewKey)).status).toBe(409);
});
it("07.7 keeps private context out of delivery and respects manual edits to an existing matter", async () => {
  const dm = await signin("dm");
  const { propose, preview, approve } = await draftFixture(dm);
  const { record } = queuedEvent(dm, "event-crossing");
  const save = (revision: number) =>
    versioned("rulings.save", {
      sessionToken: dm,
      commandId: crypto.randomUUID(),
      record: { ...record, revision },
      publish: false,
    });
  expect((await save(0)).status).toBe(200);
  const draft = {
    kind: "ruling",
    title: record.title,
    matter: { id: record.id, revision: 1, answerId: null },
    recipients: [
      {
        characterId: record.characterId,
        playerId: record.playerId,
        outcome: "You crossed safely",
        fee: null,
      },
    ],
  };
  const ref = await propose(draft);
  const original = await preview(ref);
  expect(JSON.stringify(original)).not.toMatch(/Secret|DM only/);
  expect((await save(1)).status).toBe(200);
  expect((await approve(ref, original.reviewKey)).status).toBe(409);
  await propose(draft, 409);
  const latest = await propose({
    ...draft,
    matter: { ...draft.matter, revision: 2 },
  });
  const result = await approve(latest, (await preview(latest)).reviewKey);
  expect(result.status, JSON.stringify(result.data)).toBe(200);
  expect(
    sqlite.prepare("SELECT notes FROM ruling_events WHERE published=1").get()
      ?.notes,
  ).toBe("DM only");
  expect(
    JSON.stringify(
      sqlite.prepare("SELECT body,people FROM campaign_entries").all(),
    ),
  ).not.toMatch(/Secret|DM only/);
});
it("07.7 blocks draft approval by a player and a stale audience during the final write", async () => {
  const dm = await signin("dm");
  const { propose, preview, approve } = await draftFixture(dm);
  const letter = {
    kind: "letter",
    characterId: "player-character",
    playerId: "player",
    subject: "Bridge",
    body: "A letter",
    from: { voice: "dm" },
  };
  const ref = await propose(letter);
  const { reviewKey } = await preview(ref);
  expect(
    (await approve({ ...ref, sessionToken: await signin() }, reviewKey)).status,
  ).toBe(403);
  const batch = env.DB.batch.bind(env.DB);
  vi.spyOn(env.DB, "batch").mockImplementationOnce(async (statements) => {
    sqlite.exec(
      "UPDATE characters SET player_id='other' WHERE id='player-character'",
    );
    return batch(statements);
  });
  expect([403, 409]).toContain((await approve(ref, reviewKey)).status);
  expect(sqlite.prepare("SELECT count(*) n FROM mail_messages").get()?.n).toBe(
    0,
  );
  expect(
    sqlite.prepare("SELECT count(*) n FROM open_bot_drafts").get()?.n,
  ).toBe(1);
});
it("07.9 blocks a delayed proposal and approval once the DM marks a letter no reply needed", async () => {
  const dm = await signin("dm"),
    player = await signin();
  const { propose, preview, approve } = await draftFixture(dm);
  const letter = await versioned("mail.send", {
    sessionToken: player,
    commandId: crypto.randomUUID(),
    from: { voice: "character", characterId: "player-character" },
    to: { dm: true },
    subject: "The bridge",
    body: "Meet there?",
  });
  expect(letter.status).toBe(200);
  const { threadId, messageId } = letter.data;
  const draft = {
    kind: "reply",
    threadId,
    replyTo: messageId,
    body: "At noon.",
  };
  const ref = await propose(draft);
  const { reviewKey } = await preview(ref);
  expect(
    (await versioned("mail.dismiss", { sessionToken: dm, threadId, messageId }))
      .status,
  ).toBe(200);
  await propose(draft, 409);
  expect((await approve(ref, reviewKey)).status).toBe(409);
  expect(sqlite.prepare("SELECT count(*) n FROM mail_messages").get()?.n).toBe(
    1,
  );
  expect(
    sqlite.prepare("SELECT count(*) n FROM open_bot_drafts").get()?.n,
  ).toBe(1);
});
it("07.8 loads health only for DMs on request and keeps personal activity private after revocation", async () => {
  const dm = await signin("dm");
  const status = (sessionToken: string, extra: object = {}) =>
    versioned("chronicle.bot", { sessionToken, health: true, ...extra });
  expect((await status(await signin())).status).toBe(403);
  expect((await status(dm, { health: "yes" })).status).toBe(400);
  expect((await status(dm, { dmId: "other" })).status).toBe(400);
  expect(
    (await versioned("chronicle.bot", { sessionToken: dm })).data.health,
  ).toBeUndefined();
  const empty = await status(dm);
  expect(empty.data).toMatchObject({
    granted: false,
    health: {
      wakeConfigured: false,
      personalConfigured: false,
      drafts: 0,
      activity: [],
      sync: { events: 0 },
    },
  });
  expect(empty.data.preview).toBeUndefined();
  const { propose } = await draftFixture(dm);
  await propose({
    kind: "letter",
    characterId: "player-character",
    playerId: "player",
    subject: "Secret proposal",
    body: "Secret body",
    from: { voice: "dm" },
  });
  sqlite.exec("UPDATE players SET role='dm' WHERE id='other'");
  const other = await signin("other");
  expect((await delegateBot(other, false, 1)).status).toBe(200);
  const mine = (await status(dm)).data;
  expect(mine).toMatchObject({
    granted: false,
    health: { personalConfigured: true, drafts: 1 },
  });
  expect(mine.health.activity.map((item: any) => item.kind)).toContain(
    "proposed",
  );
  expect(JSON.stringify(mine)).not.toMatch(
    /Secret|player-character|synthetic-only/,
  );
  const theirs = (await status(other)).data.health;
  expect(theirs.drafts).toBe(0);
  expect(theirs.activity.map((item: any) => item.kind)).toEqual([
    "disabled",
    "enabled",
  ]);
  expect(() =>
    validateChronicle(
      "chronicle.bot",
      {
        ...mine,
        health: { ...mine.health, activity: [{ kind: "unknown", at: 1 }] },
      },
      { health: true },
    ),
  ).toThrow();
});
it("07.8 keeps revocation available on a failed activity read without exposing internal errors", async () => {
  const sessionToken = await signin("dm");
  await draftFixture(sessionToken);
  const prepare = env.DB.prepare.bind(env.DB);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const fault = vi.spyOn(env.DB, "prepare").mockImplementation((sql) => {
    if (sql.includes("unixepoch(checked_at)"))
      throw Error("Private database error");
    return prepare(sql);
  });
  try {
    const { data } = await versioned("chronicle.bot", {
      sessionToken,
      health: true,
    });
    expect(data).toMatchObject({ granted: true, enabled: true, health: null });
    expect(JSON.stringify([data, log.mock.calls])).not.toContain(
      "Private database error",
    );
    expect((await delegateBot(sessionToken, false, 1)).status).toBe(200);
  } finally {
    log.mockRestore();
    fault.mockRestore();
  }
});
it("07.8 counts current approvals, accepts only confirmed progress and resets on reauthorization", async () => {
  const sessionToken = await signin("dm");
  await draftFixture(sessionToken);
  const write = async (expectedRevision: number, state: string) => {
    expect(
      (
        await versioned("chronicle.save", {
          sessionToken,
          kind: "entry",
          id: "entry-road",
          commandId: crypto.randomUUID(),
          expectedRevision,
          state,
          day: "1980-05-12",
          worldDay: "",
          title: "Gate",
          body: "Secret text",
          people: [],
        })
      ).status,
    ).toBe(200);
  };
  const health = async () =>
    (await versioned("chronicle.bot", { sessionToken, health: true })).data
      .health;
  await write(0, "draft");
  await write(1, "approved");
  const first = (
    await bot412("events", { after: 0, checkpoint: "", grantRevision: 1 })
  ).data;
  await write(2, "approved");
  await write(3, "draft");
  expect((await health()).sync).toEqual({ events: 1 });
  const confirm = async (page: any) =>
    expect(
      (
        await bot412("confirm", {
          after: page.next,
          checkpoint: page.checkpoint,
          grantRevision: 1,
        })
      ).status,
    ).toBe(200);
  await confirm(first);
  expect((await health()).sync).toMatchObject({
    events: 1,
    confirmedAt: expect.any(Number),
  });
  await confirm(
    (await bot412("events", { after: 0, checkpoint: "", grantRevision: 1 }))
      .data,
  );
  const done = await health();
  expect(done.sync).toEqual({ events: 0, confirmedAt: expect.any(Number) });
  expect(done.activity).toContainEqual({
    kind: "confirmed",
    at: done.sync.confirmedAt,
  });
  expect(JSON.stringify(done)).not.toMatch(/Secret|Gate/);
  await delegateBot(sessionToken, false, 1);
  await delegateBot(sessionToken, true, 2);
  expect((await health()).sync).toEqual({ events: 1 });
});
it("07.8 keeps the switch usable when sync progress is unreadable and bounds the timeline", async () => {
  const sessionToken = await signin("dm");
  await draftFixture(sessionToken);
  for (let i = 1; i <= 14; i++) await delegateBot(sessionToken, i % 2 === 0, i);
  for (const value of [
    "broken-private-record",
    JSON.stringify({
      grantRevision: 15,
      confirmedThrough: 9,
      confirmedAt: 123,
      attempts: 0,
      nextAttemptAt: 0,
    }),
  ]) {
    sqlite
      .prepare(
        "INSERT OR REPLACE INTO settings(key,value) VALUES('backend.botSync',?)",
      )
      .run(value);
    const { data } = await versioned("chronicle.bot", {
      sessionToken,
      health: true,
    });
    expect(data).toMatchObject({ granted: true, health: { sync: null } });
    expect(JSON.stringify(data)).not.toContain("private-record");
    expect(data.health.activity).toHaveLength(12);
  }
  expect((await delegateBot(sessionToken, false, 15)).status).toBe(200);
});
checkBotLookups(async () => {
  env.CAMPAIGN_BOT_KEY = key412;
  expect((await delegateBot(await signin("dm"))).status).toBe(200);
  return {
    env,
    sqlite,
    async fund() {
      const wallet = await walletSession();
      await wallet.read();
      expect(
        (await wallet.post(0, "income", { label: "Bridge toll" })).status,
      ).toBe(200);
    },
  };
});
checkBotSync(
  () => ({ env, sqlite }),
  bot412,
  async () => {
    env.CAMPAIGN_BOT_KEY = key412;
    const dm = await signin("dm");
    expect((await delegateBot(dm)).status).toBe(200);
    return {
      delegate: (enabled: boolean, revision: number) =>
        delegateBot(dm, enabled, revision),
      async edit(expectedRevision = 1) {
        const result = await call("sheet.update", {
          sessionToken: await signin(),
          characterId: "player-character",
          commandId: "bot-work-" + expectedRevision,
          expectedRevision,
          section: "basics",
          changes: {
            ...readinessFields,
            currentHp: expectedRevision % 8,
            carriedGear: "Private gear",
          },
        });
        expect(result.status).toBe(200);
      },
      async approve(id: string) {
        const result = await versioned("chronicle.save", {
          kind: "entry",
          id: "entry-" + id,
          sessionToken: dm,
          commandId: crypto.randomUUID(),
          expectedRevision: 0,
          day: "2026-07-01",
          worldDay: "",
          title: "Northern border",
          body: "Approved text",
          people: [],
          state: "approved",
        });
        expect(result.status).toBe(200);
      },
    };
  },
);
it("07.2 checks the configured DM and the live grant independently of the request", async () => {
  const dm = await signin("dm");
  sqlite.exec("UPDATE players SET role='dm' WHERE id='other'");
  const other = await signin("other");
  const status = async (sessionToken: string) =>
    (await versioned("chronicle.bot", { sessionToken })).data;
  env.CAMPAIGN_BOT_KEY = key412;
  delete env.CAMPAIGN_BOT_DM_ID;
  expect(await status(dm)).toMatchObject({
    pairing: "unassigned",
    configured: false,
    granted: false,
  });
  expect((await delegateBot(dm)).status).toBe(403);
  expect((await bot412()).status).toBe(503);
  env.CAMPAIGN_BOT_DM_ID = "dm";
  expect((await delegateBot(other)).status).toBe(403);
  expect((await delegateBot(dm)).status).toBe(200);
  expect(await status(dm)).toMatchObject({
    pairing: "self",
    enabled: true,
    granted: true,
  });
  expect(await status(other)).toMatchObject({
    pairing: "other",
    enabled: true,
    granted: true,
  });
  expect((await bot412("events", { dmId: "other" })).status).toBe(400);
  env.CAMPAIGN_BOT_DM_ID = "other";
  expect(await status(other)).toMatchObject({
    pairing: "self",
    enabled: true,
    granted: false,
  });
  expect((await bot412()).status).toBe(403);
  env.CAMPAIGN_BOT_DM_ID = "dm";
  sqlite.exec("UPDATE players SET active=0 WHERE id='dm'");
  expect((await bot412()).status).toBe(403);
  expect(
    (await bot412("mcp", { jsonrpc: "2.0", id: 1, method: "ping" })).status,
  ).toBe(403);
  sqlite.exec("UPDATE players SET active=1,role='player' WHERE id='dm'");
  expect((await bot412("events")).status).toBe(403);
  expect((await delegateBot(other, false, 1)).status).toBe(200);
  sqlite.exec("UPDATE players SET role='dm' WHERE id='dm'");
  expect((await bot412()).status).toBe(403);
  expect((await delegateBot(other, true, 2)).status).toBe(403);
  expect((await delegateBot(dm, true, 2)).status).toBe(200);
  expect((await bot412()).status).toBe(200);
});

it("07.2 separates webhook and API credentials and drops a queued alert after revocation", async () => {
  const dm = await signin("dm");
  env.CAMPAIGN_BOT_KEY = key412;
  await delegateBot(dm);
  const grant = await requireGrant(env.DB, env);
  await expect(prepareBotWakeup(env.DB, env, grant)).rejects.toMatchObject({
    status: 503,
  });
  env.CAMPAIGN_BOT_WEBHOOK_KEY = key412;
  expect((await bot412("events")).status).toBe(503);
  await expect(prepareBotWakeup(env.DB, env, grant)).rejects.toMatchObject({
    status: 503,
  });
  const secret = "synthetic-only-alert-secret-0123456789";
  env.CAMPAIGN_BOT_WEBHOOK_KEY = secret;
  expect((await bot412("events", {}, secret)).status).toBe(403);
  const alert = await prepareBotWakeup(env.DB, env, grant);
  expect(alert.headers.Authorization).toBe("Bearer " + secret);
  expect(JSON.stringify(alert)).not.toContain(key412);
  expect(JSON.parse(alert.body)).toEqual({ type: "campaign.work.available" });
  const status = await versioned("chronicle.bot", {
    sessionToken: dm,
    after: 0,
  });
  expect(JSON.stringify(status.data)).not.toMatch(/synthetic-only/);
  await delegateBot(dm, false, 1);
  await delegateBot(dm, true, 2);
  await expect(prepareBotWakeup(env.DB, env, grant)).rejects.toMatchObject({
    status: 403,
  });
  env.CAMPAIGN_BOT_KEY = "rotated-" + key412;
  expect((await bot412()).status).toBe(403);
  expect((await bot412("events", {}, env.CAMPAIGN_BOT_KEY)).status).toBe(200);
});

it("07.2 negotiates MCP, exposes only the allowed tools and rechecks access on each request", async () => {
  const dm = await signin("dm");
  env.CAMPAIGN_BOT_KEY = key412;
  const message = (method: string, params: object = {}) => ({
    jsonrpc: "2.0",
    id: 7,
    method,
    params,
  });
  const unsupported = await worker.fetch(
    new Request("http://localhost:8788/campaign-bot/mcp") as any,
    env,
  );
  expect(unsupported.status).toBe(405);
  expect(unsupported.headers.get("Allow")).toBe("POST");
  expect(
    (await bot412("mcp", message("ping", { padding: "x".repeat(65536) })))
      .status,
  ).toBe(413);
  const rpc = async (method: string, params: object = {}) => {
    const response = await bot412("mcp", message(method, params));
    expect(response.status).toBe(200);
    expect(response.data).toMatchObject({ jsonrpc: "2.0", id: 7 });
    return response.data;
  };
  const tool = (name: string, args: object = {}) =>
    rpc("tools/call", { name, arguments: args });
  expect((await bot412("mcp", message("tools/list"))).status).toBe(403);
  await delegateBot(dm);
  const init = await rpc("initialize", {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "local-test", version: "1" },
  });
  expect(init.result).toMatchObject({
    protocolVersion: "2025-11-25",
    capabilities: { tools: {} },
    serverInfo: { name: "campaign-manager" },
  });
  const list = await rpc("tools/list");
  const api = JSON.parse(
    readFileSync("docs/architecture/campaign-bot.openapi.json", "utf8"),
  );
  expect(
    list.result.tools.find((t: any) => t.name === "resumeWork")?.inputSchema,
  ).toEqual(
    api.paths["/campaign-bot/resume"].post.requestBody.content[
      "application/json"
    ].schema,
  );
  expect(list.result.tools.map((t: any) => t.name)).toEqual([
    "readEvents",
    "readWork",
    "resumeWork",
    "confirmSync",
    "readChanges",
    "reviewChange",
  ]);
  expect((await rpc("chronicle.bot")).error.code).toBe(-32601);
  expect((await tool("chronicle.delegate")).error.code).toBe(-32602);
  expect((await tool("readChanges", { playerId: "dm" })).error.code).toBe(
    -32602,
  );
  expect((await tool("readEvents", { after: -1 })).error.code).toBe(-32602);
  const log = await versioned("chronicle.save", {
    sessionToken: dm,
    kind: "entry",
    id: "entry-north",
    commandId: "north-gate",
    expectedRevision: 0,
    day: "2026-07-01",
    worldDay: "",
    title: "North gate",
    body: "Only approved text",
    state: "approved",
    people: [],
  });
  expect(log.status).toBe(200);
  const page = (await tool("readEvents")).result;
  expect(page.structuredContent).toEqual((await bot412("events")).data);
  expect(JSON.parse(page.content[0].text)).toEqual(page.structuredContent);
  expect(page.structuredContent.events[0].title).toBe("North gate");
  expect(
    (
      await call("sheet.update", {
        sessionToken: await signin(),
        characterId: "player-character",
        commandId: "mcp-alert",
        expectedRevision: 1,
        section: "basics",
        changes: { ...readinessFields, carriedGear: "Hidden item" },
      })
    ).status,
  ).toBe(200);
  const read = async () =>
    (await tool("readChanges")).result.structuredContent.changes;
  const [first] = await read();
  expect(first.grantRevision).toBe(1);
  expect(JSON.stringify(first)).not.toContain("Hidden item");
  const decide = (item: any) => tool("reviewChange", botDecision(item));
  const notify = async (input: object, protocol = "2025-11-25") =>
    worker.fetch(
      new Request("http://localhost:8788/campaign-bot/mcp", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + key412,
          "MCP-Protocol-Version": protocol,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(input),
      }) as any,
      env,
    );
  expect(
    (await notify({ jsonrpc: "2.0", method: "notifications/initialized" }))
      .status,
  ).toBe(202);
  expect((await notify(message("ping"), "unknown")).status).toBe(400);
  const oneWay = await notify({
    jsonrpc: "2.0",
    method: "tools/call",
    params: { name: "reviewChange", arguments: botDecision(first) },
  });
  expect(oneWay.status).toBe(202);
  expect(await oneWay.text()).toBe("");
  expect(await read()).toHaveLength(1);
  await delegateBot(dm, false, 1);
  expect((await bot412("mcp", message("ping"))).status).toBe(403);
  await delegateBot(dm, true, 2);
  expect((await decide(first)).result.isError).toBe(true);
  const [fresh] = await read();
  const approved = await decide(fresh);
  expect(approved.result.structuredContent).toMatchObject({
    ok: true,
    result: "clear",
  });
  expect(await decide(fresh)).toEqual(approved);
  expect(await read()).toEqual([]);
  expect(
    sqlite.prepare("SELECT count(*) n FROM sheet_bot_checks").get()?.n,
  ).toBe(1);
});

it("07.2 blocks loss of DM authority during an event read and during a review write", async () => {
  const dm = await signin("dm");
  env.CAMPAIGN_BOT_KEY = key412;
  await delegateBot(dm);
  await call("sheet.update", {
    sessionToken: await signin(),
    characterId: "player-character",
    commandId: "race-alert",
    expectedRevision: 1,
    section: "basics",
    changes: readinessFields,
  });
  const [item] = (await bot412()).data.changes;
  const prepare = env.DB.prepare.bind(env.DB);
  let pauseAt = "FROM bot_approved_events";
  vi.spyOn(env.DB, "prepare").mockImplementation((sql: string) => {
    if (pauseAt && sql.includes(pauseAt)) {
      pauseAt = "";
      sqlite.exec("UPDATE players SET active=0 WHERE id='dm'");
    }
    return prepare(sql);
  });
  expect((await bot412("events")).status).toBe(403);
  expect(pauseAt).toBe("");
  sqlite.exec("UPDATE players SET active=1 WHERE id='dm'");
  pauseAt = "INSERT INTO sheet_bot_checks";
  expect((await bot412("review", botDecision(item))).status).toBe(409);
  expect(pauseAt).toBe("");
  expect(
    sqlite.prepare("SELECT count(*) n FROM sheet_bot_checks").get()?.n,
  ).toBe(0);
});

it("06.11 requires DM permission and a server key together, retries one switch change and denies stale saves", async () => {
  const player = await signin(),
    dm = await signin("dm");
  const status = (sessionToken: string) =>
    versioned("chronicle.bot", { sessionToken });
  expect((await status(player)).status).toBe(403);
  expect((await delegateBot(player)).status).toBe(403);
  expect((await status(dm)).data).toEqual({
    ok: true,
    configured: false,
    pairing: "self",
    granted: false,
    enabled: false,
    revision: 0,
  });
  expect((await bot412("events")).status).toBe(503);
  const enable = () => delegateBot(dm, true, 0, "allow");
  const [a, b] = await Promise.all([enable(), enable()]);
  expect(a.status).toBe(200);
  expect(b.data).toEqual(a.data);
  expect((await bot412("events")).status).toBe(503);
  env.CAMPAIGN_BOT_KEY = key412;
  expect((await bot412("events", {}, "invalid")).status).toBe(403);
  expect((await bot412("events", { sessionToken: dm })).status).toBe(400);
  expect((await bot412("events", { after: null })).status).toBe(400);
  expect((await bot412("events", { after: -1 })).status).toBe(400);
  expect((await bot412("events", { after: 1.25 })).status).toBe(400);
  expect((await bot412("chronicle.delegate")).status).toBe(404);
  const headers = { Authorization: "Bearer " + key412 };
  for (const [path, options] of [
    ["events?after=0", {}],
    ["events", { Origin: "http://localhost:5173" }],
  ] as const) {
    const response = await worker.fetch(
      new Request("http://localhost:8788/campaign-bot/" + path, {
        method: "POST",
        headers: { ...headers, ...options },
        body: "{}",
      }) as any,
      env,
    );
    expect(response.status).toBe(403);
  }
  expect((await bot412("events")).data).toEqual({
    ok: true,
    next: 0,
    more: false,
    events: [],
  });
  expect((await delegateBot(dm, false, 0)).status).toBe(409);
  expect((await delegateBot(dm, false, 1, "allow")).status).toBe(409);
  expect((await delegateBot(dm, false, 1)).status).toBe(200);
  expect((await enable()).data).toEqual(a.data);
  for (const path of ["changes", "review", "events"])
    expect((await bot412(path)).status).toBe(403);
  expect((await status(dm)).data).toEqual({
    ok: true,
    revision: 2,
    configured: true,
    pairing: "self",
    granted: false,
    enabled: false,
  });
  const history = await chroniclePage(dm, "history", {
    search: "Campaign Bot",
  });
  expect(history.items).toHaveLength(2);
  expect(JSON.stringify(history)).not.toContain(key412);
  const dir = mkdtempSync(join(tmpdir(), "bot-switch-"));
  try {
    const file = join(dir, "bot.sql");
    writeFileSync(file, dump(sqlite));
    expect(
      verifyBackup(file, join(dir, "ok")).tables.bot_delegations.rows,
    ).toBe(2);
    const guard = sqlite
      .prepare("SELECT sql FROM sqlite_master WHERE name='bot_grant_keep'")
      .get();
    sqlite.exec(
      "DROP TRIGGER bot_grant_keep; DELETE FROM bot_delegations WHERE revision=1; " +
        guard?.sql,
    );
    writeFileSync(file, dump(sqlite));
    expect(() => verifyBackup(file, join(dir, "broken"))).toThrow(
      /delegation history/i,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("06.11 mirrors approvals across downtime, draft edits, duplicate pages and an interrupted consumer", async () => {
  const dm = await signin("dm");
  env.CAMPAIGN_BOT_KEY = key412;
  expect((await bot412("events")).status).toBe(403);
  expect((await bot412("changes")).status).toBe(403);
  const write = async (
    id: number,
    expectedRevision = 0,
    state = "approved",
    body = "Approved summary",
  ) => {
    const response = await versioned("chronicle.save", {
      kind: "entry",
      id: "entry-" + id,
      sessionToken: dm,
      commandId: crypto.randomUUID(),
      expectedRevision,
      day: "1979-02-17",
      worldDay: "Third moon",
      title: "Treaty " + id,
      body,
      people: [],
      state,
    });
    expect(response.status).toBe(200);
  };
  await write(0, 0, "draft", "Never shared");
  for (let i = 1; i <= 23; i++) await write(i);
  await write(1, 1, "draft", "Private revision");
  await write(2, 1, "dismissed", "Set aside");
  await write(3, 1, "approved", "Use new approval");
  const local = (
    await versioned("chronicle.bot", { sessionToken: dm, after: 0 })
  ).data;
  expect(local.enabled).toBe(false);
  expect((await delegateBot(dm)).status).toBe(200);
  const feed = async (after = 0) => {
    const r = await bot412("events", { after });
    expect(r.status).toBe(200);
    return r.data;
  };
  const first = await feed();
  expect(first).toEqual({ ok: true, ...local.preview });
  expect(first.more).toBe(true);
  expect(first.events).toHaveLength(10);
  expect(first.events[0]).toEqual({
    id: expect.stringMatching(/^log-\d+$/),
    revision: 1,
    title: "Treaty 1",
    day: "1979-02-17",
    worldDay: "Third moon",
    summary: "Approved summary",
    outcomes: [],
  });
  expect(first.events[1].title).toBe("Treaty 2");
  expect(JSON.stringify(first)).not.toMatch(
    /Never shared|Private revision|Set aside|Treaty 3"/,
  );
  const dir = mkdtempSync(join(tmpdir(), "bot-mirror-")),
    file = join(dir, "receiver.db");
  let mirror = openBotMirror(file);
  try {
    expect(() => mirror.receive(first, true)).toThrow(/interruption/);
    expect(mirror.cursor()).toBe(0);
    expect(mirror.db.prepare("SELECT count(*) n FROM events").get()?.n).toBe(0);
    mirror.receive(first);
    mirror.receive(await feed());
    mirror.db.close();
    await write(1, 2, "approved", "Replacement");
    await write(4, 1, "approved", "Correction");
    await write(4, 2, "draft", "Keep private");
    mirror = openBotMirror(file);
    expect(mirror.cursor()).toBe(first.next);
    for (let i = 0; i < 4; i++) {
      const page = await feed(mirror.cursor());
      mirror.receive(page);
      if (!page.more) break;
    }
    const end = mirror.cursor();
    mirror.receive(first);
    expect(await feed(mirror.cursor())).toEqual({
      ok: true,
      events: [],
      next: end,
      more: false,
    });
    const events = mirror.db
      .prepare("SELECT entry FROM events")
      .all()
      .map((r) => JSON.parse(String(r.entry)));
    expect(events).toHaveLength(23);
    expect(events).toContainEqual({
      ...first.events[0],
      revision: 3,
      summary: "Replacement",
    });
    expect(events).toContainEqual(
      expect.objectContaining({
        title: "Treaty 4",
        revision: 2,
        summary: "Correction",
      }),
    );
    expect(JSON.stringify(events)).not.toMatch(
      /Keep private|Never shared|Private revision|Set aside/,
    );
  } finally {
    if (mirror.db.isOpen) mirror.db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

it("06.11 preserves control of training and prevents stale permission checks from clearing edits", async () => {
  const { dm, ok, request } = await trainingFixture();
  env.CAMPAIGN_BOT_KEY = key412;
  await delegateBot(dm);
  await ok({ kind: "start", slot: 1, amount: 2001 });
  await ok(request);
  const changes = (await bot412()).data.changes;
  const training = changes.find((e: any) => e.reason === "training");
  expect(training.suggested).toBe("flag");
  expect((await bot412("review", botDecision(training))).status).toBe(403);
  expect((await bot412("review", botDecision(training, "flag"))).status).toBe(
    200,
  );
  const routine = changes.find((e: any) => e.reason === "routine");
  sqlite.exec("UPDATE players SET active=0 WHERE id='player'");
  expect((await bot412()).data.changes).toEqual([]);
  expect((await bot412("review", botDecision(routine))).status).toBe(409);
  sqlite.exec("UPDATE players SET active=1 WHERE id='player'");
  const prepare = env.DB.prepare.bind(env.DB);
  let fired = false;
  vi.spyOn(env.DB, "prepare").mockImplementation((sql: string) => {
    if (!fired && sql.includes("INSERT INTO sheet_bot_checks")) {
      fired = true;
      sqlite.exec(
        "INSERT INTO bot_delegations(revision,actor_id,command_id,enabled) VALUES(2,'dm','revoke',0)",
      );
    }
    return prepare(sql);
  });
  expect((await bot412("review", botDecision(routine))).status).toBe(409);
  expect(fired).toBe(true);
  expect((await bot412("review", botDecision(routine))).status).toBe(403);
  expect((await delegateBot(dm, true, 2)).status).toBe(200);
  const pending = (await bot412()).data.changes;
  const current = pending.find((item: any) => item.id === routine.id);
  expect(current).toEqual({ ...routine, grantRevision: 3 });
  expect((await bot412("review", botDecision(routine))).status).toBe(409);
  expect((await bot412("review", botDecision(current))).status).toBe(200);
  const audit = await chroniclePage(dm, "history", {
    area: "characters",
    search: "Campaign Bot",
  });
  expect(audit.items).toHaveLength(2);
  expect((await dmPage(dm)).counts.training).toBe(1);
});

it("06.10 shares campaign entries across DMs with version checks and stable real dates", async () => {
  const dm = await signin("dm"),
    player = await signin();
  sqlite.exec("UPDATE players SET role='dm' WHERE id='other'");
  const other = await signin("other");
  const form = {
    kind: "entry",
    id: "entry-dale",
    sessionToken: dm,
    commandId: "dawn",
    expectedRevision: 0,
    day: "2021-05-01",
    worldDay: "14 Highsummer",
    title: "Dale treaty",
    body: "A truce",
    people: [],
    state: "draft",
  };
  const save = (patch: object = {}) =>
    versioned("chronicle.save", { ...form, ...patch });
  for (const section of ["log", "drafts", "notes", "history"])
    expect(
      (await versioned("chronicle.list", { sessionToken: player, section }))
        .status,
    ).toBe(403);
  expect((await save({ sessionToken: player })).status).toBe(403);
  expect((await save({ day: "2021-02-29" })).status).toBe(400);
  const saved = await save();
  expect(saved.status, JSON.stringify(saved.data)).toBe(200);
  expect((await save()).data).toEqual(saved.data);
  expect((await save({ title: "replaced" })).status).toBe(409);
  const shared = await chroniclePage(other, "drafts");
  expect(shared.items).toMatchObject([
    { id: form.id, day: form.day, worldDay: form.worldDay },
  ]);
  expect((await chroniclePage(other, "log")).items).toEqual([]);
  const approve = {
    sessionToken: other,
    state: "approved",
    commandId: "approval",
    expectedRevision: 1,
  };
  expect((await save(approve)).status).toBe(200);
  expect(
    (await save({ ...approve, commandId: "stale", sessionToken: dm })).status,
  ).toBe(409);
  expect(
    (await chroniclePage(dm, "log", { search: "highsummer" })).items,
  ).toMatchObject([{ id: form.id, actorId: "other", revision: 2 }]);
  expect(
    (await chroniclePage(dm, "log", { versions: form.id })).items.map(
      (r: any) => r.revision,
    ),
  ).toEqual([2, 1]);
  const count = sqlite.prepare("SELECT count(*) n FROM notice_events").get()?.n;
  for (let i = 0; i < 13; i++)
    expect(
      (
        await save({
          id: "entry-" + i,
          commandId: "create-" + i,
          day: "2023-01-10",
          state: "approved",
        })
      ).status,
    ).toBe(200);
  const first = await chroniclePage(dm, "log");
  const { at, key } = first.items.at(-1);
  const last = await chroniclePage(dm, "log", { after: { at, key } });
  expect(last.items.at(-1).id).toBe(form.id);
  expect(new Set([...first.items, ...last.items].map((x) => x.id)).size).toBe(
    14,
  );
  const actions = await chroniclePage(dm, "history", { area: "log" });
  expect(actions.more).toBe(true);
  const end = actions.items.at(-1);
  const earlier = await chroniclePage(dm, "history", {
    area: "log",
    after: { at: end.at, key: end.key },
  });
  expect(earlier.more).toBe(false);
  const changes = [...actions.items, ...earlier.items];
  expect(changes).toHaveLength(15);
  expect(new Set(changes.map((row) => row.key)).size).toBe(15);
  expect(changes.at(-1)).toMatchObject({
    actorId: "dm",
    title: "Log draft saved",
    target: form.title,
  });
  expect(sqlite.prepare("SELECT count(*) n FROM notice_events").get()?.n).toBe(
    count,
  );
});
it("06.10 protects private notes, validates targets and never copies note content into DM history", async () => {
  const dm = await signin("dm"),
    player = await signin();
  sqlite.exec(
    "UPDATE players SET role='dm' WHERE id='other'; INSERT INTO mail_npcs(id,dm_id,name) VALUES('sage','dm','Sage')",
  );
  const other = await signin("other");
  const query = { kind: "npc", search: "Sage" };
  const search = (sessionToken: string) =>
    versioned("chronicle.targets", { sessionToken, ...query });
  expect((await search(player)).status).toBe(403);
  expect((await search(other)).data.items).toEqual([]);
  const subject = (await search(dm)).data.items[0];
  expect(subject.id).toBe("sage");
  const form = {
    kind: "note",
    id: "note-1",
    sessionToken: dm,
    commandId: "save",
    expectedRevision: 0,
    title: "Secret lore",
    body: "Shadow council",
    subject,
    archived: false,
  };
  const save = (patch: object = {}) =>
    versioned("chronicle.save", { ...form, ...patch });
  expect((await save({ sessionToken: player })).status).toBe(403);
  expect((await save({ sessionToken: other })).status).toBe(409);
  expect((await save({ subject: { ...subject, name: "fake" } })).status).toBe(
    409,
  );
  expect((await save()).status).toBe(200);
  for (const extra of [{}, { versions: form.id }, { search: "Shadow" }])
    expect((await chroniclePage(other, "notes", extra)).items).toEqual([]);
  expect(
    (
      await save({
        sessionToken: other,
        commandId: "stolen",
        expectedRevision: 1,
      })
    ).status,
  ).toBe(409);
  expect((await chroniclePage(dm, "notes", { subject })).items[0].body).toBe(
    form.body,
  );
  expect(
    (await save({ expectedRevision: 1, commandId: "archive", archived: true }))
      .status,
  ).toBe(200);
  expect((await chroniclePage(dm, "notes")).items).toEqual([]);
  expect(
    (await chroniclePage(dm, "notes", { archived: true })).items[0].id,
  ).toBe(form.id);
  const rename = await call("campaign.update", {
    sessionToken: dm,
    campaignName: "Valley",
  });
  expect(rename.status).toBe(200);
  const audit = await chroniclePage(dm, "history", { search: "Valley" });
  expect(audit.items[0].title).toBe("Campaign renamed");
  expect(JSON.stringify(await chroniclePage(other, "history"))).not.toMatch(
    /Secret lore|Shadow council/,
  );
  const dir = mkdtempSync(join(tmpdir(), "dm-notes-"));
  try {
    const file = join(dir, "notes.sql");
    writeFileSync(file, dump(sqlite));
    expect(verifyBackup(file, join(dir, "ok")).tables.dm_notes.rows).toBe(2);
    const guard = sqlite
      .prepare("SELECT sql FROM sqlite_master WHERE name='dm_note_keep'")
      .get();
    sqlite.exec(
      "DROP TRIGGER dm_note_keep; DELETE FROM dm_notes WHERE revision=1; " +
        guard?.sql,
    );
    writeFileSync(file, dump(sqlite));
    expect(() => verifyBackup(file, join(dir, "broken"))).toThrow(
      /private note history/i,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
async function datesFor(
  sessionToken: string,
  filter = "all",
  after?: { at: number; key: string },
) {
  const r = await versioned("dates.list", { sessionToken, filter, after });
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  return r.data;
}
it("09.14 releases only ordinary dated adventures, once, even after downtime", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const now = Date.parse("2028-11-05T06:30:00Z");
  vi.setSystemTime(now - 1);
  const dm = await signin("dm"),
    sessionToken = await signin();
  const characterId = "player-character";
  const add = (key: string, due: string | null) =>
    sqlite
      .prepare(
        "INSERT INTO character_commitments(character_id,kind,source_id,started_at,due_at) VALUES(?,'adventure',?,'2028-11-01',?)",
      )
      .run(characterId, key, due);
  const released = (key: string) =>
    sqlite
      .prepare(
        "SELECT released_at FROM character_commitments WHERE source_id=?",
      )
      .get(key)?.released_at;
  const availability = async () =>
    (await call("character.availability", { sessionToken, characterId }, true))
      .data;
  const when = "2028-11-05T01:30:00-05:00";
  add("return1", when);
  expect((await datesFor(dm, "characters")).items).toMatchObject([
    { kind: "adventure", at: now },
  ]);
  await tick(env.DB);
  expect(released("return1")).toBeNull();
  expect(JSON.stringify(await availability())).toContain(when);
  vi.setSystemTime(now);
  await tick(env.DB);
  expect(released("return1")).toBe(when);
  expect(JSON.stringify(await availability())).not.toContain(when);
  expect((await datesFor(dm, "characters")).items).toEqual([]);
  add("return2", when);
  vi.setSystemTime(now + 3600000);
  await Promise.all([tick(env.DB), tick(env.DB)]);
  expect(released("return2")).toBe(when);
  add("undated", null);
  await tick(env.DB);
  expect(released("undated")).toBeNull();
  sqlite.exec(
    "UPDATE character_commitments SET released_at='2028-11-05' WHERE source_id='undated'",
  );
  add("scout:pending-report", when);
  await tick(env.DB);
  expect(released("scout:pending-report")).toBeNull();
  expect((await datesFor(dm, "characters")).items).toEqual([]);
});
it("09.14 projects only the next condition boundary and never replays it", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const at = Date.parse("2028-03-12T06:59:00Z");
  vi.setSystemTime(at);
  const sessionToken = await signin("dm"),
    characterId = "player-character";
  const r = await call("conditions.change", {
    sessionToken,
    characterId,
    commandId: "transition",
    expectedRevision: 0,
    sheetRevision: 1,
    change: {
      ...injury411,
      delay: 1,
      duration: 2,
      blocks: true,
      privateNote: "Private injury",
    },
  });
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  const dates = async () => (await datesFor(sessionToken, "characters")).items;
  expect(await dates()).toMatchObject([
    { kind: "condition", starts: true, at: at + 60000 },
  ]);
  vi.setSystemTime(at + 60000);
  expect(await dates()).toMatchObject([
    { kind: "condition", starts: false, at: at + 180000 },
  ]);
  expect(JSON.stringify(await dates())).not.toContain("Private injury");
  vi.setSystemTime(at + 180000);
  expect(await dates()).toEqual([]);
  await tick(env.DB);
  expect(await dates()).toEqual([]);
});
it("09.14 carries legacy field and farmland dates until the original job succeeds", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2028-02-29T14:00Z"));
  onlyPatrolOwner();
  const dm = await signin("dm");
  sqlite.exec(`UPDATE records SET data=json_set(data,'$.fieldCapacity',4,'$.fieldExpansionCompletesAt','2028-02-29T14:00:01Z') WHERE id='hex-0';
    UPDATE records SET data=json_set(data,'$.farmlandSettlementHexId','hex-0','$.farmlandCompletesAt','2028-02-29T14:00:02Z') WHERE id='hex-1'`);
  const list = async () => datesFor(dm, "projects");
  expect((await list()).items).toMatchObject([
    {
      kind: "project",
      title: "Field expansion",
      at: Date.now() + 1000,
      review: false,
    },
    { title: "Farmland development", at: Date.now() + 2000, review: false },
  ]);
  vi.setSystemTime(Date.now() + 2000);
  expect((await list()).attention).toBe(2);
  expect(jobRecord("hex", "hex-0").fieldCapacity).toBe(4);
  await tick(env.DB);
  await tick(env.DB);
  expect((await list()).items).toEqual([]);
  expect(jobRecord("hex", "hex-0").fieldCapacity).toBe(16);
});
it("06.9 keeps reminders private, retryable and versioned across snoozing and completion", async () => {
  const dm = await signin("dm"),
    player = await signin();
  sqlite.exec("UPDATE players SET role='dm' WHERE id='other'");
  const other = await signin("other");
  const create = {
    id: "rem-1",
    commandId: "create-1",
    sessionToken: dm,
    operation: "save",
    expectedVersion: 0,
    title: "Private council",
    note: "DM eyes only",
    dueMs: Date.now() + 600000,
  };
  const write = (overrides = {}) =>
    versioned("dates.reminder", { ...create, ...overrides });
  const before = sqlite.prepare("SELECT count(*) n FROM notice_events").get();
  expect(
    (await versioned("dates.list", { sessionToken: player, filter: "all" }))
      .status,
  ).toBe(403);
  expect(
    (await versioned("dates.list", { sessionToken: dm, filter: "finance" }))
      .status,
  ).toBe(400);
  expect(
    (
      await versioned("dates.list", {
        sessionToken: dm,
        filter: "all",
        after: { at: 0, key: "a" },
      })
    ).status,
  ).toBe(400);
  expect((await write({ sessionToken: player })).status).toBe(403);
  expect((await write({ title: " " })).status).toBe(400);
  expect((await write({ dueMs: 1 })).status).toBe(400);
  const saved = await write();
  expect(saved.status, JSON.stringify(saved.data)).toBe(200);
  expect((await write()).data).toEqual(saved.data);
  expect((await write({ title: "another" })).status).toBe(409);
  expect((await datesFor(other)).items).toEqual([]);
  expect(
    (await write({ sessionToken: other, expectedVersion: 1 })).status,
  ).toBe(409);
  expect((await datesFor(dm, "reminders")).items[0].reminder.note).toBe(
    create.note,
  );
  const clock = vi.spyOn(Date, "now").mockReturnValue(create.dueMs + 1);
  try {
    const page = await datesFor(dm, "attention");
    expect(page.attention).toBe(1);
    expect(page.items).toMatchObject([{ kind: "reminder", at: create.dueMs }]);
    expect((await write()).data).toEqual(saved.data);
  } finally {
    clock.mockRestore();
  }
  const postponed = {
    expectedVersion: 1,
    commandId: "move",
    dueMs: create.dueMs + 1000,
  };
  expect((await write(postponed)).status).toBe(200);
  expect((await write({ ...postponed, commandId: "stale" })).status).toBe(409);
  const done = {
    id: create.id,
    operation: "done",
    expectedVersion: 2,
    sessionToken: dm,
    commandId: "done",
  };
  expect(
    (await versioned("dates.reminder", { ...done, sessionToken: other }))
      .status,
  ).toBe(409);
  for (let n = 0; n < 2; n++)
    expect((await versioned("dates.reminder", done)).status).toBe(200);
  expect((await datesFor(dm)).items).toEqual([]);
  expect(
    (await write({ expectedVersion: 3, commandId: "reopen" })).status,
  ).toBe(409);
  expect(sqlite.prepare("SELECT count(*) n FROM dm_reminders").get()?.n).toBe(
    3,
  );
  const dir = mkdtempSync(join(tmpdir(), "dates-"));
  try {
    const file = join(dir, "reminders.sql");
    writeFileSync(file, dump(sqlite));
    expect(verifyBackup(file, join(dir, "ok")).tables.dm_reminders.rows).toBe(
      3,
    );
    const guard = sqlite
      .prepare("SELECT sql FROM sqlite_master WHERE name='dm_reminder_keep'")
      .get();
    sqlite.exec(
      "DROP TRIGGER dm_reminder_keep; DELETE FROM dm_reminders WHERE version=2; " +
        guard?.sql,
    );
    writeFileSync(file, dump(sqlite));
    expect(() => verifyBackup(file, join(dir, "broken"))).toThrow(
      /reminder history/i,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  expect(sqlite.prepare("SELECT count(*) n FROM notice_events").get()).toEqual(
    before,
  );
  expect(sqlite.prepare("SELECT count(*) n FROM mail_messages").get()?.n).toBe(
    0,
  );
});
it("06.9 uses one calendar cursor across ties, blocked events, mail and reminders without exposing player schedules", async () => {
  const dm = await signin("dm"),
    player = await signin(),
    at = Date.now() + 3600000;
  const schedule = queuedEvent(dm, "event-dates", {
    timing: { firstMs: at, zone: "UTC" },
  });
  expect((await versioned("rulings.save", schedule)).status).toBe(200);
  for (const [sessionToken, from, to, subject] of [
    [
      dm,
      { voice: "dm" },
      { playerId: "player", characterId: "player-character" },
      "Duke letter",
    ],
    [
      player,
      { voice: "character", characterId: "player-character" },
      { dm: true },
      "Hidden player letter",
    ],
  ]) {
    const mail = await versioned("mail.send", {
      sessionToken,
      from,
      to,
      subject,
      body: "Hidden body",
      releaseMs: at,
      commandId: crypto.randomUUID(),
    });
    expect(mail.status, JSON.stringify(mail.data)).toBe(200);
  }
  for (let i = 0; i < 16; i++) {
    const id = "rem-" + i;
    expect(
      (
        await versioned("dates.reminder", {
          sessionToken: dm,
          id,
          commandId: id,
          operation: "save",
          expectedVersion: 0,
          title: "Appointment",
          note: "",
          dueMs: at,
        })
      ).status,
    ).toBe(200);
  }
  const page = await datesFor(dm);
  expect(page.items).toHaveLength(12);
  expect(page.more).toBe(true);
  const { key } = page.items.at(-1);
  const next = await datesFor(dm, "all", { at, key });
  expect(next.more).toBe(false);
  const all = [...page.items, ...next.items];
  expect(new Set(all.map((i) => i.key)).size).toBe(18);
  expect(all.every((i) => i.at === at)).toBe(true);
  expect(JSON.stringify(all)).not.toMatch(/Hidden|Secret|DM only|Pay the toll/);
  expect((await datesFor(dm, "mail")).items).toMatchObject([
    { subject: "Duke letter" },
  ]);
  expect((await datesFor(dm, "events")).items).toMatchObject([
    { event: { title: "Toll", blocked: false } },
  ]);
  expect((await datesFor(dm, "attention")).items).toEqual([]);
  sqlite.exec("UPDATE characters SET active=0 WHERE id='player-character'");
  const blocked = await datesFor(dm, "attention");
  expect(blocked.attention).toBe(1);
  expect(blocked.items[0].event.blocked).toBe(true);
});
it("06.9 displays saved orders, scouting, commitments and timed effects without running jobs or revealing mission results", async () => {
  const sessionToken = await signin("dm"),
    characterId = "player-character";
  const now = Date.now(),
    past = new Date(now - 5000).toISOString(),
    future = new Date(now + 60000).toISOString();
  const add = (kind: string, id: string, status: string) =>
    sqlite
      .prepare(
        "INSERT INTO records(kind,id,character_id,territory_id,updated_at,data) VALUES(?,?,'player-character','territory','now',?)",
      )
      .run(
        kind,
        id,
        JSON.stringify({
          status,
          hexNumber: 5,
          objective: "Visit the ford",
          missionLocation: "Ford",
          men: 4,
          missionOutcome: "Unrevealed",
          additionalNotes: "Private orders",
          startsAt: past,
          completesAt: future,
        }),
      );
  add("scouting", "scout", "active");
  add("scouting", "done", "completed");
  add("custom", "march", "scheduled");
  add("custom", "old", "cancelled");
  const condition = await call("conditions.change", {
    sessionToken,
    characterId,
    expectedRevision: 0,
    sheetRevision: 1,
    commandId: "injury",
    change: {
      ...injury411,
      delay: 2,
      duration: 10,
      privateNote: "Private injury",
    },
  });
  expect(condition.status, JSON.stringify(condition.data)).toBe(200);
  sqlite
    .prepare(
      "INSERT INTO character_commitments(character_id,kind,source_id,started_at,due_at) VALUES(?,'adventure','trip','2020-01-01',?)",
    )
    .run(characterId, past);
  const page = await datesFor(sessionToken);
  expect(page.attention).toBe(2);
  expect(page.items).toHaveLength(4);
  expect(
    (await datesFor(sessionToken, "attention")).items.map((x: any) => x.kind),
  ).toEqual(["adventure", "order"]);
  expect(JSON.stringify(page)).not.toMatch(/Unrevealed|Private/);
  expect((await datesFor(sessionToken, "characters")).items).toMatchObject([
    { kind: "adventure" },
    { kind: "condition", starts: true },
  ]);
  const missions = await datesFor(sessionToken, "missions");
  expect(missions.items).toMatchObject([
    { kind: "order", starts: true, returnMs: now + 60000 },
    { kind: "scouting", at: now + 60000 },
  ]);
  expect(
    sqlite
      .prepare(
        "SELECT count(*) n FROM character_commitments WHERE released_at IS NULL",
      )
      .get()?.n,
  ).toBe(1);
  sqlite.exec(
    "UPDATE records SET data=json_set(data,'$.status','active') WHERE id='march'; UPDATE records SET data=json_set(data,'$.status','completed') WHERE id='scout'",
  );
  expect((await datesFor(sessionToken, "missions")).items).toMatchObject([
    { kind: "order", starts: false, at: now + 60000 },
  ]);
});
it("09.15 revises a private question once, without changing its dates, exposing notes or sending early", async () => {
  const sessionToken = await signin("dm"),
    player = await signin(),
    id = "event-dm-edit";
  const q = queuedEvent(sessionToken, id, { choices: ["Hide", "Run"] });
  expect((await versioned("rulings.save", q)).status).toBe(200);
  const list = async () =>
    (await versioned("events.list", { sessionToken, id })).data.events[0];
  const before = await list();
  const content = {
    ...before.preview.content,
    title: "A new road",
    choices: ["Left", "Right"],
  };
  content.outcomes[0].outcome = "Choose a road";
  expect(JSON.stringify(content)).not.toMatch(/Secret|DM only/);
  const change = {
    sessionToken,
    id,
    commandId: crypto.randomUUID(),
    operation: "edit",
    expectedVersion: 1,
    content,
  };
  expect(
    (await versioned("events.change", { ...change, sessionToken: player }))
      .status,
  ).toBe(403);
  expect(
    (
      await versioned("events.change", {
        ...change,
        content: { ...content, choices: ["Left", "left"] },
      })
    ).status,
  ).toBe(400);
  const save = await versioned("events.change", change);
  expect(save.status, JSON.stringify(save.data)).toBe(200);
  expect((await versioned("events.change", change)).status).toBe(409);
  expect(await list()).toMatchObject({
    version: 2,
    dueMs: before.dueMs,
    preview: { content },
  });
  expect(
    (await versioned("mail.inbox", { sessionToken: player })).data.items,
  ).toHaveLength(0);
  expect(
    (
      await versioned("events.change", {
        sessionToken,
        id,
        operation: "now",
        expectedVersion: 2,
      })
    ).status,
  ).toBe(200);
  const msg = (await versioned("mail.inbox", { sessionToken: player })).data
    .items[0];
  expect(JSON.stringify(msg)).toContain("A new road");
  expect(
    (await versioned("events.change", { ...change, expectedVersion: 3 }))
      .status,
  ).toBe(409);
  expect(
    sqlite
      .prepare(
        "SELECT action FROM dm_actions WHERE reference=? ORDER BY seq DESC LIMIT 1",
      )
      .get(id)?.action,
  ).toBe("Scheduled content edited");
});
it("06.3a scheduled questions stay private until released, then a response opens a ruling", async () => {
  const dm = await signin("dm"),
    player = await signin();
  const q = queuedEvent(dm, "event-question", { choices: ["Agree", "Refuse"] });
  expect(
    (await versioned("rulings.save", { ...q, sessionToken: player })).status,
  ).toBe(403);
  expect(
    (
      await versioned("rulings.save", {
        ...q,
        schedule: { ...q.schedule, choices: ["Same", "same"] },
      })
    ).status,
  ).toBe(400);
  const saved = await versioned("rulings.save", q);
  expect(saved.status, JSON.stringify(saved.data)).toBe(200);
  expect((await versioned("rulings.save", q)).data).toEqual(saved.data);
  expect(
    (await versioned("events.list", { sessionToken: player })).status,
  ).toBe(403);
  const list = await versioned("events.list", { sessionToken: dm });
  expect(list.data.events).toMatchObject([{ kind: "question", version: 1 }]);
  expect(JSON.stringify(list.data)).not.toMatch(/Secret|Agree|Pay the toll/);
  expect((await dmPage(dm)).counts).toMatchObject({ ruling: 0, waiting: 0 });
  expect(
    (await versioned("mail.inbox", { sessionToken: player })).data.items,
  ).toHaveLength(0);
  const change = {
    sessionToken: dm,
    id: q.record.id,
    expectedVersion: 1,
    operation: "now",
  };
  expect(
    (await versioned("events.change", { ...change, sessionToken: player }))
      .status,
  ).toBe(403);
  const result = await versioned("events.change", change);
  expect(result.status, JSON.stringify(result.data)).toBe(200);
  expect((await versioned("events.change", change)).status).toBe(409);
  const letter = (await versioned("mail.inbox", { sessionToken: player })).data
    .items[0];
  const thread = await versioned("mail.thread", {
    sessionToken: player,
    threadId: letter.threadId,
  });
  expect(thread.data.decision.choices).toEqual(["Agree", "Refuse"]);
  expect(JSON.stringify(thread.data)).not.toMatch(/Secret|DM only/);
  expect((await dmPage(dm)).counts.waiting).toBe(1);
  expect(
    (
      await versioned("mail.decide", {
        sessionToken: player,
        threadId: letter.threadId,
        messageId: letter.messageId,
        choice: 0,
        commandId: "accept",
      })
    ).status,
  ).toBe(200);
  expect((await dmPage(dm)).counts).toMatchObject({ ruling: 1, waiting: 0 });
  expect((await chroniclePage(dm, "drafts")).items).toEqual([]);
  const actions = await chroniclePage(dm, "history", { area: "events" });
  expect(actions.items).toContainEqual(
    expect.objectContaining({ title: "Scheduled question sent manually" }),
  );
  expect(JSON.stringify(actions)).not.toMatch(
    /Secret|DM only|Agree|Pay the toll/,
  );
});
it("09.15 changes individual outcomes and bills for remaining repeats only and rejects stale edits", async () => {
  const { b } = await paymentSetup(),
    sessionToken = await signin("dm"),
    id = "event-revised-group";
  const repeat = { every: 1, unit: "month" };
  const q = queuedEvent(sessionToken, id, {
    timing: { firstMs: Date.now() + 3600000, zone: "America/New_York", repeat },
  });
  const fee = {
    coins: { gp: 2, pp: 0, sp: 0, cp: 0 },
    payee: "Remove from play",
    destination: null,
  };
  const others = [
    {
      characterId: b.characterId,
      playerId: "other",
      outcome: "First result",
      fee,
    },
  ];
  expect(
    (await versioned("rulings.save", { ...q, record: { ...q.record, others } }))
      .status,
  ).toBe(200);
  const change = (expectedVersion: number, content?: object) =>
    versioned("events.change", {
      sessionToken,
      id,
      commandId: crypto.randomUUID(),
      expectedVersion,
      operation: content ? "edit" : "now",
      content,
    });
  const list = async () =>
    (await versioned("events.list", { sessionToken, id })).data.events[0];
  expect((await change(1)).status).toBe(200);
  const next = await list(),
    content = next.preview.content;
  expect(
    (await change(2, { ...content, outcomes: content.outcomes.slice(1) }))
      .status,
  ).toBe(409);
  content.outcomes[1].effect = { hp: 1, xp: 0, slot: 1 };
  expect((await change(2, content)).status).toBe(409);
  delete content.outcomes[1].effect;
  content.outcomes[0].outcome = "Revised first";
  content.outcomes[1].outcome = "Revised second";
  content.outcomes[1].fee.coins.gp = 7;
  const saved = await change(2, content);
  expect(saved.status, JSON.stringify(saved.data)).toBe(200);
  expect(await list()).toMatchObject({
    dueMs: next.dueMs,
    timing: next.timing,
    preview: { content },
    version: 3,
  });
  expect(sqlite.prepare("SELECT count(*) n FROM obligations").get()?.n).toBe(1);
  expect((await change(2, content)).status).toBe(409);
  expect((await change(3)).status).toBe(200);
  expect(
    sqlite
      .prepare(
        "SELECT outcome,json_extract(fee,'$.coins.gp') gp FROM ruling_events WHERE published=1 AND character_id=? ORDER BY rowid",
      )
      .all(b.characterId),
  ).toMatchObject([
    { outcome: "First result", gp: 2 },
    { outcome: "Revised second", gp: 7 },
  ]);
  expect(
    sqlite.prepare("SELECT position FROM event_schedules WHERE id=?").get(id)
      ?.position,
  ).toBe(2);
  sqlite
    .prepare("UPDATE event_schedules SET version=version+1,due_ms=1 WHERE id=?")
    .run(id);
  expect((await change(5, content)).status).toBe(409);
});
it("06.3a catches up every missed payment once despite simultaneous jobs and refreshes", async () => {
  const { a } = await paymentSetup(),
    dm = await signin("dm");
  const q = queuedEvent(dm, "event-fee");
  const fee = {
    coins: { pp: 0, gp: 2, sp: 0, cp: 0 },
    destination: null,
    payee: "Remove from play",
  };
  const result = await versioned("rulings.save", {
    ...q,
    record: { ...q.record, fee },
  });
  expect(result.status, JSON.stringify(result.data)).toBe(200);
  expect(await notices(a.base.sessionToken)).toHaveLength(0);
  const n = (table: string) =>
    sqlite.prepare("SELECT count(*) n FROM " + table).get()!.n;
  expect(n("obligations")).toBe(0);
  const timing = {
    firstMs: Date.parse("2026-01-01T12:00Z"),
    zone: "UTC",
    repeat: { unit: "day", every: 2, end: "2026-01-11" },
  };
  sqlite
    .prepare("UPDATE event_schedules SET timing=?,due_ms=?,version=version+1")
    .run(JSON.stringify(timing), timing.firstMs);
  await Promise.all([releaseDueEvents(env.DB), releaseDueEvents(env.DB, true)]);
  await releaseDueEvents(env.DB);
  expect(n("event_releases")).toBe(6);
  expect(n("obligations")).toBe(6);
  expect(await notices(a.base.sessionToken)).toHaveLength(6);
  expect((await a.read()).data.balance.gp).toBe(12);
  expect(
    (await versioned("events.list", { sessionToken: dm })).data.events,
  ).toEqual([]);
});
it("06.3a isolates a rejected delivery and drains a long backlog in order across checks", async () => {
  const dm = await signin("dm");
  for (const id of ["event-bad", "event-good"]) {
    const q = queuedEvent(dm, id, { choices: ["Yes", "No"] });
    q.record.title = id;
    expect((await versioned("rulings.save", q)).status).toBe(200);
  }
  const timing = {
    firstMs: Date.parse("2020-01-01T12:00Z"),
    zone: "UTC",
    repeat: { unit: "week", every: 1, end: "2020-04-08" },
  };
  sqlite
    .prepare("UPDATE event_schedules SET timing=?,due_ms=?,version=version+1")
    .run(JSON.stringify(timing), timing.firstMs);
  sqlite.exec(`CREATE TRIGGER reject_audience BEFORE INSERT ON mail_threads
    WHEN NEW.subject='event-bad' BEGIN SELECT raise(ABORT,'Invalid or closed audience'); END;`);
  expect(
    (
      await versioned("events.change", {
        sessionToken: dm,
        id: "event-good",
        expectedVersion: 2,
        operation: "reschedule",
        timing: { firstMs: Date.now() + 3600000, zone: "UTC" },
      })
    ).status,
  ).toBe(409);
  await releaseDueEvents(env.DB);
  expect(
    sqlite
      .prepare("SELECT position FROM event_schedules WHERE id='event-good'")
      .get()?.position,
  ).toBe(11);
  await releaseDueEvents(env.DB);
  await releaseDueEvents(env.DB);
  const releases = sqlite
    .prepare("SELECT id,due_ms,reference FROM event_releases ORDER BY version")
    .all();
  expect(releases.map((r) => r.due_ms)).toEqual(
    Array.from({ length: 15 }, (_, i) => timing.firstMs + i * 7 * 86400000),
  );
  expect(new Set(releases.map((r) => r.reference)).size).toBe(15);
  expect(releases.every((r) => r.id === "event-good")).toBe(true);
  expect((await dmPage(dm)).counts.waiting).toBe(15);
  expect(
    (await versioned("events.list", { sessionToken: dm })).data.events,
  ).toMatchObject([{ id: "event-bad", blocked: true }]);
});
it("06.3a protects rescheduling and cancellation, and never redirects a queued event after ownership changes", async () => {
  const dm = await signin("dm");
  const q = queuedEvent(dm, "event-date");
  const m = { id: q.record.id, sessionToken: dm, expectedVersion: 1 };
  expect((await versioned("rulings.save", q)).status).toBe(200);
  const timing = {
    firstMs: Date.now() + 7200000,
    zone: "UTC",
    repeat: { every: 2, unit: "month" },
  };
  expect(
    (
      await versioned("events.change", {
        ...m,
        operation: "reschedule",
        timing,
      })
    ).status,
  ).toBe(200);
  expect(
    (await versioned("events.change", { ...m, operation: "cancel" })).status,
  ).toBe(409);
  expect(
    (await versioned("events.list", { sessionToken: dm, id: m.id })).data
      .events[0].dueMs,
  ).toBe(timing.firstMs);
  sqlite.exec(
    "UPDATE characters SET player_id='other' WHERE id='player-character';UPDATE event_schedules SET due_ms=1,version=version+1",
  );
  await releaseDueEvents(env.DB);
  expect(
    (await versioned("events.list", { sessionToken: dm })).data.events[0]
      .blocked,
  ).toBe(true);
  expect(
    (
      await versioned("events.change", {
        ...m,
        expectedVersion: 4,
        operation: "now",
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await versioned("events.change", {
        ...m,
        expectedVersion: 4,
        operation: "cancel",
      })
    ).status,
  ).toBe(200);
  expect(
    (await versioned("events.list", { sessionToken: dm })).data.events,
  ).toHaveLength(0);
  expect(sqlite.prepare("SELECT * FROM event_releases").all()).toHaveLength(0);
});
async function dmPage(sessionToken: string, filter = "all", after?: object) {
  const result = await versioned("decisions.list", {
    sessionToken,
    filter,
    after,
  });
  expect(result.status, JSON.stringify(result.data)).toBe(200);
  return result.data;
}
it("06.3 pages by original date and ID, filters at the source and excludes other DMs and inactive PCs", async () => {
  const sessionToken = await signin("dm"),
    player = await signin();
  expect(
    (await versioned("decisions.list", { sessionToken: player, filter: "all" }))
      .status,
  ).toBe(403);
  for (const input of [
    { filter: "ordinary" },
    { filter: "training", after: null },
    { filter: "all", after: { key: "x", at: -1 } },
  ])
    expect(
      (await versioned("decisions.list", { sessionToken, ...input })).status,
    ).toBe(400);
  for (let i = 0; i < 9; i++) {
    const record = {
      id: "event-" + i,
      revision: 0,
      title: "Gate " + i,
      characterId: "player-character",
      playerId: "player",
      answerId: null,
      notes: "secret",
      situation: "private",
      outcome: "pending",
      fee: null,
      location: "",
    };
    const result = await versioned("rulings.save", {
      sessionToken,
      record,
      commandId: "draft-" + i,
      publish: false,
    });
    expect(result.status, JSON.stringify(result.data)).toBe(200);
  }
  const first = await dmPage(sessionToken);
  expect(first.items).toHaveLength(6);
  expect(first.more).toBe(true);
  expect(first.counts.ruling).toBe(9);
  expect(JSON.stringify(first)).not.toMatch(/secret|private/);
  const { at, key } = first.items.at(-1);
  const second = await dmPage(sessionToken, "ruling", { at, key });
  expect(second.more).toBe(false);
  expect(
    new Set([...first.items, ...second.items].map((i) => i.key)).size,
  ).toBe(9);
  expect((await dmPage(sessionToken, "training")).items).toEqual([]);
  expect(
    (
      await versioned("rulings.list", {
        sessionToken,
        state: "needs",
        offset: 0,
        matterId: second.items[1].matterId,
      })
    ).data.items,
  ).toHaveLength(1);
  sqlite.exec("UPDATE players SET role='dm' WHERE id='other'");
  expect((await dmPage(await signin("other"))).items).toEqual([]);
  sqlite.exec("UPDATE characters SET active=0 WHERE id='player-character'");
  expect((await dmPage(sessionToken)).items).toEqual([]);
});
it("06.3 tracks each course separately from sheet changes even during withdrawal and replacement", async () => {
  const { dm, request, ok, approve } = await trainingFixture();
  await ok({ kind: "start", slot: 1, amount: 2001 });
  const first = (await ok(request)).state.requests[0].id;
  const page = await dmPage(dm);
  expect(page.counts).toEqual({
    review: 1,
    correction: 0,
    training: 1,
    ruling: 0,
    waiting: 0,
    replies: 0,
  });
  expect(page.items.map((r: any) => r.at)).toEqual(
    page.items.map((r: any) => r.at).sort((a: number, b: number) => a - b),
  );
  expect(page.items.find((r: any) => r.kind === "training")).toMatchObject({
    courseId: first,
    level: 1,
    label: "Fighter",
  });
  await ok({ kind: "remove", slot: 1, amount: 1 });
  expect((await dmPage(dm)).counts.training).toBe(0);
  await ok({ kind: "award", amount: 1 });
  const next = (await ok(request)).state.requests[0].id;
  expect((await dmPage(dm, "training")).items[0].courseId).toBe(next);
  await ok(approve(next), dm);
  expect((await dmPage(dm)).counts).toMatchObject({ review: 1, training: 0 });
});
it("06.2b 06.3 queues only delivered decisions, protects drafts, rejects stale approvals and delivers once", async () => {
  const sessionToken = await signin("dm"),
    player = await signin(),
    characterId = "player-character";
  const list = (state: string, token = sessionToken) =>
    versioned("rulings.list", { sessionToken: token, state, offset: 0 });
  const save = (
    record: any,
    publish: boolean,
    commandId: string,
    token = sessionToken,
  ) =>
    versioned("rulings.save", {
      sessionToken: token,
      record,
      publish,
      commandId,
    });
  expect((await list("needs", player)).status).toBe(403);
  const letter = await versioned("mail.send", {
    sessionToken,
    commandId: "offer",
    subject: "Toll",
    body: "Choose",
    from: { voice: "mask", name: "Keeper", title: "Gate" },
    to: { playerId: "player", characterId },
    choices: ["Pay", "Negotiate"],
  });
  expect(letter.status, JSON.stringify(letter.data)).toBe(200);
  await couriersArrive(sqlite, env.DB);
  const pending = (await list("waiting")).data.items[0];
  expect((await dmPage(sessionToken)).counts).toMatchObject({
    waiting: 1,
    ruling: 0,
  });
  expect(pending).toMatchObject({ title: "Toll", characterId, response: null });
  expect(
    (await save({ ...pending, outcome: "Too soon" }, true, "early")).status,
  ).toBe(409);
  expect(
    (
      await versioned("mail.decide", {
        sessionToken: player,
        threadId: letter.data.threadId,
        messageId: letter.data.messageId,
        choice: 1,
        commandId: "answer",
      })
    ).status,
  ).toBe(200);
  const answer = (await list("needs")).data.items[0];
  const thread = async (token: string) =>
    (
      await versioned("mail.thread", {
        sessionToken: token,
        threadId: letter.data.threadId,
      })
    ).data.decision;
  expect((await thread(sessionToken)).ruling).toBe("needs");
  expect(await thread(player)).not.toHaveProperty("ruling");
  expect((await dmPage(sessionToken)).items[0].matterId).toBe(answer.id);
  expect(answer.response).toBe("Negotiate");
  expect((await list("waiting")).data.items).toHaveLength(0);
  const draft = {
    ...answer,
    notes: "referee secret",
    outcome: "Travel freely",
  };
  expect((await save(draft, false, "draft", player)).status).toBe(403);
  expect((await save(draft, false, "draft")).status).toBe(200);
  expect(await notices(player)).toHaveLength(0);
  expect((await save(draft, true, "stale")).status).toBe(409);
  const fresh = (await list("needs")).data.items[0];
  expect(fresh.notes).toBe("referee secret");
  const sent = await Promise.all([
    save(fresh, true, "publish"),
    save(fresh, true, "retry"),
  ]);
  expect(sent.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(
    (await save(fresh, true, sent[0].status === 200 ? "publish" : "retry"))
      .status,
  ).toBe(200);
  expect((await list("needs")).data.items).toHaveLength(0);
  expect((await list("resolved")).data.items[0].state).toBe("resolved");
  expect((await thread(sessionToken)).ruling).toBe("resolved");
  expect((await dmPage(sessionToken)).items).toHaveLength(0);
  const received = await notices(player);
  expect(received).toHaveLength(1);
  expect(await noticeText(player, received[0])).toBe("Travel freely");
  expect((await liveNotice(player, received[0])).kind).toBe("info");
  expect(JSON.stringify(await notices(await signin("other")))).not.toContain(
    "Toll",
  );
});
it.each([
  [true, false],
  [false, false],
  [true, true],
  [false, true],
])(
  "06.2b 06.3a player confirms a ruling from owned funds with one debit, no overdraft, removed=%s, scheduled=%s",
  async (removed, scheduled) => {
    const { a, initial, body, receiver, read, treasury } = await paymentSetup();
    const dm = await signin("dm"),
      token = a.base.sessionToken;
    const coins = { pp: 0, gp: 0, sp: 10, cp: 0 };
    const record = {
      id: "event-road",
      revision: 0,
      title: "Road toll",
      situation: "Toll gate",
      location: "3B",
      outcome: "The guard agrees.",
      notes: "hidden",
      playerId: "player",
      characterId: a.base.characterId,
      answerId: null,
      fee: {
        coins,
        destination: removed ? null : receiver.accountId,
        payee: removed ? "Remove from play" : "Test other",
      },
    };
    const schedule = scheduled
      ? { timing: { firstMs: Date.now() + 3600000, zone: "UTC" } }
      : undefined;
    const send = () =>
      versioned("rulings.save", {
        sessionToken: dm,
        commandId: "once",
        publish: true,
        record,
        schedule,
      });
    const result = await send();
    expect(result.status, JSON.stringify(result.data)).toBe(200);
    expect((await send()).data).toEqual(result.data);
    if (scheduled) {
      expect(await notices(token)).toHaveLength(0);
      sqlite.exec("UPDATE event_schedules SET due_ms=1,version=version+1");
      await releaseDueEvents(env.DB);
      expect((await send()).data).toEqual(result.data);
      expect(
        (await versioned("events.list", { sessionToken: dm })).data.events,
      ).toHaveLength(0);
    }
    const messages = (await notices(token)).filter(
      (m) => m.subject === record.title,
    );
    expect(messages).toHaveLength(1);
    expect(await noticeText(token, messages[0])).toContain("10 sp");
    expect(await noticeText(token, messages[0])).not.toContain("hidden");
    const bill = (await liveNotice(token, messages[0])).bill;
    expect(bill).toMatchObject({
      status: "open",
      ruling: true,
      remaining: coins,
    });
    expect((await a.read()).data.balance).toEqual(initial.balance);
    const pay = (
      sourceId: string,
      sourceRevision: number,
      commandId: string,
      changes = {},
    ) =>
      call("finance.obligation", {
        ...a.base,
        accountId: initial.accountId,
        sourceId,
        sourceRevision,
        commandId,
        obligationId: bill.id,
        revision: 1,
        kind: "pay",
        coins,
        party: bill.party,
        ...changes,
      });
    expect((await pay(receiver.accountId, 2, "wrong")).status).toBe(403);
    expect((await pay(body.sourceId, 2, "short")).status).not.toBe(200);
    expect((await liveNotice(token, messages[0])).bill.status).toBe("open");
    const income = await a.post(1, "income", { coin: "sp", amount: 10 });
    expect(income.status).toBe(200);
    const funded = await a.post(2, "deposit", {
      coin: "sp",
      amount: 10,
      territoryId: "territory",
    });
    expect(funded.status, JSON.stringify(funded.data)).toBe(200);
    const source = funded.data.accounts.find((x: any) => x.id === treasury.id);
    const paid = await pay(source.id, source.revision, "settle");
    expect(paid.status, JSON.stringify(paid.data)).toBe(200);
    expect((await pay(source.id, source.revision, "settle")).status).toBe(200);
    expect((await pay(source.id, source.revision, "second")).status).toBe(409);
    expect((await liveNotice(token, messages[0])).bill.status).toBe("settled");
    expect((await read()).balance.sp).toBe(removed ? 0 : 10);
    expect(
      paid.data.accounts.find((x: any) => x.id === treasury.id).balance.sp,
    ).toBe(0);
  },
);
async function notices(sessionToken: string) {
  const r = await call("mail.inbox", { sessionToken });
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  return r.data.items.filter((x: any) => x.kind === "notice") as {
    subject: string;
    messageId: number;
    threadId: string;
    delivery: { read: boolean; version: number };
  }[];
}
async function noticeText(sessionToken: string, n: { threadId: string }) {
  const r = await call("mail.thread", { sessionToken, threadId: n.threadId });
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  return r.data.messages[0].body as string;
}
async function liveNotice(
  sessionToken: string,
  n: { threadId: string; messageId: number },
) {
  const r = await call("mail.notice", {
    sessionToken,
    messageId: n.messageId,
    threadId: n.threadId,
  });
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  return r.data.status;
}
it("05.7 binds a notice to its delivery and follows only that debt after archive, payment and a stale retry", async () => {
  const { debtor, creditor, decide, pay, obligationId } = await debtSetup();
  const sessionToken = debtor.sessionToken;
  const n = (await notices(sessionToken))[0];
  const query = { sessionToken, messageId: n.messageId, threadId: n.threadId };
  for (const change of [
    { sessionToken: creditor.sessionToken },
    { sessionToken: await signin("dm") },
    { threadId: "wrong" },
    { messageId: n.messageId + 1 },
  ])
    expect((await call("mail.notice", { ...query, ...change })).status).toBe(
      404,
    );
  expect((await call("mail.notice", { ...query, obligationId })).status).toBe(
    400,
  );
  expect(await liveNotice(sessionToken, n)).toMatchObject({
    kind: "bill",
    bill: { id: obligationId, revision: 0, owed: true, status: "pending" },
  });
  expect((await notices(sessionToken))[0].delivery.read).toBe(false);
  expect(
    (
      await call("mail.change", {
        sessionToken,
        messageId: n.messageId,
        field: "archived",
        on: true,
        expectedVersion: 1,
      })
    ).status,
  ).toBe(200);
  expect((await decide("approve", 0)).status).toBe(200);
  expect((await decide("reject", 0)).status).toBe(409);
  expect((await pay(4)).status).toBe(200);
  expect((await liveNotice(sessionToken, n)).bill).toMatchObject({
    status: "open",
    remaining: { gp: 6 },
    revision: 2,
  });
  expect(
    (
      await liveNotice(
        creditor.sessionToken,
        (await notices(creditor.sessionToken))[0],
      )
    ).bill.owed,
  ).toBe(false);
  expect((await pay(6)).status).toBe(409);
  expect((await pay(6, 2)).status).toBe(200);
  expect((await liveNotice(sessionToken, n)).bill).toMatchObject({
    status: "settled",
    remaining: { gp: 0 },
  });
});
it("05.6 05.7 groups a course and bill, preserves cancellations, and credits only the PC trainer once", async () => {
  const { base, b, dm, body, request, ok, approve, charge, status } =
    await trainingFixture();
  await ok({ kind: "start", slot: 1, amount: 1999 });
  await ok({ kind: "award", amount: 5 });
  const id = (await ok(request)).state.requests[0].id;
  expect((await notices(dm)).map((n) => n.subject)).toEqual([
    "Training requested · Test player",
    "Sheet review · Test player",
  ]);
  const dmNotice = (await notices(dm))[0];
  expect(await liveNotice(dm, dmNotice)).toMatchObject({
    kind: "training",
    courseId: id,
    state: "pending",
  });
  const approval = await body(approve(id), dm);
  const r = await call("progress.change", approval);
  expect(r.status).toBe(200);
  expect((await call("progress.change", approval)).status).toBe(200);
  const student = base.sessionToken;
  const mail = await notices(student);
  expect(mail.map((n) => n.subject)).toEqual([
    "Training approved",
    "XP cap reached",
  ]);
  const text = await noticeText(student, mail[0]);
  expect(await liveNotice(student, mail[0])).toMatchObject({
    kind: "training",
    courseId: id,
    state: "active",
    bill: { remaining: { gp: 10 } },
  });
  expect((await liveNotice(student, mail[1])).kind).toBe("xp");
  expect(text).toContain("10 gp");
  expect(text).toContain(approve(id).day);
  expect(text).toContain("Test other");
  expect((await notices(student))[0].delivery.read).toBe(false);
  expect(await notices(b.sessionToken)).toHaveLength(0);
  const bill = r.data.bills[0];
  expect((await charge(bill.id, 4)).status).toBe(200);
  expect((await notices(b.sessionToken)).map((n) => n.subject)).toEqual([
    "Partial payment received",
  ]);
  await ok({ kind: "cancel", id, billRevision: 2 });
  expect((await notices(dm))[0].subject).toContain("Training canceled");
  expect((await status()).bills[0].due).toBe(6);
  for (const [token, entry] of [
    [dm, dmNotice],
    [student, mail[0]],
  ] as const)
    expect(await liveNotice(token, entry)).toMatchObject({
      state: "canceled",
      bill: { remaining: { gp: 6 }, status: "open" },
    });
  await ok(
    {
      kind: "waive",
      id: bill.id,
      billRevision: 2,
      reason: "Guide the caravan",
    },
    dm,
  );
  expect((await liveNotice(student, mail[0])).bill.status).toBe("released");
  expect((await notices(student)).map((n) => n.subject)).toEqual([
    "Training balance waived",
    "Training approved",
    "XP cap reached",
  ]);
});
it("05.6 distinguishes accepted, paid and released bills and reading never collects money", async () => {
  const { debtor, creditor, decide, pay, obligationId } = await debtSetup();
  const a = debtor.sessionToken,
    b = creditor.sessionToken;
  expect((await notices(a))[0].subject).toBe("Payment requested");
  expect((await decide("approve", 0)).status).toBe(200);
  expect((await pay(4)).status).toBe(200);
  const received = await notices(b);
  expect(received.map((n) => n.subject)).toEqual([
    "Partial payment received",
    "Payment request accepted",
  ]);
  expect(await noticeText(b, received[0])).toContain("6 gp remaining");
  const original = sqlite.prepare("SELECT * FROM current_obligations").get();
  expect(
    (
      await call("mail.change", {
        sessionToken: a,
        messageId: (await notices(a))[0].messageId,
        expectedVersion: 1,
        field: "read",
        on: true,
      })
    ).status,
  ).toBe(200);
  expect(sqlite.prepare("SELECT * FROM current_obligations").get()).toEqual(
    original,
  );
  const release = {
    ...creditor,
    kind: "release",
    obligationId,
    revision: 2,
    commandId: "forgive",
  };
  expect((await call("finance.obligation", release)).status).toBe(200);
  expect((await notices(a))[0].subject).toBe("Balance forgiven");
});
it("05.6 posts one incoming transfer after replay and restricts it to the original recipient", async () => {
  const { pay, a, b } = await paymentSetup();
  expect((await pay()).status).toBe(200);
  expect((await pay()).status).toBe(200);
  expect(await notices(a.base.sessionToken)).toHaveLength(0);
  const [note] = await notices(b.sessionToken);
  expect(await noticeText(b.sessionToken, note)).toContain(
    "4 gp received from Test player",
  );
  expect(await notices(b.sessionToken)).toHaveLength(1);
  sqlite.exec(
    "UPDATE characters SET player_id='player' WHERE id='other-character'",
  );
  for (const sessionToken of [a.base.sessionToken, b.sessionToken]) {
    expect(
      (await call("mail.thread", { sessionToken, threadId: note.threadId }))
        .status,
    ).not.toBe(200);
  }
});
it("06.5 saves repeated AC changes immediately, groups them for the DM and keeps editing open after feedback", async () => {
  const sessionToken = await signin(),
    dm = await signin("dm"),
    characterId = "player-character";
  const read = async () =>
    (await call("sheet.read", { sessionToken, characterId }, true)).data.sheet;
  const inbox = async () =>
    (await call("sheet.inbox", { sessionToken: dm, characterId })).data;
  const save = async (armorClass: number) => {
    const expectedRevision = (await read()).revision;
    const result = await call("sheet.update", {
      sessionToken,
      characterId,
      commandId: crypto.randomUUID(),
      expectedRevision,
      section: "basics",
      changes: { armorClass },
    });
    expect(result.status).toBe(200);
    expect((await read()).fields.armorClass).toBe(armorClass);
  };
  await save(6);
  const review = async (decision: "approved" | "correction") => {
    const { sheetRevision, through } = await inbox();
    expect(
      (
        await call("sheet.review", {
          sessionToken: dm,
          characterId,
          commandId: crypto.randomUUID(),
          expectedRevision: sheetRevision,
          decision,
          details: {
            through,
            feedback: decision === "correction" ? "Check your shield" : "",
            privateNote: "",
          },
        })
      ).status,
    ).toBe(200);
  };
  await review("approved");
  expect((await read()).review).toBe("approved");
  expect((await inbox()).pending).toBe(0);
  expect(
    sqlite
      .prepare(
        "SELECT 1 FROM notice_events WHERE topic=\x27review.approved\x27",
      )
      .get(),
  ).toBeUndefined();
  expect(await notices(sessionToken)).toHaveLength(0);
  await save(4);
  const first = await notices(dm);
  await save(3);
  const changes = await inbox();
  expect(changes.pending).toBe(2);
  expect(changes.events[0].summary).toContain("4 → 3");
  expect(changes.events[1].summary).toContain("6 → 4");
  expect((await dmPage(dm)).items).toMatchObject([
    { characterId, kind: "review", changes: 2 },
  ]);
  const dmNotices = await notices(dm);
  expect(dmNotices.map((n) => n.messageId)).toEqual(
    first.map((n) => n.messageId),
  );
  expect(await liveNotice(dm, dmNotices[0])).toEqual({
    kind: "review",
    characterId,
    through: changes.through,
  });
  await review("correction");
  const alerts = await notices(sessionToken);
  expect(alerts).toHaveLength(1);
  expect(await noticeText(sessionToken, alerts[0])).toBe("Check your shield");
  await save(5);
  await save(2);
  expect((await dmPage(dm)).items).toMatchObject([
    { characterId, kind: "review", followUp: true, changes: 2 },
  ]);
});
it("05.6 05.7 06.3 groups edits until review and publishes only public feedback", async () => {
  const sessionToken = await signin(),
    dm = await signin("dm"),
    characterId = "player-character";
  const save = (expectedRevision: number, changes: object) =>
    call("sheet.update", {
      sessionToken,
      characterId,
      commandId: crypto.randomUUID(),
      expectedRevision,
      section: "basics",
      changes,
    });
  expect((await save(1, readinessFields)).status).toBe(200);
  expect(await notices(dm)).toHaveLength(1);
  expect((await save(2, { currentHp: 3 })).status).toBe(200);
  expect(await notices(dm)).toHaveLength(1);
  const q = (await call("sheet.inbox", { sessionToken: dm, characterId })).data;
  expect(q.pending).toBe(2);
  const first = (await notices(dm))[0];
  for (const [i, field] of ["read", "archived"].entries())
    expect(
      (
        await call("mail.change", {
          sessionToken: dm,
          messageId: first.messageId,
          expectedVersion: i + 1,
          field,
          on: true,
        })
      ).status,
    ).toBe(200);
  expect((await dmPage(dm)).items).toMatchObject([
    { characterId, kind: "review", changes: 2, through: q.through },
  ]);
  expect(await liveNotice(dm, first)).toEqual({
    kind: "review",
    characterId,
    through: q.through,
  });
  const review = {
    sessionToken: dm,
    characterId,
    commandId: "verdict",
    expectedRevision: 3,
    decision: "correction",
    details: {
      through: q.through,
      feedback: "Check AC",
      privateNote: "secret ruling",
    },
  };
  expect((await call("sheet.review", review)).status).toBe(200);
  expect((await dmPage(dm)).items).toEqual([]);
  const player = await notices(sessionToken);
  expect(player).toHaveLength(1);
  expect(await noticeText(sessionToken, player[0])).toBe("Check AC");
  expect((await save(4, { currentHp: 2 })).status).toBe(200);
  expect((await dmPage(dm)).items).toMatchObject([
    { kind: "review", changes: 1 },
  ]);
  expect(await notices(dm)).toHaveLength(1);
  expect(await liveNotice(dm, first)).toEqual({
    kind: "info",
    label: "Correction requested",
  });
  expect((await liveNotice(dm, (await notices(dm))[0])).kind).toBe("review");
});
it("05.6 keeps condition notes private and suppresses a superseded expiry", async () => {
  const dm = await signin("dm"),
    player = await signin();
  const effect = { ...injury411, privateNote: "hidden cause", duration: 60 };
  const change = (expectedRevision: number, change: object) =>
    call("conditions.change", {
      sessionToken: dm,
      characterId: "player-character",
      commandId: crypto.randomUUID(),
      sheetRevision: 1,
      expectedRevision,
      change,
    });
  const add = await change(0, effect);
  expect(add.status, JSON.stringify(add.data)).toBe(200);
  const id = add.data.entries[0].id;
  const mail = await notices(player);
  expect(mail).toHaveLength(1);
  expect(await noticeText(player, mail[0])).not.toContain("hidden cause");
  expect((await change(1, { kind: "end", id })).status).toBe(200);
  expect((await change(2, effect)).status).toBe(200);
  sqlite.exec(
    "UPDATE notice_events SET ready_ms=1 WHERE topic='condition.expired'",
  );
  const subjects = (await notices(player)).map((n) => n.subject);
  expect(subjects.filter((s) => s === "Condition expired")).toHaveLength(1);
  expect(subjects.filter((s) => s === "Condition ended")).toHaveLength(1);
});

it("05.6 cuts over once with an open balance, a pending request and no settled history", async () => {
  sqlite.close();
  sqlite = testDatabase("0033_communications.sql");
  // Stage debts with today's API before the notifications migration. This
  // historical schema predates all tabletop placements and journeys.
  sqlite.exec(`CREATE TEMP VIEW geo_transport_choices(character_id,wagon,choice) AS SELECT NULL,NULL,NULL WHERE 0;
    CREATE TEMP VIEW geo_transport_wagons(id,owner) AS SELECT NULL,NULL WHERE 0;
    CREATE TEMP VIEW geo_transport_here(wagon,character_id) AS SELECT NULL,NULL WHERE 0;
    CREATE TEMP VIEW geo_presence(character_id,hex_id) AS SELECT NULL,NULL WHERE 0;
    CREATE TEMP VIEW geo_water_boats(id,owner,departure,details,port) AS SELECT NULL,NULL,NULL,NULL,NULL WHERE 0;
    CREATE TEMP VIEW geo_walks(character_id,departure,state,plan) AS SELECT NULL,NULL,NULL,NULL WHERE 0;
    CREATE TEMP VIEW adventure_availability AS
    SELECT NULL character_id,NULL release_ms,NULL available,NULL release_label WHERE 0;
    CREATE TEMP VIEW hospitality_rests AS SELECT NULL character_id,NULL ended_ms WHERE 0;
    CREATE TEMP VIEW hospitality_fatigue AS SELECT NULL character_id,NULL until_ms WHERE 0;
    CREATE TEMP VIEW geo_travel_reservations AS SELECT NULL character_id WHERE 0;
    CREATE TEMP VIEW geo_paused_holdings(territory_id,character_id,hex_id,held_ms) AS SELECT NULL,NULL,NULL,NULL WHERE 0;`);
  const { debtor, creditor, create, decide, pay } = await debtSetup();
  await decide("approve", 0);
  expect((await pay(10)).status).toBe(200);
  const next = await call("finance.obligation", {
    ...create,
    commandId: "late",
    description: "Replacement ropes",
  });
  expect(next.status).toBe(200);
  const accept = await call("finance.obligation", {
    ...debtor,
    obligationId: next.data.obligationId,
    kind: "approve",
    revision: 0,
    commandId: "accept",
  });
  expect(accept.status).toBe(200);
  expect(
    (
      await call("finance.obligation", {
        ...create,
        commandId: "last",
        description: "Saddle",
      })
    ).status,
  ).toBe(200);
  sqlite.exec(
    "DROP VIEW temp.geo_transport_choices; DROP VIEW temp.geo_transport_wagons; DROP VIEW temp.geo_transport_here; DROP VIEW temp.geo_presence; DROP VIEW temp.geo_water_boats; DROP VIEW temp.geo_walks; DROP VIEW temp.adventure_availability; DROP VIEW temp.geo_travel_reservations; DROP VIEW temp.hospitality_rests; DROP VIEW temp.hospitality_fatigue; DROP VIEW temp.geo_paused_holdings;",
  );
  for (const file of readdirSync("worker/migrations")
    .filter((file) => file.endsWith(".sql") && file > "0033_communications.sql")
    .sort())
    sqlite.exec(readFileSync(`worker/migrations/${file}`, "utf8"));
  const mail = await notices(debtor.sessionToken);
  expect(mail.map((n) => n.subject).sort()).toEqual([
    "Outstanding balance",
    "Payment requested",
  ]);
  expect(await notices(creditor.sessionToken)).toHaveLength(0);
  expect(await notices(debtor.sessionToken)).toEqual(mail);
  expect(
    sqlite
      .prepare(
        "SELECT count(*) n FROM notice_events WHERE message_id IS NOT NULL",
      )
      .get()!.n,
  ).toBe(2);
});
it("05.6 05.7 previews a due request without collecting scheduled money, then sends exactly one settlement receipt", async () => {
  const { a, debtor, creditor, decide } = await debtSetup();
  expect((await decide("approve", 0)).status).toBe(200);
  const date = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  expect((await decide("schedule", 1, { date })).status).toBe(200);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(date + "T12:00:00Z"));
  const [bill] = await notices(debtor.sessionToken);
  expect(await noticeText(debtor.sessionToken, bill)).toContain("Supply cart");
  expect((await liveNotice(debtor.sessionToken, bill)).bill.scheduledFor).toBe(
    date,
  );
  expect((await call("finance.snapshot", debtor)).data.balance.gp).toBe(12);
  expect(
    sqlite.prepare("SELECT status FROM current_obligations").get()!.status,
  ).toBe("open");
  expect(await notices(creditor.sessionToken)).toHaveLength(1);
  expect((await a.read()).data.balance.gp).toBe(2);
  expect((await notices(creditor.sessionToken)).map((n) => n.subject)).toEqual([
    "Payment received in full",
    "Payment request accepted",
  ]);
});
it("05.7 reports only scouting readiness and revokes status after loss of territory access", async () => {
  const { WorldNotices } = await import("../campaignNotices");
  const events = new WorldNotices();
  const sessionToken = await signin();
  const data = {
    status: "failed",
    territoryId: "territory",
    result: "hidden encounter",
    hexNumber: 133,
  };
  sqlite
    .prepare(
      "INSERT INTO records(kind,id,character_id,territory_id,updated_at,data) VALUES('scouting','scout-check','player-character','territory',?,?)",
    )
    .run(new Date().toISOString(), JSON.stringify(data));
  events.track("scouting", "scout-check", { status: "active" }, data);
  const statements: D1PreparedStatement[] = [];
  events.append(env.DB, "player-character", statements);
  await env.DB.batch(statements);
  const n = (await notices(sessionToken))[0];
  expect(await liveNotice(sessionToken, n)).toEqual({
    kind: "info",
    label: "Awaiting review in Territories",
  });
  expect(
    JSON.parse(
      String(
        sqlite
          .prepare(
            "SELECT data FROM records WHERE kind='scouting' AND id='scout-check'",
          )
          .get()!.data,
      ),
    ),
  ).toEqual(data);
  sqlite.exec("UPDATE territories SET active=0 WHERE id='territory'");
  expect(
    (
      await call("mail.notice", {
        sessionToken,
        messageId: n.messageId,
        threadId: n.threadId,
      })
    ).status,
  ).toBe(404);
});
it("05.6 isolates mission outcomes, groups related territory projects and rechecks territory permissions", async () => {
  const { WorldNotices } = await import("../campaignNotices");
  const events = new WorldNotices();
  const territoryId = "territory",
    player = await signin();
  events.track(
    "custom",
    "s",
    { status: "scheduled" },
    { territoryId, status: "active", objective: "Stand watch" },
  );
  events.track(
    "custom",
    "c",
    { status: "scheduled" },
    { territoryId, status: "completed", objective: "Guard the gate" },
  );
  events.track(
    "hex",
    "first",
    { fieldExpansionCompletesAt: "day" },
    { territoryId, fieldExpansionCompletedAt: "done" },
  );
  events.track(
    "hex",
    "second",
    { farmlandCompletesAt: "day" },
    { territoryId, farmlandCompletedAt: "done" },
  );
  const writes: D1PreparedStatement[] = [];
  events.append(env.DB, "player-character", writes);
  const alert = async () =>
    (await call("mail.counts", { sessionToken: player, afterAlert: 0 })).data
      .alerts;
  await call("mail.preferences.save", {
    sessionToken: player,
    expectedVersion: 0,
    banners: true,
    topics: ["territory"],
  });
  await env.DB.batch(writes);
  const mail = await notices(player);
  expect((await alert()).banner).toBe(true);
  expect(mail.map((n) => n.subject).sort()).toEqual([
    "Land development complete",
    "Mission complete",
    "Mission started",
  ]);
  const land = mail.find((n) => n.subject === "Land development complete")!;
  const description = await noticeText(player, land);
  expect(description).toContain("Field expansions completed · 1");
  expect(description).toContain("Farmland projects completed · 1");
  sqlite.exec("UPDATE territories SET active=0 WHERE id='territory'");
  expect(await notices(player)).toHaveLength(0);
  expect((await alert()).eligible).toBe(false);
  expect(
    (
      await call("mail.change", {
        sessionToken: player,
        messageId: land.messageId,
        field: "read",
        on: true,
        expectedVersion: 1,
      })
    ).status,
  ).toBe(404);
  expect(
    (await call("mail.counts", { sessionToken: player })).data.unread,
  ).toBe(0);
  expect(
    (
      await call("mail.thread", {
        sessionToken: player,
        threadId: land.threadId,
      })
    ).status,
  ).toBe(404);
});

it("05.6 rolls back failed delivery, lets another refresh win and preserves the read flag", async () => {
  const { publishNotices } = await import("../campaignNotices");
  const { debtor } = await debtSetup();
  const count = (table: string) =>
    sqlite.prepare("SELECT count(*) n FROM " + table).get()!.n;
  // Interrupt the update after the thread, participant and message inserts.
  sqlite.exec(
    "CREATE TEMP TRIGGER interrupt_delivery BEFORE UPDATE ON notice_events BEGIN SELECT raise(ABORT,'interrupted'); END",
  );
  await expect(publishNotices(env.DB, "player")).rejects.toThrow("interrupted");
  expect(count("mail_threads")).toBe(0);
  expect(count("mail_messages")).toBe(0);
  expect(count("mail_deliveries")).toBe(0);
  expect(count("notice_events")).toBe(1);
  sqlite.exec("DROP TRIGGER interrupt_delivery");
  // Simulate a second device finishing between selection and the first batch.
  const batch = env.DB.batch;
  let race = true;
  env.DB.batch = async (writes) => {
    if (race) {
      race = false;
      await publishNotices(env.DB, "player");
    }
    return batch(writes);
  };
  try {
    await publishNotices(env.DB, "player");
  } finally {
    env.DB.batch = batch;
  }
  const [bill] = await notices(debtor.sessionToken);
  expect(count("mail_messages")).toBe(1);
  expect(count("mail_deliveries")).toBe(1);
  expect(
    (
      await call("mail.change", {
        sessionToken: debtor.sessionToken,
        messageId: bill.messageId,
        expectedVersion: 1,
        field: "read",
        on: true,
      })
    ).status,
  ).toBe(200);
  await publishNotices(env.DB);
  expect((await notices(debtor.sessionToken))[0].delivery.read).toBe(true);
});
it("05.6 informs the correct party about a rejection or withdrawal and never notifies on failed decisions", async () => {
  const { debtor, creditor, create, decide } = await debtSetup();
  expect((await decide("reject", 1)).status).not.toBe(200);
  expect(await notices(creditor.sessionToken)).toHaveLength(0);
  expect((await decide("reject", 0)).status).toBe(200);
  expect((await notices(creditor.sessionToken)).map((n) => n.subject)).toEqual([
    "Payment request declined",
  ]);
  const sent = await call("finance.obligation", {
    ...create,
    commandId: "again",
  });
  expect(sent.status).toBe(200);
  expect(
    (
      await call("finance.obligation", {
        ...creditor,
        obligationId: sent.data.obligationId,
        kind: "cancel",
        revision: 0,
        commandId: "withdraw",
      })
    ).status,
  ).toBe(200);
  expect((await notices(debtor.sessionToken))[0].subject).toBe(
    "Payment request withdrawn",
  );
});

it("05.7 keeps an old DM request closed after withdrawal and replacement", async () => {
  const { dm, ok, request, change, approve } = await trainingFixture();
  await ok({ kind: "start", slot: 1, amount: 2001 });
  const id = (await ok(request)).state.requests[0].id;
  const original = (await notices(dm)).find((n) =>
    n.subject.startsWith("Training requested"),
  )!;
  await ok({ kind: "remove", slot: 1, amount: 1 });
  await ok({ kind: "award", amount: 1 });
  const other = (await ok(request)).state.requests[0].id;
  expect(other).not.toBe(id);
  expect(await liveNotice(dm, original)).toMatchObject({
    courseId: id,
    state: "withdrawn",
  });
  expect((await change(approve(id), dm)).status).not.toBe(200);
  await ok({ kind: "decline", id: other, reason: "Unavailable" }, dm);
  const last = (await notices(dm)).find(
    (n) =>
      n.subject.startsWith("Training requested") &&
      n.messageId !== original.messageId,
  )!;
  expect(await liveNotice(dm, last)).toMatchObject({
    courseId: other,
    state: "declined",
  });
});
async function trainingFixture() {
  const { a, b, initial, receiver } = await paymentSetup();
  const dm = await signin("dm");
  const base = a.base;
  const status = async () => (await call("progress.read", base)).data;
  const sheet = async () => (await call("sheet.read", base, true)).data.sheet;
  const body = async (change: object, sessionToken = base.sessionToken) => {
    const { sheetRevision, revision } = await status();
    return {
      ...base,
      sessionToken,
      sheetRevision,
      expectedRevision: revision,
      commandId: crypto.randomUUID(),
      change,
    };
  };
  const change = async (c: object, sessionToken?: string) =>
    call("progress.change", await body(c, sessionToken));
  const ok = async (c: object, sessionToken?: string) => {
    const r = await change(c, sessionToken);
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    return r.data;
  };
  const day = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  const approve = (id: string) => ({
    kind: "approve",
    id,
    day,
    fee: 10,
    payee: receiver.accountId,
  });
  const request = { kind: "request", slot: 1 };
  const charge = async (id: string, gp: number, revision = 1) =>
    call("finance.obligation", {
      ...base,
      accountId: initial.accountId,
      sourceId: initial.accountId,
      sourceRevision: revision + 1,
      obligationId: id,
      revision,
      kind: "pay",
      commandId: crypto.randomUUID(),
      party: "Test other",
      coins: { pp: 0, gp, sp: 0, cp: 0 },
    });
  return {
    base,
    b,
    dm,
    status,
    sheet,
    body,
    change,
    ok,
    day,
    approve,
    request,
    charge,
    receiver,
  };
}
it("06.5 requires a private DM explanation for advancement and replays the exact adjustment once", async () => {
  const { dm, body, base, ok, change, sheet, status } = await trainingFixture();
  await ok({ kind: "start", slot: 1, amount: 1500 });
  const award = { kind: "award", amount: 600 };
  expect((await change(award, dm)).status).toBe(400);
  expect((await change({ ...award, dmReason: "Game night" })).status).toBe(400);
  const input = await body({ ...award, dmReason: "Private award ruling" }, dm);
  for (let i = 0; i < 2; i++) {
    const result = await call("progress.change", input);
    expect(result.status).toBe(200);
    expect(result.data.history[0].dmReason).toBe("Private award ruling");
  }
  expect((await sheet()).classes[0]).toMatchObject({ level: 1, xp: 2001 });
  expect(JSON.stringify(await status())).not.toContain("Private award ruling");
  expect(
    (await chroniclePage(dm, "history", { area: "advancement" })).items,
  ).toMatchObject([{ title: "XP awarded", reason: "Private award ruling" }]);
  expect((await status()).revision).toBe(2);
  const wrong = await call("progress.change", {
    ...input,
    change: { ...award, dmReason: "Other reason" },
  });
  expect(wrong.status).toBe(409);
  expect(
    (await change({ kind: "adjust", slot: 1, amount: 2 }, dm)).status,
  ).toBe(400);
  await ok({ kind: "adjust", slot: 1, amount: 2, dmReason: "From paper" }, dm);
  await ok({ kind: "remove", slot: 1, amount: 1, dmReason: "Correction" }, dm);
  expect((await sheet()).classes[0]).toMatchObject({ level: 1, xp: 2000 });
  expect(
    (
      await call("sheet.inbox", {
        sessionToken: dm,
        characterId: base.characterId,
      })
    ).data.pending,
  ).toBe(1);
});
it("04.10 records one award, notifies the DM and protects training and the nonrefundable bill", async () => {
  const {
    base,
    b,
    dm,
    status,
    sheet,
    body,
    change,
    ok,
    approve,
    request,
    charge,
    receiver,
  } = await trainingFixture();
  expect(
    (await call("progress.read", { ...base, sessionToken: b.sessionToken }))
      .status,
  ).toBe(403);
  expect((await status()).payees).toEqual([]);
  expect((await change({ kind: "award", amount: 3 })).status).toBe(400);
  await ok({ kind: "start", slot: 1, amount: 1999 });
  const cmd = await body({ kind: "award", amount: 100 });
  const first = await call("progress.change", cmd);
  expect(first.status, JSON.stringify(first.data)).toBe(200);
  expect(first.data.history[0].message).toContain("98 XP lost");
  expect((await call("progress.change", cmd)).data.revision).toBe(2);
  expect((await sheet()).classes[0]).toMatchObject({ level: 1, xp: 2001 });
  expect(
    (
      await call("character.update", {
        ...base,
        name: "Test player",
        class: "Fighter",
        level: 2,
        expectedVersion: 1,
      })
    ).status,
  ).not.toBe(200);
  const id = (await ok(request)).state.requests[0].id;
  expect(
    (await call("character.availability", { ...base, sessionToken: dm }, true))
      .data.availability,
  ).toMatchObject({ trainingRequests: 1 });
  expect((await change(request)).status).toBe(400);
  expect((await change(approve(id))).status).toBe(403);
  expect((await change({ ...approve(id), day: "2000-02-01" }, dm)).status).toBe(
    400,
  );
  const approval = await body(approve(id), dm);
  const approvalResult = await call("progress.change", approval);
  expect(approvalResult.status, JSON.stringify(approvalResult.data)).toBe(200);
  const bill = approvalResult.data.bills[0];
  expect(bill).toMatchObject({ due: 10, paid: 0, revision: 1 });
  expect((await call("progress.change", approval)).data.bills).toHaveLength(1);
  expect(
    (await call("character.availability", base, true)).data.availability
      .commitment.kind,
  ).toBe("training");
  for (const kind of ["remove", "adjust", "award"])
    expect(
      (
        await change({
          kind,
          amount: 2,
          ...(kind === "award" ? {} : { slot: 1 }),
        })
      ).status,
    ).toBe(400);
  expect((await change({ kind: "complete", id }, dm)).status).toBe(403);
  const waive = {
    kind: "waive",
    id: bill.id,
    billRevision: 2,
    reason: "Task for trainer",
  };
  expect((await change(waive)).status).toBe(403);
  expect(
    (
      await call("finance.obligation", {
        ...b,
        accountId: receiver.accountId,
        obligationId: bill.id,
        kind: "release",
        revision: 1,
        commandId: "no",
      })
    ).status,
  ).toBe(403);
  const paid = await charge(bill.id, 4);
  expect(paid.status, JSON.stringify(paid.data)).toBe(200);
  expect((await change({ kind: "cancel", id, billRevision: 1 })).status).toBe(
    409,
  );
  const canceled = await ok({ kind: "cancel", id, billRevision: 2 });
  expect(canceled.bills[0]).toMatchObject({ paid: 4, due: 6 });
  expect(canceled.state.locks[1]).toBe(1);
  expect(
    (await call("character.availability", base, true)).data.availability
      .commitment,
  ).toBeUndefined();
  const retry = (await ok(request)).state.requests[0].id;
  expect((await change(approve(retry), dm)).status).toBe(409);
  const waived = await ok(waive, dm);
  expect(waived.bills[0]).toMatchObject({ paid: 4, due: 0, waived: 6 });
  expect((await ok(approve(retry), dm)).bills).toHaveLength(2);
  expect(
    sqlite
      .prepare("SELECT gp FROM account_totals WHERE account_id=?")
      .get(receiver.accountId)?.gp,
  ).toBe(4);
});
it("09.14 approves training on Eastern days and keeps the saved completion independent of legacy settings", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2028-03-13T03:30:00Z"));
  sqlite.exec("INSERT INTO settings VALUES ('campaignTimeZone','Asia/Tokyo')");
  const { dm, ok, request, approve, status, sheet } = await trainingFixture();
  expect(await status()).toMatchObject({
    today: "2028-03-12",
    zone: "America/New_York",
  });
  await ok({ kind: "start", slot: 1, amount: 2001 });
  const id = (await ok(request)).state.requests[0].id;
  const due = "2028-03-13T04:00:00.000Z";
  await ok({ ...approve(id), day: "2028-03-13" }, dm);
  sqlite.exec("UPDATE settings SET value='UTC' WHERE key='campaignTimeZone'");
  expect((await status()).trainingDueAt).toBe(due);
  expect((await datesFor(dm, "characters")).items).toMatchObject([
    { kind: "training", at: Date.parse(due) },
  ]);
  vi.setSystemTime(Date.parse(due) - 1);
  await tick(env.DB);
  expect((await sheet()).classes[0].level).toBe(1);
  vi.setSystemTime(Date.parse(due));
  await tick(env.DB);
  await tick(env.DB);
  expect((await sheet()).classes[0].level).toBe(2);
  expect((await status()).trainingDueAt).toBeUndefined();
  expect((await status()).bills).toHaveLength(1);
  expect((await datesFor(dm, "characters")).items).toEqual([]);
});
it("04.10 advances exactly once after downtime, keeps the open bill and verifies history", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const { base, dm, ok, change, request, approve, sheet, status, day, charge } =
    await trainingFixture();
  await ok({ kind: "start", slot: 1, amount: 2001 });
  const id = (await ok(request)).state.requests[0].id;
  await ok(approve(id), dm);
  const stale = {
    ...base,
    commandId: "late",
    change: { kind: "award", amount: 5 },
    sheetRevision: 2,
    expectedRevision: 3,
  };
  await tick(env.DB);
  expect((await sheet()).classes[0].level).toBe(1);
  vi.setSystemTime(new Date(Date.parse(day) + 2 * 86400000));
  await tick(env.DB);
  await tick(env.DB);
  const token = await signin();
  base.sessionToken = token;
  expect((await sheet()).classes[0]).toMatchObject({ level: 2, xp: 2001 });
  const after = await status();
  expect(after.revision).toBe(4);
  expect(after.state.requests).toEqual([]);
  expect(after.bills[0].due).toBe(10);
  expect(
    (await call("progress.change", { ...stale, sessionToken: token })).status,
  ).toBe(409);
  await ok({ kind: "award", amount: 2000 }, token);
  const next = (await ok(request, token)).state.requests[0].id;
  const newDm = await signin("dm");
  expect((await change(approve(next), newDm)).status).toBe(409);
  expect((await charge(after.bills[0].id, 10)).status).toBe(200);
  await ok({ ...approve(next), day: (await status()).today }, newDm);
  await tick(env.DB);
  expect((await sheet()).classes[0]).toMatchObject({ level: 3, xp: 4001 });
  const dir = mkdtempSync(join(tmpdir(), "progress-"));
  try {
    const file = join(dir, "xp.sql");
    writeFileSync(file, dump(sqlite));
    expect(
      verifyBackup(file, join(dir, "verified")).tables.progress_events.rows,
    ).toBe(8);
    sqlite.exec(
      "DROP TRIGGER progress_fixed;UPDATE progress_events SET state='{\"requests\":[]}' WHERE revision=1",
    );
    writeFileSync(file, dump(sqlite));
    expect(() => verifyBackup(file, join(dir, "bad"))).toThrow(
      /progress|training/i,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
it("04.10 handles a declined course, protects a recorded cap and rolls back competing writes", async () => {
  const { base, dm, body, ok, request, change, status, sheet } =
    await trainingFixture();
  await ok({ kind: "start", slot: 1, amount: 2001 });
  const id = (await ok(request)).state.requests[0].id;
  await ok({ kind: "decline", id, reason: "Find a trainer" }, dm);
  await ok({ kind: "adjust", slot: 1, amount: 2 });
  await ok({ kind: "award", amount: 100 });
  expect((await sheet()).classes[0].xp).toBe(2001);
  await ok({ kind: "adjust", slot: 1, amount: 1 });
  const remove = await body({ kind: "remove", slot: 1, amount: 1 });
  expect((await call("progress.change", remove)).status).toBe(200);
  expect((await call("progress.change", remove)).status).toBe(200);
  expect(
    (await call("progress.change", { ...remove, commandId: "conflict" }))
      .status,
  ).toBe(409);
  expect((await sheet()).classes[0].xp).toBe(2000);
  const outdated = await body({ kind: "award", amount: 8 });
  await call("sheet.update", {
    ...base,
    commandId: "interfere",
    expectedRevision: (await status()).sheetRevision,
    section: "basics",
    changes: { currentHp: 4 },
  });
  expect((await call("progress.change", outdated)).status).toBe(409);
  expect((await change({ kind: "request", slot: 1 })).status).toBe(400);
});
it("04.10 removes a fee from play only on payment, with no spendable credit, no reversal and a verifiable receipt", async () => {
  const { base, status, ok, dm, request, approve } = await trainingFixture();
  await ok({ kind: "start", amount: 2001, slot: 1 });
  const id = (await ok(request)).state.requests[0].id;
  const approved = await ok({ ...approve(id), payee: "training:expense" }, dm);
  const bill = approved.bills[0];
  const wallet = async () => (await call("finance.read", base)).data;
  const initial = await wallet();
  expect(initial.balance.gp).toBe(12);
  expect(
    (await call("finance.obligations", { ...base, page: 0, closed: false }))
      .data.items[0],
  ).toMatchObject({ training: true, removed: true, party: "Remove from play" });
  const payment = {
    ...base,
    kind: "pay",
    accountId: initial.accountId,
    sourceId: initial.accountId,
    sourceRevision: 2,
    party: "Remove from play",
    obligationId: bill.id,
    revision: 1,
    commandId: "expense",
    coins: { pp: 0, gp: 4, sp: 0, cp: 0 },
  };
  const res = await call("finance.obligation", payment);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  expect((await call("finance.obligation", payment)).status).toBe(200);
  const after = await wallet();
  expect(after.balance.gp).toBe(8);
  expect(after.transactions[0].gameAction).toBe(true);
  expect(
    (
      await call("finance.post", {
        ...base,
        kind: "reverse",
        commandId: "refund",
        version: after.version,
        id: after.transactions[0].id,
      })
    ).status,
  ).toBe(409);
  expect(
    sqlite
      .prepare(
        "SELECT 1 FROM account_events WHERE account_id='training:expense'",
      )
      .get(),
  ).toBeUndefined();
  expect((await status()).bills[0]).toMatchObject({ paid: 4, due: 6 });
  await ok(
    { kind: "waive", id: bill.id, billRevision: 2, reason: "Task for trainer" },
    dm,
  );
  expect((await status()).state.requests[0].day).toBeTruthy();
  await ok({ kind: "cancel", id, billRevision: 3 });
  expect((await wallet()).balance.gp).toBe(8);
  const dir = mkdtempSync(join(tmpdir(), "payment-"));
  try {
    const file = join(dir, "bill.sql");
    writeFileSync(file, dump(sqlite));
    expect(
      verifyBackup(file, join(dir, "verified")).tables.progress_events.rows,
    ).toBe(5);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
it("04.10 preserves a prior profession, rejects changes during training and credits only the new career", async () => {
  const { base, ok, dm, request, approve, sheet } = await trainingFixture();
  const append = (level = 1) =>
    call("sheet.update", {
      ...base,
      commandId: crypto.randomUUID(),
      section: "basics",
      expectedRevision: 2,
      changes: {},
      careers: {
        sequential: true,
        classes: [
          { label: "Fighter", level },
          { label: "Thief", level: 1 },
        ],
      },
    });
  await ok({ kind: "start", slot: 1, amount: 2001 });
  expect((await append(2)).status).toBe(400);
  const id = (await ok(request)).state.requests[0].id;
  expect((await append()).status).toBe(409);
  await ok({ ...approve(id), payee: "", fee: 0 }, dm);
  expect((await append()).status).toBe(409);
  await ok({ kind: "cancel", id, billRevision: 0 });
  expect((await append()).status).toBe(200);
  await ok({ kind: "start", amount: 0, slot: 2 });
  await ok({ kind: "award", amount: 101 });
  expect((await sheet()).classes.map((c: any) => c.xp)).toEqual([2001, 101]);
});
it("04.10 rolls back interrupted approval and settles a scheduled fee out of play once", async () => {
  const { ok, request, approve, dm, base, body, status } =
    await trainingFixture();
  await ok({ kind: "start", amount: 2001, slot: 1 });
  const id = (await ok(request)).state.requests[0].id;
  const approval = await body(
    { ...approve(id), payee: "training:expense" },
    dm,
  );
  sqlite.exec(
    "CREATE TRIGGER interrupt_training BEFORE INSERT ON obligation_events WHEN NEW.kind='approve' BEGIN SELECT RAISE(ABORT,'interrupted approval'); END",
  );
  expect((await call("progress.change", approval)).status).toBe(409);
  expect(
    sqlite.prepare("SELECT 1 FROM character_commitments").get(),
  ).toBeUndefined();
  expect(sqlite.prepare("SELECT 1 FROM obligations").get()).toBeUndefined();
  expect((await status()).revision).toBe(2);
  sqlite.exec("DROP TRIGGER interrupt_training");
  const race = await Promise.all([
    call("progress.change", approval),
    call("progress.change", { ...approval, commandId: "second" }),
  ]);
  expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
  const bill = (await status()).bills[0];
  const read = async () => (await call("finance.read", base)).data;
  const accountId = (await read()).accountId;
  const date = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  expect(
    (
      await call("finance.obligation", {
        ...base,
        accountId,
        date,
        revision: 1,
        kind: "schedule",
        obligationId: bill.id,
        commandId: "schedule-fee",
      })
    ).status,
  ).toBe(200);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(date + "T12:00:00Z"));
  expect((await status()).bills[0].due).toBe(10);
  expect((await read()).balance.gp).toBe(2);
  expect((await read()).balance.gp).toBe(2);
  expect((await status()).bills[0]).toMatchObject({
    paid: 10,
    due: 0,
    waived: 0,
  });
});
it("04.10 prevents a racing partial payment and waiver from both using the same balance", async () => {
  const { ok, request, approve, dm, body, status, charge } =
    await trainingFixture();
  await ok({ kind: "start", amount: 2001, slot: 1 });
  const id = (await ok(request)).state.requests[0].id;
  const bill = (await ok(approve(id), dm)).bills[0];
  const waiver = await body(
    { kind: "waive", id: bill.id, billRevision: 1, reason: "Service" },
    dm,
  );
  const race = await Promise.all([
    charge(bill.id, 3),
    call("progress.change", waiver),
  ]);
  expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
  expect((await status()).bills[0]).toMatchObject(
    race[0].status === 200
      ? { paid: 3, due: 7, waived: 0 }
      : { paid: 0, due: 0, waived: 10 },
  );
});
async function debtSetup() {
  const { a, b, initial, receiver, read, body } = await paymentSetup();
  const debtor = { ...a.base, accountId: initial.accountId };
  const creditor = { ...b, accountId: receiver.accountId };
  const coins = (gp: number) => ({ pp: 0, gp, sp: 0, cp: 0 });
  const create = {
    ...creditor,
    kind: "request",
    commandId: "invoice",
    description: "Supply cart",
    coins: coins(10),
    debtorId: initial.accountId,
    debtorName: "Test player",
  };
  const saved = await call("finance.obligation", create);
  expect(saved.status, JSON.stringify(saved.data)).toBe(200);
  const obligationId = saved.data.obligationId;
  const decide = (
    kind: string,
    revision: number,
    fields: Record<string, unknown> = {},
  ) =>
    call("finance.obligation", {
      ...debtor,
      obligationId,
      kind,
      revision,
      commandId: crypto.randomUUID(),
      ...fields,
    });
  const pay = (
    gp: number,
    revision = 1,
    fields: Record<string, unknown> = {},
  ) =>
    decide("pay", revision, {
      sourceId: initial.accountId,
      sourceRevision: revision + 1,
      party: "Test other",
      coins: coins(gp),
      ...fields,
    });
  const list = async (fields: Record<string, unknown> = {}) =>
    (await call("finance.obligations", { ...debtor, page: 0, ...fields })).data;
  return {
    a,
    b,
    read,
    body,
    create,
    obligationId,
    decide,
    pay,
    list,
    creditor,
    debtor,
    coins,
  };
}
it("keeps requests unposted until accepted and settles exact installments with paired receipts", async () => {
  const { a, read, create, obligationId, decide, pay, list, creditor, coins } =
    await debtSetup();
  expect((await call("finance.obligation", create)).data.obligationId).toBe(
    obligationId,
  );
  expect((await list()).items).toHaveLength(1);
  expect((await list()).items[0]).toMatchObject({
    status: "pending",
    owed: true,
    party: "Test other",
  });
  expect((await list(creditor)).items[0].owed).toBe(false);
  expect((await pay(4, 0)).status).toBe(403);
  expect((await decide("approve", 0, creditor)).status).toBe(403);
  expect((await decide("approve", 0)).status).toBe(200);
  expect((await a.read()).data.balance.gp).toBe(12);
  expect((await read()).balance.gp).toBe(0);
  expect((await pay(11)).status).toBe(400);
  expect((await pay(3, 1, { coins: { ...coins(3), sp: 1 } })).status).toBe(400);
  const saved = await pay(4, 1, { commandId: "installment" });
  expect(saved.status, JSON.stringify(saved.data)).toBe(200);
  expect((await pay(4, 1, { commandId: "installment" })).status).toBe(200);
  expect((await pay(5, 1, { commandId: "installment" })).status).toBe(409);
  expect((await list()).items[0].remaining.gp).toBe(6);
  expect((await pay(6, 2)).status).toBe(200);
  expect((await list()).items).toEqual([]);
  expect((await list({ closed: true })).items[0].status).toBe("settled");
  const receipts = (await list({ obligationId })).events;
  expect(receipts.map((r: any) => r.kind)).toEqual([
    "pay",
    "pay",
    "approve",
    "request",
  ]);
  const target = await read();
  expect(receipts[0].transferId).toBe(target.transactions[0].transferId);
  expect(target.transactions[0].trace).toMatchObject({
    origin: "obligation",
    category: "payment",
    obligationId,
  });
  expect(target.balance.gp).toBe(10);
  expect((await a.read()).data.balance.gp).toBe(2);
  expect((await pay(1, 3)).status).toBe(409);
});
it("scopes debt history to the parties and rejects invalid terms, cancellations and deletion", async () => {
  const { decide, create, list, creditor, obligationId } = await debtSetup();
  const dm = await signin("dm");
  sqlite.exec(
    "INSERT INTO characters(id,player_id,active,data) VALUES('third','dm',1,'{\"name\":\"Pat\"}')",
  );
  const third = { sessionToken: dm, characterId: "third" };
  const other = (await call("finance.read", third)).data;
  expect((await list(third)).items).toEqual([]);
  expect(
    (await call("finance.obligations", { ...third, page: 0, obligationId }))
      .status,
  ).toBe(403);
  expect(
    (await decide("approve", 0, { ...third, accountId: other.accountId }))
      .status,
  ).toBe(403);
  expect(
    (await call("character.delete", { ...creditor, expectedVersion: 1 }))
      .status,
  ).toBe(409);
  expect(
    (
      await call("finance.obligation", {
        ...create,
        commandId: "bad",
        dueDate: "2027-02-30",
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await call("finance.obligation", {
        ...create,
        commandId: "self",
        debtorId: creditor.accountId,
      })
    ).status,
  ).toBe(400);
  expect((await decide("cancel", 0)).status).toBe(403);
  expect((await decide("reject", 0)).status).toBe(200);
  expect((await decide("approve", 0)).status).toBe(409);
  const next = (
    await call("finance.obligation", { ...create, commandId: "again" })
  ).data.obligationId;
  expect(
    (await decide("cancel", 0, { ...creditor, obligationId: next })).status,
  ).toBe(200);
  expect(
    (await list({ closed: true })).items.map((o: any) => o.status).sort(),
  ).toEqual(["cancelled", "rejected"]);
  expect(() => sqlite.exec("DELETE FROM obligation_events")).toThrow(
    /Permanent/,
  );
});
it("rolls back payment if settlement fails and prevents racing partial payments", async () => {
  const { a, read, decide, pay, list, creditor } = await debtSetup();
  await decide("approve", 0);
  sqlite.exec(
    "CREATE TRIGGER interrupt BEFORE INSERT ON obligation_events WHEN NEW.kind='pay' BEGIN SELECT RAISE(ABORT,'constraint interruption'); END",
  );
  expect((await pay(6)).status).toBe(409);
  expect((await a.read()).data.balance.gp).toBe(12);
  expect((await read()).balance).toMatchObject({ gp: 0 });
  sqlite.exec("DROP TRIGGER interrupt");
  const race = await Promise.all([pay(6), pay(6)]);
  expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
  expect((await list()).items[0].remaining.gp).toBe(4);
  expect((await decide("release", 2)).status).toBe(403);
  expect((await decide("release", 2, creditor)).status).toBe(200);
  expect((await read()).balance.gp).toBe(6);
});
it("only executes explicitly scheduled payments on a due payer read and never twice", async () => {
  const { a, decide, list, read, pay } = await debtSetup();
  await decide("approve", 0);
  const date = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  expect((await decide("schedule", 1, { date })).status).toBe(200);
  expect((await pay(3, 2)).status).toBe(409);
  expect((await a.read()).data.balance.gp).toBe(12);
  expect((await decide("unschedule", 2)).status).toBe(200);
  expect((await decide("schedule", 3, { date })).status).toBe(200);
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date(date + "T12:00:00Z"));
    expect((await read()).balance.gp).toBe(0);
    expect((await list()).items[0].status).toBe("open");
    expect((await a.read()).data.balance.gp).toBe(2);
    expect((await a.read()).data.balance.gp).toBe(2);
    expect((await read()).balance.gp).toBe(10);
    expect((await list({ closed: true })).items[0].status).toBe("settled");
  } finally {
    vi.useRealTimers();
  }
});

it("holds an unfunded scheduled payment and respects cancellation after the due date", async () => {
  const { a, decide, read, list } = await debtSetup();
  await a.post(1, "expense", { amount: 10 });
  await decide("approve", 0);
  const date = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  await decide("schedule", 1, { date });
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date(date + "T12:00:00Z"));
    const held = (await a.read()).data;
    expect(held.obligationWaiting).toBe(true);
    expect(held.balance.gp).toBe(2);
    expect((await decide("unschedule", 2)).status).toBe(200);
    await a.post(2, "income");
    expect((await a.read()).data.balance.gp).toBe(12);
    expect((await read()).balance.gp).toBe(0);
    expect((await list()).items[0].scheduledFor).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
it("pays only the named creditor from an authorized treasury, with no personal coin movement", async () => {
  const { a, decide, read, pay, list, debtor } = await debtSetup();
  const funding = await a.post(1, "deposit", {
    amount: 10,
    territoryId: "territory",
  });
  const treasury = funding.data.accounts.find(
    (x: any) => x.kind === "territory",
  );
  await decide("approve", 0);
  const result = await pay(10, 1, {
    sourceId: treasury.id,
    sourceRevision: treasury.revision,
    destinationId: debtor.accountId,
  });
  expect(result.status).toBe(200);
  expect(result.data.balance.gp).toBe(2);
  expect(result.data.treasuries.territory.gp).toBe(0);
  expect((await read()).balance.gp).toBe(10);
  expect((await list({ closed: true })).items[0].status).toBe("settled");
});

it("records the actual posting role, distinguishes custom categories and filters without changing balances", async () => {
  const a = await walletSession();
  const dm = await walletSession("dm");
  expect((await a.post(0, "income", { category: "payment" })).status).toBe(400);
  const first = await a.post(0, "income", {
    category: "gift",
    note: "Festival 100%_Gold",
    actorId: "dm",
    initiator: "dm",
    origin: "game",
    gameAction: true,
  });
  expect(first.data.transactions[0].trace).toMatchObject({
    initiator: "player",
    actorId: "player",
    name: "Test player",
    origin: "manual",
    category: "gift",
  });
  await dm.post(1, "expense", { amount: 2, category: "wages" });
  sqlite.exec(
    "UPDATE players SET data=json_set(data,'$.displayName','Changed') WHERE id='player'",
  );
  const search = (filter: Record<string, unknown>) =>
    call("finance.history", {
      ...a.base,
      accountId: first.data.accountId,
      version: 2,
      page: 0,
      filter,
    });
  const result = (
    await search({
      query: "100%_gold",
      direction: "income",
      category: "gift",
      initiator: "player",
      origin: "manual",
    })
  ).data;
  expect(result.total).toBe(1);
  expect(result.balance.gp).toBe(8);
  expect(result.transactions[0].trace.name).toBe("Test player");
  expect(result.transactions[0].runningBalance.gp).toBe(10);
  expect((await search({ query: "100XGold" })).data.total).toBe(0);
  expect(
    (await search({ initiator: "dm" })).data.transactions[0].trace,
  ).not.toHaveProperty("actorId");
  expect((await search({ category: "forged" })).status).toBe(400);
  expect((await search({ query: "x".repeat(161) })).status).toBe(400);
  const reverse = await a.post(2, "reverse", { id: 2 });
  expect(reverse.data.transactions[0].trace).toMatchObject({
    origin: "reversal",
    category: "correction",
    reverses: 2,
  });
});
it("matches both sides by reference without leaking the other player's identity", async () => {
  const { pay, read, a, treasury } = await paymentSetup();
  const sent = await pay({ category: "loan" });
  expect(sent.data.transactions[0].trace).toMatchObject({
    category: "loan",
    origin: "transfer",
    actorId: "player",
  });
  const tx = (await read()).transactions[0];
  expect(tx.trace.operationId).toBe(sent.data.transferId);
  expect(tx.trace.category).toBe("loan");
  expect(tx.trace.actorId).toBeUndefined();
  expect(tx.trace.name).toBeUndefined();
  const deposit = await a.post(2, "deposit", {
    amount: 2,
    territoryId: "territory",
  });
  const ref = deposit.data.transactions[0].trace.operationId;
  const ledger = await call("finance.treasuryHistory", {
    ...a.base,
    treasuryAccountId: treasury.id,
    revision: 1,
    page: 0,
    filter: { query: ref, origin: "transfer", direction: "income" },
  });
  expect(ledger.data.total).toBe(1);
  expect(ledger.data.transactions[0].trace.operationId).toBe(ref);
});

it("limits the wallet overview to the DM and never opens a purse by listing it", async () => {
  const dm = await walletSession("dm"),
    player = await walletSession();
  const list = () =>
    call("finance.wallets", { sessionToken: dm.base.sessionToken });
  expect(
    (await call("finance.wallets", { ...player.base, role: "dm" })).status,
  ).toBe(403);
  const before = (await list()).data.wallets;
  expect(
    before.find((w: any) => w.characterId === player.base.characterId),
  ).toMatchObject({ balance: null, total: 0 });
  expect(sqlite.prepare("select count(*) n from account_events").get()?.n).toBe(
    0,
  );
  const own = (
    await player.post(0, "income", { amount: 16, label: "Treasure" })
  ).data;
  const after = (await list()).data.wallets;
  expect(after.find((w: any) => w.accountId === own.accountId)).toMatchObject({
    playerId: "player",
    balance: { gp: 16 },
    version: 1,
    total: 1,
  });
  expect(JSON.stringify(after)).not.toContain("Treasure");
  const history = { ...dm.base, accountId: own.accountId, version: 1, page: 0 };
  expect(
    (await call("finance.history", history)).data.transactions[0].label,
  ).toBe("Treasure");
  const other = await walletSession("other");
  expect(
    (await call("finance.history", { ...history, ...other.base })).status,
  ).toBe(403);
  expect((await other.post(1, "income")).status).toBe(403);
});
it("06.6 inspects one PC and posts owner-bound treasury adjustments once without opening their purse", async () => {
  const dm = await walletSession("dm"),
    player = await walletSession();
  const view = async () =>
    (await versioned("finance.wallets", dm.base)).data.wallets;
  const rows = await view();
  expect(rows).toHaveLength(1);
  const w = rows[0];
  expect(w).toMatchObject({
    balance: null,
    openObligations: 0,
    characterId: "player-character",
  });
  const t = w.treasuries.find((r: any) => r.territoryId === "territory");
  expect(t).toMatchObject({ revision: 0, balance: { gp: 0 } });
  const credit = {
    ...dm.base,
    ownerId: w.playerId,
    treasuryAccountId: t.accountId,
    treasuryName: t.name,
    territoryId: t.territoryId,
    revision: t.revision,
    reason: "Festival grant",
    coin: "gp",
    amount: 12,
    direction: "credit",
    commandId: "festival",
  };
  const post = (changes: object = {}) =>
    versioned("finance.adjustTreasury", { ...credit, ...changes });
  expect((await post(player.base)).status).toBe(403);
  expect((await post({ ownerId: "other" })).status).toBe(409);
  expect((await post({ treasuryAccountId: w.accountId })).status).toBe(403);
  expect((await post({ treasuryName: "Other" })).status).toBe(409);
  expect((await post({ reason: " " })).status).toBe(400);
  expect((await post({ direction: "debit" })).status).toBe(409);
  expect(sqlite.prepare("SELECT count(*) n FROM account_events").get()!.n).toBe(
    0,
  );
  const [a, b] = await Promise.all([post(), post()]);
  expect(a.status, JSON.stringify(a.data)).toBe(200);
  expect(b.data).toEqual(a.data);
  expect((await post({ amount: 20 })).status).toBe(409);
  expect((await post({ commandId: "stale" })).status).toBe(409);
  const debit = {
    revision: 1,
    commandId: "repair",
    direction: "debit",
    reason: "Repair cost",
  };
  expect((await post({ ...debit, amount: 13 })).status).toBe(409);
  expect((await post({ ...debit, amount: 3 })).status).toBe(200);
  expect((await post()).data).toEqual(a.data);
  const posted = await chroniclePage(dm.base.sessionToken, "history", {
    area: "finance",
  });
  expect(posted.items).toHaveLength(2);
  expect(posted.items).toContainEqual(
    expect.objectContaining({
      actorId: "dm",
      reason: "Repair cost",
      target: t.name + " treasury",
      detail: "-3 gp (12 → 9)",
    }),
  );
  const latest = (await view())[0];
  expect(latest.balance).toBeNull();
  expect(
    latest.treasuries.find((r: any) => r.accountId === t.accountId),
  ).toMatchObject({ revision: 2, total: 2, balance: { gp: 9 } });
  const ledger = await versioned("finance.treasuryHistory", {
    ...player.base,
    treasuryAccountId: t.accountId,
    revision: 2,
    page: 0,
    filter: { category: "adjustment" },
  });
  expect(ledger.data.transactions).toMatchObject([
    {
      note: "Repair cost",
      coins: { gp: -3 },
      runningBalance: { gp: 9 },
      trace: { initiator: "dm", category: "adjustment" },
    },
    { note: "Festival grant", trace: { operationId: a.data.operationId } },
  ]);
  expect((await player.post(0, "income")).status).toBe(200);
  expect((await view())[0].balance.gp).toBe(10);
  beforeCommit(() =>
    sqlite.exec(
      "UPDATE territories SET data=json_set(data,'$.name','New owner’s keep') WHERE id='territory'",
    ),
  );
  expect((await post({ revision: 2, commandId: "renamed" })).status).toBe(409);
  expect(
    (await view())[0].treasuries.find((r: any) => r.accountId === t.accountId),
  ).toMatchObject({ revision: 2, balance: { gp: 9 } });
  beforeCommit(() =>
    sqlite.exec(
      "UPDATE characters SET player_id='other' WHERE id='player-character'",
    ),
  );
  expect(
    (
      await post({
        revision: 2,
        commandId: "reassigned",
        treasuryName: "New owner’s keep",
      })
    ).status,
  ).toBe(403);
  expect(
    sqlite
      .prepare("SELECT gp FROM account_totals WHERE account_id=?")
      .get(t.accountId)!.gp,
  ).toBe(9);
});
it("requires a DM, a current purse and a reason for a traceable exact coin adjustment", async () => {
  const player = await walletSession(),
    dm = await walletSession("dm");
  const { accountId } = (await player.post(0, "income")).data;
  const fields = {
    ownerId: "player",
    accountId,
    reason: "  Returned overpayment  ",
    direction: "debit",
    amount: 4,
    commandId: "dm-correction",
  };
  expect((await player.post(1, "adjust", fields)).status).toBe(403);
  expect(
    (await player.post(1, "income", { category: "adjustment" })).status,
  ).toBe(400);
  expect((await dm.post(1, "adjust", { ...fields, reason: " " })).status).toBe(
    400,
  );
  expect(
    (await dm.post(1, "adjust", { ...fields, direction: "other" })).status,
  ).toBe(400);
  expect(
    (await dm.post(1, "adjust", { ...fields, ownerId: "other" })).status,
  ).toBe(409);
  expect(
    (await dm.post(1, "adjust", { ...fields, accountId: "other" })).status,
  ).toBe(403);
  expect((await dm.post(1, "adjust", { ...fields, coin: "sp" })).status).toBe(
    409,
  );
  const posted = await dm.post(1, "adjust", fields);
  expect(posted.status, JSON.stringify(posted.data)).toBe(200);
  expect(posted.data.balance.gp).toBe(6);
  expect((await dm.post(1, "adjust", fields)).data.total).toBe(2);
  expect(
    (await dm.post(1, "adjust", { ...fields, commandId: "stale" })).status,
  ).toBe(409);
  const tx = (await player.read()).data.transactions[0];
  expect(tx).toMatchObject({
    note: "Returned overpayment",
    trace: { category: "adjustment", initiator: "dm", origin: "manual" },
  });
  expect((await player.post(2, "reverse", { id: tx.id })).status).toBe(403);
  expect((await dm.post(2, "reverse", { id: tx.id })).data.balance.gp).toBe(10);
  expect((await player.post(3, "income")).data.balance.gp).toBe(20);
});
it("keeps DM review and adjustments separate from owner-triggered expenses", async () => {
  const player = await walletSession(),
    dm = await walletSession("dm");
  const first = await player.post(0, "schedule", {
    frequency: "monthly",
    startDate: campaignDay(),
    amount: 2,
  });
  expect(first.data.unpaid).toBe(true);
  const credit = await dm.post(1, "adjust", {
    accountId: first.data.accountId,
    ownerId: "player",
    reason: "Campaign reward",
    direction: "credit",
  });
  expect(credit.data.balance.gp).toBe(10);
  expect((await dm.read()).data.balance.gp).toBe(10);
  expect((await player.read()).data.balance.gp).toBe(8);
  expect((await dm.read()).data.balance.gp).toBe(8);
});

it("02.8 rejects imported entries that would corrupt later history", async () => {
  const a = await walletSession();
  const tx = {
    id: 1,
    label: "Imported",
    kind: "income",
    coins: { pp: 0, gp: 1, sp: 0, cp: 0 },
  };
  for (const [label, transactions] of [
    ["exhausted ID", [{ ...tx, id: Number.MAX_SAFE_INTEGER }]],
    ["phantom reversal", [{ ...tx, reverses: 2 }]],
    ["wrong amount", [{ ...tx, id: 2, reverses: 1 }, tx]],
    [
      "negative intermediate balance",
      [
        { ...tx, id: 2 },
        { ...tx, kind: "expense", coins: { ...tx.coins, gp: -1 } },
      ],
    ],
    ["wrong direction", [{ ...tx, kind: "expense" }]],
  ] as const) {
    const result = await a.post(0, "import", {
      transactions,
      recurringExpenses: [],
    });
    expect(result.status, label).toBe(400);
  }
  expect((await a.post(0, "income")).data.balance.gp).toBe(10);
});

it("02.8 rejects unrepresentable and conflicting recurring imports before commitment", async () => {
  const a = await walletSession();
  const schedule = {
    characterId: a.base.characterId,
    scheduleId: "bill",
    active: true,
    startDate: "2099-01-01",
    frequency: "weekly",
    label: "Bill",
    occurrenceCount: 0,
    pp: 0,
    gp: 1,
    sp: 0,
    cp: 0,
  };
  for (const [s, transactions] of [
    [{ ...schedule, gp: 0.25 }, []],
    [{ ...schedule, occurrenceCount: Number.MAX_SAFE_INTEGER }, []],
    [
      schedule,
      [
        {
          id: 1,
          transactionId: "local-recurring:bill:1",
          label: "Bill",
          kind: "income",
          coins: { pp: 0, gp: 1, sp: 0, cp: 0 },
        },
      ],
    ],
  ] as const) {
    expect(
      (await a.post(0, "import", { transactions, recurringExpenses: [s] }))
        .status,
    ).toBe(400);
  }
  expect((await a.read()).data.version).toBe(0);
});

it("02.8 rechecks the selected owner at commit even for a DM transfer", async () => {
  const { pay, a, read } = await paymentSetup();
  const dm = await walletSession("dm");
  const batch = env.DB.batch;
  env.DB.batch = async (statements) => {
    env.DB.batch = batch;
    sqlite.exec(
      "UPDATE characters SET player_id='other' WHERE id='player-character'",
    );
    return batch(statements);
  };
  expect((await pay(dm.base)).status).toBe(409);
  expect((await read()).balance.gp).toBe(0);
  expect((await dm.read()).data.balance.gp).toBe(12);
  expect((await a.read()).status).toBe(403);
});

it("02.8 preserves recurring priority when a scheduled payment coincides with over 250 charges", async () => {
  const { a, decide } = await debtSetup();
  const tomorrow = Date.now() + 86400000;
  const date = new Date(tomorrow).toISOString().slice(0, 10);
  expect((await decide("approve", 0)).status).toBe(200);
  expect((await decide("schedule", 1, { date })).status).toBe(200);
  expect((await a.post(1, "income", { amount: 248 })).status).toBe(200);
  expect(
    (
      await a.post(2, "schedule", {
        frequency: "weekly",
        startDate: date,
        amount: 1,
      })
    ).status,
  ).toBe(200);
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(tomorrow + 250 * 7 * 86400000);
    const payer = await walletSession();
    const first = await payer.read();
    expect(first.status, first.data.error).toBe(200);
    expect(first.data.recurringExpenses[0].occurrenceCount).toBe(250);
    expect(first.data.balance.gp).toBe(10);
    const second = (await payer.read()).data;
    expect(second.balance.gp).toBe(9);
    expect(second.recurringExpenses[0].occurrenceCount).toBe(251);
    expect(second.obligationWaiting).toBe(true);
    expect((await payer.read()).data.total).toBe(253);
    expect(
      (await payer.post(second.version, "income", { amount: 1 })).data.balance
        .gp,
    ).toBe(10);
    expect((await payer.read()).data.balance.gp).toBe(0);
    expect((await payer.read()).data.total).toBe(255);
  } finally {
    vi.useRealTimers();
  }
});

// A fixed seed keeps every failure reproducible. The expected values use
// the campaign exchange rates independently of the app's calculator.
function auditRandom(seed: number) {
  return (bound: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 4294967296) * bound);
  };
}
function copperValue({ pp, gp, sp, cp }: CoinBalances) {
  return 1000n * BigInt(pp) + 200n * BigInt(gp) + 10n * BigInt(sp) + BigInt(cp);
}

it("02.8 reconciles 100,000 mixed-coin change calculations with integer arithmetic", () => {
  const random = auditRandom(2801);
  for (let i = 0; i < 100000; i++) {
    const b = { pp: random(8), gp: random(15), sp: random(22), cp: random(30) };
    const before = copperValue(b);
    const cost = i % 10 === 0 ? Number(before) : random(Number(before) + 400);
    const result = deductCostPreservingCoins(b, cost);
    if (
      before !== copperValue(b) ||
      (BigInt(cost) > before
        ? result !== null
        : !result ||
          Object.values(result).some(
            (v) => v < 0 || !Number.isSafeInteger(v),
          ) ||
          copperValue(result) !== before - BigInt(cost))
    )
      throw Error(JSON.stringify({ i, b, cost, result }));
  }
});

it("02.8 reconciles 100,000 individual postings, deep pages, filters and a new reversal", async () => {
  const a = await walletSession();
  const { accountId } = (await a.read()).data;
  // Exercise the real SQL triggers without 100,000 simulated HTTP requests.
  const start = performance.now();
  sqlite
    .prepare(
      `WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<100000)
    INSERT INTO account_events SELECT ?,i,'op-'||i,NULL,'player','wallet:'||i,'hash','2026-01-01',
    json_object('origin','manual','transactions',json_array(json_object('id',i,'label',CASE WHEN i%1000=0 THEN 'Harbor' ELSE 'Reward' END,
    'category','income','kind','income','coins',json_object('pp',0,'gp',1,'sp',0,'cp',0)))) FROM n`,
    )
    .run(accountId);
  const written = performance.now();
  const page = (page: number, filter?: object) =>
    call("finance.history", {
      ...a.base,
      accountId,
      version: 100000,
      page,
      filter,
    });
  for (const p of [0, 1, 999, 1000, 1999]) {
    queryCount = 0;
    const response = await page(p);
    expect(response.status, response.data.error).toBe(200);
    expect(queryCount).toBeLessThanOrEqual(10);
    expect(response.data.total).toBe(100000);
    expect(response.data.transactions).toHaveLength(50);
    for (const [index, tx] of response.data.transactions.entries()) {
      const n = 100000 - p * 50 - index;
      expect([tx.id, tx.trace.sequence, tx.runningBalance.gp]).toEqual([
        n,
        n,
        n,
      ]);
    }
  }
  const read = performance.now();
  const found = await page(1, {
    query: "harbor",
    origin: "manual",
    direction: "income",
  });
  expect(found.data.total).toBe(100);
  expect(found.data.transactions.at(-1)).toMatchObject({
    id: 1000,
    runningBalance: { gp: 1000 },
  });
  const filtered = performance.now();
  const reversed = await a.post(100000, "reverse", { id: 1 });
  expect(reversed.data.balance.gp).toBe(99999);
  expect((await page(1)).status).toBe(409);
  expect(
    sqlite
      .prepare(
        `SELECT count(*) n FROM ledger_entries l JOIN ledger_links m USING(account_id,seq)
    WHERE seq=version AND gp=CASE WHEN seq=100001 THEN 99999 ELSE seq END`,
      )
      .get()?.n,
  ).toBe(100001);
  console.info("Synthetic SQLite timings (ms)", {
    insert100k: Math.round(written - start),
    fivePages: Math.round(read - written),
    filteredPage: Math.round(filtered - read),
  });
}, 120000);

it("02.8 serializes 32 competing payments and 32 duplicate retries", async () => {
  const { a, read, pay } = await paymentSetup();
  const attempts = Array.from({ length: 32 }, (_, i) => "race-" + i);
  const race = await Promise.all(
    attempts.map((commandId) => pay({ commandId })),
  );
  const won = race.findIndex((r) => r.status === 200);
  expect(race.filter((r) => r.status === 200)).toHaveLength(1);
  expect(race.filter((r) => r.status === 409)).toHaveLength(31);
  const retries = await Promise.all(
    attempts.map(() => pay({ commandId: attempts[won] })),
  );
  expect(
    retries.every(
      (r) =>
        r.status === 200 && r.data.transferId === race[won].data.transferId,
    ),
  ).toBe(true);
  expect((await a.read()).data.balance.gp).toBe(8);
  expect((await read()).balance.gp).toBe(4);
  expect(
    sqlite
      .prepare(
        "SELECT count(*) n FROM account_events WHERE counterparty_id IS NOT NULL",
      )
      .get()?.n,
  ).toBe(2);
  expect(
    sqlite.prepare("SELECT count(*) n FROM transaction_guards").get()?.n,
  ).toBe(0);
}, 30000);

it("02.8 allows at most one of 16 concurrent installments and releases", async () => {
  const { a, read, pay, decide, creditor, list } = await debtSetup();
  expect((await decide("approve", 0)).status).toBe(200);
  const responses = await Promise.all(
    Array.from({ length: 16 }, (_, i) =>
      i % 2 ? pay(3) : decide("release", 1, creditor),
    ),
  );
  expect(responses.filter((r) => r.status === 200)).toHaveLength(1);
  expect(responses.filter((r) => r.status === 409)).toHaveLength(15);
  const sent = (await read()).balance.gp;
  expect([0, 3]).toContain(sent);
  expect((await a.read()).data.balance.gp).toBe(12 - sent);
  expect((await list({ closed: sent === 0 })).items[0]).toMatchObject({
    revision: 2,
    status: sent ? "open" : "released",
    remaining: { gp: 10 - sent },
  });
}, 30000);

it("02.8 conserves every denomination across 400 mixed transfers, failed debits and lost replies", async () => {
  const { owner, guest, read, first } = await sharedTreasury();
  const other = await read();
  const units = ["pp", "gp", "sp", "cp"] as const;
  const empty = () => ({ pp: 0, gp: 0, sp: 0, cp: 0 });
  const purses = [
    {
      id: first.accountId,
      name: "Test player",
      auth: owner.base,
      revision: 1,
      balance: empty(),
    },
    {
      id: other.accountId,
      name: "Test other",
      auth: guest,
      revision: 1,
      balance: empty(),
    },
  ];
  for (const purse of purses) {
    for (const coin of units) {
      const seed = await call("finance.post", {
        ...purse.auth,
        accountId: purse.id,
        version: purse.revision - 1,
        commandId: "seed-" + coin,
        kind: "income",
        label: "Seed",
        amount: 500,
        coin,
      });
      expect(seed.status, seed.data.error).toBe(200);
      purse.balance[coin] = 500;
      purse.revision++;
    }
  }
  const random = auditRandom(2802);
  const totals = sqlite.prepare(
    "SELECT revision,pp,gp,sp,cp FROM account_totals WHERE account_id=?",
  );
  let sent = 0,
    failed = 0;
  for (let i = 0; i < 400; i++) {
    const index = random(2),
      to = 1 - index;
    const source = purses[index],
      dest = purses[to];
    const initiator = source;
    const coins = {
      pp: random(4),
      gp: random(4),
      sp: random(4),
      cp: 1 + random(3),
    };
    if (i % 17 === 0) coins.pp = source.balance.pp + 1;
    const body = {
      ...initiator.auth,
      accountId: initiator.id,
      commandId: "payment-" + i,
      sourceId: source.id,
      sourceRevision: source.revision,
      destinationId: dest.id,
      destinationName: dest.name,
      coins,
    };
    const result = await call("finance.transfer", body);
    if (units.some((c) => source.balance[c] < coins[c])) {
      expect(result.status).toBe(409);
      failed++;
    } else {
      expect(result.status, "iteration " + i + " " + result.data.error).toBe(
        200,
      );
      sent++;
      source.revision++;
      dest.revision++;
      for (const c of units) {
        source.balance[c] -= coins[c];
        dest.balance[c] += coins[c];
      }
      if (i % 7 === 0)
        expect((await call("finance.transfer", body)).data.transferId).toBe(
          result.data.transferId,
        );
    }
    for (const p of purses)
      expect(totals.get(p.id) ?? { revision: 0, ...empty() }).toEqual({
        revision: p.revision,
        ...p.balance,
      });
    for (const c of units)
      expect(purses.reduce((sum, p) => sum + p.balance[c], 0)).toBe(1000);
  }
  expect(sent).toBeGreaterThan(300);
  expect(failed).toBeGreaterThanOrEqual(24);
  expect(
    sqlite
      .prepare(
        "SELECT count(*) n FROM account_events WHERE counterparty_id IS NOT NULL",
      )
      .get()?.n,
  ).toBe(2 * sent);
  expect(sqlite.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  expect(sqlite.prepare("PRAGMA integrity_check").get()?.integrity_check).toBe(
    "ok",
  );
}, 90000);

it("02.8 restores actual worker payments and reversals, retries safely and posts again", async () => {
  const { a, decide, read, pay, list } = await debtSetup();
  const funding = await a.post(1, "deposit", {
    amount: 4,
    territoryId: "territory",
  });
  const treasury = funding.data.accounts.find(
    (x: any) => x.kind === "territory",
  );
  expect((await decide("approve", 0)).status).toBe(200);
  expect(
    (
      await pay(4, 1, {
        sourceId: treasury.id,
        sourceRevision: treasury.revision,
      })
    ).status,
  ).toBe(200);
  const installment = { commandId: "final-payment", sourceRevision: 3 };
  expect((await pay(6, 2, installment)).status).toBe(200);
  const fee = (await a.post(3, "expense", { amount: 1, coin: "cp" })).data;
  expect(
    (await a.post(4, "reverse", { id: fee.transactions[0].id })).data.balance
      .gp,
  ).toBe(2);
  const dir = mkdtempSync(join(tmpdir(), "pcm-recovery-"));
  const source = sqlite;
  try {
    const file = join(dir, "fixture.sql"),
      out = join(dir, "verified");
    const exported = dump(source);
    writeFileSync(file, exported);
    const manifest = verifyBackup(file, out);
    expect(manifest.tables.obligation_events.rows).toBe(4);
    const old = exported.replaceAll('"category":"payment",', "");
    expect(old !== exported).toBe(true);
    const legacy = join(dir, "old.sql");
    writeFileSync(legacy, old);
    expect(
      verifyBackup(legacy, join(dir, "legacy")).tables.obligation_events.rows,
    ).toBe(4);
    sqlite = new DatabaseSync(":memory:");
    sqlite.exec("PRAGMA foreign_keys=ON; BEGIN;");
    sqlite.exec(readFileSync(join(out, "restore.sql"), "utf8"));
    sqlite.exec("COMMIT");
    expect((await list({ closed: true })).items[0]).toMatchObject({
      status: "settled",
      revision: 3,
    });
    expect((await pay(6, 2, installment)).status).toBe(200);
    expect((await read()).balance.gp).toBe(10);
    const restored = (await a.read()).data;
    expect(restored.balance).toEqual({ pp: 0, gp: 2, sp: 0, cp: 0 });
    expect(restored.transactions[1].reversed).toBe(true);
    expect(
      (await a.post(5, "deposit", { territoryId: "territory", amount: 1 })).data
        .balance.gp,
    ).toBe(1);
    expect((await a.read()).data.treasuries.territory.gp).toBe(1);
  } finally {
    if (sqlite !== source) sqlite.close();
    sqlite = source;
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);

it("02.8 drains 1,000 distinct recurring expenses across refreshes without duplicates or skipped schedules", async () => {
  const a = await walletSession();
  const startDate = campaignDay();
  const schedules = Array.from({ length: 1000 }, (_, i) => ({
    characterId: a.base.characterId,
    scheduleId: "bill-" + i,
    active: true,
    startDate,
    frequency: "monthly",
    label: "Dues",
    occurrenceCount: 0,
    pp: 0,
    gp: 0,
    sp: 0,
    cp: 1,
  }));
  const funding = {
    id: 1,
    label: "Start",
    kind: "income",
    coins: { pp: 1, gp: 0, sp: 0, cp: 0 },
  };
  const file = {
    transactions: [funding],
    recurringExpenses: schedules,
    commandId: "initial",
  };
  let result = await a.post(0, "import", file);
  for (let n = 250; n <= 1000; n += 250) {
    expect(result.status, result.data.error).toBe(200);
    expect(result.data.total).toBe(n + 1);
    expect(copperValue(result.data.balance)).toBe(BigInt(1000 - n));
    expect(result.data.recurringWaiting).toBe(n < 1000);
    if (n === 250)
      expect((await a.post(0, "import", file)).data.total).toBe(251);
    result = await a.read();
  }
  expect(result.data.total).toBe(1001);
  expect(
    result.data.recurringExpenses.every((s: any) => s.occurrenceCount === 1),
  ).toBe(true);
  expect(
    sqlite
      .prepare(
        "SELECT count(distinct json_extract(entry,'$.scheduleId')) n FROM ledger_entries",
      )
      .get()?.n,
  ).toBe(1000);
}, 30000);

it("02.8 handles empty filters and a valid imported reversal without weakening duplicate checks", async () => {
  const a = await walletSession();
  const tx = {
    id: 1,
    label: "Reward",
    kind: "income",
    coins: { pp: 0, gp: 2, sp: 0, cp: 0 },
  };
  const reverse = {
    ...tx,
    id: 2,
    kind: "expense",
    reverses: 1,
    coins: { ...tx.coins, gp: -2 },
  };
  const saved = await a.post(0, "import", {
    transactions: [reverse, tx],
    recurringExpenses: [],
  });
  expect(saved.status, saved.data.error).toBe(200);
  expect(saved.data.balance.gp).toBe(0);
  expect(saved.data.transactions[1].reversed).toBe(true);
  expect((await a.post(1, "reverse", { id: 1 })).status).toBe(409);
  const filter = {
    ...a.base,
    accountId: saved.data.accountId,
    version: 1,
    filter: { category: "gift" },
  };
  expect(
    (await call("finance.history", { ...filter, page: 0 })).data,
  ).toMatchObject({ total: 0, transactions: [] });
  expect((await call("finance.history", { ...filter, page: 1 })).status).toBe(
    400,
  );
});

// Exercise the frontend transport, validation and retry IDs in-process.
// Each profile has its own storage. No network request leaves this test.
function profile() {
  const values = new Map<string, string>();
  return {
    location: { search: "" },
    dispatchEvent: () => true,
    localStorage: {
      get length() {
        return values.size;
      },
      key: (index: number) => [...values.keys()][index] ?? null,
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  };
}
it("03.5 checks transfers and obligations only for the initiating account without replaying either", async () => {
  const { body, create } = await debtSetup();
  expect((await call("finance.transfer", body)).status).toBe(200);
  const { canonicalJSON } = await import("../../shared/records.mjs");
  const { digest } = await import("../permissions");
  const before = sqlite.prepare("SELECT total_changes() n").get()?.n;
  for (const [originalAction, request, other] of [
    ["finance.transfer", body, create],
    ["finance.obligation", create, body],
  ] as const) {
    const { sessionToken, ...payload } = request;
    const requestHash = await digest(
      canonicalJSON({ action: originalAction, ...payload }),
    );
    const query = {
      requestHash,
      originalAction,
      reference: request.commandId,
      characterId: request.characterId,
      sessionToken,
    };
    expect((await versioned("recovery.check", query)).data.confirmed).toBe(
      true,
    );
    expect(
      (
        await versioned("recovery.check", {
          ...query,
          sessionToken: other.sessionToken,
          characterId: other.characterId,
        })
      ).data.confirmed,
    ).toBe(false);
  }
  expect(sqlite.prepare("SELECT total_changes() n").get()?.n).toBe(before);
});
it("03.5 checks treasury administration receipts with current DM permissions", async () => {
  const { dm, grant } = await sharedTreasury();
  expect((await grant("both", { commandId: "grant-check" })).status).toBe(200);
  const requestHash = sqlite
    .prepare(
      "SELECT request_hash h FROM account_access_events WHERE command_id='grant-check'",
    )
    .get()?.h;
  const query = {
    ...dm.base,
    originalAction: "finance.access",
    reference: "grant-check",
    requestHash,
  };
  expect((await versioned("recovery.check", query)).data.confirmed).toBe(true);
  sqlite.exec("UPDATE players SET role='player' WHERE id='dm'");
  expect((await versioned("recovery.check", query)).status).toBe(403);
});
it("03.5 verifies interrupted orders and payments, restarts a restored database and reloads with empty browser storage", async () => {
  env.DATABASE_WALLET = "true";
  const source = sqlite;
  const dir = mkdtempSync(join(tmpdir(), "pcm-recovery-"));
  const blank = profile();
  const drop = new Set([
    "finance.post",
    "mission.custom.create",
    "scouting.start",
  ]);
  const counts = new Map<string, number>();
  vi.stubEnv("VITE_DEMO_MODE", "false");
  vi.stubEnv("VITE_API_BACKEND", "d1");
  vi.stubEnv("VITE_DATABASE_WALLET", "true");
  vi.stubEnv("VITE_API_URL", "http://localhost:8787/");
  vi.stubGlobal("window", profile());
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const response = await worker.fetch(new Request(url, init), env);
    if (typeof init.body === "string") {
      const { action } = JSON.parse(init.body);
      counts.set(action, (counts.get(action) ?? 0) + 1);
      if (response.ok && drop.delete(action))
        throw new TypeError("Reply lost after commit");
    }
    return response;
  });
  try {
    vi.setSystemTime(new Date("2026-11-01T14:00:00Z"));
    const api = await import("../../src/google-sheets-api");
    const { pendingSaves } = await import("../../src/app/d1Commands");
    const { territoryService, territoryState } =
      await import("../../src/app/services/territories");
    const { reconcileDraft } = await import("../../src/app/services/recovery");
    const {
      loadTerritoryDraft,
      loadLocalScoutingTimers,
      upsertLocalScoutingTimer,
    } = await import("../../src/app/territoryStorage");
    const id = "player-character",
      territoryId = "territory";
    const login = () =>
      api.login({
        email: "player@example.test",
        password: "local-test-password",
      });
    await login();
    const sessionToken = api.getSessionToken();
    // Custom orders require a thread. Only synthetic data enters this fixture.
    const dm = await signin("dm");
    expect(
      (
        await call("discord.webhook.update", {
          sessionToken: dm,
          targetPlayerId: "player",
          webhookUrl:
            "https://discord.com/api/webhooks/12345678901234567/synthetic-token",
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call("discord.thread.update", {
          sessionToken: dm,
          characterId: id,
          threadId: "12345678901234567",
        })
      ).status,
    ).toBe(200);
    const opening = await api.postSheetAction("finance.open", {
      characterId: id,
      collect: false,
    });
    const saving = {
      characterId: id,
      accountId: opening.accountId,
      version: opening.version,
      kind: "income" as const,
      amount: 37,
      coin: "gp" as const,
      label: "Scout wages",
    };
    await expect(
      api.postSheetAction("finance.post", saving),
    ).rejects.toMatchObject({ code: "uncertain" });
    const force = await createForce(sessionToken);
    const allocations = [
      { retainerId: force.retainerId, soldierType: "Footman, light", men: 10 },
    ];
    const custom = {
      kind: "custom-start" as const,
      id: "custom-order",
      localMissionId: "local-custom",
      territoryId,
      objective: "Watch",
      missionLocation: "Tower",
      startDate: "2026-11-02",
      durationDays: 2,
      allocations,
    };
    const scout = {
      kind: "scouting-start" as const,
      id: "scout-order",
      localMissionId: "local-scout",
      territoryId,
      hexNumber: "3",
      mapX: 30,
      mapY: 40,
      startedAt: new Date().toISOString(),
      durationDays: 2,
      allocations,
    };
    for (const op of [custom, scout]) {
      const state = territoryState(await territoryService.load(id, true));
      territoryService.stage(id, state, {}, op);
      if (op.kind === "scouting-start")
        upsertLocalScoutingTimer({
          ...op,
          characterId: id,
          clientMissionId: op.localMissionId,
          completesAt: "2026-11-03T14:00:00Z",
        });
      const error = await territoryService.sync(id).then(
        () => null,
        (e) => e,
      );
      expect(error?.code, op.kind + " " + error?.message).toBe("uncertain");
      const recovered = await reconcileDraft(
        "territories",
        id,
        true,
        () => true,
      );
      expect(recovered?.pending).toBe(false);
      expect(loadTerritoryDraft(id)).toBeNull();
    }
    const timer = loadLocalScoutingTimers(id)[0];
    expect(timer.serverMissionId).toBeTruthy();
    const saves = pendingSaves("player", id).map(({ save }) => save);
    expect(saves).toHaveLength(3);
    expect(JSON.stringify(saves)).not.toContain(sessionToken);
    expect(JSON.stringify(saves)).not.toContain("Scout wages");
    const before = sqlite.prepare("SELECT total_changes() n").get()?.n;
    for (const save of saves) {
      const { originalAction, reference, requestHash } = save;
      const input = { characterId: id, originalAction, reference, requestHash };
      const reply = await api.postSheetAction("recovery.check", input);
      expect(reply.confirmed, originalAction).toBe(true);
      expect(
        (
          await api.postSheetAction("recovery.check", {
            ...input,
            reference: "different",
          })
        ).confirmed,
      ).toBe(false);
      expect(
        (
          await api.postSheetAction("recovery.check", {
            ...input,
            requestHash: "0".repeat(64),
          })
        ).confirmed,
      ).toBe(false);
    }
    expect(sqlite.prepare("SELECT total_changes() n").get()?.n).toBe(before);
    for (const action of [
      "mission.custom.create",
      "scouting.start",
      "finance.post",
    ])
      expect(counts.get(action)).toBe(1);
    const { originalAction, reference, requestHash } = saves[0];
    const query = { originalAction, reference, requestHash, characterId: id };
    expect(
      (
        await versioned("recovery.check", {
          ...query,
          sessionToken: await signin("other"),
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await versioned("recovery.check", {
          ...query,
          sessionToken: await signin("dm"),
        })
      ).data.confirmed,
    ).toBe(false);
    expect(
      (
        await versioned("recovery.check", {
          ...query,
          sessionToken,
          reference: "",
        })
      ).status,
    ).toBe(400);
    await api.saveJournalEntry({
      characterId: id,
      clientMutationId: "restore-entry",
      title: "Before restart",
      tags: [],
      notes: "The patrol is safe.",
    });
    // 03.6. A DM working on this player's map saves a reveal. No manual
    // revision call is made before backing up or after restarting.
    const beforeReveal = await api.loadTabSyncRevisions(id);
    expect(beforeReveal.journal).toBe(1);
    const originalProfile = window;
    vi.stubGlobal("window", profile());
    await api.login({
      email: "dm@example.test",
      password: "local-test-password",
    });
    const dmState = territoryState(await territoryService.load(id, true));
    const hidden = dmState.territoryHexes.find((h) => h.hexId === "hex-1")!;
    const order = {
      kind: "hex" as const,
      id: "dm-unlock",
      localHexId: hidden.hexId,
      territoryId,
      hexNumber: hidden.hexNumber,
      mapX: 41,
      mapY: 40,
      revealOnly: true,
      dmRevealed: true,
    };
    territoryService.stage(id, dmState, {}, order);
    await territoryService.sync(id);
    vi.stubGlobal("window", originalProfile);
    const afterReveal = await api.loadTabSyncRevisions(id);
    expect(afterReveal.territories).toBe(beforeReveal.territories + 1);
    expect(counts.get("tab.push")).toBeUndefined();
    const file = join(dir, "synthetic.sql"),
      out = join(dir, "verified"),
      database = join(dir, "restored.sqlite");
    writeFileSync(file, dump(sqlite));
    const manifest = verifyBackup(file, out);
    expect(manifest.tables.command_receipts.rows).toBeGreaterThanOrEqual(3);
    const restored = new DatabaseSync(database);
    try {
      restored.exec("PRAGMA foreign_keys=ON; BEGIN;");
      restored.exec(readFileSync(join(out, "restore.sql"), "utf8"));
      restored.exec("COMMIT");
    } finally {
      restored.close();
    }
    sqlite = new DatabaseSync(database);
    sqlite.exec("PRAGMA foreign_keys=ON");
    expect(
      sqlite.prepare("PRAGMA integrity_check").get()?.integrity_check,
    ).toBe("ok");
    expect(sqlite.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    vi.stubGlobal("window", blank);
    expect(api.getSessionToken()).toBe("");
    expect(loadLocalScoutingTimers(id)).toEqual([]);
    await login();
    const campaign = await api.loadSheetData(id);
    expect(campaign.journal[0].notes).toBe("The patrol is safe.");
    expect(await api.loadTabSyncRevisions(id)).toEqual(afterReveal);
    expect(
      campaign.territoryHexes.find((h) => h.hexId === "hex-1")?.dmRevealed,
    ).toBe(true);
    expect(counts.get("tab.push")).toBeUndefined();
    expect(campaign.customMissions?.[0].clientMutationId).toBe(custom.id);
    expect(campaign.scoutingMissions[0].missionId).toBe(timer.serverMissionId);
    expect(
      campaign.retainers.some((row) => row.retainerId === force.retainerId),
    ).toBe(true);
    expect(JSON.stringify(campaign)).not.toContain("DM secret");
    expect((await api.postSheetAction("recovery.check", query)).confirmed).toBe(
      true,
    );
    const book = await api.postSheetAction("finance.snapshot", {
      characterId: id,
      accountId: opening.accountId,
    });
    expect(book.balance.gp).toBe(opening.balance.gp + 37);
    expect(book.total).toBe(opening.total + 1);
    const again = await api.createCustomMission({
      characterId: id,
      clientMutationId: custom.id,
      territoryId,
      objective: custom.objective,
      missionLocation: custom.missionLocation,
      startDate: custom.startDate,
      durationDays: custom.durationDays,
      allocations,
    });
    expect(again.mission.missionId).toBe(
      campaign.customMissions?.[0].missionId,
    );
    expect(
      sqlite.prepare("SELECT count(*) n FROM records WHERE kind='custom'").get()
        ?.n,
    ).toBe(1);
  } finally {
    if (sqlite !== source) sqlite.close();
    sqlite = source;
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);

it("03.2 runs player and DM services through the real D1 dispatcher on a disposable campaign", async () => {
  env.DATABASE_WALLET = "true";
  const player = profile(),
    dm = profile();
  const dropResponse = new Set(["journal.create", "retainer.create"]);
  vi.stubEnv("VITE_DEMO_MODE", "false");
  vi.stubEnv("VITE_API_BACKEND", "d1");
  vi.stubEnv("VITE_DATABASE_WALLET", "true");
  vi.stubEnv("VITE_API_URL", "http://localhost:8787/");
  vi.stubGlobal("window", player);
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const response = await worker.fetch(new Request(url, init), env);
    if (
      response.ok &&
      typeof init.body === "string" &&
      dropResponse.delete(JSON.parse(init.body).action)
    ) {
      throw new TypeError("Simulated lost response after commit");
    }
    return response;
  });
  try {
    const { login, getSessionToken } =
      await import("../../src/google-sheets-api");
    const { journalService: journal } =
      await import("../../src/app/services/journal");
    const { retainerService: retainers } =
      await import("../../src/app/services/retainers");
    const { territoryService: territories, territoryState } =
      await import("../../src/app/services/territories");
    const { loadJournalDraft } = await import("../../src/app/journalStorage");
    const owner = { characterId: "player-character", playerId: "player" };
    const id = owner.characterId;
    const input = {
      title: "Watchtower",
      notes: "First watch",
      tags: ["Patrol"],
    };
    await login({
      email: "player@example.test",
      password: "local-test-password",
    });
    await expect(journal.load("other-character")).rejects.toMatchObject({
      code: "permission",
    });
    journal.saveDraft(owner, [], input);
    await expect(journal.sync(id)).rejects.toMatchObject({ code: "uncertain" });
    expect(loadJournalDraft(id)?.uncertain).toHaveLength(1);
    await journal.sync(id);
    expect(loadJournalDraft(id)).toBeNull();
    const { journal: rows } = await journal.load(id);
    expect(rows).toHaveLength(1);
    expect(
      sqlite
        .prepare("SELECT count(*) n FROM records WHERE kind='journal'")
        .get()?.n,
    ).toBe(1);
    journal.saveDraft(owner, rows, { ...input, notes: "Player edit" }, rows[0]);

    const roster = await retainers.load(id);
    const hire = {
      type: "individual" as const,
      name: "Orrin",
      role: "Guide",
      amount: 2,
      costCoin: "gp" as const,
      wageFrequency: "monthly" as const,
    };
    const draft = retainers.saveDraft(id, roster.retainers, hire);
    await expect(retainers.sync(id)).rejects.toMatchObject({
      code: "uncertain",
    });
    retainers.saveDraft(
      id,
      draft.retainers,
      { ...hire, name: "Orrin II" },
      draft.retainers[0],
    );
    await retainers.sync(id);
    const clientMutationId = "retainer:" + draft.retainers[0].retainerId;
    const duplicate = await call("retainer.create", {
      ...hire,
      characterId: id,
      sessionToken: getSessionToken(),
      clientMutationId,
    });
    expect(duplicate.status).toBe(409);
    expect(
      sqlite
        .prepare("SELECT count(*) n FROM records WHERE kind='retainer'")
        .get()?.n,
    ).toBe(1);
    const state = territoryState(await territories.load(id));
    const territory = state.territories[0];
    territories.stage(
      id,
      state,
      { territories: [{ ...territory, payChurchTithe: true }] },
      {
        id: "tithe-order",
        kind: "tithe",
        territoryId: territory.territoryId,
        payChurchTithe: true,
      },
    );
    await territories.sync(id);

    vi.stubGlobal("window", dm);
    await login({ email: "dm@example.test", password: "local-test-password" });
    expect(loadJournalDraft(id)).toBeNull();
    expect(
      (await retainers.load(id)).retainers.map((row) => row.name),
    ).toContain("Orrin II");
    expect((await territories.load(id)).territories[0].payChurchTithe).toBe(
      true,
    );
    const dmRows = (await journal.load(id)).journal;
    journal.saveDraft(owner, dmRows, { ...input, notes: "DM edit" }, dmRows[0]);
    await journal.sync(id);

    vi.stubGlobal("window", player);
    await expect(journal.sync(id)).rejects.toMatchObject({ code: "conflict" });
    expect(loadJournalDraft(id)?.entries[0].notes).toBe("Player edit");
    expect((await journal.load(id)).journal[0].notes).toBe("DM edit");
    const savedRoster = await retainers.load(id);
    expect(savedRoster.retainers[0].clientMutationId).toBe(clientMutationId);
    retainers.removeDraft(id, savedRoster.retainers, savedRoster.retainers[0]);
    await retainers.sync(id);
    expect((await retainers.load(id)).retainers).toEqual([]);
    vi.stubGlobal("window", dm);
    const edited = await journal.load(id);
    journal.removeDraft(id, edited.journal, edited.journal[0]);
    await journal.sync(id);
    expect((await journal.load(id)).journal).toEqual([]);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});

it("03.3 covers the audited methods, command receipts and all dispatcher groups", () => {
  const inventory = readFileSync("docs/architecture/api.md", "utf8");
  const audited = new Set<string>();
  for (const row of inventory
    .split("\n")
    .filter((row) => /^\| (GET|POST)/.test(row))) {
    const [, method, names] = row.split("|");
    for (const [, action] of names.matchAll(/`([^`]+)`/g)) {
      if (!isApiAction(action)) throw Error("Missing contract for " + action);
      expect(operations[action].method, action).toBe(
        method.replaceAll(" ", ""),
      );
      audited.add(action);
    }
  }
  expect(audited.size).toBe(123);
  expect(new Set(Object.keys(operations))).toEqual(
    new Set([
      ...audited,
      "world.atlas",
      "world.calendar",
      "world.holdings",
      "world.holding",
      "world.holdingReview",
      "world.economy",
      "loyalty.read",
      "diplomacy.desk",
      "diplomacy.mine",
      "diplomacy.quote",
      "diplomacy.send",
      "diplomacy.save",
      "loyalty.save",
      "world.controlPreview",
      "world.control",
      "world.property",
      "world.order",
      "world.legacy",
      "world.linkTerritory",
      "world.legacyReport",
      "world.location",
      "world.pace",
      "world.route",
      "world.water",
      "world.water.save",
      "world.walk",
      "world.circles",
      "world.circle",
      "world.party",
      "world.transport",
      "world.transport.change",
      "world.party.change",
      "world.move",
      "world.tabletop",
      "world.knowledge",
      "world.discoveries",
      "world.local",
      "world.fact",
      "world.maps",
      "world.sites",
      "world.settlement",
      "chat.list",
      "encounter.read",
      "encounter.turn",
      "encounter.seen",
      "chat.read",
      "chat.start",
      "world.grantHex",
      "world.ship",
      "world.explore",
      "adventure.decline",
      "adventure.request",
      "adventure.requests",
      "chat.properties",
      "chat.grantPreview",
      "chat.grant",
      "business.register",
      "business.list",
      "business.collect",
      "business.update",
      "chat.send",
      "chat.seen",
      "world.travelCare",
      "world.resaleRates",
      "world.resaleSave",
      "world.resale",
      "world.sellQuote",
      "world.sell",
      "world.stable",
      "world.boardMount",
      "world.hospitalityRates",
      "world.hospitalitySave",
      "world.recruit",
      "world.moneychanger",
      "world.exchangeRate",
      "world.exchangeSave",
      "world.changeCoins",
      "world.temple",
      "world.templeOrder",
      "world.templeHistory",
      "world.menu",
      "world.serviceOrder",
      "world.shop",
      "world.quote",
      "world.purchase",
      "world.site.save",
      "world.editor",
      "world.editor.change",
      "world.editor.preview",
      "world.visibility",
      "world.report",
      "world.scout",
      "character.overview",
      "roster.list",
      "roster.change",
      "decisions.list",
      "drafts.list",
      "drafts.read",
      "drafts.preview",
      "drafts.change",
      "dates.list",
      "dates.travel.preview",
      "dates.travel",
      "chronicle.list",
      "chronicle.bot",
      "chronicle.delegate",
      "chronicle.targets",
      "chronicle.save",
      "dates.reminder",
      "events.list",
      "events.change",
      "rulings.list",
      "rulings.preview",
      "rulings.save",
      "mail.lookup",
      "mail.counts",
      "mail.preferences",
      "mail.preferences.save",
      "mail.inbox",
      "mail.thread",
      "mail.suggest",
      "mail.directory",
      "mail.postage",
      "mail.rates",
      "mail.address",
      "mail.contacts",
      "mail.sync",
      "mail.contact",
      "mail.npc",
      "mail.decide",
      "mail.notice",
      "mail.send",
      "mail.reply",
      "mail.announce",
      "mail.schedule",
      "mail.change",
      "mail.dismiss",
      "finance.open",
      "finance.snapshot",
      "finance.adjustTreasury",
      "recovery.check",
      "character.register",
      "sheet.read",
      "sheet.update",
      "sheet.review",
      "gear.read",
      "gear.storage",
      "gear.moveCoins",
      "sheet.inbox",
      "gear.change",
      "magic.read",
      "magic.change",
      "progress.read",
      "progress.change",
      "conditions.read",
      "conditions.change",
      "character.availability",
    ]),
  );
  for (const action of [
    ...migratedGameActions,
    ...mediaActions,
    ...adminActions,
    ...documentActions,
  ]) {
    if (!isApiAction(action))
      throw Error("Missing dispatcher action " + action);
    expect(operations[action].method).toBe("POST");
    if (migratedGameActions.has(action) || mediaActions.has(action))
      expect(operations[action].identity, action).toBe("commandId");
  }
});

// Simulate an independent change immediately before the D1 transaction begins.
function beforeCommit(update: () => void) {
  const batch = env.DB.batch;
  env.DB.batch = async (statements) => {
    env.DB.batch = batch;
    update();
    return batch(statements);
  };
}
it("08.11 rejects an order when another grant contests the territory during commit or retry", async () => {
  const sessionToken = await signin();
  const input = {
    sessionToken,
    characterId: "player-character",
    territoryId: "territory",
    commandId: "claim-test",
    payChurchTithe: true,
  };
  sqlite.exec(`INSERT OR IGNORE INTO geo_local_maps(hex_id) VALUES('damocles/M4');
 INSERT INTO geo_territories VALUES('territory','damocles/M4');
 INSERT INTO territories (id,character_id,active,data) VALUES('rival','other-character',1,'{}');`);
  const contest = () =>
    sqlite.exec("INSERT INTO geo_territories VALUES('rival','damocles/M4')");
  const send = () => versioned("territory.tithe.update", input);
  beforeCommit(contest);
  expect((await send()).status).toBe(409);
  expect(
    sqlite
      .prepare("SELECT 1 FROM command_receipts WHERE mutation_id='claim-test'")
      .get(),
  ).toBeUndefined();
  sqlite.exec("DELETE FROM geo_territories WHERE territory_id='rival'");
  expect((await send()).status).toBe(200);
  contest();
  expect((await send()).status).toBe(404);
});
it("03.4 refuses to replay a character creation after reassignment, even if the old JSON still names the creator", async () => {
  const input = {
    sessionToken: await signin(),
    clientMutationId: "new",
    name: "Character",
    classes: [{ label: "Cleric", level: 2 }],
    scores: paperScores,
  };
  const created = await call("character.register", input);
  expect(created.status).toBe(200);
  const id = created.data.character.characterId;
  sqlite.prepare("UPDATE characters SET player_id='other' WHERE id=?").run(id);
  const retry = await call("character.register", input);
  expect(retry.status).toBe(403);
  expect(retry.data.character).toBeUndefined();
  const current = await call(
    "account-roster",
    { sessionToken: await signin("other") },
    true,
  );
  expect(
    current.data.characters.find((c: any) => c.characterId === id).playerId,
  ).toBe("other");
});
it("03.4 uses current privileges for a session opened during a role change", async () => {
  beforeCommit(() =>
    sqlite.exec("UPDATE players SET role='player' WHERE id='dm'"),
  );
  const reply = await call("auth.login", {
    email: "dm@example.test",
    password: "local-test-password",
  });
  expect(reply.status).toBe(200);
  expect(reply.data.currentPlayer.role).toBe("player");
  expect(reply.data.players).toEqual([]);
  expect(reply.data.characters.every((row: any) => row.playerId === "dm")).toBe(
    true,
  );
});
it("06.2a reads DM character cards in a single bounded query without opening or changing accounts", async () => {
  const player = await walletSession();
  const sessionToken = await signin("dm"),
    characterId = player.base.characterId;
  const overview = (characterIds: string[]) =>
    versioned("character.overview", { sessionToken, characterIds });
  expect(
    (
      await versioned("character.overview", {
        sessionToken: player.base.sessionToken,
        characterIds: [characterId],
      })
    ).status,
  ).toBe(403);
  for (const ids of [
    [],
    [characterId, characterId],
    [" "],
    Array.from({ length: 25 }, (_, i) => String(i)),
  ])
    expect((await overview(ids)).status).toBe(400);
  sqlite.exec(`INSERT INTO territories (id,character_id,active,data) VALUES
    ('summer','player-character',1,'{"name":"Summer","population":27,"hexNumber":"2B","scoutingWebhookUrl":"private"}'),
    ('winter','player-character',0,'{"name":"Winter"}')`);
  const start = queryCount;
  const before = await overview([characterId, "other-character", "absent"]);
  expect(queryCount - start).toBeLessThanOrEqual(4);
  expect(before.status).toBe(200);
  const find = (data: any) =>
    data.summaries.find((c: any) => c.characterId === characterId);
  expect(find(before.data)).toMatchObject({
    playerId: "player",
    currentHp: null,
    conditions: [],
    openObligations: 0,
  });
  expect(find(before.data).territories).toContainEqual({
    name: "Summer",
    population: 27,
    hex: "2B",
  });
  expect(JSON.stringify(before.data)).not.toMatch(
    /Winter|scoutingWebhookUrl|absent/,
  );
  expect(sqlite.prepare("SELECT count(*) n FROM account_events").get()?.n).toBe(
    0,
  );
  expect(
    (await player.post(0, "income", { amount: 16, label: "Secret income" }))
      .status,
  ).toBe(200);
  expect(
    (
      await call("sheet.update", {
        sessionToken,
        characterId,
        commandId: "ready",
        expectedRevision: 1,
        section: "basics",
        changes: readinessFields,
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await call("conditions.change", {
        sessionToken,
        characterId,
        expectedRevision: 0,
        sheetRevision: 2,
        commandId: "injured",
        change: {
          ...injury411,
          privateNote: "Do not project",
          adjustments: [
            { target: "currentHp", mode: "add", value: -1 },
            { target: "armorClass", mode: "add", value: 1 },
          ],
        },
      })
    ).status,
  ).toBe(200);
  const after = (await overview([characterId])).data;
  expect(find(after)).toMatchObject({
    sheetRevision: 2,
    wallet: { pp: 0, gp: 16, sp: 0, cp: 0 },
    currentHp: readinessFields.currentHp - 1,
    armorClass: readinessFields.armorClass + 1,
    conditions: ["Sprained ankle"],
  });
  expect(JSON.stringify(after)).not.toMatch(
    /Do not project|Secret income|Keep off it/,
  );
  sqlite.prepare("UPDATE characters SET active=0 WHERE id=?").run(characterId);
  expect((await overview([characterId])).data.summaries).toEqual([]);
});

it("06.2 supplies the DM campaign name without opening characters or wallets", async () => {
  const sessionToken = await signin("dm");
  const player = await signin();
  const change = await call("campaign.update", {
    sessionToken,
    campaignName: "Roads of the North",
  });
  expect(change.status).toBe(200);
  const events = () =>
    sqlite.prepare("SELECT count(*) AS n FROM account_events").get()!.n;
  const before = events();
  for (const action of ["account-roster", "player-roster"]) {
    const roster = await call(action, { sessionToken }, true);
    expect(roster.data.currentPlayer.campaignName).toBe("Roads of the North");
    expect(roster.data.selectedCharacterId).toBeUndefined();
    expect(
      (await call(action, { sessionToken: player }, true)).data.currentPlayer
        .campaignName,
    ).toBeUndefined();
  }
  const login = await call("auth.login", {
    email: "dm@example.test",
    password: "local-test-password",
  });
  expect(login.data.currentPlayer.campaignName).toBe("Roads of the North");
  expect(events()).toBe(before);
});

it("03.4 requires a policy for every action and exposes no anonymous player directory", async () => {
  const { policies, requiresSession } = await import("../permissions");
  expect(Object.keys(policies).sort()).toEqual(Object.keys(operations).sort());
  const anonymous = Object.keys(operations)
    .filter(
      (a) =>
        isApiAction(a) &&
        !requiresSession(
          a,
          operations[a].method === "POST" ? "POST" : "GET",
          undefined,
        ),
    )
    .sort();
  expect(anonymous).toEqual([
    "auth.login",
    "auth.logout",
    "auth.options",
    "auth.password.change",
    "auth.recovery.question",
    "auth.recovery.reset",
    "auth.register",
    "club.schedule.list",
    "guest.schedule.signup",
    "guest.schedule.withdraw",
    "health",
  ]);
  expect((await versioned("auth.options", {}, "GET")).data.players).toEqual([]);
  expect((await call("auth.options", {}, true)).data.players).toEqual([]);
  const player = await signin();
  expect(
    (await call("auth.options", { sessionToken: player }, true)).data.players,
  ).toEqual([{ playerId: "player", displayName: "Test player" }]);
  expect(
    (await call("auth.options", { sessionToken: await signin("dm") }, true))
      .data.players,
  ).toHaveLength(3);
});
it("03.4 separates site, referee and campaign authority and ignores client role flags", async () => {
  const { policies } = await import("../permissions");
  const sessionToken = await signin();
  sqlite.exec("UPDATE players SET site_admin=1,is_referee=1 WHERE id='player'");
  const forged = {
    sessionToken,
    characterId: "player-character",
    role: "dm",
    isDm: true,
    authPlayer: { playerId: "dm", role: "dm" },
  };
  expect((await call("site.admin.check", forged)).status).toBe(200);
  env.DATABASE_WALLET = "true";
  for (const [action, policy] of Object.entries(policies)) {
    if (!isApiAction(action)) throw Error(action);
    if (policy === "dm" || policy === "dmCharacter")
      expect(
        (await call(action, forged, operations[action].method === "GET"))
          .status,
        action,
      ).toBe(403);
  }
  expect(
    (await call("character.create", { ...forged, targetPlayerId: "other" }))
      .status,
  ).toBe(403);
  for (const action of [
    "journal-status",
    "territory-status",
    "retainer-status",
    "bootstrap",
    "sync-revisions",
  ])
    expect(
      (await call(action, { ...forged, characterId: "other-character" }, true))
        .status,
      action,
    ).toBe(403);
  expect(
    (await call("finance.post", { ...forged, kind: "adjust" })).status,
  ).toBe(403);
  const dm = await signin("dm");
  expect(
    (await call("site.admin.check", { sessionToken: dm, isSiteAdmin: true }))
      .status,
  ).toBe(403);
  expect(
    (await call("club.schedule.create", { sessionToken: dm, isReferee: true }))
      .status,
  ).toBe(403);
  expect(
    (
      await call(
        "journal-status",
        { sessionToken: dm, characterId: "other-character" },
        true,
      )
    ).status,
  ).toBe(200);
});

it("03.4 enforces current territory rights on all commands, including old receipts", async () => {
  const sessionToken = await signin(),
    characterId = "player-character";
  const input = {
    sessionToken,
    characterId,
    territoryId: "territory",
    commandId: "tithe",
    payChurchTithe: true,
  };
  expect((await versioned("territory.tithe.update", input)).status).toBe(200);
  const dm = await signin("dm");
  expect(
    (
      await call("player.access.update", {
        sessionToken: dm,
        targetPlayerId: "player",
        territoriesEnabled: false,
      })
    ).status,
  ).toBe(200);
  const { policies } = await import("../permissions");
  for (const [action, policy] of Object.entries(policies))
    if (policy === "territory")
      expect(
        (await call(action, { ...input, territoriesEnabled: true })).status,
        action,
      ).toBe(403);
  expect((await versioned("territory.tithe.update", input)).status).toBe(403);
  const hidden = await versioned(
    "bootstrap",
    { sessionToken, characterId },
    "GET",
  );
  expect(hidden.data).toMatchObject({
    permissions: { territories: false },
    territories: [],
    territoryHexes: [],
    scoutingMissions: [],
    customMissions: [],
  });
  expect(
    (
      await versioned("journal.create", {
        sessionToken,
        characterId,
        clientMutationId: "allowed",
        title: "Notes",
        notes: "Travel",
      })
    ).status,
  ).toBe(200);
  expect(
    (await call("territory-status", { sessionToken: dm, characterId }, true))
      .data.territories,
  ).toHaveLength(1);
});

it("03.4 filters fields on commands, stored replies and status after a role change", async () => {
  const sessionToken = await signin(),
    characterId = "player-character";
  const fields = {
    sessionToken,
    characterId,
    territoryId: "territory",
    hexId: "hex-1",
    cerealFields: 2,
    pastureFields: 0,
    cottonFields: 0,
    commandId: "fields",
  };
  sqlite.exec(`UPDATE players SET role='dm' WHERE id='player';
 UPDATE records SET data=json_set(data,'$.dmRevealed',json('true'),'$.hexPopulationValue',100,'$.settlement','Village','$.settlementName','Home','$.cerealFields',2,'$.pastureFields',0,'$.cottonFields',0,'$.fieldCapacity',2,'$.fieldsInitializedAt','2026-11-01T00:00:00Z','$.reaction','Hostile','$.futureSecret','hidden value') WHERE id='hex-1' AND kind='hex';
 UPDATE territories SET data=json_set(data,'$.poiMapFileId','private-id','$.workbookFileId','private-file','$.scoutingWebhookUrl','hidden value') WHERE id='territory';`);
  const initial = await versioned("territory.fields.update", fields);
  expect(initial.status, initial.data.error).toBe(200);
  expect(initial.data.hex.dmOnlyInformation).toBe("DM secret");
  sqlite.exec("UPDATE players SET role='player' WHERE id='player'");
  for (const result of [
    await versioned("territory.fields.update", fields),
    await versioned("territory.fields.update", {
      ...fields,
      commandId: "fresh",
    }),
    await versioned("territory.tithe.update", {
      sessionToken,
      characterId,
      territoryId: "territory",
      commandId: "tithe",
      payChurchTithe: true,
    }),
    await versioned("territory-status", { sessionToken, characterId }, "GET"),
    await versioned("bootstrap", { sessionToken, characterId }, "GET"),
  ]) {
    expect(result.status, result.data.error).toBe(200);
    expect(JSON.stringify(result.data)).not.toMatch(
      /DM secret|hidden value|dmOnlyInformation|reaction|workbookFileId|poiMapFileId|scoutingWebhookUrl/,
    );
  }
  sqlite.exec(
    "UPDATE records SET data=json_set(data,'$.dmRevealed',json('false')) WHERE kind='hex' AND id='hex-1'",
  );
  expect((await versioned("territory.fields.update", fields)).status).toBe(403);
  expect(
    (
      await call(
        "territory-status",
        { sessionToken: await signin("dm"), characterId },
        true,
      )
    ).data.territoryHexes.find((h: any) => h.hexId === "hex-1")
      .dmOnlyInformation,
  ).toBe("DM secret");
});

it("03.4 stops journal edits if character control changes while saving", async () => {
  const sessionToken = await signin();
  const base = {
    sessionToken,
    characterId: "player-character",
    title: "First",
    notes: "Keep",
    clientMutationId: "control",
  };
  const entry = (await versioned("journal.create", base)).data.entry;
  beforeCommit(() =>
    sqlite.exec(
      "UPDATE characters SET player_id='other' WHERE id='player-character'",
    ),
  );
  const result = await versioned("journal.update", {
    ...base,
    notes: "No longer allowed",
    entryId: entry.entryId,
    expectedUpdatedAt: entry.updatedAt,
  });
  expect(result.status).toBe(403);
  expect(
    sqlite
      .prepare(
        "SELECT json_extract(data,'$.notes') notes FROM records WHERE id=?",
      )
      .get(entry.entryId)?.notes,
  ).toBe("Keep");
  expect(
    sqlite.prepare("SELECT count(*) n FROM transaction_guards").get()?.n,
  ).toBe(0);
});

it("03.4 rolls back DM, site administrator and referee actions on revocation", async () => {
  const sessionToken = await signin("dm");
  const who = "WHERE id='dm'";
  const campaign = () =>
    sqlite.prepare("SELECT value FROM settings WHERE key='campaignName'").get()
      ?.value;
  const before = campaign();
  beforeCommit(() => sqlite.exec("UPDATE players SET role='player' " + who));
  expect(
    (
      await versioned("campaign.update", {
        sessionToken,
        campaignName: "Rejected",
      })
    ).status,
  ).toBe(403);
  expect(campaign()).toBe(before);
  sqlite.exec("UPDATE players SET site_admin=1 " + who);
  beforeCommit(() => sqlite.exec("UPDATE players SET site_admin=0 " + who));
  expect(
    (
      await versioned("site.keys.create", {
        sessionToken,
        expiresAt: new Date(Date.now() + 86400000).toISOString(),
      })
    ).status,
  ).toBe(403);
  expect(
    sqlite.prepare("SELECT count(*) n FROM member_setup_keys").get()?.n,
  ).toBe(0);
  sqlite.exec("UPDATE players SET is_referee=1 " + who);
  beforeCommit(() => sqlite.exec("UPDATE players SET is_referee=0 " + who));
  const game = await versioned("club.schedule.create", {
    sessionToken,
    sessionDate: "2030-01-04",
    startingTime: "18:30",
    ruleSystem: "AD&D",
    referee: "Referee",
    venue: "Table",
    maxPlayers: 5,
  });
  expect(game.status, game.data.error).toBe(403);
  expect(sqlite.prepare("SELECT count(*) n FROM club_games").get()?.n).toBe(0);
});

it("03.4 rejects a revoked session before opening a purse and keeps game receipts atomic", async () => {
  const { base } = await walletSession();
  beforeCommit(() => sqlite.exec("DELETE FROM sessions"));
  expect(
    (await versioned("finance.open", { ...base, collect: true })).status,
  ).toBe(403);
  expect(sqlite.prepare("SELECT count(*) n FROM account_events").get()?.n).toBe(
    0,
  );
  const sessionToken = await signin();
  beforeCommit(() =>
    sqlite.exec(
      "UPDATE players SET data=json_set(data,'$.territoriesEnabled',0) WHERE id='player'",
    ),
  );
  const result = await versioned("territory.create", {
    sessionToken,
    characterId: base.characterId,
    commandId: "no-longer-allowed",
    name: "Outpost",
  });
  expect(result.status, result.data.error).toBe(409);
  expect(
    sqlite
      .prepare(
        "SELECT count(*) n FROM command_receipts WHERE mutation_id='no-longer-allowed'",
      )
      .get()?.n,
  ).toBe(0);
  expect(sqlite.prepare("SELECT count(*) n FROM territories").get()?.n).toBe(1);
});

it("03.4 withholds a roster or delegated balance if access is revoked during a read", async () => {
  const { guest, grant, read: openWallet } = await sharedTreasury();
  expect((await grant("both")).status).toBe(200);
  const { accountId } = await openWallet();
  beforeAccessConfirmation = () =>
    sqlite.exec("UPDATE territories SET active=0 WHERE id='territory'");
  const account = await versioned("finance.snapshot", { ...guest, accountId });
  expect(account.status).toBe(403);
  expect(account.data.accounts).toBeUndefined();
  beforeAccessConfirmation = () =>
    sqlite.exec(
      "UPDATE characters SET player_id='player' WHERE id='other-character'",
    );
  const roster = await call(
    "account-roster",
    { sessionToken: guest.sessionToken },
    true,
  );
  expect(roster.status).toBe(403);
  expect(roster.data.characters).toBeUndefined();
  const dm = await signin("dm");
  beforeAccessConfirmation = () =>
    sqlite.exec("UPDATE players SET role='player' WHERE id='dm'");
  const read = await call(
    "bootstrap",
    { sessionToken: dm, characterId: "player-character" },
    true,
  );
  expect(read.status).toBe(403);
  expect(read.data.territoryHexes).toBeUndefined();
});
it("03.4 suppresses a committed reply if control changes after saving and signals an uncertain outcome", async () => {
  const sessionToken = await signin();
  beforeAccessConfirmation = () =>
    sqlite.exec(
      "UPDATE characters SET player_id='other' WHERE id='player-character'",
    );
  const result = await versioned("journal.create", {
    sessionToken,
    characterId: "player-character",
    title: "First",
    notes: "Keep",
    clientMutationId: "saved-before-change",
  });
  expect(result.status).toBe(503);
  expect(result.data.entry).toBeUndefined();
  expect(
    sqlite
      .prepare(
        "SELECT count(*) n FROM records WHERE mutation_id='saved-before-change'",
      )
      .get()?.n,
  ).toBe(1);
});
it("03.4 keeps a treasury grant separate from the owner's other records", async () => {
  const { guest, grant, read, treasury, post, first, owner } =
    await sharedTreasury();
  expect((await grant("both")).status).toBe(200);
  expect(treasury(await read()).access.permission).toBe("both");
  for (const action of ["journal-status", "territory-status", "bootstrap"]) {
    expect(
      (
        await versioned(
          action,
          { ...guest, characterId: owner.base.characterId },
          "GET",
        )
      ).status,
    ).toBe(403);
  }
  expect(
    (
      await versioned("finance.snapshot", {
        ...guest,
        accountId: first.accountId,
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await post(0, "income", {
        amount: 3,
        territoryId: undefined,
        counterpartyId: undefined,
      })
    ).status,
  ).toBe(200);
  const input = { commandId: "deposit-to-grant" };
  expect((await post(1, "deposit", input)).status).toBe(200);
  await grant("none");
  expect(treasury(await read())).toBeUndefined();
  const replay = await post(1, "deposit", input);
  expect(replay.status).toBe(200);
  expect(replay.data.treasuries).toEqual({});
  expect(treasury(replay.data)).toBeUndefined();
  expect((await owner.read()).data.treasuries.territory.gp).toBe(3);
});

async function versioned(
  action: string,
  input: Record<string, unknown> = {},
  method = "POST",
  version: string = apiVersion,
) {
  const url = new URL("http://localhost:8787/");
  const body = { action, ...input };
  const headers: Record<string, string> = {
    [versionHeader]: version,
    Origin: "http://localhost:5173",
  };
  if (method === "GET")
    for (const [key, value] of Object.entries(body)) {
      if (key === "sessionToken") {
        if (value !== undefined && value !== "")
          headers.Authorization = "Bearer " + String(value);
      } else url.searchParams.set(key, String(value));
    }
  const response = await worker.fetch(
    new Request(url, {
      method,
      headers,
      ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
    }),
    env,
  );
  expect(response.headers.get(versionHeader)).toBe(apiVersion);
  const data: any = await response.json();
  if (response.ok) {
    expect(response.headers.get(actionHeader)).toBe(action);
    if (action.startsWith("rulings.")) validateRuling(action, data, body);
    if (action.startsWith("drafts.")) validateDraftResponse(action, data, body);
    if (action.startsWith("chronicle.")) validateChronicle(action, data, body);
    if (action.startsWith("dates.") || action.startsWith("events."))
      validateDates(action, data, body);
    validateResponse(
      action,
      data,
      input.characterId as string | undefined,
      body,
    );
  } else {
    expect(data).toMatchObject({
      ok: false,
      requestId: response.headers.get("X-Request-ID"),
      code: expect.any(String),
      error: expect.any(String),
    });
  }
  return { status: response.status, data, headers: response.headers };
}

it("03.3 rejects incompatible versions, methods and incomplete writes before dispatch", async () => {
  const { base } = await walletSession();
  const before = queryCount;
  const invalid = await versioned(
    "finance.open",
    { ...base, collect: true },
    "POST",
    "2",
  );
  expect(invalid.status).toBe(400);
  expect(invalid.data.code).toBe("unsupported_version");
  expect((await versioned("journal.delete", base, "GET")).status).toBe(405);
  expect((await versioned("bootstrap", base)).status).toBe(405);
  expect((await versioned("__proto__", base)).status).toBe(400);
  expect(
    (await versioned("journal.delete", { ...base, entryId: "row" })).data.error,
  ).toContain("expectedUpdatedAt");
  expect(
    (
      await versioned("journal.create", {
        ...base,
        title: "Entry",
        notes: "Text",
      })
    ).data.error,
  ).toContain("clientMutationId");
  expect(
    (await versioned("character.delete", { ...base, expectedVersion: "1" }))
      .status,
  ).toBe(400);
  expect(
    (await versioned("finance.open", { ...base, collect: "false" })).status,
  ).toBe(400);
  const post = {
    ...base,
    version: 0,
    accountId: "test",
    kind: "income",
    amount: 1,
    coin: "gp",
    label: "Test",
  };
  expect((await versioned("finance.post", post)).data.error).toContain(
    "commandId",
  );
  expect(
    (await versioned("finance.post", { ...post, commandId: "a", amount: "1" }))
      .data.error,
  ).toContain("amount");
  expect(queryCount).toBe(before);
  expect((await versioned("wallet.backup.save", base)).status).toBe(409);
  expect(
    (await versioned("finance.snapshot", { ...base, sessionToken: "expired" }))
      .status,
  ).toBe(401);
  const options = await worker.fetch(
    new Request("http://localhost/", {
      method: "OPTIONS",
      headers: { Origin: "http://localhost:5173" },
    }),
    env,
  );
  expect(options.headers.get("Access-Control-Allow-Headers")).toContain(
    versionHeader,
  );
  expect(options.headers.get("Access-Control-Allow-Headers")).toContain(
    "Authorization",
  );
  expect(options.headers.get("Access-Control-Expose-Headers")).toContain(
    actionHeader,
  );
  expect((await versioned("club.schedule.list", {}, "GET")).status).toBe(200);
  expect((await versioned("club.schedule.list", {})).status).toBe(401);
  expect((await versioned("club.schedule.list", base)).status).toBe(200);
});

it("03.3 keeps snapshot and versioned history read-only and preserves legacy wallet opening", async () => {
  const { base } = await walletSession();
  const dm = await walletSession("dm");
  const overview = await versioned("finance.wallets", {
    sessionToken: dm.base.sessionToken,
  });
  const accountId = overview.data.wallets.find(
    (w: any) => w.characterId === base.characterId,
  ).accountId;
  const target = { ...base, accountId };
  const history = { ...target, version: 0, page: 0 };
  const changes = () => sqlite.prepare("SELECT total_changes() n").get()?.n;
  const start = changes();
  expect((await versioned("finance.snapshot", target)).status).toBe(409);
  expect((await versioned("finance.history", history)).status).toBe(409);
  expect(
    (
      await versioned("finance.open", {
        ...base,
        accountId: "another",
        collect: false,
      })
    ).status,
  ).toBe(403);
  expect(changes()).toBe(start);
  const opened = await versioned("finance.open", {
    ...dm.base,
    accountId,
    collect: false,
  });
  expect(opened.data).toMatchObject({ ok: true, version: 0, accountId });
  const initialized = changes();
  expect((await versioned("finance.snapshot", target)).data.version).toBe(0);
  expect((await versioned("finance.history", history)).data.page).toBe(0);
  expect(
    (await versioned("finance.history", { ...history, version: 1 })).status,
  ).toBe(409);
  expect(changes()).toBe(initialized);
  const other = overview.data.wallets.find(
    (w: any) => w.characterId === "other-character",
  );
  expect(
    (
      await call("finance.history", {
        ...dm.base,
        characterId: other.characterId,
        accountId: other.accountId,
        version: 0,
        page: 0,
      })
    ).status,
  ).toBe(200);
  expect((await call("finance.read", target)).data.accountId).toBe(accountId);
});

it("03.3 preserves receipt hashes across API versions and rejects stale or changed commands", async () => {
  const { base } = await walletSession();
  const { accountId } = (
    await versioned("finance.open", { ...base, collect: true })
  ).data;
  const payload = {
    ...base,
    accountId,
    commandId: "same-command",
    version: 0,
    kind: "income",
    amount: 3,
    coin: "gp",
    label: "Reward",
  };
  expect((await call("finance.post", payload)).status).toBe(200);
  const replay = await versioned("finance.post", payload);
  expect(replay.data).toMatchObject({
    version: 1,
    total: 1,
    balance: { gp: 3 },
  });
  for (const update of [{ amount: 4 }, { commandId: "new-command" }]) {
    const conflict = await versioned("finance.post", { ...payload, ...update });
    expect(conflict.status).toBe(409);
    expect(conflict.data.code).toBe("conflict");
  }
  expect(
    (await versioned("finance.snapshot", { ...base, accountId })).data.total,
  ).toBe(1);
});

it("03.3 collects due expenses and scheduled debt only on an explicit owner opening", async () => {
  const { a, decide, read } = await debtSetup();
  const date = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  expect((await decide("approve", 0)).status).toBe(200);
  expect((await decide("schedule", 1, { date })).status).toBe(200);
  const saved = await a.post(1, "schedule", {
    frequency: "weekly",
    startDate: date,
    amount: 1,
  });
  expect(saved.status).toBe(200);
  const { version, accountId } = saved.data;
  const dm = await walletSession("dm");
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date(date + "T12:00:00Z"));
    const target = { ...a.base, accountId };
    const start = sqlite.prepare("SELECT total_changes() n").get()?.n;
    for (const [action, input] of [
      ["finance.snapshot", target],
      ["finance.history", { ...target, page: 0, version }],
      ["finance.open", { ...target, collect: false }],
      ["finance.open", { ...dm.base, accountId, collect: true }],
    ] as const) {
      expect((await versioned(action, input)).data).toMatchObject({
        version,
        balance: { gp: 12 },
      });
    }
    expect(sqlite.prepare("SELECT total_changes() n").get()?.n).toBe(start);
    for (let i = 0; i < 2; i++) {
      const result = await versioned("finance.open", {
        ...target,
        collect: true,
      });
      expect(result.data.balance.gp).toBe(1);
      expect(result.data.recurringExpenses[0].occurrenceCount).toBe(1);
    }
    expect((await read()).balance.gp).toBe(10);
  } finally {
    vi.useRealTimers();
  }
});
