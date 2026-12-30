import { moorings } from "../../shared/waterChart";
import { catalogById, catalogGear } from "../../shared/gear";
import { purseValueInCopper } from "../../shared/coins";
import { it, expect, vi } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { authenticated, authorize } from "../permissions";
import { requirePresence } from "../presence";
import { advanceWalks as tickWalks } from "../walks";
import { risk, nextWatch } from "../travelWatch";
import { readWorldCalendar } from "../worldCalendar";
import type { WalkPlan } from "../routePlan";
// These journey fixtures assume an uneventful march. The encounter tests
// below exercise the same scheduler with controlled successes.
const advanceWalks = (db: D1Database, now: number) =>
  tickWalks(db, now, (sides) => sides);
import { publishNotices } from "../campaignNotices";
import { marchRate } from "../../shared/party";
import { squadRate } from "../squadArmor";
import { entryCells } from "../routePlan";
import { boundaries, bearings } from "../../shared/routes";
import { commandHash } from "../game";
import { publicAtlas } from "../geography";
import {
  regionTerrain,
  regionalLink,
  regionSteps,
  landLegs,
} from "../../shared/travelMap";
import { neighboring } from "../../shared/routes";

type Reply = { status: number; data: any };
export function checkPresence(
  context: () => { sqlite: DatabaseSync; db: D1Database },
  signin: (role?: string) => Promise<string>,
  call: (
    action: string,
    input: Record<string, unknown>,
    method?: string,
  ) => Promise<Reply>,
  fields: Record<string, unknown>,
  walletSession: () => Promise<{
    read: () => Promise<Reply>;
    post: (
      version: number,
      kind: string,
      fields: Record<string, unknown>,
    ) => Promise<Reply>;
  }>,
  race: (fn: () => void) => void,
  beforeCommit: (fn: () => void) => void,
) {
  const characterId = "player-character",
    m4 = { hexId: "damocles/M4" },
    f5 = { hexId: "damocles/F5", cellKey: "2.0" },
    city = { hexId: "damocles/AB3", siteId: "printed/AB3" };
  const read = (sessionToken: string, id = characterId) =>
    call("world.location", { sessionToken, characterId: id });
  const move = (
    sessionToken: string,
    version: number,
    operation: string,
    target?: unknown,
    commandId: string = crypto.randomUUID(),
  ) =>
    call("world.move", {
      sessionToken,
      characterId,
      operation,
      expectedVersion: version,
      commandId,
      ...(target !== undefined ? { target } : {}),
    });
  async function setup() {
    const dm = await signin("dm"),
      player = await signin(),
      { sqlite, db } = context();
    const ready = async () =>
      expect(
        (
          await call("sheet.update", {
            sessionToken: player,
            characterId,
            section: "basics",
            expectedRevision: 1,
            changes: fields,
            commandId: "complete",
          })
        ).status,
      ).toBe(200);
    const access = async () =>
      authorize(db, await authenticated(db, player), "world.location", {
        characterId,
      });
    return { dm, player, sqlite, db, ready, access };
  }
  it("DM atlas locates active PCs in one read and follows an unfinished trip without disclosing the roster to a player", async () => {
    const { dm, player, sqlite, ok, book, send, place, b } = await partySetup();
    const roster = async () =>
      (await ok(call("world.maps", { sessionToken: dm }))).positions;
    expect((await call("world.maps", { sessionToken: player })).status).toBe(
      403,
    );
    expect(await roster()).toMatchObject([{ characterId, hexId: m4.hexId }]);
    await place();
    const both = await roster();
    expect(both).toHaveLength(2);
    expect(both).toContainEqual(
      expect.objectContaining({ characterId: b.characterId, cellKey: "4.4" }),
    );
    sqlite
      .prepare("UPDATE characters SET active=0 WHERE id=?")
      .run(b.characterId);
    const { start } = await book({}, true);
    await ok(send(start));
    vi.setSystemTime(Date.now() + 75 * 60000);
    const trip = await roster();
    expect(trip).toHaveLength(1);
    expect(trip[0].transit).toMatchObject({
      from: "M4",
      state: "walking",
      local: false,
    });
    expect(trip[0].transit.fraction).toBeCloseTo(2.5 / 27);
    expect(JSON.stringify(trip)).not.toMatch(
      /note|plan|playerId|party|treasury/,
    );
  });
  it("09.4 checks the entire printed atlas, every road and river in both directions", async () => {
    const { db } = context();
    const { hexes } = await publicAtlas(db);
    expect(hexes).toHaveLength(424);
    const bridges = new Set<string>();
    let edges = 0,
      roads = 0;
    for (const [i, a] of hexes.entries()) {
      expect(regionTerrain(a)).toBeTruthy();
      for (const b of hexes.slice(i + 1)) {
        if (regionSteps(a, b) !== 1) {
          if (neighboring(a, b))
            throw Error("Missing neighbor " + a.code + " " + b.code);
          continue;
        }
        expect(neighboring(a, b)).toBeTruthy();
        edges++;
        const out = regionalLink(a, b),
          back = regionalLink(b, a);
        if ("reason" in out) {
          expect(back).toEqual(out);
          expect(out.reason).toMatch(/open water/i);
          continue;
        }
        expect(back).toEqual({ ...out, from: out.to, to: out.from });
        if (out.road === "Kingsroad") roads++;
        if (out.bridgeSite) {
          bridges.add(out.bridgeSite);
          expect(out).toMatchObject({ road: "Kingsroad", crossing: "Bridge" });
          expect(
            landLegs(out, [
              { mode: "Foot", inches: 12 },
              { mode: "Wagon", load: 15000 },
              { mode: "Heavy horse", load: 5000 },
            ]),
          ).toEqual({
            legs: Array(2).fill({ miles: 13.5, milesPerDay: 22.5 }),
          });
        }
      }
    }
    expect({ edges, roads }).toEqual({
      edges: 1127,
      roads: 87,
    });
    const path = "M4 L3 K2 J2 J3 J4 I5"
      .split(" ")
      .map((code) => hexes.find((h) => h.code === code)!);
    let miles = 0;
    for (const [i, dest] of path.slice(1).entries()) {
      const leg = regionalLink(path[i], dest);
      if ("reason" in leg) throw Error(leg.reason);
      miles += leg.miles;
    }
    expect(miles).toBe(162);
    expect(bridges).toEqual(
      new Set(["K2", "Q2", "X2", "L10", "H11", "S12", "V13"]),
    );
  });
  it("09.4 takes walking pace from the authorized sheet and public plate without recording a journey", async () => {
    const { dm, player, ready, sqlite } = await setup();
    const pace = (sessionToken: string, code: string, expectedVersion = 1) =>
      call("world.pace", {
        characterId,
        sessionToken,
        hexId: "damocles/" + code,
        expectedVersion,
        inches: 32,
      });
    await ready();
    const unplaced = await pace(player, "X2", 0);
    expect(unplaced.status).toBe(200);
    expect(unplaced.data).not.toHaveProperty("origin");
    expect(unplaced.data.issue).toContain("Wallet");
    expect((await move(dm, 0, "place", { hexId: "damocles/W2" })).status).toBe(
      200,
    );
    expect((await pace(await signin("other"), "X2")).status).toBe(403);
    expect((await pace(player, "X2", 0)).status).toBe(409);
    expect((await pace(player, "ZZ99")).status).toBe(400);
    const wallet = await walletSession();
    expect((await wallet.read()).status).toBe(200);
    const before = sqlite
      .prepare("SELECT count(*) AS n FROM geo_movements")
      .get();
    for (const token of [player, dm]) {
      const report = await pace(token, "X2");
      expect(report.data).toMatchObject({
        daily: [27, 18, 9],
        origin: "W2",
        selected: "X2",
        terrain: "Pine forest",
        directMiles: 27,
        step: {
          via: "Kingsroad · Bridge at X2",
          days: 1,
          arrival: expect.any(Number),
        },
      });
      expect((await pace(token, "V3")).data.step).toMatchObject({
        via: "Kingsroad",
        days: 1,
      });
      expect((await pace(token, "M4")).data).not.toHaveProperty("step");
    }
    // STR 18 extends the first band to 1,100 carried coins.
    expect((await wallet.post(0, "income", { amount: 1101 })).status).toBe(200);
    expect((await pace(player, "X2")).data).toMatchObject({
      daily: [18, 9, 4.5],
      step: { days: 1.5 },
    });
    expect((await wallet.post(1, "income", { amount: 1200 })).status).toBe(200);
    const blocked = (await pace(player, "X2")).data;
    expect(blocked.issue).toContain("Overloaded");
    expect(blocked.step).not.toHaveProperty("arrival");
    expect(
      sqlite.prepare("SELECT count(*) AS n FROM geo_movements").get(),
    ).toEqual(before);
    expect((await move(dm, 1, "depart", m4)).status).toBe(200);
    expect((await pace(player, "M5", 2)).data).not.toHaveProperty("origin");
  });
  it("09.5 compares real walking times via printed waypoints and never starts a trip", async () => {
    const { dm, player, ready, sqlite } = await setup();
    const route = (
      sessionToken: string,
      target: unknown,
      via: string[] = [],
      extra: Record<string, unknown> = {},
    ) =>
      call("world.route", {
        sessionToken,
        characterId,
        expectedVersion: 1,
        target,
        via,
        ...extra,
      });
    const g4 = { hexId: "damocles/G4" };
    expect((await route(player, g4, [], { expectedVersion: 0 })).status).toBe(
      409,
    );
    await move(dm, 0, "place", m4);
    expect((await route(player, g4)).data.issue).toBeTruthy();
    await ready();
    expect((await route(player, g4)).data.issue).toContain("Wallet");
    const wallet = await walletSession();
    await wallet.read();
    expect((await route(await signin("other"), g4)).status).toBe(403);
    expect((await route(player, g4, [], { expectedVersion: 0 })).status).toBe(
      409,
    );
    for (const via of [
      ["G4"],
      ["M4"],
      ["ZZ999"],
      ["N5", "N5"],
      ["4.4"],
      Array(13).fill("L3"),
    ]) {
      expect((await route(player, g4, via)).status).toBe(400);
    }
    expect((await route(player, { ...g4, siteId: "printed/AB3" })).status).toBe(
      400,
    );
    expect(
      (await route(player, { hexId: "damocles/M5" })).data.issue,
    ).toContain("water");
    expect(
      (await route(player, { hexId: "damocles/R22" })).data.issue,
    ).toContain("water");
    expect((await route(player, g4, ["M5"])).data.issue).toContain("water");
    const damocles = await route(player, { hexId: "damocles/I5" }, [
      "L3",
      "K2",
      "J2",
      "J3",
      "J4",
    ]);
    expect(damocles.data.fastest).toMatchObject({
      miles: 162,
      path: ["M4", "L3", "K2", "J2", "J3", "J4", "I5"],
    });
    const before = sqlite.prepare("SELECT total_changes() n").get();
    for (const token of [player, dm]) {
      const trip = await route(token, g4, [], {
        asOf: 0,
        inches: 32,
        origin: city,
      });
      expect(trip.status).toBe(200);
      const { fastest, kingsroad, departure, asOf } = trip.data;
      expect(departure).toBeGreaterThanOrEqual(asOf);
      expect(fastest).toMatchObject({ miles: 162, days: 6.25 });
      expect(kingsroad).toMatchObject({ miles: 189, days: 7.25 });
      expect(fastest.path[0]).toBe("M4");
      expect(kingsroad.path.at(-1)).toBe("G4");
      expect(kingsroad.roads.length).toBeGreaterThan(fastest.roads.length);
      expect(kingsroad.arrival).toBeGreaterThan(fastest.arrival);
      expect(damocles.data.fastest.crossings).toContainEqual(
        expect.objectContaining({ label: "Bridge at K2" }),
      );
      const via = await route(token, f5, ["N5", "I5"]);
      expect(via.data.notice).toContain("unconfirmed");
      const path = via.data.fastest.path;
      expect(path.indexOf("N5")).toBeGreaterThan(0);
      expect(path.indexOf("I5")).toBeGreaterThan(path.indexOf("N5"));
      expect(path.at(-1)).toBe("F5");
    }
    expect(sqlite.prepare("SELECT total_changes() n").get()).toEqual(before);
    await wallet.post(0, "income", { amount: 3000 });
    expect((await route(player, g4)).data.issue).toMatch(/overloaded/i);
    await move(dm, 1, "place", city);
    expect((await route(player, g4)).status).toBe(409);
  });
  it("09.5 restricts named travel and local paths to the walking PC's actual observations", async () => {
    // Sight-memory rows stamp saved_ms from SQLite's real clock, while walks use
    // Date.now(). Start at the next 08:00 Eastern so the six-mile walk finishes
    // before 17:00 and the later visit is newer than the table reports.
    const started = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });
    let morning = started;
    for (let dayOffset = 0; dayOffset < 3; dayOffset++) {
      const probe = new Date(started + dayOffset * 86400000);
      const ymd = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/New_York",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(probe);
      for (const utcHour of [12, 13]) {
        const candidate = Date.parse(
          `${ymd}T${String(utcHour).padStart(2, "0")}:00:00Z`,
        );
        const hour = Number(
          new Intl.DateTimeFormat("en-US", {
            timeZone: "America/New_York",
            hour: "numeric",
            hourCycle: "h23",
          }).format(new Date(candidate)),
        );
        if (hour === 8 && candidate > started) {
          morning = candidate;
          dayOffset = 3;
          break;
        }
      }
    }
    vi.setSystemTime(morning);
    const { dm, player, ready, sqlite } = await setup();
    await ready();
    await (await walletSession()).read();
    await move(dm, 0, "place", { ...m4, cellKey: "4.4" });
    const destination = { ...m4, cellKey: "6.4" };
    const plan = (
      token: string,
      target = destination,
      extra: Record<string, unknown> = {},
    ) =>
      call("world.route", {
        sessionToken: token,
        characterId,
        target,
        expectedVersion: 1,
        via: [],
        ...extra,
      });
    const report = (
      pc: string,
      key: string,
      terrain: string,
      level: string,
      drawing?: number,
    ) => {
      sqlite
        .prepare(
          `INSERT INTO geo_sight_memory(character_id,hex_id,cell_key,actor_id,command_id,request_hash,report,source,campaign_date,art,disclosure,zone)
        VALUES(?,'damocles/M4',?,'dm',?,?,'Personal record','Table','2027-01-05',?,?,'America/New_York')`,
        )
        .run(
          pc,
          key,
          crypto.randomUUID(),
          "a".repeat(64),
          JSON.stringify({ terrain, drawing }),
          JSON.stringify({ level, sites: ["Known place"] }),
        );
    };
    report(characterId, "4.4", "Plain", "Surveyed");
    report(characterId, "6.4", "Plain", "Located");
    report("other-character", "5.4", "Plain", "Surveyed");
    const hidden = (await plan(player)).data;
    expect(hidden.issue).toContain("No connected");
    sqlite.exec(
      "INSERT INTO geo_sight_facts(hex_id,cell_key,actor_id,description,activity,observable,terrain,landmark,drawing) VALUES('damocles/M4','5.4','dm','Private dungeon','',0,'Forest','Dungeon',0)",
    );
    expect((await plan(dm)).data.issue).toBe(hidden.issue);
    expect((await plan(player)).data.issue).toBe(hidden.issue);
    expect(
      (await plan(player, destination, { knownSite: "Known place" })).status,
    ).toBe(403);
    // A known river segment with no marked crossing still permits the walk.
    report(characterId, "5.4", "Plain", "Surveyed", 64);
    report(characterId, "6.4", "Plain", "Visited");
    for (const token of [player, dm]) {
      const view = await plan(token, destination, { knownSite: "Known place" });
      expect(view.data.fastest).toMatchObject({
        path: ["4.4", "5.4", "6.4"],
        miles: 6,
      });
      expect(view.data.fastest.days).toBeCloseTo(6 / 27);
      expect(JSON.stringify(view.data)).not.toMatch(
        /Private|Dungeon|Forest|Personal record/,
      );
      expect(
        (await plan(token, destination, { via: ["4.5"] })).data.issue,
      ).toContain("No connected");
      expect((await plan(token, destination, { via: ["M5"] })).status).toBe(
        400,
      );
    }
    const preview = (
      await plan(player, destination, { knownSite: "Known place" })
    ).data.fastest;
    const go = await call("world.walk", {
      sessionToken: player,
      characterId,
      operation: "start",
      expectedVersion: 1,
      commandId: "local-walk",
      knownSite: "Known place",
      target: destination,
      prefer: false,
      via: [],
      signature: preview.signature,
    });
    expect(go.status, JSON.stringify(go.data)).toBe(200);
    const inTransit = (await read(player)).data;
    expect(inTransit.destination).toEqual(destination);
    const [local] = (
      await call("dates.list", { sessionToken: dm, filter: "travel" })
    ).data.items;
    expect(local.trip.mode).toBe("local");
    const req = {
      sessionToken: dm,
      characterId,
      arrival: inTransit.walk.arrival + 3600000,
      crew: local.trip.crew,
    };
    const divert = async (key: string) =>
      call("dates.travel.preview", {
        ...req,
        route: { via: [], destination: key, prefer: false },
      });
    expect((await divert("5.4")).data.path).toEqual(["4.4", "5.4"]);
    expect((await divert("4.5")).status).toBe(400);
    vi.setSystemTime(inTransit.walk.arrival);
    expect(await advanceWalks(context().db, inTransit.walk.arrival)).toBe(0);
    expect((await read(player)).data.current).toEqual(destination);
    // Walking through 5.4 updates stale ground without exposing its hidden site.
    const passed = await call("world.local", {
      sessionToken: player,
      characterId,
      hexId: m4.hexId,
      visit: 3,
    });
    expect(passed.status).toBe(200);
    expect(passed.data.remembered).toContainEqual(
      expect.objectContaining({
        place: { ...m4, cellKey: "5.4" },
        source: "Visit",
        terrain: "Forest",
      }),
    );
    expect(JSON.stringify(passed.data)).not.toMatch(/Private|Dungeon/);
  });
  // Legacy pacing tests isolate encumbrance and attendance. Supply both
  // travelers with weightless test food so hunger doesn't change their ETA.
  async function provisions(
    who: { characterId: string; sessionToken: string },
    weeks = 20,
  ) {
    const prev = await call("gear.read", who);
    const item = { ...catalogGear(catalogById.get("e138")!, weeks), weight: 0 };
    const added = await call("gear.change", {
      ...who,
      commandId: crypto.randomUUID(),
      expectedRevision: prev.data.revision,
      change: { kind: "add", item },
    });
    expect(added.status, JSON.stringify(added.data)).toBe(200);
  }
  async function trip(at = Date.parse("2026-03-07T13:00:00Z"), fed = true) {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(at);
    const ctx = await setup();
    const { dm, player, ready } = ctx;
    await ready();
    await (await walletSession()).read();
    if (fed) await provisions({ characterId, sessionToken: player });
    await move(dm, 0, "place", m4);
    const request = {
      sessionToken: player,
      characterId,
      expectedVersion: 1,
      target: { hexId: "damocles/G4" },
      via: [] as string[],
    };
    const send = (data: Record<string, unknown>) =>
      call("world.walk", {
        sessionToken: player,
        characterId,
        expectedVersion: 2,
        commandId: crypto.randomUUID(),
        ...data,
      });
    const book = async (
      extra: Record<string, unknown> = {},
      prefer = false,
    ) => {
      const q = { ...request, ...extra };
      const view = await call("world.route", q);
      expect(view.status, JSON.stringify(view.data)).toBe(200);
      const walk = prefer ? view.data.kingsroad : view.data.fastest;
      expect(walk, view.data.issue).toBeTruthy();
      return {
        walk,
        view: view.data,
        start: {
          ...q,
          operation: "start",
          prefer,
          signature: walk.signature,
          commandId: crypto.randomUUID(),
        },
      };
    };
    return { ...ctx, send, book };
  }
  async function partySetup(at?: number, fed = true) {
    const ctx = await trip(at, fed);
    const a = { characterId, sessionToken: ctx.player };
    const b = {
      characterId: "other-character",
      sessionToken: await signin("other"),
    };
    const ok = async (r: Promise<Reply>) => {
      const res = await r;
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return res.data;
    };
    const balance = async (who = a) => ok(call("finance.read", who));
    const fund = async (who: typeof a, amount: number) => {
      const { accountId, version } = await balance(who);
      return ok(
        call("finance.post", {
          ...who,
          accountId,
          version,
          commandId: crypto.randomUUID(),
          kind: amount > 0 ? "income" : "expense",
          amount: Math.abs(amount),
          coin: "gp",
          label: "Travel",
        }),
      );
    };
    const raw = (who: typeof a, extra: Record<string, unknown>) =>
      call("world.party.change", {
        ...who,
        commandId: crypto.randomUUID(),
        ...extra,
      });
    const board = (who: typeof a) => ok(call("world.party", who));
    const update = async (
      who: typeof a,
      operation: string,
      extra: Record<string, unknown> = {},
    ) => raw(who, { stamp: (await board(who)).stamp, operation, ...extra });
    const place = (
      expectedVersion = 0,
      target: Record<string, unknown> = { ...m4, cellKey: "4.4" },
    ) =>
      ok(
        call("world.move", {
          sessionToken: ctx.dm,
          characterId: b.characterId,
          commandId: crypto.randomUUID(),
          operation: "place",
          target,
          expectedVersion,
        }),
      );
    const ready = async () => {
      await ok(
        call("sheet.update", {
          ...b,
          section: "basics",
          expectedRevision: 1,
          changes: fields,
          commandId: "complete-other",
        }),
      );
      await ok(call("finance.read", b));
      if (fed) await provisions(b);
    };
    const invite = async () => {
      await ok(update(a, "invite", { name: "Test other" }));
      return (await board(b)).invitations[0].id;
    };
    const join = async () => {
      await place();
      await ready();
      await ok(update(b, "accept", { invite: await invite() }));
    };
    const troops = async (men = 100, armor = "Chain mail") => {
      await ok(
        call("retainer.create", {
          ...a,
          commandId: crypto.randomUUID(),
          type: "force",
          name: "Guard",
          role: "Footman, heavy",
          amount: 30,
          costCoin: "gp",
          wageFrequency: "monthly",
          hiringDate: "2026-10-01",
          roster: [{ soldierType: "Footman, heavy", men, armor }],
        }),
      );
      return (await board(a)).units[0];
    };
    return {
      ...ctx,
      a,
      b,
      ok,
      balance,
      fund,
      raw,
      board,
      update,
      place,
      ready,
      invite,
      join,
      troops,
    };
  }
  it("14.3 queues an unbuilt hex once, checks presence and limits nearby invitations", async () => {
    const { a, b, ok, dm, board, place, update } = await partySetup();
    const at = { ...a, hexId: m4.hexId, visit: 1 };
    expect((await board(a)).nearby).toBeUndefined();
    const card = { name: "Test other", targetId: b.characterId };
    expect((await update(a, "invite", card)).status).toBe(409);
    await place();
    expect((await board(a)).nearby).toContainEqual(
      expect.objectContaining({ name: card.name, id: b.characterId }),
    );
    await ok(update(a, "invite", card));
    expect((await board(a)).members).toMatchObject([
      { leader: true, self: true },
    ]);
    expect((await board(a)).nearby).toBeUndefined();
    expect((await board(b)).invitations).toHaveLength(1);
    expect(
      (
        await call("world.explore", {
          ...at,
          commandId: "wrong",
          hexId: "damocles/G4",
        })
      ).status,
    ).not.toBe(200);
    await ok(call("world.explore", { ...at, commandId: "ask" }));
    await ok(call("world.explore", { ...at, commandId: "ask" }));
    await ok(call("world.explore", { ...at, commandId: "again" }));
    const decisions = await ok(
      call("decisions.list", { sessionToken: dm, filter: "all", home: true }),
    );
    expect(decisions.counts.exploration).toBe(1);
    expect(decisions.items).toContainEqual(
      expect.objectContaining({
        kind: "exploration",
        hexId: m4.hexId,
        code: "M4",
        characterId: a.characterId,
      }),
    );
    expect((await ok(call("world.local", at))).requested).toBe(true);
    expect(
      (await ok(call("world.local", { ...at, ...b }))).requested,
    ).toBeUndefined();
    const maps = (await ok(call("world.maps", { sessionToken: dm }))).maps;
    expect(
      maps.find((m: { hexId: string }) => m.hexId === m4.hexId).requests,
    ).toHaveLength(1);
  });
  it("14.3 stops at the actual midway regional marker, including a previously paused trip", async () => {
    const { a, dm, ok, book, send, db } = await partySetup();
    const { start } = await book();
    await ok(send(start));
    // First ordinary leg crosses the hex boundary before sunset.
    vi.setSystemTime(Date.now() + 8 * 3600000);
    await advanceWalks(db, Date.now());
    const read = () => ok(call("world.location", a));
    const walking = await read();
    const marker = (await ok(call("world.maps", { sessionToken: dm })))
      .positions[0];
    expect(marker.hexId).not.toBe(m4.hexId);
    expect(marker.hexId).toBe("damocles/" + walking.walk.position);
    await ok(send({ operation: "pause", revision: walking.walk.revision }));
    const paused = await read();
    vi.setSystemTime(Date.now() + 86400000);
    await ok(
      send({
        operation: "end",
        revision: paused.walk.revision,
        expectedStop: paused.walk.position,
      }),
    );
    expect((await read()).current).toEqual({ hexId: marker.hexId });
  });
  it("14.3 ends a whole party at its current position, with no remaining travel or replay", async () => {
    const { a, b, join, book, ok, send, board } = await partySetup();
    await join();
    const { start } = await book();
    await ok(send(start));
    const status = async (who: typeof a) => ok(call("world.location", who));
    const walk = (await status(a)).walk;
    expect(walk.position).toBe("M4");
    const end = {
      operation: "end",
      revision: walk.revision,
      expectedStop: walk.position,
      commandId: "end-party",
    };
    expect((await send({ ...end, ...b })).status).toBe(403);
    expect((await send({ ...end, expectedStop: "G4" })).status).toBe(409);
    await ok(send(end));
    await ok(send(end));
    for (const pc of [a, b]) {
      const r = await status(pc);
      expect(r.current.hexId).toBe(m4.hexId);
      expect(r.walk).toBeUndefined();
      expect(r.version).toBe(3);
    }
    expect((await board(a)).members).toHaveLength(2);
  });
  it("10.12a shares a partial ration pack once, after a hungry night, with no interruption to the party", async () => {
    const { a, b, join, ok, book, send, db, sqlite } = await partySetup(
      undefined,
      false,
    );
    await join();
    await provisions(b, 1);
    const { start, walk } = await book();
    await ok(send(start));
    const first = Number(
      sqlite
        .prepare("SELECT next_ms FROM geo_walks WHERE character_id=?")
        .get(characterId)?.next_ms,
    );
    vi.setSystemTime(first + 1000);
    expect(await advanceWalks(db, Date.now())).toBe(0);
    const status = async (who: typeof a) => ok(call("world.location", who));
    const trip = await status(a);
    expect(trip.walk.arrival).toBe(walk.arrival);
    const need = trip.care.needs[0];
    expect(need.deadline).toBe(first + 48 * 3600000);
    const action = (who: typeof a, op: string, commandId: string) =>
      call("world.travelCare", {
        ...who,
        id: need.id,
        commandId,
        operation: op,
        gift: "iron",
        quantity: 4,
      });
    expect((await action(b, "give", "early")).status).toBe(409);
    await ok(action(a, "ask", "ask"));
    expect((await status(b)).care.needs[0].own).toBe(false);
    await ok(action(b, "give", "share"));
    await ok(action(b, "give", "share"));
    expect((await action(b, "give", "again")).status).toBe(409);
    expect((await status(a)).care.needs).toEqual([]);
    expect((await ok(call("gear.read", a))).items[0].quantity).toBe(3);
    expect((await ok(call("gear.read", b))).items[0].quantity).toBe(2);
    expect((await status(a)).walk.lodging[0].meal).toBe("shared");
  });
  it("10.12a enforces rest without taking levels after the party's 48 hours expire", async () => {
    const { a, b, join, ok, book, send, db, sqlite } = await partySetup(
      undefined,
      false,
    );
    await join();
    await provisions(b, 1);
    const { start, walk } = await book();
    await ok(send(start));
    const first = Number(
      sqlite.prepare("SELECT next_ms FROM geo_walks LIMIT 1").get()?.next_ms,
    );
    vi.setSystemTime(first + 1000);
    await advanceWalks(db, Date.now());
    const id = (await ok(call("world.location", a))).care.needs[0].id;
    await ok(
      call("world.travelCare", {
        ...a,
        operation: "ask",
        id,
        commandId: "ask",
      }),
    );
    vi.setSystemTime(first + 48 * 3600000);
    expect(await advanceWalks(db, Date.now())).toBe(0);
    const aNow = await ok(call("world.location", a)),
      bNow = await ok(call("world.location", b));
    expect(aNow.walk.arrival).toBeGreaterThan(walk.arrival);
    expect(bNow.walk.arrival).toBe(aNow.walk.arrival);
    expect(aNow.walk.lodging.at(-1).meal).toBe("missed");
    expect(
      (
        await call("world.travelCare", {
          ...b,
          id,
          operation: "give",
          commandId: "late",
          quantity: 1,
          gift: "iron",
        })
      ).status,
    ).toBe(409);
  });
  it("10.12a covers inn arrears out of a larger coin gift and shelters only paying travelers", async () => {
    const { a, b, join, ok, book, send, db, sqlite } = await partySetup(
      undefined,
      false,
    );
    await join();
    const wallet = await walletSession();
    await ok(wallet.post(0, "income", { amount: 10 }));
    await ok(
      call("world.travelCare", {
        ...a,
        operation: "good",
        commandId: "prefer",
      }),
    );
    const { start } = await book({}, true);
    await ok(send(start));
    vi.spyOn(Math, "random").mockReturnValue(0);
    const first = Number(
      sqlite.prepare("SELECT next_ms FROM geo_walks LIMIT 1").get()?.next_ms,
    );
    vi.setSystemTime(first + 6 * 3600000);
    expect(await tickWalks(db, Date.now(), () => 1)).toBe(0);
    const status = async (who: typeof a) => ok(call("world.location", who));
    const need = (await status(b)).care.needs[0];
    expect(need.price).toBe(15);
    expect((await status(a)).walk.lodging[0].cost).toBe(60);
    const outside = sqlite
      .prepare(
        "SELECT character_id FROM travel_party JOIN travel_encounters ON travel_party.encounter=travel_encounters.id WHERE occurred_ms>?",
      )
      .all(first);
    expect(outside.length).toBeGreaterThan(0);
    expect(outside.every((r) => r.character_id === b.characterId)).toBe(true);
    await ok(
      call("world.travelCare", {
        ...b,
        operation: "ask",
        id: need.id,
        commandId: "ask",
      }),
    );
    const gift = {
      ...a,
      id: need.id,
      operation: "give",
      gift: "coins",
      commandId: "generous",
      quantity: 200,
    };
    await ok(call("world.travelCare", gift));
    await ok(call("world.travelCare", gift));
    const value = async (who: typeof a) => {
      const { pp, gp, sp, cp } = (await ok(call("finance.read", who))).balance;
      return pp * 1000 + gp * 200 + sp * 10 + cp;
    };
    expect(await value(a)).toBe(1740);
    expect(await value(b)).toBe(185);
  });
  it("10.12a enforces rising rest costs while hungry and keeps an unfed rest day at 10%", async () => {
    const { book, send, db, sqlite } = await trip(undefined, false);
    const { start } = await book();
    expect((await send(start)).status).toBe(200);
    const nights = () =>
      sqlite
        .prepare(
          "SELECT tenths,marched FROM hospitality_needs ORDER BY night_ms",
        )
        .all();
    for (let i = 0; i < 6; i++) {
      const sunset = Number(
        sqlite.prepare("SELECT next_ms FROM geo_walks LIMIT 1").get()?.next_ms,
      );
      expect(await advanceWalks(db, sunset)).toBe(0);
    }
    expect(nights().map((n) => n.tenths)).toEqual([1, 3, 5, 7, 8, 10]);
    expect(nights()[4].marched).toBe(0);
  });
  async function encounterSetup(party = true) {
    const ctx = await partySetup();
    const { dm, join, book, send, ok, db, sqlite } = ctx;
    if (party) await join();
    const { start, walk } = await book();
    await ok(send(start));
    const at = Number(
      sqlite.prepare("SELECT next_ms FROM travel_watch").get()!.next_ms,
    );
    vi.setSystemTime(at);
    // D1 serializes competing batches. The test double shares one SQLite connection.
    let pending = Promise.resolve();
    const serial = {
      ...db,
      batch: (statements: D1PreparedStatement[]) => {
        const job = pending.then(() => db.batch(statements));
        pending = job.then(
          () => {},
          () => {},
        );
        return job;
      },
    } as D1Database;
    expect(
      await Promise.all([
        tickWalks(serial, at, () => 1),
        tickWalks(serial, at, () => 1),
      ]),
    ).toEqual([0, 0]);
    const events = sqlite.prepare("SELECT * FROM travel_encounters").all();
    expect(events).toHaveLength(1);
    const encounter = String(events[0].id);
    const ref = { sessionToken: dm, characterId };
    const turn = (
      who: typeof ref,
      operation: string,
      revision: number,
      extra: Record<string, unknown> = {},
    ) =>
      call("encounter.turn", {
        ...who,
        encounter,
        operation,
        revision,
        commandId: crypto.randomUUID(),
        ...extra,
      });
    const describe = {
      description: "Hidden outriders",
      disposition: "hostile",
      quantity: 17,
      body: "Someone signals from the trees.",
    };
    const page = (who: typeof ref) =>
      ok(call("encounter.read", { ...who, encounter }));
    const list = (who: typeof ref, view = "active") =>
      ok(call("chat.list", { sessionToken: who.sessionToken, view }));
    const queue = () =>
      ok(call("decisions.list", { sessionToken: dm, filter: "encounter" }));
    return {
      ...ctx,
      ref,
      turn,
      describe,
      page,
      list,
      queue,
      encounter,
      at,
      walk,
    };
  }
  it("09.13 privately checks one party, permits shared chat and real rolls, closes once and keeps the original arrival", async () => {
    const {
      a,
      b,
      ref,
      turn,
      describe,
      page,
      list,
      queue,
      encounter,
      at,
      walk,
      ok,
      db,
      update,
      sqlite,
    } = await encounterSetup();
    expect((await queue()).items).toMatchObject([
      { kind: "encounter", thread: encounter },
    ]);
    expect((await list(a)).items).toEqual([]);
    expect((await list(ref)).items).toMatchObject([
      { thread: encounter, encounter: true },
    ]);
    expect((await call("encounter.read", { ...a, encounter })).status).toBe(
      403,
    );
    expect((await turn(a, "contact", 0, describe)).status).toBe(403);
    expect((await page(ref)).leader).toEqual("Test player");
    expect((await page(ref)).referee.strength).toBe(2);
    const launch = { ...describe, commandId: "first-contact" };
    await ok(turn(ref, "contact", 0, launch));
    await ok(turn(ref, "contact", 0, launch));
    expect((await turn(ref, "pass", 0)).status).toBe(409);
    expect((await queue()).items).toHaveLength(0);
    const start = (await ok(call("world.location", a))).walk;
    expect(start.encounter).toBe(encounter);
    expect(start.arrival).toBe(walk.arrival);
    const badge = await list(b);
    expect(badge).toMatchObject({
      active: 1,
      unread: 1,
      items: [
        { encounter: true, thread: encounter, characterId: b.characterId },
      ],
    });
    const publicPage = await page(a);
    expect(JSON.stringify(publicPage)).not.toMatch(
      /Hidden outriders|hostile|referee|quantity|other-character/,
    );
    expect(
      (await turn(b, "roll", 1, { private: true, dice: "2d6" })).status,
    ).toBe(403);
    await ok(
      turn(ref, "roll", 1, {
        private: true,
        dice: "2d6",
        body: "Secret morale",
      }),
    );
    expect((await page(ref)).lines.at(-1).body).toContain("Secret morale");
    expect(await list(b)).toEqual(badge);
    expect(await page(a)).toEqual(publicPage);
    await ok(call("encounter.seen", { ...b, encounter, revision: 1 }));
    expect((await list(b)).unread).toBe(0);
    await ok(turn(a, "message", 1, { body: "I hail them." }));
    expect((await queue()).items[0].title).toContain("Encounter chat");
    expect((await page(b)).lines.at(-1).body).toBe("I hail them.");
    expect((await turn(b, "roll", 2, { dice: "999d1" })).status).toBe(400);
    const roll = { dice: "2d6+3", commandId: "only-once" };
    await ok(turn(b, "roll", 2, roll));
    await ok(turn(b, "roll", 2, roll));
    const dice = (await page(a)).lines
      .at(-1)
      .body.match(/2d6\+3 → (\d+) \[(\d+), (\d+)\]/);
    expect(Number(dice[1])).toBe(Number(dice[2]) + Number(dice[3]) + 3);
    vi.setSystemTime(at + 2 * 86400000);
    await advanceWalks(db, Date.now());
    expect((await ok(call("world.location", a))).walk.covered).toBeGreaterThan(
      start.covered,
    );
    expect((await turn(b, "end", 3)).status).toBe(403);
    await ok(turn(ref, "end", 3, { body: "The strangers move on." }));
    expect((await turn(a, "message", 4, { body: "Too late" })).status).toBe(
      409,
    );
    expect((await list(a)).items[0].thread).toBe(encounter);
    expect((await list(a, "past")).items).toHaveLength(0);
    await ok(call("encounter.seen", { ...a, encounter, revision: 4 }));
    expect((await list(b)).items[0].thread).toBe(encounter);
    expect((await list(a, "past")).items[0].thread).toBe(encounter);
    const resumed = (await ok(call("world.location", b))).walk;
    expect(resumed.covered).toBeGreaterThan(start.covered);
    expect(resumed.arrival).toBe(walk.arrival);
    expect(await advanceWalks(db, resumed.arrival)).toBe(0);
    expect(
      sqlite
        .prepare("SELECT count(*) n FROM geo_walks WHERE state='arrived'")
        .get()?.n,
    ).toBe(2);
  });
  it("09.13 expires at 24 hours without alerting players or charging time, even across DST", async () => {
    const { db, sqlite, at, walk, ref, turn, a, b, list, queue, encounter } =
      await encounterSetup(false);
    expect((await call("encounter.read", { ...b, encounter })).status).toBe(
      403,
    );
    vi.setSystemTime(at + 86400000 - 1);
    await advanceWalks(db, Date.now());
    expect((await queue()).items).toHaveLength(1);
    vi.setSystemTime(at + 86400000);
    expect((await turn(ref, "pass", 0)).status).toBe(409);
    expect(await advanceWalks(db, Date.now())).toBe(0);
    expect(
      sqlite.prepare("SELECT state FROM travel_encounters").get()?.state,
    ).toBe("expired");
    expect((await list(a)).unread).toBe(0);
    expect((await queue()).items).toHaveLength(0);
    expect(await advanceWalks(db, walk.arrival)).toBe(0);
    expect(
      sqlite.prepare("SELECT state,arrival_ms FROM geo_walks").get(),
    ).toMatchObject({ state: "arrived", arrival_ms: walk.arrival });
  });
  it("09.13 docks on time before a private pass", async () => {
    const { dm, a, ok, db, sqlite, book, send } = await partySetup();
    await ok(move(dm, 1, "place", coast));
    await ok(
      routeEdit(dm, {
        from: coast.hexId,
        service: undefined,
        channel: "River",
        currentMph: 1,
        cleared: ["Small boat"],
      }),
    );
    await ok(
      launch(dm, {
        port: coast.hexId,
        vessel: "Small boat",
        propulsion: "Oars",
      }),
    );
    await negotiateCrew(dm, a, ok, 2);
    await ok(
      send(
        (
          await book({
            ...waterOrder,
            boarding: { route: routeId, boat: "mine" },
          })
        ).start,
      ),
    );
    const arrival = Number(
      sqlite.prepare("SELECT arrival_ms FROM geo_walks").get()!.arrival_ms,
    );
    vi.setSystemTime(arrival);
    expect(await tickWalks(db, arrival, () => 1)).toBe(0);
    const event = sqlite.prepare("SELECT * FROM travel_encounters").get()!;
    expect(event).toMatchObject({
      state: "waiting",
      terrain: "River",
      odds: 10,
    });
    expect(
      sqlite.prepare("SELECT departure FROM geo_water_boats").get()?.departure,
    ).toBeNull();
    await ok(
      call("encounter.turn", {
        sessionToken: dm,
        characterId,
        encounter: event.id,
        commandId: "pass",
        operation: "pass",
        revision: 0,
      }),
    );
    expect(await advanceWalks(db, arrival)).toBe(0);
    expect(
      sqlite.prepare("SELECT departure FROM geo_water_boats").get()?.departure,
    ).toBeNull();
  });
  it("09.13 only the original leader clears a request, a new request resets 48h, and assumed flight goes to the DM once after arrival", async () => {
    const { a, b, ref, turn, page, describe, queue, at, ok, db, walk, update } =
      await encounterSetup();
    const hour = 3600000;
    await ok(turn(ref, "contact", 0, describe));
    expect((await page(b)).due).toBe(at + 48 * hour);
    await ok(turn(b, "message", 1, { body: "I am here." }));
    expect((await page(a)).due).toBe(at + 48 * hour);
    await ok(turn(a, "roll", 2, { dice: "1d20" }));
    expect((await page(b)).due).toBeUndefined();
    await ok(update(a, "leave"));
    vi.setSystemTime(walk.arrival);
    expect(await advanceWalks(db, Date.now())).toBe(0);
    expect((await ok(call("world.location", a))).walk.state).toBe("arrived");
    await ok(
      turn(ref, "message", 3, { body: "Will you pursue?", needsReply: true }),
    );
    const first = Date.now() + 48 * hour;
    expect((await page(b)).due).toBe(first);
    vi.setSystemTime(first - hour);
    await ok(
      turn(ref, "message", 4, { body: "Last chance?", needsReply: true }),
    );
    const due = Date.now() + 48 * hour;
    vi.setSystemTime(first);
    await ok(turn(ref, "message", 5, { body: "A rider waits." }));
    await ok(turn(b, "message", 6, { body: "I wait too." }));
    expect((await page(a)).due).toBe(due);
    vi.setSystemTime(due);
    expect((await turn(a, "message", 7, { body: "Too late." })).status).toBe(
      409,
    );
    await advanceWalks(db, Date.now());
    await advanceWalks(db, Date.now() + 1);
    expect((await page(a)).fled).toBe(due);
    expect(
      (await page(a)).lines.filter((l: { body: string }) =>
        l.body.includes("assumed to have fled"),
      ),
    ).toHaveLength(1);
    expect((await queue()).items[0].title).toContain("Assumed flight");
    expect((await turn(a, "roll", 8, { dice: "1d20" })).status).toBe(409);
    await ok(turn(ref, "end", 8, { body: "You got away." }));
    expect((await queue()).items).toHaveLength(0);
    expect((await page(a)).lines.at(-1).body).toBe("You got away.");
  });
  it("09.13 checks the correct terrain, road and overnight odds and skips nights spent at inns", async () => {
    const { db, book, ok, send, sqlite } = await partySetup();
    const { start } = await book({}, true);
    await ok(send(start));
    const plan: WalkPlan = JSON.parse(
      String(sqlite.prepare("SELECT plan FROM geo_walks").get()!.plan),
    );
    const here = plan.surroundings![0];
    here.terrain = "Forest";
    here.settled = false;
    plan.near[0] = false;
    plan.roads = [];
    expect(risk(plan, 0, 12, 1, false)?.odds).toBe(10);
    plan.near[0] = true;
    expect(risk(plan, 0, 12, 1, false)?.odds).toBe(20);
    plan.roads = [0];
    expect(risk(plan, 0, 12, 1, false)?.odds).toBe(12);
    here.settled = true;
    expect(risk(plan, 0, 12, 1, false)?.odds).toBe(20);
    for (const h of [18, 22, 4]) {
      expect(risk(plan, 0, h, 201, true)).toBeUndefined();
      expect(risk(plan, 0, h, 1, false)).toBeDefined();
    }
    here.terrain = "Plain";
    expect(risk(plan, 0, 12, 100, false)).toBeUndefined();
    expect(risk(plan, 0, 12, 101, false)).toBeDefined();
    const { calendar } = await readWorldCalendar(db);
    for (const [evening, dawn] of [
      ["2026-03-08T03:00Z", "2026-03-08T08:00Z"],
      ["2026-11-01T02:00Z", "2026-11-01T09:00Z"],
    ]) {
      expect(
        nextWatch(calendar, Date.parse(evening), Date.parse(dawn) + 1),
      ).toBe(Date.parse(dawn));
      expect(
        nextWatch(calendar, Date.parse(evening), Date.parse(dawn)),
      ).toBeNull();
    }
  });
  it("09.13 catches up multiple successful checks without duplicate encounters or extra nights at inns", async () => {
    const { book, send, ok, db, sqlite } = await partySetup();
    await ok((await walletSession()).post(0, "income", { amount: 10 }));
    const { walk, start } = await book({}, true);
    await ok(send(start));
    expect(await tickWalks(db, walk.arrival, () => 1)).toBe(0);
    const hits = sqlite
      .prepare("SELECT occurred_ms FROM travel_encounters ORDER BY occurred_ms")
      .all();
    expect(hits.length).toBeGreaterThan(2);
    expect(new Set(hits.map((x) => x.occurred_ms)).size).toBe(hits.length);
    const inns = sqlite
      .prepare("SELECT night_ms FROM geo_walk_nights WHERE lodging='inn'")
      .all();
    expect(inns.length).toBeGreaterThan(0);
    for (const row of inns)
      expect(
        hits.filter(
          (x) =>
            Number(x.occurred_ms) > Number(row.night_ms) &&
            Number(x.occurred_ms) < Number(row.night_ms) + 14 * 3600000,
        ),
      ).toHaveLength(0);
    expect(await tickWalks(db, walk.arrival, () => 1)).toBe(0);
    expect(
      sqlite.prepare("SELECT count(*) n FROM travel_encounters").get()?.n,
    ).toBe(hits.length);
    expect(sqlite.prepare("SELECT state FROM geo_walks").get()?.state).toBe(
      "arrived",
    );
  });
  async function cargoSetup() {
    const ctx = await partySetup();
    const { sqlite, a, b, ok } = ctx;
    const board = (who = a) => ok(call("world.transport", who));
    const act = async (
      who: typeof a,
      operation: string,
      extra: Record<string, unknown> = {},
    ) =>
      call("world.transport.change", {
        ...who,
        stamp: (await board(who)).stamp,
        commandId: crypto.randomUUID(),
        operation,
        ...extra,
      });
    const add = async (who: typeof a, item: object) => {
      const prev = await ok(call("gear.read", who));
      const after = await ok(
        call("gear.change", {
          ...who,
          commandId: crypto.randomUUID(),
          expectedRevision: prev.revision,
          change: { kind: "add", item },
        }),
      );
      return after.items.at(-1).id;
    };
    const horse = (who: typeof a, code = "e090") =>
      add(who, {
        catalogId: code,
        name: "Horse",
        kind: "Mount",
        weight: null,
        location: "stored",
        bulk: 0,
        magic: 0,
        quantity: 1,
        notes: "",
      });
    const wagon = "test-wagon";
    const park = (who = a, visit = 1) =>
      sqlite.exec(`INSERT INTO finance_accounts(id,kind,entity_id,slot,label) VALUES('test-wagon','escrow','test-wagon','cargo','Wagon');
 INSERT INTO geo_transport_wagons(id,owner,visit,name) VALUES('test-wagon','${who.characterId}',${visit},'Wagon');`);
    return {
      ...ctx,
      board98: board,
      act,
      add,
      horse,
      wagon,
      park,
      coins: (gp: number) => ({ gp, sp: 0, cp: 0, pp: 0 }),
    };
  }

  it("Available Purse spends personal coins first, then attached saddlebags and reprices load", async () => {
    const { a, ok, act, add, horse, coins, board98 } = await cargoSetup();
    const wallet = await walletSession();
    await ok(wallet.post(0, "income", { amount: 10 }));
    const mount = await horse(a);
    const bag = await add(a, {
      catalogId: "e148",
      kind: "Container",
      name: "Saddle bags",
      weight: 150,
      location: mount,
      quantity: 1,
      bulk: 0,
      magic: 0,
      notes: "",
    });
    const hold = "bag:" + bag;
    await ok(
      call("sheet.update", {
        ...a,
        section: "basics",
        expectedRevision: 2,
        commandId: "size",
        changes: { weightLb: 150, heightInches: 66 },
      }),
    );
    await ok(act(a, "pack", { hold, coins: coins(8) }));
    const read = async () => await ok(wallet.read());
    expect((await read()).balance).toEqual(coins(2));
    await ok(act(a, "select", { choice: { mode: "Ride", mount } }));
    const loaded = await read();
    expect(loaded.balance).toEqual(coins(10));
    expect((await board98()).balance).toEqual(coins(2));
    const cmd = { amount: 5, commandId: "both" };
    await ok(wallet.post(loaded.version, "expense", cmd));
    await ok(wallet.post(loaded.version, "expense", cmd));
    const after = await read();
    expect(after.balance).toEqual(coins(5));
    const gear = await ok(call("gear.read", a));
    expect(gear.purse).toBe(0);
    expect(
      gear.items.find((i: { id: string }) => i.id === "purse:" + bag).weight,
    ).toBe(5);
    await ok(act(a, "park", { mount }));
    expect((await read()).balance).toEqual(coins(0));
    expect(
      (await wallet.post(after.version, "expense", { amount: 1 })).status,
    ).toBe(409);
    await ok(act(a, "select", { choice: { mode: "Ride", mount } }));
    await ok(wallet.post(after.version, "expense", { amount: 5 }));
    expect((await read()).balance).toEqual(coins(0));
    expect((await board98()).holds[0].balance).toEqual(coins(0));
  });
  it("10.12b charges for the rider and mount separately once at an inn", async () => {
    const { a, act, ok, horse, book, send, sqlite, db, add } =
      await cargoSetup();
    const wallet = await walletSession();
    await ok(wallet.post(0, "income", { amount: 10 }));
    const mount = await horse(a);
    await add(a, catalogGear(catalogById.get("e136")!, 2));
    await ok(act(a, "select", { choice: { mode: "Lead", mount } }));
    const { start, walk } = await book({}, true);
    expect(walk.stableCp).toBe(50);
    expect(walk.grainDays).toBe(2);
    await ok(send(start));
    vi.spyOn(Math, "random").mockReturnValue(0);
    const first = Number(
      sqlite.prepare("SELECT next_ms FROM geo_walks LIMIT 1").get()?.next_ms,
    );
    vi.setSystemTime(first + 1000);
    for (let i = 0; i < 2; i++)
      expect(await advanceWalks(db, Date.now())).toBe(0);
    const trip = await ok(call("world.location", a));
    expect(trip.walk.lodging[0]).toMatchObject({
      feed: "inn",
      feedCost: 50,
      meal: "inn",
      cost: 15,
    });
    expect((await ok(call("gear.read", a))).items.at(-1).quantity).toBe(2);
    expect(
      sqlite.prepare("SELECT count(*) n FROM stable_nights").get()?.n,
    ).toBe(1);
  });
  it("10.12b accepts coins for an animal at an inn while keeping the original leg price", async () => {
    const { a, b, act, ok, join, horse, book, send, sqlite, db } =
      await cargoSetup();
    await join();
    const wallet = await walletSession();
    await ok(wallet.post(0, "income", { amount: 10 }));
    const mount = await horse(b);
    await ok(act(b, "select", { choice: { mode: "Lead", mount } }));
    const { start } = await book({}, true);
    await ok(send(start));
    vi.spyOn(Math, "random").mockReturnValue(0);
    const first = Number(
      sqlite.prepare("SELECT next_ms FROM geo_walks LIMIT 1").get()?.next_ms,
    );
    vi.setSystemTime(first + 1000);
    expect(await advanceWalks(db, Date.now())).toBe(0);
    const need = (await ok(call("world.location", b))).care.needs[0];
    expect(need).toMatchObject({
      animal: "Horse",
      price: 50,
      deadline: first + 48 * 3600000,
    });
    await ok(
      call("world.travelCare", {
        ...b,
        operation: "ask",
        id: need.id,
        commandId: "ask",
      }),
    );
    const gift = {
      ...a,
      id: need.id,
      operation: "give",
      gift: "coins",
      quantity: 50,
      commandId: "give",
    };
    expect(
      (await call("world.travelCare", { ...gift, quantity: 49 })).status,
    ).toBe(400);
    await ok(call("world.travelCare", gift));
    await ok(call("world.travelCare", gift));
    expect((await ok(call("world.location", b))).walk.lodging[0]).toMatchObject(
      { feed: "shared", feedCost: 0, meal: "iron" },
    );
    expect((await ok(call("finance.snapshot", a))).balance).toEqual({
      pp: 0,
      gp: 9,
      sp: 13,
      cp: 5,
    });
  });
  it("10.12b uses selected packs before asking for grain, then accepts just one party offer", async () => {
    const { a, b, act, ok, join, horse, book, send, sqlite, db, add } =
      await cargoSetup();
    await join();
    const mount = await horse(a);
    const grain = catalogGear(catalogById.get("e136")!);
    await add(a, { ...grain, location: "stored" });
    await add(a, { ...grain, location: mount });
    await add(b, { ...grain, quantity: 3 });
    await ok(act(a, "select", { choice: { mode: "Lead", mount } }));
    const { start } = await book();
    await ok(send(start));
    const tick = async () => {
      vi.setSystemTime(
        Number(
          sqlite
            .prepare("SELECT next_ms FROM geo_walks WHERE character_id=?")
            .get(characterId)?.next_ms,
        ) + 1000,
      );
      expect(await advanceWalks(db, Date.now())).toBe(0);
      return ok(call("world.location", a));
    };
    expect((await tick()).walk.lodging[0].feed).toBe("pack");
    const trip = await tick();
    expect(trip.walk.lodging[0].feed).toBe("pending");
    const need = trip.care.needs[0];
    expect(need.animal).toBe("Horse");
    await ok(
      call("world.travelCare", {
        ...a,
        operation: "ask",
        id: need.id,
        commandId: "feed",
      }),
    );
    const share = {
      ...b,
      id: need.id,
      operation: "give",
      gift: "grain",
      quantity: 2,
      commandId: "gift",
    };
    expect(
      (await call("world.travelCare", { ...share, gift: "iron" })).status,
    ).toBe(400);
    await ok(call("world.travelCare", share));
    await ok(call("world.travelCare", share));
    expect(
      (await call("world.travelCare", { ...share, commandId: "again" })).status,
    ).toBe(409);
    expect((await ok(call("world.location", a))).walk.lodging[0].feed).toBe(
      "shared",
    );
    expect((await ok(call("gear.read", a))).items.at(-1)).toMatchObject({
      catalogId: "e136",
      quantity: 1,
      location: "carried",
    });
  });
  it("10.12b feeds a hitched team from wagon grain without touching its coins or other cargo", async () => {
    const {
      a,
      act,
      ok,
      horse,
      book,
      send,
      sqlite,
      db,
      add,
      dm,
      park,
      wagon,
      board98,
    } = await cargoSetup();
    await ok(
      move(dm, 1, "place", { hexId: "damocles/I5", siteId: "printed/I5" }),
    );
    park(a, 2);
    const mount = await horse(a);
    const item = await add(a, catalogGear(catalogById.get("e136")!, 3));
    await ok(act(a, "load", { wagon, item, quantity: 3 }));
    await ok(
      act(a, "select", { choice: { mode: "Drive", wagon, team: [mount] } }),
    );
    const { start } = await book({
      expectedVersion: 2,
      target: { hexId: "damocles/J2" },
    });
    await ok(send(start));
    const first = Number(
      sqlite.prepare("SELECT next_ms FROM geo_walks LIMIT 1").get()?.next_ms,
    );
    vi.setSystemTime(first + 1000);
    expect(await advanceWalks(db, Date.now())).toBe(0);
    expect((await ok(call("world.location", a))).walk.lodging[0].feed).toBe(
      "wagon",
    );
    expect((await board98()).wagons[0].cargo[0].quantity).toBe(2);
    // Grain has no listed encumbrance.
    expect((await board98()).wagons[0].used).toBe(0);
  });
  it("10.12b tracks hunger independently and overlaps a rider and animal's mandatory rest", async () => {
    const { a, act, ok, horse, book, send, sqlite, db } = await cargoSetup();
    const mount = await horse(a);
    const gear = await ok(call("gear.read", a));
    await ok(
      call("gear.change", {
        ...a,
        expectedRevision: gear.revision,
        commandId: "no-rations",
        change: { kind: "remove", id: gear.items[0].id },
      }),
    );
    await ok(act(a, "select", { choice: { mode: "Lead", mount } }));
    const { start, walk } = await book();
    await ok(send(start));
    for (let i = 0; i < 2; i++) {
      const first = Number(
        sqlite.prepare("SELECT next_ms FROM geo_walks LIMIT 1").get()?.next_ms,
      );
      vi.setSystemTime(first + 1000);
      expect(await advanceWalks(db, Date.now())).toBe(0);
      if (!i)
        expect((await ok(call("world.location", a))).walk.arrival).toBe(
          walk.arrival + 54 * 60000,
        );
    }
    expect(
      sqlite
        .prepare("SELECT tenths FROM stable_nights ORDER BY night_ms")
        .all()
        .map((x) => x.tenths),
    ).toEqual([1, 3]);
    expect(
      sqlite
        .prepare("SELECT tenths FROM hospitality_needs ORDER BY night_ms")
        .all()
        .map((x) => x.tenths),
    ).toEqual([1, 3]);
  });
  const harbor = { hexId: "damocles/D12", siteId: "printed/D12" };
  const port = { hexId: "damocles/G16", siteId: "printed/G16" };
  const ferry = {
    vessel: "Small merchant",
    propulsion: "Sail",
    capacity: 12,
    mounts: true,
    wagons: true,
    hour: 10,
  };
  const passage = {
    name: "Western channel",
    from: harbor.hexId,
    to: port.hexId,
    channel: "Sea",
    miles: 90,
    currentMph: 0,
    cleared: ["Small merchant", "Warship"],
    open: true,
    service: ferry,
  };
  const routeId = "west";
  const waterOrder = {
    target: port,
    expectedVersion: 2,
    boarding: { route: routeId },
  };
  const routeEdit = (dm: string, changes: object = {}, v = 0) =>
    call("world.water.save", {
      sessionToken: dm,
      id: routeId,
      kind: "route",
      expectedVersion: v,
      details: { ...passage, ...changes },
    });
  const launch = (dm: string, changes: object = {}, v = 0) =>
    call("world.water.save", {
      sessionToken: dm,
      id: "mine",
      kind: "boat",
      expectedVersion: v,
      details: {
        ...ferry,
        name: "Morning Star",
        owner: characterId,
        port: harbor.hexId,
        ...changes,
      },
    });
  it("10.12g quotes inclusive campaign dates, locks in prices before weather and does not debit failed or repeated boardings", async () => {
    const { a, dm, ok, book, send, fund, balance, sqlite } = await partySetup();
    await ok(move(dm, 1, "place", harbor));
    expect(
      (await routeEdit(dm, { channel: "Lake", openSea: true })).status,
    ).toBe(400);
    expect(
      (
        await routeEdit(dm, {
          channel: "River",
          cleared: ["Raft"],
          service: { ...ferry, vessel: "Raft" },
        })
      ).status,
    ).toBe(400);
    await ok(routeEdit(dm, { openSea: false, miles: 12 }));
    const old = await book(waterOrder);
    expect(old.view.water.fare).toMatchObject({ days: 1, totalSp: 4 });
    await ok(routeEdit(dm, { openSea: true, dangerous: true }, 1));
    expect((await send(old.start)).status).toEqual(409);
    const q = await book(waterOrder);
    expect(q.view.water.fare).toMatchObject({ days: 3, totalSp: 36 });
    expect((await send(q.start)).status).toBe(409);
    expect(
      sqlite.prepare("SELECT count(*) n FROM geo_water_bookings").get()?.n,
    ).toBe(0);
    await fund(a, 5);
    const fresh = await book(waterOrder);
    const roll = vi.spyOn(Math, "random").mockReturnValue(0.01);
    try {
      await ok(send(fresh.start));
    } finally {
      roll.mockRestore();
    }
    await ok(send(fresh.start));
    expect(purseValueInCopper((await balance()).balance)).toBe(640);
    const trip = await ok(call("world.location", a));
    expect(trip.walk.voyage).toMatchObject({
      fareSp: 36,
      billedDays: 3,
      weather: expect.stringContaining("Storm"),
    });
    expect(
      sqlite.prepare("SELECT count(*) n FROM geo_water_bookings").get()?.n,
    ).toBe(1);
  });
  it("10.12g binds each approval to the quoted berths and shares, debits all purses together and allows withdrawal", async () => {
    const {
      a,
      b,
      dm,
      join,
      place,
      ok,
      book,
      send,
      board98,
      act,
      balance,
      fund,
    } = await cargoSetup();
    await join();
    await ok(move(dm, 1, "place", harbor));
    await place(1, harbor);
    await fund(a, 6);
    await fund(b, 6);
    await ok(routeEdit(dm, { openSea: false }));
    const q = await book(waterOrder);
    const passengers = q.view.water.fare.passengers.map(
      (p: { token: string; leader: boolean }) => ({
        token: p.token,
        berth: p.leader ? "Shared berth" : "Private cabin",
        shareSp: p.leader ? 90 : 120,
      }),
    );
    const order = { ...waterOrder, boarding: { route: routeId, passengers } };
    const invalid = async (rows: unknown) =>
      call("world.route", {
        ...a,
        ...order,
        via: [],
        boarding: { route: routeId, passengers: rows },
      });
    expect((await invalid([passengers[0], passengers[0]])).status).toBe(400);
    expect(
      (await invalid([{ ...passengers[0], shareSp: 1 }, passengers[1]])).status,
    ).toBe(409);
    const split = await book(order);
    expect(split.view.water.fare.totalSp).toBe(210);
    expect((await send(split.start)).status).toBe(409);
    await ok(
      send({ ...split.start, commandId: "share", operation: "propose" }),
    );
    expect((await ok(call("world.water", a))).proposal).toEqual(order.boarding);
    const request = (await board98(b)).request;
    expect(request.passage).toMatchObject({
      totalSp: 210,
      shareSp: 120,
      berth: "Private cabin",
      wagon: false,
    });
    const approval = { signature: request.signature, shareSp: 120 };
    expect((await act(b, "approve", { ...approval, shareSp: 1 })).status).toBe(
      409,
    );
    await ok(act(b, "approve", approval));
    await ok(act(b, "decline", approval));
    expect((await send(split.start)).status).toBe(409);
    await ok(act(b, "approve", approval));
    const swapped = await book({
      ...order,
      boarding: {
        ...order.boarding,
        passengers: passengers.map((p: { berth: string }) => ({
          ...p,
          berth: p.berth === "Shared berth" ? "Private cabin" : "Shared berth",
        })),
      },
    });
    expect((await send(swapped.start)).status).toBe(409);
    await fund(b, -1);
    expect((await send(split.start)).status).toBe(409);
    expect((await balance()).balance.gp).toBe(6);
    await fund(b, 1);
    await ok(send(split.start));
    await ok(send(split.start));
    expect(purseValueInCopper((await balance()).balance)).toBe(300);
    expect(purseValueInCopper((await balance(b)).balance)).toBe(0);
    expect((await board98(b)).request).toBeUndefined();
  });
  it("10.12g requires explicit approval for both a fare and a wagon, and rejects expired approvals", async () => {
    const {
      dm,
      a,
      b,
      join,
      place,
      park,
      horse,
      wagon,
      act,
      board98,
      fund,
      book,
      ok,
      send,
      balance,
    } = await cargoSetup();
    await join();
    await ok(move(dm, 1, "place", harbor));
    await place(1, harbor);
    await fund(a, 20);
    await fund(b, 10);
    park(b, 2);
    const mount = await horse(b);
    await ok(
      act(b, "select", { choice: { mode: "Drive", wagon, team: [mount] } }),
    );
    await ok(routeEdit(dm));
    const q = await book(waterOrder);
    const passengers = q.view.water.fare.passengers.map(
      (p: { token: string; leader: boolean }) => ({
        token: p.token,
        berth: "Deck",
        shareSp: p.leader ? 80 : 46,
      }),
    );
    const split = await book({
      ...waterOrder,
      boarding: { route: routeId, passengers },
    });
    await ok(
      send({ ...split.start, operation: "propose", commandId: "share-wagon" }),
    );
    const request = (await board98(b)).request;
    expect(request.passage).toMatchObject({
      wagon: true,
      shareSp: 46,
      totalSp: 126,
    });
    expect(
      (await act(b, "approve", { signature: request.signature })).status,
    ).toBe(409);
    const response = { signature: request.signature, shareSp: 46 };
    await ok(act(b, "decline", response));
    expect((await board98(b)).request).toBeUndefined();
    await ok(
      send({ ...split.start, operation: "propose", commandId: "new-wagon" }),
    );
    await ok(act(b, "approve", response));
    expect(
      (await book({ ...waterOrder, boarding: { route: routeId, passengers } }))
        .walk.drivers[0],
    ).toMatchObject({ state: "approved", wagon: true, shareSp: 46 });
    vi.setSystemTime(q.view.departure + 1);
    expect((await send(split.start)).status).toBe(409);
    expect((await act(b, "approve", response)).status).toBe(409);
    expect((await balance(b)).balance.gp).toBe(10);
  });
  it("09.9 restricts ports, private ships, clearance and edits, including stale departures", async () => {
    const { dm, player, ok, a, b, book, send } = await partySetup();
    expect((await routeEdit(player)).status).toBe(403);
    expect((await launch(player)).status).toBe(403);
    expect((await routeEdit(dm, { to: m4.hexId })).status).toBe(400);
    expect((await routeEdit(dm, { currentMph: 1 })).status).toBe(400);
    expect((await routeEdit(dm, { cleared: ["Raft"] })).status).toBe(400);
    expect(
      (await routeEdit(dm, { service: { ...ferry, mounts: false } })).status,
    ).toBe(400);
    const restrictions = [{ name: "Secret low bridge", blocked: ["Warship"] }];
    expect(
      (
        await routeEdit(dm, {
          restrictions: [
            ...restrictions,
            { name: "Lock", blocked: ["Small merchant"] },
          ],
        })
      ).status,
    ).toBe(400);
    await ok(routeEdit(dm, { restrictions }));
    await ok(launch(dm, { vessel: "Warship" }));
    const clientBoard = await ok(call("world.water", a));
    expect(clientBoard.routes[0].cleared).toEqual(["Small merchant"]);
    expect(JSON.stringify(clientBoard)).not.toContain("Secret low bridge");
    expect(
      (await ok(call("world.water", { sessionToken: dm }))).routes[0]
        .restrictions,
    ).toEqual(restrictions);
    expect((await ok(call("world.water", b))).boats).toEqual([]);
    expect((await call("world.water", { ...b, characterId })).status).toBe(403);
    const preview = (order: object) =>
      call("world.route", { ...a, ...waterOrder, via: [], ...order });
    expect((await preview({ expectedVersion: 1 })).status).toBe(409);
    await ok(move(dm, 1, "place", harbor));
    expect((await preview({ target: city })).status).toBe(409);
    expect(
      (await preview({ boarding: { route: routeId, boat: "mine" } })).status,
    ).toBe(409);
    const q = await book(waterOrder);
    await ok(routeEdit(dm, { open: false }, 1));
    expect((await routeEdit(dm, {}, 1)).status).toBe(409);
    expect((await send(q.start)).status).toBe(409);
    expect((await ok(call("world.water", a))).routes).toEqual([]);
    expect((await read(player)).data.current).toEqual(harbor);
  });
  const coast = { hexId: "damocles/D14", siteId: "printed/D14" };
  async function negotiateCrew(
    dm: string,
    a: { sessionToken: string; characterId: string },
    ok: (p: Promise<Reply>) => Promise<Reply["data"]>,
    count = 15,
  ) {
    const visit = { ...a, hexId: coast.hexId, visit: 2 };
    const site = (await ok(call("world.local", visit))).settlements[0];
    const at = {
      hexId: visit.hexId,
      visit: 2,
      key: site.key,
      serviceId: "@docks",
    };
    const { thread, revision } = await ok(call("chat.read", { ...a, at }));
    const order = {
      ...a,
      ...at,
      operation: "hire",
      id: "mine",
      expectedVersion: 1,
      count,
      wage: 25,
    };
    expect((await call("world.ship", order)).status).toBe(409);
    await ok(
      call("chat.send", {
        ...a,
        at,
        thread,
        kind: "say",
        body: "Hire a crew?",
        expectedRevision: revision,
        commandId: crypto.randomUUID(),
      }),
    );
    await ok(
      call("chat.send", {
        sessionToken: dm,
        characterId: a.characterId,
        thread,
        kind: "reply",
        body: "25 gp per month.",
        expectedRevision: revision + 1,
        commandId: crypto.randomUUID(),
      }),
    );
    await ok(call("world.ship", order));
    expect((await call("world.ship", order)).status).toBe(409);
  }
  it("keeps the ship at anchor on landing, then sends a hired crew ahead without its owner", async () => {
    const { dm, player, ok, a, db, sqlite, book, send } = await partySetup();
    await ok(move(dm, 1, "place", coast));
    await ok(launch(dm, { port: coast.hexId }));
    const target = { hexId: "waters/mine/" + moorings(coast.hexId)[0] },
      boarding = { route: "chart", boat: "mine" };
    const q = { ...a, target, boarding, expectedVersion: 2, via: [] };
    expect((await call("world.route", q)).status).toBe(409);
    await negotiateCrew(dm, a, ok);
    expect(
      sqlite
        .prepare(
          "SELECT count(*) n FROM records WHERE kind=\u0027retainer\u0027 AND json_extract(data,\u0027$.role\u0027) LIKE \u0027Ship crew%\u0027",
        )
        .get()?.n,
    ).toBe(1);
    expect(
      (
        await call("world.route", {
          ...q,
          target: { hexId: "waters/mine/WX1" },
        })
      ).status,
    ).toBe(400);
    const { start } = await book({ target, boarding, expectedVersion: 2 });
    await ok(send(start));
    const underway = (await read(player)).data.walk;
    await advanceWalks(db, underway.arrival + 1);
    vi.setSystemTime(underway.arrival + 1);
    expect((await read(player)).data.current).toEqual(target);
    const dispatch = {
      ...a,
      operation: "send",
      id: "mine",
      expectedVersion: 3,
      to: port.hexId,
    };
    expect((await call("world.ship", dispatch)).status).toBe(409);
    const land = {
      ...a,
      id: "mine",
      expectedVersion: 4,
      operation: "land",
      visit: 4,
    };
    expect((await call("world.ship", { ...land, to: port.hexId })).status).toBe(
      409,
    );
    await ok(call("world.ship", { ...land, to: coast.hexId }));
    expect((await read(player)).data.current).toEqual(coast);
    const ship = async () => (await ok(call("world.water", a))).boats[0];
    expect((await ship()).port).toBe(target.hexId);
    await ok(call("world.ship", dispatch));
    const sent = await ship();
    expect(sent.underway).toBe(true);
    vi.setSystemTime(sent.course.arrival + 1);
    expect(await ship()).toMatchObject({ port: port.hexId, underway: false });
    expect((await read(player)).data.current).toEqual(coast);
  });
  it("09.9 persists a single storm, releases the owned ship at arrival and handles a DM correction on the return", async () => {
    const { dm, player, ok, a, db, sqlite, book, send } = await partySetup();
    await ok(move(dm, 1, "place", coast));
    await ok(
      routeEdit(dm, {
        from: coast.hexId,
        service: undefined,
        channel: "River",
        currentMph: 1,
        cleared: ["Small boat"],
      }),
    );
    await ok(
      launch(dm, {
        port: coast.hexId,
        vessel: "Small boat",
        propulsion: "Oars",
      }),
    );
    await negotiateCrew(dm, a, ok, 2);
    const boarding = { route: routeId, boat: "mine" };
    const preview = await book({ ...waterOrder, boarding });
    expect(preview.view.water.speed).toBe(39.5);
    expect(preview.view.water.scheduled).toBe(false);
    const roll = vi.spyOn(Math, "random").mockReturnValue(0.01);
    try {
      await ok(send(preview.start));
    } finally {
      roll.mockRestore();
    }
    await ok(send(preview.start));
    const underway = (await read(player)).data.walk;
    expect(underway.voyage.weather).toContain("Storm");
    expect(underway.started).toBe(Date.parse("2026-03-08T12:00:00Z"));
    expect(underway.covered).toBe(0);
    expect(underway.arrival).toBe(preview.view.water.latest);
    expect((await launch(dm, {}, 3)).status).toBe(409);
    expect(
      (await send({ expectedVersion: 3, operation: "pause", revision: 1 }))
        .status,
    ).toBe(409);
    expect((await read(player)).data.walk.voyage).toEqual(underway.voyage);
    expect(await advanceWalks(db, underway.arrival - 1)).toBe(0);
    expect((await read(player)).data.current).toBeNull();
    expect(await advanceWalks(db, underway.arrival + 99999999)).toBe(0);
    expect(await advanceWalks(db, underway.arrival + 99999999)).toBe(0);
    vi.setSystemTime(underway.arrival + 1);
    expect((await read(player)).data.current).toEqual(port);
    const fleet = async () => (await ok(call("world.water", a))).boats[0];
    expect(await fleet()).toMatchObject({ port: port.hexId, underway: false });
    expect(
      sqlite.prepare("SELECT count(*) n FROM geo_walk_nights").get()?.n,
    ).toBe(0);
    expect(
      sqlite.prepare("SELECT count(*) n FROM geo_water_bookings").get()?.n,
    ).toBe(1);
    const back = await book({ boarding, target: coast, expectedVersion: 4 });
    expect(back.view.water.speed).toBe(23.5);
    await ok(send(back.start));
    await ok(move(dm, 5, "place", m4));
    expect(await fleet()).toMatchObject({ port: port.hexId, underway: false });
    await advanceWalks(db, back.walk.arrival + 500000000);
    expect((await read(player)).data.current).toEqual(m4);
  });
  it("09.9 binds seats and weather to the scheduled sailing and refuses a stale or full booking", async () => {
    const { dm, player, ok, a, b, ready, place, book, send, sqlite, fund } =
      await partySetup();
    await ready();
    await fund(a, 10);
    await fund(b, 10);
    await place(0, harbor);
    await ok(move(dm, 1, "place", harbor));
    await ok(routeEdit(dm, { service: { ...ferry, capacity: 1 } }));
    const q = await book(waterOrder);
    const other = async () =>
      ok(
        call("world.route", {
          ...b,
          ...waterOrder,
          expectedVersion: 1,
          via: [],
        }),
      );
    const second = await other();
    expect(q.view.departure).toBe(Date.parse("2026-03-07T15:00:00Z"));
    await ok(send(q.start));
    expect(
      (
        await call("world.walk", {
          ...q.start,
          ...b,
          expectedVersion: 1,
          signature: second.fastest.signature,
        })
      ).status,
    ).toBe(409);
    expect((await read(b.sessionToken, b.characterId)).data.current).toEqual(
      harbor,
    );
    expect((await read(player)).data.walk.covered).toBe(0);
    expect(
      sqlite.prepare("SELECT sum(passengers) n FROM geo_water_bookings").get()
        ?.n,
    ).toBe(1);
    vi.setSystemTime(q.view.departure);
    const tomorrow = await other();
    expect(tomorrow.departure - q.view.departure).toBe(23 * 3600000);
    expect(
      (
        await call("world.walk", {
          ...q.start,
          ...b,
          expectedVersion: 1,
          signature: second.fastest.signature,
        })
      ).status,
    ).toBe(409);
    expect((await ok(call("world.water", a))).boats).toEqual([]);
  });
  it("09.9 shares weather across independent party bookings and preserves it through route closure", async () => {
    const { dm, player, ok, a, b, ready, place, book, send, db, fund } =
      await partySetup();
    await ready();
    await fund(a, 10);
    await fund(b, 10);
    await place(0, harbor);
    await ok(move(dm, 1, "place", harbor));
    await ok(routeEdit(dm));
    const q = await book(waterOrder);
    await ok(send(q.start));
    const request = { ...b, ...waterOrder, expectedVersion: 1, via: [] };
    const other = await ok(call("world.route", request));
    expect(other.water.booked).toBe(1);
    await ok(
      call("world.walk", {
        ...q.start,
        ...request,
        signature: other.fastest.signature,
      }),
    );
    const first = (await read(player)).data.walk;
    expect(
      (await read(b.sessionToken, b.characterId)).data.walk.voyage,
    ).toEqual(first.voyage);
    await ok(routeEdit(dm, { open: false }, 1));
    await advanceWalks(db, first.arrival);
    expect((await read(player)).data.current).toEqual(port);
    expect((await read(b.sessionToken, b.characterId)).data.current).toEqual(
      port,
    );
  });
  it("09.9 counts assigned troops, checks animals and requires the other wagon owner's consent for a sailing", async () => {
    const {
      fund,
      dm,
      player,
      ok,
      a,
      b,
      join,
      place,
      troops,
      update,
      park,
      horse,
      act,
      wagon,
      book,
      send,
      board98,
      db,
    } = await cargoSetup();
    await fund(a, 50);
    await join();
    await ok(move(dm, 1, "place", harbor));
    await place(1, harbor);
    const unit = await troops(10);
    await ok(update(a, "squads", { allocations: [{ ...unit, men: 10 }] }));
    park(b, 2);
    const mount = await horse(b);
    await ok(
      act(b, "select", { choice: { mode: "Drive", wagon, team: [mount] } }),
    );
    const res = async () =>
      call("world.route", { ...a, ...waterOrder, via: [] });
    await ok(routeEdit(dm, { service: { ...ferry, wagons: false } }));
    expect((await res()).status).toBe(409);
    await ok(routeEdit(dm, { service: { ...ferry, capacity: 11 } }, 1));
    expect((await res()).status).toBe(409);
    await ok(routeEdit(dm, {}, 2));
    const q = await book(waterOrder);
    expect(q.view.water.aboard).toBe(12);
    expect(q.view.water.fare).toMatchObject({
      soldiers: 10,
      animals: 1,
      wagons: 1,
      days: 3,
      totalSp: 306,
    });
    expect((await send(q.start)).status).toBe(409);
    await ok(send({ ...q.start, operation: "propose", commandId: "request" }));
    await ok(
      act(b, "approve", { signature: (await board98(b)).request.signature }),
    );
    await ok(send(q.start));
    const travel = (await read(player)).data.walk;
    expect(
      (await read(b.sessionToken, b.characterId)).data.walk.voyage,
    ).toEqual(travel.voyage);
    expect(await advanceWalks(db, travel.arrival)).toBe(0);
    expect((await board98(b)).wagons[0].here).toBe(true);
    expect((await read(b.sessionToken, b.characterId)).data.current).toEqual(
      port,
    );
  });
  it("10.10a lets a PC take a gift only once, checks free capacity and keeps undelivered goods in the source hex", async () => {
    const { sqlite, a, b, act, board98, park, ok, horse, add } =
      await cargoSetup();
    park();
    const mount = await horse(a, "e094");
    const bag = await add(a, {
      catalogId: "e148",
      kind: "Container",
      name: "Saddle bags",
      weight: 150,
      location: mount,
      quantity: 1,
      bulk: 0,
      magic: 0,
      notes: "",
    });
    const g = {
      id: "gift",
      pc: characterId,
      good: "grain",
      amount: 1000,
      from: "The fields",
      note: "Gift",
      origin: m4.hexId,
      hub: "M4",
      location: "The fields",
    };
    sqlite
      .prepare(
        "INSERT INTO geo_land_settings(character_id,force_id,actor_id,data) VALUES(?,'parcel/gift','player',?)",
      )
      .run(characterId, JSON.stringify(g));
    const first = await board98();
    expect((await ok(call("world.location", a))).parcelCount).toBe(1);
    expect(first.parcels[0]).toMatchObject({ amount: 1000, here: true });
    expect((await board98(b)).parcels).toBeUndefined();
    const load = { parcel: "gift", amount: 999, destination: "carried" };
    expect((await act(a, "collect", load)).status).toBe(409);
    expect(
      (await act(a, "collect", { ...load, destination: "test-wagon" })).status,
    ).toBe(409);
    expect(
      (await act(a, "collect", { ...load, destination: bag })).status,
    ).toBe(409);
    await ok(act(a, "collect", { ...load, destination: bag, amount: 20 }));
    await ok(act(a, "collect", { ...load, amount: 1 }));
    const cmd = {
      ...a,
      operation: "collect",
      parcel: "gift",
      amount: 750,
      destination: "test-wagon",
      stamp: (await board98()).stamp,
      commandId: crypto.randomUUID(),
    };
    await ok(call("world.transport.change", cmd));
    await ok(call("world.transport.change", cmd));
    const next = await board98();
    expect(next.parcels[0].amount).toBe(229);
    expect(next.wagons[0].used).toBe(15000);
    expect(next.animals[0].pack).toBe(550);
    const route = next.parcels[0].routes.find((r: any) => r.hub === "I5");
    const send = {
      parcel: "gift",
      hub: "I5",
      location: "West gate inn",
      days: route.days,
      freight: Math.ceil(229 * route.rate - 1e-8),
    };
    await ok(act(a, "deliver", send));
    const after = await board98();
    expect(after.parcels[0]).toMatchObject({
      here: false,
      hub: "I5",
      routes: [],
    });
    expect(after.balance).toEqual(first.balance);
    expect((await act(a, "collect", { ...load, amount: 1 })).status).toBe(409);
  });
  it("10.10a leaves unselected mounts at departure and allows regional retrieval for a wagon team", async () => {
    const { sqlite, a, ok, act, horse, board98, book, send, db, dm, park } =
      await cargoSetup();
    const mount = await horse(a);
    park();
    await ok(act(a, "park", { mount }));
    expect((await board98()).animals[0].location).toBe("M4");
    await ok(move(dm, 1, "place", { ...m4, cellKey: "4.4" }));
    const choice = { mode: "Drive", wagon: "test-wagon", team: [mount] };
    expect((await board98()).wagons[0]).toMatchObject({
      here: false,
      nearby: true,
    });
    await ok(act(a, "bringWagon", { wagon: choice.wagon }));
    expect((await board98()).wagons[0].here).toBe(true);
    await ok(act(a, "select", { choice }));
    expect((await board98()).wagons[0].here).toBe(true);
    await ok(act(a, "park", { mount }));
    expect((await board98()).choice.mode).toBe("Foot");
    const spare = await horse(a, "e094");
    const walk = await book({ expectedVersion: 2 });
    await ok(send(walk.start));
    expect(await tickWalks(db, walk.walk.arrival, () => 1)).toBe(0);
    expect((await board98()).animals.every((v: any) => v.here === false)).toBe(
      true,
    );
    expect(
      (await act(a, "select", { choice: { mode: "Lead", mount: spare } }))
        .status,
    ).toBe(409);
    expect((await act(a, "bringWagon", { wagon: choice.wagon })).status).toBe(
      409,
    );
    expect(
      sqlite
        .prepare("SELECT count(*) n FROM settings WHERE key GLOB 'jobs.park.*'")
        .get()?.n,
    ).toBe(2);
  });
  it("09.8 uses body weight, purse and horse packs once, including exact limits and changed previews", async () => {
    const { a, ok, act, horse, add, book, send, board98 } = await cargoSetup();
    const mount = await horse(a, "e094");
    const choice = { mode: "Ride", mount };
    expect((await act(a, "select", { choice })).status).toBe(409);
    await ok(
      call("sheet.update", {
        ...a,
        section: "basics",
        expectedRevision: 2,
        commandId: "size",
        changes: { weightLb: 150, heightInches: 66 },
      }),
    );
    const pack = {
      name: "Pack",
      kind: "Gear",
      weight: 1500,
      location: mount,
      bulk: 0,
      magic: 0,
      quantity: 1,
      notes: "",
    };
    await add(a, pack);
    await ok(act(a, "select", { choice }));
    const ride = await book();
    expect(ride.view.march.normal).toBe(54);
    await ok(act(a, "park", { mount }));
    expect((await book()).walk.arrival).toBeGreaterThan(ride.walk.arrival);
    await ok(act(a, "select", { choice }));
    expect((await book()).view.march.normal).toBe(54);
    expect((await board98()).weightLb).toBe(150);
    await add(a, { ...pack, weight: 1, location: "carried" });
    expect((await send(ride.start)).status).toBe(409);
    expect((await book()).view.march.normal).toBe(27);
    await add(a, { ...pack, weight: 2000 });
    expect((await act(a, "select", { choice })).status).toBe(409);
    await ok(act(a, "select", { choice: { mode: "Foot" } }));
  });
  it("09.8 protects location and per-PC grants, carries nested gear and enforces exact capacity on retries", async () => {
    const { a, b, act, board98, ready, place, park, wagon, coins, ok, add } =
      await cargoSetup();
    park();
    await ready();
    await place();
    expect((await board98(b)).wagons).toHaveLength(0);
    await ok(act(a, "grant", { wagon, name: "Test other" }));
    expect((await board98(b)).wagons[0].here).toBe(false);
    expect((await act(b, "unload", { wagon, coins: coins(1) })).status).toBe(
      403,
    );
    await place(1, m4);
    const item = {
      kind: "Container",
      name: "Pack",
      quantity: 1,
      location: "carried",
      weight: 20,
      bulk: 0,
      magic: 0,
      notes: "",
    };
    const pack = await add(a, item);
    await add(a, {
      ...item,
      name: "Cargo",
      kind: "Gear",
      weight: 14979,
      location: pack,
    });
    await ok(act(a, "load", { wagon, item: pack, quantity: 1 }));
    const wallet = await walletSession();
    await ok(wallet.post(0, "income", { amount: 10 }));
    const command = { wagon, coins: coins(1), commandId: "last" };
    const stamp = (await board98()).stamp;
    const first = await ok(act(a, "load", { ...command, stamp }));
    expect(first.used).toBe(15000);
    expect(await ok(act(a, "load", { ...command, stamp }))).toEqual(first);
    expect((await act(a, "load", { wagon, coins: coins(1) })).status).toBe(409);
    expect((await board98()).balance.gp).toBe(9);
    await ok(act(b, "unload", { wagon, coins: coins(1) }));
    await ok(act(b, "unload", { wagon, item: pack, quantity: 1 }));
    expect(
      (await board98(b)).gear.find((g: { id: string }) => g.id === pack),
    ).toMatchObject({
      id: pack,
      contents: 1,
      weight: 14999,
    });
    expect((await board98(b)).balance.gp).toBe(1);
    const token = (await board98()).wagons[0].grants[0].token;
    await ok(act(a, "revoke", { wagon, token }));
    expect((await board98(b)).wagons).toHaveLength(0);
  });
  it("09.8 requires owner approval for the exact party leg and keeps the wagon with the driver on a split", async () => {
    const {
      a,
      b,
      add,
      join,
      act,
      board98,
      park,
      wagon,
      ok,
      horse,
      send,
      book,
      update,
      db,
      coins,
      dm,
      place,
    } = await cargoSetup();
    await join();
    const origin = { hexId: "damocles/I5", siteId: "printed/I5" };
    await ok(move(dm, 1, "place", origin));
    await place(1, origin);
    park(b, 2);
    const mount = await horse(b);
    // This test needs a fixed ETA even when the driver camps after the
    // split. Unfed draft horses now require rest under 10.12b.
    await add(b, { ...catalogGear(catalogById.get("e136")!, 10), weight: 0 });
    const choice = { mode: "Drive", wagon, team: [mount] };
    await ok(act(b, "grant", { wagon, name: "Test player" }));
    expect((await act(a, "select", { choice })).status).toBe(403);
    await ok(act(b, "select", { choice }));
    const q = await book({
      expectedVersion: 2,
      target: { hexId: "damocles/J2" },
    });
    expect(q.view.march.normal).toBe(22.5);
    expect((await send(q.start)).status).toBe(409);
    await ok(send({ ...q.start, operation: "propose", commandId: "propose" }));
    const { signature } = (await board98(b)).request;
    await ok(act(b, "approve", { signature }));
    const other = await book({
      expectedVersion: 2,
      target: { hexId: "damocles/J3" },
    });
    expect((await send(other.start)).status).toBe(409);
    await ok(send(q.start));
    expect((await board98(a)).wagons[0].here).toBe(true);
    const wallet = await walletSession();
    await ok(wallet.post(0, "income", { amount: 10 }));
    await ok(act(a, "load", { wagon, coins: coins(2) }));
    await ok(act(b, "unload", { wagon, coins: coins(1) }));
    expect((await board98(b)).balance.gp).toBe(1);
    const gear = await ok(call("gear.read", b));
    expect(
      (
        await call("gear.change", {
          ...b,
          expectedRevision: gear.revision,
          commandId: "sell-team",
          change: { kind: "remove", id: mount },
        })
      ).status,
    ).toBe(409);
    expect((await act(b, "select", { choice: { mode: "Foot" } })).status).toBe(
      409,
    );
    await ok(update(a, "leave"));
    expect((await board98(a)).wagons[0].here).toBe(false);
    expect((await act(a, "load", { wagon, coins: coins(1) })).status).toBe(403);
    const trip = await ok(call("world.location", b));
    await advanceWalks(db, trip.walk.arrival);
    expect((await board98(b)).wagons[0]).toMatchObject({
      here: true,
      location: expect.stringContaining("J2"),
    });
  });
  async function circles(two = true) {
    const ctx = await cargoSetup();
    const { a, b, dm, join, place, ok } = ctx;
    if (two) await join();
    await ok(move(dm, 1, "place", city));
    if (two) await place(1, city);
    const { balance, fund } = ctx;
    const menu = (who = a) => ok(call("world.circles", { ...who, visit: 2 }));
    const request = async (
      who: typeof a,
      operation: string,
      plan?: unknown,
    ) => ({
      ...who,
      operation,
      visit: 2,
      commandId: crypto.randomUUID(),
      stamp: (await menu(who)).stamp,
      plan,
    });
    const run = async (who: typeof a, op: string, plan?: unknown) =>
      call("world.circle", await request(who, op, plan));
    const first = await menu();
    const shares = first.riders.map((m: { token: string }) => ({
      token: m.token,
      gp: two ? (m.token === first.leader ? 600 : 400) : 1000,
    }));
    return {
      ...ctx,
      menu,
      request,
      run,
      balance,
      fund,
      plan: { destination: "printed/I5", shares },
    };
  }
  it("circle travel charges 1,000 gp once and leaves parked gear, mounts and troops at departure", async () => {
    const {
      a,
      menu,
      request,
      run,
      balance,
      fund,
      plan,
      ok,
      horse,
      park,
      sqlite,
      troops,
      update,
    } = await circles(false);
    const list = await menu();
    expect(list.destinations).toHaveLength(39);
    expect(list.destinations).not.toContainEqual(
      expect.objectContaining({ siteId: city.siteId }),
    );
    expect((await run(a, "depart", plan)).status).toBe(409);
    await fund(a, 1100);
    expect(
      (await run(a, "depart", { ...plan, destination: city.siteId })).status,
    ).toBe(400);
    expect(
      (await run(a, "depart", { ...plan, destination: "private" })).status,
    ).toBe(400);
    expect(
      (
        await run(a, "depart", {
          ...plan,
          shares: [{ token: "self", gp: 999 }],
        })
      ).status,
    ).toBe(400);
    park(a, 2);
    const mount = await horse(a);
    await ok(update(a, "squads", { allocations: [await troops()] }));
    const req = await request(a, "depart", plan);
    const result = await ok(call("world.circle", req));
    expect(result.arrival).toMatchObject({ siteId: "printed/I5", code: "I5" });
    expect(await ok(call("world.circle", req))).toEqual(result);
    expect((await balance()).balance.gp).toBe(100);
    expect((await ok(read(a.sessionToken))).current).toEqual({
      hexId: "damocles/I5",
      siteId: "printed/I5",
    });
    expect(
      (await ok(call("world.local", { ...a, hexId: "damocles/I5", visit: 4 })))
        .circle,
    ).toBe("Damocles");
    expect(
      sqlite
        .prepare("SELECT visit FROM geo_transport_wagons WHERE owner=?")
        .get(a.characterId)?.visit,
    ).toBe(2);
    expect(
      sqlite
        .prepare(
          "SELECT json_extract(value,'$.hex') origin FROM settings WHERE key=?",
        )
        .get("jobs.park." + JSON.stringify([a.characterId, mount]))?.origin,
    ).toBe(city.hexId);
    expect(
      sqlite.prepare("SELECT count(*) n FROM geo_party_squads").get()?.n,
    ).toBe(0);
    expect(sqlite.prepare("SELECT count(*) n FROM geo_walks").get()?.n).toBe(0);
    expect((await call("world.circles", { ...a, visit: 2 })).status).toBe(403);
  });
  it("circle travel requires each paying PC's consent and settles the entire party together", async () => {
    const { a, b, fund, balance, menu, request, run, plan, ok } =
      await circles();
    await fund(a, 600);
    await fund(b, 400);
    expect((await run(b, "depart", plan)).status).toBe(403);
    expect((await run(a, "depart", plan)).status).toBe(409);
    await ok(run(a, "propose", plan));
    const approval = await request(b, "approve");
    expect((await run(a, "depart")).status).toBe(409);
    await ok(run(b, "decline"));
    await ok(run(a, "propose", plan));
    expect((await call("world.circle", approval)).status).toBe(409);
    await ok(run(b, "approve"));
    expect((await menu()).proposal.approved).toHaveLength(1);
    expect((await balance(b)).balance.gp).toBe(400);
    await fund(b, -1);
    expect((await run(a, "depart")).status).toBe(409);
    expect((await balance(a)).balance.gp).toBe(600);
    expect((await ok(read(a.sessionToken))).current).toEqual(city);
    await fund(b, 1);
    expect((await run(a, "depart", plan)).status).toBe(409);
    const req = await request(a, "depart");
    const receipt = await ok(call("world.circle", req));
    expect(receipt.count).toBe(2);
    expect(await ok(call("world.circle", req))).toEqual(receipt);
    for (const who of [a, b]) {
      expect((await balance(who)).balance.gp).toBe(0);
      expect(
        (await ok(read(who.sessionToken, who.characterId))).current.siteId,
      ).toBe("printed/I5");
    }
  });
  it("circle travel requires the exact site and invalidates a proposal after moving", async () => {
    const { a, b, place, menu, plan, run, fund, ok } = await circles();
    await fund(a, 1000);
    await ok(run(a, "propose", plan));
    await place(2, { hexId: city.hexId });
    expect((await call("world.circles", { ...b, visit: 3 })).status).toBe(403);
    expect((await menu()).proposal).toBeUndefined();
    expect((await run(a, "propose", plan)).status).toBe(400);
    await place(3, city);
    expect((await menu()).proposal).toBeUndefined();
    expect((await run(a, "depart", plan)).status).toBe(409);
  });
  it.each([
    [6, 1000],
    [7, 2000],
    [12, 2000],
  ])(
    "circle travel carries %i for %i gp and requires parties over twelve to split",
    async (count, fare) => {
      const { a, b, ok, sqlite, dm, menu, fund, run, balance } =
        await circles();
      const party = sqlite
        .prepare("SELECT party_id FROM geo_party_members WHERE character_id=?")
        .get(a.characterId)!.party_id;
      for (let n = 3; n <= (count === 12 ? 13 : count); n++) {
        const pc = "rider-" + n;
        sqlite
          .prepare(
            "INSERT INTO characters(id,player_id,active,data) SELECT ?,'other',1,json_set(data,'$.name',?) FROM characters WHERE id=?",
          )
          .run(pc, pc, b.characterId);
        await ok(
          call("sheet.update", {
            ...b,
            characterId: pc,
            section: "basics",
            expectedRevision: 1,
            changes: fields,
            commandId: "ready-" + pc,
          }),
        );
        await ok(
          call("world.move", {
            sessionToken: dm,
            characterId: pc,
            operation: "place",
            target: city,
            expectedVersion: 0,
            commandId: "move-" + pc,
          }),
        );
        sqlite
          .prepare(
            "INSERT INTO geo_party_members(character_id,party_id,token,joined_ms) VALUES(?,?,?,?)",
          )
          .run(pc, party, pc, n);
      }
      if (count === 12) {
        expect((await call("world.circles", { ...a, visit: 2 })).status).toBe(
          409,
        );
        sqlite.exec(
          "DELETE FROM geo_party_members WHERE character_id='rider-13'",
        );
      }
      const list = await menu();
      await fund(a, fare);
      const shares = list.riders.map((m: { token: string }) => ({
        token: m.token,
        gp: m.token === list.leader ? fare : 0,
      }));
      const wrong = shares.map((s: { token: string; gp: number }) => ({
        ...s,
        gp: s.gp ? (fare === 1000 ? 2000 : 1000) : 0,
      }));
      expect(
        (await run(a, "depart", { destination: "printed/I5", shares: wrong }))
          .status,
      ).toBe(400);
      const result = await ok(
        run(a, "depart", { destination: "printed/I5", shares }),
      );
      expect(result.count).toBe(count);
      expect((await balance()).balance.gp).toBe(0);
      expect(
        sqlite
          .prepare(
            "SELECT count(*) n FROM geo_presence WHERE site_id='printed/I5'",
          )
          .get()?.n,
      ).toBe(count);
    },
  );
  it("circle travel rolls the whole fare and all moves back if the last rider cannot arrive", async () => {
    const { a, b, ok, sqlite, plan, fund, run, balance } = await circles();
    await fund(a, 600);
    await fund(b, 400);
    await ok(run(a, "propose", plan));
    await ok(run(b, "approve"));
    sqlite.exec(
      "CREATE TRIGGER block_circle BEFORE INSERT ON geo_movements WHEN NEW.character_id='other-character' AND NEW.operation='arrive' BEGIN SELECT raise(ABORT,'constraint'); END",
    );
    expect((await run(a, "depart")).status).toBeGreaterThanOrEqual(400);
    expect((await balance()).balance.gp).toBe(600);
    expect((await balance(b)).balance.gp).toBe(400);
    for (const who of [a, b])
      expect(
        (await ok(read(who.sessionToken, who.characterId))).current,
      ).toEqual(city);
  });
  it("09.7 uses exact invitations and private rosters, and admits a PC anywhere in the leader’s regional hex", async () => {
    const { a, b, dm, sqlite, place, board, update, ok, invite, raw, db } =
      await partySetup();
    expect((await update(a, "invite", { name: "Test oth" })).status).toBe(400);
    const id = await invite();
    expect(
      (await call("world.party", { ...a, characterId: b.characterId })).status,
    ).toBe(403);
    expect((await update(a, "accept", { invite: id })).status).toBe(409);
    expect((await update({ ...a, sessionToken: dm }, "disband")).status).toBe(
      403,
    );
    await place(0, f5);
    expect((await update(b, "accept", { invite: id })).status).toBe(409);
    await place(1);
    await publishNotices(db, "other");
    expect(
      sqlite
        .prepare(
          "SELECT message_id FROM notice_events WHERE topic='travel.party' AND player_id='other'",
        )
        .get()?.message_id,
    ).toBeTruthy();
    const accept = {
      stamp: (await board(b)).stamp,
      commandId: "join",
      operation: "accept",
      invite: id,
    };
    await ok(raw(b, accept));
    await ok(raw(b, accept));
    const party = await board(a);
    expect(party.members).toHaveLength(2);
    expect(JSON.stringify(party)).not.toMatch(
      /other-character|player_id|sheet|purse|4[.]4/,
    );
    expect((await update(b, "disband")).status).toBe(403);
    expect(
      (
        await call("world.route", {
          ...a,
          expectedVersion: 1,
          target: city,
          via: [],
        })
      ).status,
    ).toBe(409);
    await ok(
      update(a, "promote", {
        token: party.members.find((m: any) => !m.self).token,
      }),
    );
    expect((await board(b)).members.some((m: any) => m.self && m.leader)).toBe(
      true,
    );
    await ok(update(b, "disband"));
    expect((await board(a)).members).toEqual([]);
  });
  it("09.7 walks the whole group at armored squad speed, shares nights, pauses and finishes a split independently", async () => {
    const { a, b, sqlite, db, join, ok, update, book, troops, board, send } =
      await partySetup();
    const solo = await book();
    await join();
    expect((await send(solo.start)).status).toBe(409);
    const unit = await troops();
    expect(unit).toMatchObject({
      men: 100,
      assigned: 0,
      armor: "Chain mail",
      inches: 9,
    });
    await ok(update(a, "squads", { allocations: [{ ...unit, inches: 12 }] }));
    const q = {
      ...a,
      expectedVersion: 1,
      target: { hexId: "damocles/G4" },
      via: [],
    };
    const preview = await ok(call("world.route", q));
    expect(preview.march).toMatchObject({
      soldiers: 100,
      normal: 17.1,
      inches: 9,
      reduction: 0.9,
    });
    expect((await call("world.route", { ...q, ...b })).status).toBe(409);
    const { start, walk } = await book();
    await ok(send(start));
    await ok(send(start));
    expect(
      sqlite.prepare("SELECT count(*) n FROM geo_travel_reservations").get()?.n,
    ).toBe(2);
    expect((await update(a, "squads", { allocations: [] })).status).toBe(409);
    const tomorrow = Date.now() + 86400000 + 3600000;
    vi.setSystemTime(tomorrow);
    expect(await advanceWalks(db, tomorrow)).toBe(0);
    const state = async (who: typeof a) =>
      (await ok(call("world.location", who))).walk;
    const first = await state(a),
      second = await state(b);
    expect(first.lodging).toHaveLength(1);
    expect(first.lodging).toEqual(second.lodging);
    expect(first.arrival).toBe(walk.arrival);
    expect(second.covered).toBe(first.covered);
    expect(
      (await send({ ...b, operation: "pause", revision: second.revision }))
        .status,
    ).toBe(403);
    await ok(send({ operation: "pause", revision: first.revision }));
    const paused = await state(b);
    expect(paused.state).toBe("paused");
    await ok(update(b, "leave"));
    await ok(send({ ...b, operation: "resume", revision: paused.revision }));
    expect((await state(a)).state).toBe("paused");
    expect(await advanceWalks(db, walk.arrival + 86400000)).toBe(0);
    expect((await state(b)).state).toBe("arrived");
    expect((await state(a)).state).toBe("paused");
    await ok(send({ operation: "resume", revision: paused.revision }));
    expect(await advanceWalks(db, walk.arrival + 86400000)).toBe(0);
    expect((await board(a)).units[0].assigned).toBe(100);
    await ok(update(a, "squads", { allocations: [] }));
    expect((await board(a)).units[0].assigned).toBe(0);
  });
  it("14.9 brings all 17 footmen and leaves a released group at its stop", async () => {
    const { a, dm, board, update, ok, troops } = await partySetup();
    const group = await troops(17);
    expect(group.men).toBe(17);
    const bring = (men: number) =>
      update(a, "squads", {
        wholeGroups: true,
        allocations: [{ ...group, men }],
      });
    expect((await bring(10)).status).toBe(409);
    await ok(bring(17));
    expect((await board(a)).units[0].assigned).toBe(17);
    const move = (version: number, hexId: string) =>
      ok(
        call("world.move", {
          sessionToken: dm,
          characterId: a.characterId,
          commandId: crypto.randomUUID(),
          operation: "place",
          expectedVersion: version,
          target: { hexId },
        }),
      );
    await move(1, "damocles/J2");
    await ok(update(a, "squads", { allocations: [] }));
    expect((await board(a)).units[0].men).toBe(17);
    await move(2, m4.hexId);
    expect((await board(a)).units).toEqual([]);
    expect((await bring(17)).status).toBe(409);
    await move(3, "damocles/J2");
    await ok(bring(17));
  });
  it("09.7 reserves squads against scouting, duplicate assignment and roster deletion", async () => {
    const { a, board, update, ok, troops } = await partySetup();
    const u = await troops(20, "Plate mail");
    const ten = { ...u, men: 10 };
    expect(
      (await update(a, "squads", { allocations: [ten, ten] })).status,
    ).toBe(409);
    await ok(update(a, "squads", { allocations: [ten] }));
    const at = { ...a, ...m4, visit: 1 };
    expect((await ok(call("world.local", at))).forces[0].men).toBe(10);
    expect(
      (
        await call("retainer.delete", {
          ...a,
          retainerId: u.retainerId,
          commandId: "del",
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await call("scouting.start", {
          ...a,
          territoryId: "territory",
          hexNumber: "2",
          mapX: 41,
          mapY: 40,
          allocations: [u],
          commandId: "timed",
        })
      ).status,
    ).toBe(409);
    await ok(
      call("world.scout", {
        ...at,
        cellKey: "3.4",
        operation: "start",
        personal: false,
        allocations: [ten],
        commandId: "scout",
      }),
    );
    expect((await board(a)).units[0].men).toBe(10);
    expect((await update(a, "squads", { allocations: [u] })).status).toBe(409);
    expect(
      (
        await ok(
          call("world.route", {
            ...a,
            expectedVersion: 1,
            target: city,
            via: [],
          }),
        )
      ).march.normal,
    ).toBe(9);
  });
  it("09.7 does not leave a time-locked companion behind or disclose a tabletop note", async () => {
    const { a, b, join, dm, book, send, sqlite, ok } = await partySetup();
    await join();
    const { start } = await book();
    await ok(
      call("world.tabletop", {
        sessionToken: dm,
        characterId: b.characterId,
        commandId: "lock",
        placements: [
          {
            ...dated,
            characterId: b.characterId,
            ownerId: "other",
            target: { ...m4, cellKey: "4.4" },
            expectedVersion: 1,
          },
        ],
      }),
    );
    const blocked = await send(start);
    expect(blocked.status).toBe(409);
    expect(JSON.stringify(blocked.data)).not.toMatch(
      /Hidden tabletop|2099|other-character/,
    );
    expect(
      sqlite.prepare("SELECT count(*) n FROM geo_travel_reservations").get()?.n,
    ).toBe(0);
    expect((await ok(call("world.location", a))).current).toEqual(m4);
  });
  it("09.7 rechecks a slower companion and arrives together once at a waiting stop", async () => {
    const { a, b, join, book, send, db, sqlite, ok, update } =
      await partySetup();
    await join();
    const stop = { via: ["N5"], wait: ["N5"] };
    const prior = await book(stop);
    const { accountId } = await ok(call("finance.read", b));
    await ok(
      call("finance.post", {
        ...b,
        accountId,
        commandId: "load",
        version: 0,
        kind: "income",
        label: "Test",
        amount: 1101,
        coin: "gp",
      }),
    );
    expect((await send(prior.start)).status).toBe(409);
    const { walk, start } = await book(stop);
    expect(walk.days).toBeGreaterThan(prior.walk.days);
    await ok(send(start));
    const at = walk.endpoint.arrival;
    await Promise.all([advanceWalks(db, at), advanceWalks(db, at)]);
    const left = await ok(call("world.location", a)),
      right = await ok(call("world.location", b));
    expect(left.current).toEqual({
      hexId: "damocles/N5",
      siteId: "printed/N5",
    });
    expect(right.current).toEqual(left.current);
    const stops = (w: { location: string; night: number; lodging: string }[]) =>
      w.map(({ location, night, lodging }) => ({ location, night, lodging }));
    expect(stops(right.walk.lodging)).toEqual(stops(left.walk.lodging));
    expect(
      right.walk.lodging.every(
        (s: { meal: string; lodging: string }) =>
          s.meal === (s.lodging === "inn" ? "inn" : "iron"),
      ),
    ).toBe(true);
    expect(
      left.walk.lodging.every((s: { meal: string }) => s.meal === "iron"),
    ).toBe(true);
    expect(right.walk.remaining).toBeUndefined();
    expect(left.walk.remaining.target).toEqual(start.target);
    expect(
      sqlite
        .prepare(
          "SELECT count(*) n FROM notice_events WHERE topic='travel.arrived'",
        )
        .get()?.n,
    ).toBe(2);
    await ok(update(b, "leave"));
    expect((await ok(call("world.location", b))).party).toBeUndefined();
  });
  it("09.7 rejects withdrawn and declined invitations and clears access on reassignment", async () => {
    const { a, b, board, invite, ok, update, sqlite } = await partySetup();
    const old = await invite();
    await ok(update(a, "cancel", { invite: old }));
    expect((await update(b, "accept", { invite: old })).status).toBe(409);
    await ok(update(b, "decline", { invite: await invite() }));
    expect((await board(a)).sent).toEqual([]);
    await invite();
    sqlite.exec(
      "UPDATE characters SET player_id='player' WHERE id='other-character'",
    );
    expect((await board(a)).sent).toEqual([]);
    expect((await call("world.party", b)).status).toBe(403);
  });
  it("09.7 respects every armor family and the large force thresholds on each terrain", () => {
    expect(
      [
        "None",
        "Leather armor",
        "Padded armor",
        "Studded leather",
        "Ring mail",
        "Scale mail",
        "Chain mail",
        "Splint mail",
        "Banded mail",
        "Plate mail",
        "Leather or padded armor",
        "Splint or banded mail",
      ].map(squadRate),
    ).toEqual([12, 12, 9, 9, 9, 6, 9, 6, 9, 6, 9, 6]);
    expect([100, 101, 200, 201, 9900].map((n) => marchRate(27, n))).toEqual([
      27, 26.1, 26.1, 25.2, 13.5,
    ]);
    expect(marchRate(4.5, 1000)).toBe(2.25);
  });
  it("09.7 guards the whole party against a stale roster and leaves only the corrected PC behind", async () => {
    const { a, b, join, book, send, ok, db, sqlite, place, board } =
      await partySetup();
    await join();
    const { start, walk } = await book();
    beforeCommit(() =>
      sqlite.exec("UPDATE geo_party_groups SET revision=revision+1"),
    );
    expect((await send(start)).status).not.toBe(200);
    expect(
      sqlite.prepare("SELECT count(*) n FROM geo_travel_reservations").get()?.n,
    ).toBe(0);
    await ok(send((await book()).start));
    await place(2, f5);
    expect((await board(b)).members).toHaveLength(0);
    expect((await board(a)).members).toHaveLength(1);
    await advanceWalks(db, walk.arrival);
    expect((await ok(call("world.location", b))).current).toEqual(f5);
    expect((await ok(call("world.location", a))).current.hexId).toBe(
      "damocles/G4",
    );
  });
  it("09.16 refuses a DM preview during an overdue watch and accepts a fresh one after recovery", async () => {
    const { dm, ok, book, db, sqlite } = await partySetup(
      Date.now() + 2 * 86400000,
    );
    const { start } = await book();
    await ok(call("world.walk", start));
    const due = Number(
      sqlite.prepare("SELECT next_ms FROM travel_watch").get()?.next_ms,
    );
    const preview = async () => {
      const [trip] = (
        await ok(call("dates.list", { sessionToken: dm, filter: "travel" }))
      ).items;
      const request = {
        sessionToken: dm,
        characterId,
        crew: trip.trip.crew,
        arrival: trip.at + 3600000,
      };
      return { request, result: await call("dates.travel.preview", request) };
    };
    // If the trip started late, first account for sunset before the next watch.
    expect(await advanceWalks(db, due - 1)).toBe(0);
    vi.setSystemTime(due - 1);
    const prior = await preview();
    expect(prior.result.status).toBe(200);
    vi.setSystemTime(due);
    expect((await preview()).result.status).toBe(409);
    expect(await advanceWalks(db, due)).toBe(0);
    expect(
      (
        await call("dates.travel", {
          ...prior.request,
          signature: prior.result.data.signature,
          commandId: "late",
        })
      ).status,
    ).toBe(409);
    const fresh = await preview();
    expect(fresh.result.status).toBe(200);
    await ok(
      call("dates.travel", {
        ...fresh.request,
        signature: fresh.result.data.signature,
        commandId: "after-watch",
      }),
    );
    expect(
      sqlite.prepare("SELECT count(*) n FROM geo_travel_edits").get()?.n,
    ).toBe(1);
  });
  it.each(["continuous", "offline"])(
    "09.16 keeps fractional progress, overnight dates and the Eastern arrival identical across the spring clock change (%s)",
    async (mode) => {
      const { db, sqlite, player, book, ok, send } = await partySetup();
      const { start, walk } = await book({}, true);
      await ok(send(start));
      const begin = Date.now();
      // M4 starts in forest, so 18 miles in nine marching hours.
      const first = begin + 75 * 60000;
      vi.setSystemTime(first);
      const partial = await ok(read(player));
      expect(partial.walk.covered).toBeCloseTo(2.5);
      vi.spyOn(Math, "random").mockReturnValue(0.79);
      if (mode === "continuous") {
        for (let t = first; t < walk.arrival; t += 6 * 3600000) {
          vi.setSystemTime(t);
          expect(await advanceWalks(db, t)).toBe(0);
        }
      }
      vi.setSystemTime(walk.arrival + 10 * 86400000);
      expect(await advanceWalks(db, Date.now())).toBe(0);
      const final = await ok(read(player));
      expect(final.current.siteId).toBe("printed/G4");
      expect(final.walk.covered).toBe(189);
      const nights = sqlite
        .prepare(
          "SELECT night_ms,lodging,roll FROM geo_walk_nights ORDER BY night_ms",
        )
        .all();
      expect(nights.map((r) => r.night_ms)).toEqual(
        Array.from({ length: 7 }, (_, i) =>
          Date.UTC(2026, 2, 7 + i, i === 0 ? 22 : 21),
        ),
      );
      expect(
        nights.every(
          (n) => n.roll === null || (n.roll === 80 && n.lodging === "inn"),
        ),
      ).toBe(true);
      expect(
        sqlite
          .prepare(
            "SELECT saved_ms FROM geo_movements WHERE operation='arrive'",
          )
          .all(),
      ).toEqual([{ saved_ms: walk.arrival }]);
    },
  );
  it("09.15 reviews and redirects a live party together, then arrives once at the edited time and destination", async () => {
    const { dm, player, ok, join, book, b } = await partySetup(
      Date.now() + 86400000,
    );
    await join();
    const { start } = await book();
    await ok(call("world.walk", start));
    const dates = async () =>
      (await ok(call("dates.list", { sessionToken: dm, filter: "travel" })))
        .items;
    const list = await dates();
    expect(list).toHaveLength(1);
    const { crew } = list[0].trip;
    expect(crew).toHaveLength(2);
    const arrival = Date.now() + 4 * 86400000;
    const request = {
      sessionToken: dm,
      characterId,
      crew,
      arrival,
      route: { destination: "I5", via: ["N5"], prefer: true },
    };
    expect(
      (await call("dates.travel.preview", { ...request, sessionToken: player }))
        .status,
    ).toBe(403);
    expect(
      (await call("dates.travel.preview", { ...request, crew: crew.slice(1) }))
        .status,
    ).toBe(409);
    const review = await ok(call("dates.travel.preview", request));
    expect(review.path).toContain("N5");
    expect(review.path.at(-1)).toBe("I5");
    const commit = {
      ...request,
      signature: review.signature,
      commandId: crypto.randomUUID(),
    };
    expect(
      (await call("dates.travel", { ...commit, sessionToken: player })).status,
    ).toBe(403);
    expect(
      (await call("dates.travel", { ...commit, arrival: arrival + 1 })).status,
    ).toBe(409);
    await ok(call("dates.travel", commit));
    await ok(call("dates.travel", commit));
    expect(
      (
        await call("dates.travel", {
          ...commit,
          commandId: crypto.randomUUID(),
        })
      ).status,
    ).toBe(409);
    expect(await dates()).toMatchObject([
      { at: arrival, trip: { edited: true, path: review.path } },
    ]);
    for (const pc of [characterId, b.characterId]) {
      expect((await read(dm, pc)).data).toMatchObject({
        current: null,
        destination: { hexId: "damocles/I5" },
        walk: { arrival },
      });
    }
    expect(await advanceWalks(context().db, arrival - 1)).toBe(0);
    expect((await read(player)).data.current).toBeNull();
    expect(await advanceWalks(context().db, arrival)).toBe(0);
    expect(await advanceWalks(context().db, arrival + 1)).toBe(0);
    expect(await dates()).toHaveLength(0);
    for (const pc of [characterId, b.characterId])
      expect((await read(dm, pc)).data.current).toMatchObject({
        hexId: "damocles/I5",
      });
    expect(
      context().sqlite.prepare("SELECT count(*) n FROM geo_travel_edits").get()
        ?.n,
    ).toBe(2);
    expect(
      context()
        .sqlite.prepare(
          "SELECT count(*) n FROM geo_movements WHERE operation='arrive'",
        )
        .get()?.n,
    ).toBe(2);
  });
  it("09.15 keeps split journeys separate and rejects a stale party preview or an overdue change", async () => {
    const { dm, b, join, book, ok, update, db, sqlite } = await partySetup(
      Date.now() + 86400000,
    );
    await join();
    const { start } = await book();
    await ok(call("world.walk", start));
    const list = async () =>
      (await ok(call("dates.list", { sessionToken: dm, filter: "travel" })))
        .items;
    const [trip] = await list();
    const arrival = trip.at + 3600000;
    const req = {
      sessionToken: dm,
      characterId,
      crew: trip.trip.crew,
      arrival,
    };
    const review = await ok(call("dates.travel.preview", req));
    await ok(update(b, "leave"));
    const command = {
      ...req,
      signature: review.signature,
      commandId: crypto.randomUUID(),
    };
    expect((await call("dates.travel", command)).status).toBe(409);
    const split = await list();
    expect(split).toHaveLength(2);
    command.crew = split.find(
      (i: any) => i.characterId === characterId,
    ).trip.crew;
    command.signature = (
      await ok(call("dates.travel.preview", command))
    ).signature;
    await ok(call("dates.travel", command));
    expect((await read(dm, b.characterId)).data.walk.arrival).toBe(trip.at);
    expect((await read(dm)).data.walk.arrival).toBe(arrival);
    const history = await ok(
      call("chronicle.list", {
        sessionToken: dm,
        section: "history",
        area: "travel",
        search: "",
      }),
    );
    expect(
      history.items.filter((i: any) => i.title === "Journey edited"),
    ).toHaveLength(1);
    vi.setSystemTime(arrival);
    expect(
      (
        await call("dates.travel.preview", {
          ...req,
          crew: [
            { ...command.crew[0], revision: command.crew[0].revision + 1 },
          ],
          arrival: arrival + 3600000,
        })
      ).status,
    ).toBe(409);
    expect(await advanceWalks(db, arrival)).toBe(0);
    expect(
      sqlite.prepare("SELECT count(*) n FROM geo_travel_edits").get()?.n,
    ).toBe(1);
  });
  it("09.15 reroutes an owned boat through connected ports without rolling new weather or booking twice", async () => {
    const { dm, player, a, ok, book, send, db, sqlite } = await partySetup(
      Date.now() + 86400000,
    );
    await ok(move(dm, 1, "place", coast));
    await ok(routeEdit(dm, { from: coast.hexId }));
    await ok(launch(dm, { port: coast.hexId }));
    await negotiateCrew(dm, a, ok);
    const target = { hexId: "damocles/B1", siteId: "printed/B1" };
    await ok(
      call("world.water.save", {
        sessionToken: dm,
        id: "north",
        kind: "route",
        expectedVersion: 0,
        details: {
          ...passage,
          name: "Northern channel",
          from: port.hexId,
          to: target.hexId,
        },
      }),
    );
    const { start } = await book({
      ...waterOrder,
      boarding: { route: routeId, boat: "mine" },
    });
    await ok(send(start));
    const before = (await read(player)).data.walk;
    const [trip] = (
      await ok(call("dates.list", { sessionToken: dm, filter: "travel" }))
    ).items;
    expect(trip.trip.mode).toBe("water");
    const req = {
      sessionToken: dm,
      characterId,
      crew: trip.trip.crew,
      arrival: before.arrival + 86400000,
      route: { destination: "B1", via: [] as string[], prefer: false },
    };
    expect((await call("dates.travel.preview", req)).status).toBe(400);
    req.route.via.push("G16");
    const review = await ok(call("dates.travel.preview", req));
    await ok(
      call("dates.travel", {
        ...req,
        signature: review.signature,
        commandId: crypto.randomUUID(),
      }),
    );
    expect((await read(player)).data.walk.voyage).toEqual(before.voyage);
    expect(
      sqlite.prepare("SELECT count(*) n FROM geo_water_bookings").get()?.n,
    ).toBe(1);
    expect(await advanceWalks(db, req.arrival)).toBe(0);
    expect((await read(player)).data.current).toEqual(target);
    expect(sqlite.prepare("SELECT port FROM geo_water_boats").get()?.port).toBe(
      target.hexId,
    );
  });
  it("09.15 requires an explicit resumption to give a paused trip an arrival and keeps the earned distance", async () => {
    const { dm, player, send, book, db, ok } = await partySetup(
      Date.now() + 86400000,
    );
    const { start } = await book();
    await ok(send(start));
    const first = await ok(read(player));
    vi.setSystemTime(first.walk.started + 3600000);
    expect(await advanceWalks(db, Date.now())).toBe(0);
    const live = await ok(read(player));
    expect(live.walk.covered).toBeGreaterThan(0);
    await ok(send({ operation: "pause", revision: live.walk.revision }));
    const [trip] = (
      await ok(call("dates.list", { sessionToken: dm, filter: "travel" }))
    ).items;
    const req = {
      sessionToken: dm,
      characterId,
      crew: trip.trip.crew,
      arrival: first.walk.arrival + 86400000,
    };
    expect((await call("dates.travel.preview", req)).status).toBe(409);
    const edit = { ...req, resume: true };
    const preview = await ok(call("dates.travel.preview", edit));
    await ok(
      call("dates.travel", {
        ...edit,
        commandId: crypto.randomUUID(),
        signature: preview.signature,
      }),
    );
    expect((await ok(read(player))).walk).toMatchObject({
      state: "walking",
      arrival: req.arrival,
      covered: live.walk.covered,
    });
    expect(await advanceWalks(db, req.arrival)).toBe(0);
    expect((await ok(read(player))).current.hexId).toBe("damocles/G4");
  });
  it("09.15 keeps pre-timer departures visible for a DM correction only", async () => {
    const { sqlite, dm } = await trip();
    sqlite
      .prepare(
        "INSERT INTO geo_movements(character_id,version,actor_id,command_id,request_hash,operation,hex_id) VALUES(?,2,'player','untimed',?,'depart','damocles/I5')",
      )
      .run(characterId, "a".repeat(64));
    const [legacy] = (
      await call("dates.list", { sessionToken: dm, filter: "attention" })
    ).data.items;
    expect(legacy.trip).toMatchObject({
      state: "legacy",
      issue: true,
      destination: "I5",
    });
    expect(
      (
        await call("dates.travel.preview", {
          sessionToken: dm,
          characterId,
          crew: legacy.trip.crew,
          arrival: Date.now() + 86400000,
        })
      ).status,
    ).toBe(409);
    expect(
      (await placeSession(dm, [{ ...dated, expectedVersion: 2 }])).status,
    ).toBe(200);
  });
  it("09.15 lists pause and tabletop release without exposing private notes", async () => {
    const { dm, send, book, sqlite } = await trip();
    const dates = async (filter = "travel") =>
      (await call("dates.list", { sessionToken: dm, filter })).data.items;
    const { start } = await book();
    expect((await send(start)).status).toBe(200);
    expect((await send({ operation: "pause", revision: 1 })).status).toBe(200);
    expect(await dates("attention")).toMatchObject([
      { trip: { state: "paused" } },
    ]);
    expect(
      (await placeSession(dm, [{ ...dated, expectedVersion: 2 }])).status,
    ).toBe(200);
    const page = await dates();
    expect(page).toMatchObject([{ trip: { state: "release" } }]);
    const history = await call("chronicle.list", {
      sessionToken: dm,
      section: "history",
      area: "travel",
      search: "",
    });
    expect(
      history.data.items.some((i: any) => i.title === "Tabletop placement"),
    ).toBe(true);
    expect(JSON.stringify([page, history.data])).not.toContain(dated.note);
    expect(
      sqlite
        .prepare("SELECT count(*) n FROM geo_walks WHERE state='replaced'")
        .get()?.n,
    ).toBe(1);
  });
  it("09.6 closes the player shortcut, verifies the selected walk and resumes fractional progress across DST", async () => {
    const { player, dm, send, book, sqlite, db } = await trip();
    const { start, walk } = await book({}, true);
    expect((await move(player, 1, "depart", city)).status).toBe(409);
    expect((await send({ ...start, signature: "invalid" })).status).toBe(409);
    expect(
      (await send({ ...start, sessionToken: await signin("other") })).status,
    ).toBe(403);
    const begin = await send(start);
    expect(begin.status, JSON.stringify(begin.data)).toBe(200);
    expect((await send(start)).status).toBe(200);
    expect((await send({ ...start, prefer: false })).status).toBe(409);
    expect((await move(player, 2, "arrive")).status).toBe(409);
    expect((await move(dm, 2, "arrive")).status).toBe(409);
    expect((await read(player)).data).toMatchObject({
      state: "travelling",
      current: null,
      walk: { miles: 189, arrival: walk.arrival },
    });
    vi.setSystemTime(Date.parse("2026-03-07T15:30Z"));
    expect(await advanceWalks(db, Date.now())).toBe(0);
    const pause = {
      operation: "pause",
      revision: (await read(player)).data.walk.revision,
      commandId: "pause",
    };
    expect((await send(pause)).status).toBe(200);
    expect((await send(pause)).status).toBe(200);
    const paused = (await read(player)).data.walk;
    expect(paused.covered).toBeGreaterThan(0);
    vi.setSystemTime(Date.parse("2026-03-08T14:30Z"));
    expect(await advanceWalks(db, Date.now())).toBe(0);
    expect((await read(dm)).data.walk.covered).toBe(paused.covered);
    expect((await send({ operation: "resume", revision: 1 })).status).toBe(409);
    expect(
      (await send({ operation: "resume", revision: paused.revision })).status,
    ).toBe(200);
    const resumed = (await read(player)).data.walk;
    expect(resumed.arrival).toBe(walk.arrival + 86400000);
    expect(resumed.covered).toBe(paused.covered);
    expect(
      sqlite.prepare("SELECT count(*) n FROM geo_travel_reservations").get()?.n,
    ).toBe(1);
    expect((await move(dm, 2, "place", f5)).status).toBe(200);
    expect(await advanceWalks(db, resumed.arrival + 86400000)).toBe(0);
    expect((await read(player)).data.current).toEqual(f5);
    expect(sqlite.prepare("SELECT state FROM geo_walks").get()?.state).toBe(
      "replaced",
    );
    expect(
      sqlite.prepare("SELECT count(*) n FROM geo_walk_nights").get()?.n,
    ).toBe(0);
  });
  it("09.6 catches up once through concurrent runs, delivers the saved arrival and never rerolls or bills", async () => {
    const { send, book, db, sqlite, player } = await trip();
    const { walk, start } = await book({}, true);
    const accounts = () => sqlite.prepare("SELECT * FROM account_totals").all();
    const before = accounts();
    expect((await send(start)).status).toBe(200);
    const arrival = walk.arrival;
    vi.spyOn(Math, "random").mockReturnValue(0.8);
    await Promise.all([
      advanceWalks(db, arrival - 1),
      advanceWalks(db, arrival - 1),
    ]);
    expect((await read(player)).data.state).toBe("travelling");
    const nights = () =>
      sqlite.prepare("SELECT * FROM geo_walk_nights ORDER BY night_ms").all();
    const first = nights();
    expect(first).toHaveLength(7);
    expect(first.some((n) => n.roll === 81 && n.lodging === "camp")).toBe(true);
    expect(first.some((n) => n.roll === null && n.lodging === "inn")).toBe(
      true,
    );
    await Promise.all([advanceWalks(db, arrival), advanceWalks(db, arrival)]);
    expect(await advanceWalks(db, arrival + 999999)).toBe(0);
    expect(nights()).toEqual(first);
    expect(accounts()).toEqual(before);
    expect((await read(player)).data).toMatchObject({
      state: "present",
      current: { hexId: "damocles/G4", siteId: "printed/G4" },
      walk: { state: "arrived", covered: 189, nights: 7 },
    });
    expect(
      sqlite
        .prepare("SELECT saved_ms FROM geo_movements WHERE operation='arrive'")
        .all(),
    ).toEqual([{ saved_ms: arrival }]);
    vi.setSystemTime(arrival + 1);
    await publishNotices(db);
    await publishNotices(db);
    expect(
      sqlite
        .prepare(
          "SELECT count(*) n FROM mail_messages WHERE source_kind='travel.arrived'",
        )
        .get()?.n,
    ).toBe(1);
    expect(
      sqlite.prepare("SELECT count(*) n FROM geo_travel_reservations").get()?.n,
    ).toBe(0);
  });
  it("09.6 distinguishes pass-through points, real visits and six inbound map edges", async () => {
    for (const b of bearings) expect(boundaries(entryCells[b])).toContain(b);
    const { send, book, db, player } = await trip();
    const { start, walk } = await book({ via: ["M2", "N5"], wait: ["N5"] });
    expect(walk.endpoint.label).toContain("Stonebridge");
    expect((await send({ ...start, wait: ["M2"] })).status).toBe(409);
    expect((await send(start)).status).toBe(200);
    expect(await advanceWalks(db, walk.endpoint.arrival)).toBe(0);
    const stop = (await read(player)).data;
    expect(stop.current.siteId).toBe("printed/N5");
    expect(stop.walk.remaining.target.hexId).toBe("damocles/G4");
    const { start: next } = await book({
      ...stop.walk.remaining,
      expectedVersion: 3,
    });
    expect((await send(next)).status).toBe(200);
    expect((await read(player)).data.destination.siteId).toBe("printed/G4");
  });
  it("09.6 sends distant unconfirmed approaches to the public settlement or incoming rim, never a private coordinate", async () => {
    const { book, send, db, player } = await trip();
    expect(
      (await book({ target: { hexId: "damocles/G4", cellKey: "4.4" } })).walk
        .endpoint.label,
    ).toContain("Calvrey");
    const { start, walk } = await book({
      target: { hexId: "damocles/M3", cellKey: "4.4" },
    });
    expect(walk.endpoint.label).toContain("S edge 4.8");
    expect((await send(start)).status).toBe(200);
    expect(await advanceWalks(db, walk.arrival)).toBe(0);
    expect((await read(player)).data.current).toEqual({
      hexId: "damocles/M3",
      cellKey: "4.8",
    });
  });
  it("09.6 purchases at a stop can lower walking pace by one band without blocking the next leg", async () => {
    const { dm, player, db, book, send } = await trip();
    const hexId = "damocles/I5";
    const setupStore = await call("world.site.save", {
      sessionToken: dm,
      commandId: "visit-store",
      expectedVersion: 0,
      siteId: "printed/I5",
      details: {
        hexId,
        name: "Damocles",
        kind: "City",
        notes: "",
        panorama: {
          open: true,
          culture: "Lowland",
          entries: [
            { id: "stall", type: "Provisioner", name: "The Copper Bell" },
          ],
        },
      },
    });
    expect(setupStore.status, JSON.stringify(setupStore.data)).toBe(200);
    const wallet = await walletSession();
    const funds = (await wallet.post(0, "income", { amount: 1075 })).data;
    const { walk, start } = await book({ via: ["I5"], wait: ["I5"] });
    expect((await send(start)).status).toBe(200);
    expect(await advanceWalks(db, walk.endpoint.arrival)).toBe(0);
    const onward = {
      ...(await read(player)).data.walk.remaining,
      expectedVersion: 3,
    };
    const previous = await book(onward);
    const at = { sessionToken: player, characterId, hexId, visit: 3 };
    const key = (await call("world.local", at)).data.settlements[0].key;
    const select = {
      ...at,
      key,
      serviceId: "stall",
      accountId: funds.accountId,
      itemId: "e124",
      quantity: 1,
    };
    const quote = await call("world.quote", select);
    // Inn payments return change, so exact purse weight depends on the stops.
    expect(quote.data.before.weight).toBeLessThanOrEqual(1100);
    expect(quote.data.after.weight).toBeGreaterThan(1100);
    const buy = await call("world.purchase", {
      ...select,
      quoteId: quote.data.quoteId,
      commandId: "rope",
    });
    expect(buy.status, JSON.stringify(buy.data)).toBe(200);
    expect((await send(previous.start)).status).toBe(409);
    const next = await book(onward);
    expect(next.walk.days).toBeGreaterThan(previous.walk.days);
    expect(
      (
        await call("world.pace", {
          sessionToken: player,
          characterId,
          expectedVersion: 3,
        })
      ).data.daily,
    ).toEqual([18, 9, 4.5]);
    expect((await send(next.start)).status).toBe(200);
  });
  it("09.6 rejects an overloaded start even with a saved preview", async () => {
    const { player, send, book, sqlite } = await trip();
    const { start } = await book();
    const wallet = await walletSession();
    expect((await wallet.post(0, "income", { amount: 3000 })).status).toBe(200);
    expect((await send(start)).status).toBe(409);
    expect((await read(player)).data.state).toBe("present");
    expect(sqlite.prepare("SELECT * FROM geo_walks").all()).toHaveLength(0);
  });
  it("09.6 preserves a future tabletop correction through overdue arrivals and rejects obsolete walk controls", async () => {
    const { db, player, dm, send, book } = await trip();
    const { start, walk } = await book();
    expect((await send(start)).status).toBe(200);
    expect(
      (await placeSession(dm, [{ ...dated, expectedVersion: 2 }])).status,
    ).toBe(200);
    expect(await advanceWalks(db, walk.arrival)).toBe(0);
    expect((await send({ operation: "pause", revision: 1 })).status).toBe(409);
    expect((await read(player)).data).toMatchObject({
      state: "present",
      current: f5,
      tabletop: { available: dated.available },
    });
  });
  const dated = {
    characterId,
    ownerId: "player",
    expectedVersion: 0,
    expectedRevision: 0,
    target: f5,
    arrived: "2099-03-01",
    available: "2099-03-15",
    note: "Hidden tabletop notes",
  };
  const placeSession = (
    sessionToken: string,
    placements: unknown[],
    commandId: string = crypto.randomUUID(),
  ) =>
    call("world.tabletop", {
      characterId,
      sessionToken,
      placements,
      commandId,
    });
  it("09.3 preserves sheet editing and reading while blocking play on this PC alone until Eastern midnight", async () => {
    const { dm, player, sqlite, db, ready } = await setup();
    sqlite.exec(
      "UPDATE characters SET player_id='player' WHERE id='other-character'",
    );
    const actor = await authenticated(db, player);
    const pending = await authorize(db, actor, "journal.create", {
      characterId,
    });
    expect((await placeSession(player, [dated])).status).toBe(403);
    expect((await placeSession(dm, [dated])).status).toBe(200);
    await expect(pending.batch([])).rejects.toThrow();
    const placed = (await read(player)).data;
    expect(placed).toMatchObject({
      version: 1,
      current: f5,
      state: "present",
      tabletop: {
        arrived: dated.arrived,
        available: dated.available,
        revision: 1,
      },
    });
    expect(placed.tabletop).not.toHaveProperty("note");
    expect(placed.blockers.join(" ")).toContain(dated.available);
    expect((await read(dm)).data.tabletop.note).toBe(dated.note);
    sqlite.exec("UPDATE players SET role='dm' WHERE id='other'");
    expect(
      (await read(await signin("other"))).data.tabletop,
    ).not.toHaveProperty("note");
    await ready();
    expect(
      (await call("sheet.read", { sessionToken: player, characterId }, "GET"))
        .status,
    ).toBe(200);
    expect((await move(player, 1, "depart", city)).status).toBe(409);
    expect((await move(dm, 1, "place", city)).status).toBe(409);
    for (const action of [
      "journal.create",
      "finance.post",
      "world.scout",
      "world.order",
      "mission.custom.create",
      "chat.send",
      "progress.change",
      "magic.change",
      "gear.change",
    ] as const)
      await expect(
        authorize(db, actor, action, {
          characterId,
          change: { kind: "request" },
        }),
      ).rejects.toThrow(/Ahead of campaign time/);
    await authorize(db, actor, "journal.create", {
      characterId: "other-character",
    });
    const until = Date.parse("2099-03-15T04:00:00Z");
    expect(placed.tabletop.until).toBe(until);
    const clock = vi.spyOn(Date, "now").mockReturnValue(until - 1);
    try {
      await expect(
        authorize(db, actor, "journal.create", { characterId }),
      ).rejects.toThrow(/Ahead/);
      clock.mockReturnValue(until);
      await authorize(db, actor, "journal.create", { characterId });
      expect((await read(player)).data.blockers).toEqual([]);
    } finally {
      clock.mockRestore();
    }
  });
  it("09.3 saves the whole group once, guards ownership at commit, recovers interrupted saves and corrects dates without another visit", async () => {
    const { dm, player, sqlite } = await setup();
    const other = {
      ...dated,
      characterId: "other-character",
      ownerId: "other",
      target: city,
      arrived: "2026-01-01",
      available: "2026-01-01",
    };
    for (const placements of [
      [dated, dated],
      [dated, { ...other, arrived: "2026-02-29" }],
      [{ ...dated, available: "2099-02-28" }],
      [dated, { ...other, ownerId: "player" }],
    ])
      expect((await placeSession(dm, placements)).status).toBe(400);
    expect(
      (await placeSession(dm, [dated, { ...other, expectedVersion: 1 }]))
        .status,
    ).toBe(409);
    beforeCommit(() =>
      sqlite.exec(
        "UPDATE characters SET player_id='player' WHERE id='other-character'",
      ),
    );
    expect((await placeSession(dm, [dated, other])).status).toBe(409);
    expect(sqlite.prepare("SELECT * FROM geo_movements").all()).toHaveLength(0);
    sqlite.exec(
      "UPDATE characters SET player_id='other' WHERE id='other-character'",
    );
    const placements = [dated, other];
    for (let i = 0; i < 2; i++)
      expect((await placeSession(dm, placements, "group")).data).toMatchObject({
        ok: true,
        count: 2,
      });
    expect((await placeSession(dm, [dated], "group")).status).toBe(409);
    const requestHash = await commandHash({
      action: "world.tabletop",
      characterId,
      placements,
    });
    expect(
      (
        await call("recovery.check", {
          sessionToken: dm,
          characterId,
          originalAction: "world.tabletop",
          reference: "group",
          requestHash,
        })
      ).data.confirmed,
    ).toBe(true);
    const correction = {
      ...dated,
      expectedVersion: 1,
      expectedRevision: 1,
      arrived: other.arrived,
      available: other.available,
    };
    expect((await placeSession(dm, [correction])).status).toBe(200);
    expect((await placeSession(dm, [correction])).status).toBe(409);
    expect((await read(player)).data).toMatchObject({
      version: 1,
      tabletop: { revision: 2, until: Date.parse("2026-01-01T05:00Z") },
    });
    expect(sqlite.prepare("SELECT * FROM geo_movements").all()).toHaveLength(2);
    expect(sqlite.prepare("SELECT * FROM geo_tabletop").all()).toHaveLength(3);
    expect(() => sqlite.exec("DELETE FROM geo_tabletop")).toThrow();
  });
  it("09.3 closes just the active journey and preserves training on a DM placement", async () => {
    const { dm, player, sqlite, ready } = await setup();
    await ready();
    await move(dm, 0, "place", m4);
    await move(dm, 1, "depart", city);
    expect((await read(player)).data.journey).toMatchObject({
      origin: m4,
      departure: 2,
    });
    expect(
      sqlite.prepare("SELECT * FROM geo_travel_reservations").all(),
    ).toHaveLength(1);
    sqlite.exec(
      "INSERT INTO character_commitments(character_id,kind,source_id,started_at) VALUES('player-character','training','study','2026-01-01')",
    );
    expect(
      (await placeSession(dm, [{ ...dated, expectedVersion: 2 }])).status,
    ).toBe(200);
    expect(
      sqlite.prepare("SELECT * FROM geo_travel_reservations").all(),
    ).toHaveLength(0);
    expect(
      sqlite.prepare("SELECT status FROM geo_journeys").get()?.status,
    ).toBe("superseded");
    expect((await read(player)).data.blockers.join(" ")).toMatch(/training/);
  });
  it("08.3 keeps each PC unplaced until DM placement, rejects private sites and other accounts", async () => {
    const { dm, player, sqlite } = await setup();
    const outsider = await signin("other");
    expect((await read("")).status).toBe(401);
    expect((await read(outsider)).status).toBe(403);
    expect((await read(player)).data).toMatchObject({
      state: "unplaced",
      current: null,
      destination: null,
      version: 0,
    });
    expect((await move(player, 0, "place", m4)).status).toBe(403);
    expect((await move(player, 0, "depart", m4)).status).toBe(409);
    sqlite.exec(
      "INSERT INTO geo_sites VALUES('secret','damocles/M4',NULL,'settlement','Private')",
    );
    for (const t of [
      { ...m4, siteId: "secret" },
      { ...m4, siteId: city.siteId },
      { ...city, cellKey: "4.4" },
      { ...m4, cellKey: "0.0" },
      { ...m4, cellKey: 4.4 },
      { ...m4, cellKey: "4.40" },
      { hexId: "damocles/B3" },
      { ...m4, extra: 1 },
    ])
      expect((await move(dm, 0, "place", t)).status).toBe(400);
    expect((await move(dm, 0, "place", f5)).status).toBe(200);
    expect((await read(player)).data).toMatchObject({
      state: "present",
      current: f5,
      version: 1,
    });
    expect((await move(outsider, 1, "depart", m4)).status).toBe(403);
    expect((await move(player, 1, "depart", m4)).data.error).toMatch(/needs/);
    expect((await move(dm, 1, "depart", m4)).status).toBe(409);
    expect(sqlite.prepare("SELECT count(*) n FROM geo_cells").get()?.n).toBe(
      61,
    );
    sqlite.exec(
      "UPDATE characters SET player_id='player' WHERE id='other-character'",
    );
    expect((await read(player, "other-character")).data.state).toBe("unplaced");
    race(() =>
      sqlite.exec(
        "UPDATE characters SET player_id='other' WHERE id='player-character'",
      ),
    );
    expect((await read(player)).status).toBe(403);
    expect((await read(outsider)).data.current).toEqual(f5);
    sqlite.exec("UPDATE characters SET active=0 WHERE id='player-character'");
    expect((await read(dm)).status).toBe(403);
  });
  it("08.3 arrival uses the saved target, blocks both ends while travelling and revokes stale visits", async () => {
    const { dm, player, sqlite, access, ready } = await setup();
    await ready();
    expect((await move(dm, 0, "place", m4)).status).toBe(200);
    const original = await access();
    await requirePresence(original, m4.hexId);
    expect((await move(player, 1, "depart", m4)).status).toBe(400);
    expect((await move(dm, 1, "depart", city)).status).toBe(200);
    expect((await read(dm)).data).toMatchObject({
      current: null,
      destination: city,
      state: "travelling",
    });
    expect(sqlite.prepare("SELECT * FROM geo_presence").all()).toHaveLength(0);
    for (const hex of [m4.hexId, city.hexId])
      await expect(requirePresence(await access(), hex)).rejects.toThrow();
    expect((await move(player, 2, "depart", m4)).status).toBe(409);
    expect((await move(player, 2, "arrive", m4)).status).toBe(400);
    expect((await move(player, 2, "arrive")).status).toBe(200);
    expect((await read(player)).data).toMatchObject({
      current: city,
      destination: null,
      version: 3,
    });
    await requirePresence(await access(), city.hexId, city.siteId);
    await expect(
      requirePresence(await access(), city.hexId, "another"),
    ).rejects.toThrow();
    expect((await move(player, 3, "arrive")).status).toBe(409);
    expect((await move(dm, 3, "place", m4)).status).toBe(200);
    await expect(original.confirm({})).rejects.toThrow();
    await expect(original.batch([])).rejects.toThrow();
    expect(
      sqlite.prepare("SELECT * FROM transaction_guards").all(),
    ).toHaveLength(0);
  });
  it("08.3 checks commitments on both travel actions and lets the DM correct a trip without changing commitments", async () => {
    const { dm, player, sqlite, ready } = await setup();
    await ready();
    await move(dm, 0, "place", m4);
    sqlite.exec(
      "INSERT INTO character_commitments(character_id,kind,source_id,started_at) VALUES('player-character','training','study','2026-01-01')",
    );
    expect((await move(player, 1, "depart", city)).data.error).toMatch(
      /training/,
    );
    expect((await move(dm, 1, "place", f5)).status).toBe(200);
    sqlite.exec(
      "UPDATE character_commitments SET released_at='2026-01-02' WHERE source_id='study'",
    );
    expect((await move(dm, 2, "depart", city)).status).toBe(200);
    sqlite.exec(
      "INSERT INTO character_commitments(character_id,kind,source_id,started_at) VALUES('player-character','adventure','trip','2026-01-03')",
    );
    expect((await move(player, 3, "arrive")).data.error).toMatch(/adventure/);
    expect((await move(dm, 3, "place", m4)).status).toBe(200);
    expect((await move(player, 3, "arrive")).status).toBe(409);
    expect((await read(player)).data.current).toEqual(m4);
    expect(
      sqlite
        .prepare(
          "SELECT kind FROM character_commitments WHERE released_at IS NULL",
        )
        .get()?.kind,
    ).toBe("adventure");
  });
  it("08.3 interrupted saves, simultaneous moves, database guards and exact recovery", async () => {
    const { dm, player, sqlite, ready } = await setup();
    await ready();
    const place = () => move(dm, 0, "place", m4, "original");
    expect((await place()).status).toBe(200);
    const both = await Promise.all([
      move(dm, 1, "depart", city),
      move(dm, 1, "depart", f5),
    ]);
    expect(both.map((b) => b.status).sort()).toEqual([200, 409]);
    expect((await place()).data.version).toBe(1);
    expect((await move(dm, 0, "place", f5, "original")).status).toBe(409);
    expect((await read(player)).data.version).toBe(2);
    const requestHash = await commandHash({
      action: "world.move",
      characterId,
      operation: "place",
      expectedVersion: 0,
      target: m4,
    });
    const recovery = {
      characterId,
      originalAction: "world.move",
      reference: "original",
      requestHash,
    };
    expect(
      (await call("recovery.check", { sessionToken: dm, ...recovery })).data
        .confirmed,
    ).toBe(true);
    expect(
      (await call("recovery.check", { sessionToken: player, ...recovery })).data
        .confirmed,
    ).toBe(false);
    expect(() => sqlite.exec("UPDATE geo_movements SET version=4")).toThrow();
    expect(() => sqlite.exec("DELETE FROM geo_movements")).toThrow();
    const insert = sqlite.prepare(
      "INSERT INTO geo_movements(character_id,version,actor_id,command_id,request_hash,operation,hex_id) VALUES ('player-character',?,'player','other',? ,?,'damocles/M4')",
    );
    for (const op of ["place", "depart", "arrive"])
      expect(() => insert.run(3, "x".repeat(64), op)).toThrow();
    expect(() => insert.run(4, "x".repeat(64), "arrive")).toThrow();
  });
}
