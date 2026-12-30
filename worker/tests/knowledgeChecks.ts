import { it, expect, vi } from "vitest";
import { purseValueInCopper } from "../../shared/coins";
import { localTextileTotal } from "../../shared/holdingAccounts";
import { addresses } from "../../shared/mapEditor";
import { workDay as day } from "../../shared/land";
import type { DatabaseSync } from "node:sqlite";
import { commandHash } from "../game";
import { returnScouts } from "../scoutReturns";
import { runScheduled } from "../scheduled";
import { advanceShipments } from "../shipmentClock";
import { checkpointFood } from "../holding";
import { marketFor, marketNetwork } from "../market";
import { clearMineMonth } from "../../shared/mineSales";
import { mineBook } from "../mining";
import { tradeQuote } from "../../shared/supply";
import { checkpointCensuses } from "../census";
import { visibleHex, visibleScout } from "../projections";
import type { Row } from "../ruleContext";

export function checkKnowledge(
  database: () => DatabaseSync,
  d1: () => D1Database,
  openWallet: () => Promise<void>,
  signin: (role?: string) => Promise<string>,
  call: (
    action: string,
    input: Record<string, unknown>,
    method?: string,
  ) => Promise<{ status: number; data: any }>,
  fields: Record<string, unknown>,
  race: (run: () => void) => void,
  enableAssistant: (dm: string) => Promise<unknown>,
  assistant: (
    path: string,
    input: object,
  ) => Promise<{ status: number; data: any }>,
) {
  it("08.11 strips encounter counts and dungeon details from player-facing territory reports", () => {
    const card = {
      dungeon: "Secret shrine",
      title: "Redoubt",
      inhabitants: "13 goblins in a nest",
      potentialHostileEncounterPopulation: 13,
      details: "Hidden door",
      contents: "Deep temple",
    };
    const report = {
      missionOutcome: "13 goblins",
      attackerCount: 13,
      encounteredInhabitants: card.inhabitants,
      survivors: 4,
    };
    expect(visibleScout(report, false)).toEqual({
      survivors: 4,
      encounteredInhabitants: "Goblins · Signs of a lair",
    });
    expect(
      visibleScout({ ...report, encounterKnownToPlayer: false }, false),
    ).not.toHaveProperty("encounteredInhabitants");
    const visible = visibleHex(card, false);
    expect(visible).toEqual({
      title: "Ruins",
      inhabitants: "Goblins · Signs of a lair",
    });
    expect(visibleHex(visible, false)).toEqual(visible);
    expect(visibleScout(report, true)).toEqual(report);
    expect(visibleHex(card, true)).toEqual(card);
  });

  const pc = "player-character",
    other = "other-character",
    hexId = "damocles/M4",
    cell = { hexId, cellKey: "4.4" },
    lake = { hexId, cellKey: "3.4" },
    town = { hexId: "damocles/AB3", siteId: "printed/AB3" };
  async function setup() {
    const db = database(),
      dm = await signin("dm"),
      player = await signin();
    const request = (
      action: string,
      input: Record<string, unknown>,
      sessionToken = dm,
    ) => call("world." + action, { ...input, sessionToken });
    const save = (
      place: object,
      description: string,
      observable = true,
      expectedVersion = 0,
      activity = "Smoke rising",
    ) =>
      request("fact", {
        place,
        description,
        activity,
        observable,
        expectedVersion,
      });
    const move = (
      expectedVersion: number,
      target?: object,
      operation = "place",
      characterId = pc,
    ) =>
      request("move", {
        characterId,
        operation,
        commandId: crypto.randomUUID(),
        expectedVersion,
        ...(target ? { target } : {}),
      });
    const local = (visit: number, characterId = pc, h = hexId) =>
      request("local", { hexId: h, characterId, visit }, player);
    const known = (characterId = pc, h = hexId) =>
      request("knowledge", { characterId, hexId: h }, player);
    const facts = (visit?: number, h = hexId) =>
      request("local", {
        hexId: h,
        ...(visit ? { characterId: pc, visit } : {}),
      });
    const grant = (
      factId: number,
      enabled = true,
      expectedVersion = 0,
      visit = 1,
    ) =>
      request("visibility", {
        characterId: pc,
        hexId,
        visit,
        factId,
        enabled,
        expectedVersion,
      });
    return { db, dm, player, request, save, move, local, known, facts, grant };
  }
  async function landSetup(terrain = "Forest", pending = false) {
    const base = await setup();
    const { db, request, dm, player } = base;
    // Existing order scenarios take place after the DM has opened M4.
    if (!pending)
      db.exec("DELETE FROM geo_initial_holds WHERE hex_id='damocles/M4'");
    const address = { characterId: pc, territoryId: "territory", hexId };
    db.exec(`INSERT INTO geo_local_maps(hex_id) VALUES('damocles/M4');
    INSERT INTO geo_territories VALUES('territory','damocles/M4');
    UPDATE records SET data=json_set(data,'$.hexPopulationValue',40,'$.taxablePopulation',40) WHERE kind='hex' AND territory_id='territory' AND hex_key='4.4';
    INSERT INTO records(kind,id,character_id,updated_at,data) VALUES
    ('retainer','guard','player-character','2026-01-01','{"name":"Watch","retainerId":"guard","characterId":"player-character","type":"force","role":"Guards","costCoin":"gp","wageFrequency":"monthly","createdAt":"2026-01-01","men":20,"wageGp":38,"roster":[{"soldierType":"Footman, light","men":20,"rosterGroupId":"line"}]}');`);
    const report = await request("report", {
      place: cell,
      characterId: pc,
      commandId: crypto.randomUUID(),
      source: "Survey",
      date: "Summer",
      description: terrain === "Forest" ? "Deep forest" : terrain,
      art: { terrain, drawing: 65, landmark: "Tower" },
    });
    expect(report.status, JSON.stringify(report.data)).toBe(200);
    const read = async (token = player) => {
      const r = await request("property", address, token);
      expect(r.status, JSON.stringify(r.data)).toBe(200);
      return r.data;
    };
    const change = async (order: Row, token = player, status = 200) => {
      const payload = {
        ...address,
        commandId: crypto.randomUUID(),
        revision: (await read(token)).land.revision,
        order,
      };
      const r = await request("order", payload, token);
      expect(r.status, JSON.stringify({ order, response: r.data })).toBe(
        status,
      );
      return {
        id: r.data.projectId,
        retry: () => request("order", payload, token),
      };
    };
    const create = (kind: string, overrides: Row = {}, status = 200) =>
      change(
        {
          op: "create",
          kind,
          cell: "4.4",
          workers: 4,
          area: 20,
          allocations: [],
          request: "Work here",
          title: "Build a signal fire",
          ...overrides,
        },
        player,
        status,
      );
    const progress = (id: string, progress = 100) =>
      change({ op: "progress", id, progress }, dm);
    const finish = async (id: string, effects: Row = {}, status = 200) =>
      change(
        {
          op: "complete",
          id,
          setting: (await read(dm)).land.setting,
          note: "Private finding",
          reason: "Work confirmed",
          effects,
        },
        dm,
        status,
      );
    const queue = async () =>
      (await call("decisions.list", { sessionToken: dm, filter: "land" })).data;
    const structured = () =>
      change(
        {
          op: "create",
          kind: "custom",
          cell: "4.4",
          workers: 0,
          area: 0,
          allocations: [],
          request: "Work here",
          title: "Build a signal fire",
        },
        dm,
      );
    return {
      ...base,
      create,
      structured,
      read,
      progress,
      finish,
      change,
      queue,
    };
  }
  it("10.13 keeps one remote discussion and one decision per proposal, with a text-only ruling", async () => {
    const { db, create, read, player, dm, change, queue } = await landSetup();
    const before = await read();
    const count = () =>
      db.prepare("SELECT count(*) n FROM mail_messages").get()!.n;
    const mail = count();
    const first = await create("custom");
    expect((await first.retry()).status).toBe(200);
    const thread = (await read()).land.projects[0].discussion;
    expect(thread).toBe("order:" + first.id);
    const second = await create("custom", { request: "One more beacon" });
    expect(
      (await queue()).items.map((item: Row) => item.discussion).sort(),
    ).toEqual([thread, "order:" + second.id].sort());
    const query = async (
      action: string,
      sessionToken: string,
      input: Row = {},
      status = 200,
    ) => {
      const res = await call("chat." + action, {
        sessionToken,
        ...(action === "list" ? {} : { thread, characterId: pc }),
        ...input,
      });
      expect(res.status, JSON.stringify(res.data)).toBe(status);
      return res.data;
    };
    const send = (
      token: string,
      expectedRevision: number,
      kind: string,
      body = "",
      status = 200,
      extra: Row = {},
    ) =>
      query(
        "send",
        token,
        {
          commandId: crypto.randomUUID(),
          expectedRevision,
          kind,
          body,
          ...extra,
        },
        status,
      );
    expect((await query("list", dm, { view: "active" })).items).toHaveLength(2);
    expect((await query("read", dm)).order.proposal).toBe("Work here");
    await query("read", dm, { characterId: other }, 403);
    await query("seen", dm, { revision: 1 });
    await send(player, 1, "resolve", "Grant my wish", 400);
    await send(dm, 1, "reply", "Which ridge?", 200, {
      note: "Private consideration",
    });
    await send(dm, 1, "resolve", "Too late", 409);
    expect(JSON.stringify(await query("read", player))).not.toContain(
      "Private consideration",
    );
    expect((await query("read", dm)).lines[1].note).toBe(
      "Private consideration",
    );
    await send(player, 2, "say", "By the pass");
    await send(dm, 3, "end");
    expect((await queue()).items).toHaveLength(2);
    await send(player, 4, "say", "Closed", 409);
    await send(player, 4, "reopen");
    await send(player, 5, "end");
    await send(dm, 6, "reopen");
    await change({ op: "approve", id: first.id }, dm, 400);
    const commandId = crypto.randomUUID(),
      body = "Agreed. Record 100 gp and 200 XP yourself.";
    await send(dm, 7, "resolve", body, 200, { commandId });
    await send(dm, 7, "resolve", body, 200, { commandId });
    await send(player, 8, "reopen", "", 409);
    const history = await query("read", player);
    expect(history.lines).toHaveLength(8);
    expect(history.order.status).toBe("done");
    expect(
      (await query("list", player, { view: "past" })).items[0].thread,
    ).toBe(thread);
    expect((await queue()).items).toHaveLength(1);
    const after = await read();
    expect(after.balance).toEqual(before.balance);
    expect(after.land.forces).toEqual(before.land.forces);
    expect(
      after.land.projects.find((p: Row) => p.id === first.id),
    ).toMatchObject({ status: "done", result: body, workers: 0 });
    await change({ op: "cancel", id: second.id });
    await send(dm, 1, "resolve", "Already cancelled", 409, {
      thread: "order:" + second.id,
    });
    expect((await queue()).items).toHaveLength(0);
    expect(count()).toBe(mail);
  });
  it("10.13 lets the connected assistant discuss and settle once, with no private notes or game effects", async () => {
    const { db, create, read, player, dm, queue } = await landSetup();
    await enableAssistant(dm);
    const { id } = await create("custom");
    const thread = "order:" + id;
    const lookup = () =>
      assistant("lookup", { topic: "chat", recordId: thread });
    const { pendingReplies } = await import("../botSync");
    const pending = () => pendingReplies(d1(), "dm");
    expect(await pending()).toBeDefined();
    const result = await lookup();
    expect(result.data.data, JSON.stringify(result)).toMatchObject({
      awaitingReply: true,
      revision: 1,
      order: { proposal: "Work here", cellKey: "4.4", project: id },
    });
    const input = {
      thread,
      channel: "chat",
      turn: 1,
      commandId: "clarify",
      body: "Do you have materials?",
    };
    expect((await assistant("reply", input)).status).toBe(200);
    expect(await pending()).toBeUndefined();
    const respond = (
      sessionToken: string,
      expectedRevision: number,
      kind: string,
      extra: Row = {},
    ) =>
      call("chat.send", {
        thread,
        characterId: pc,
        sessionToken,
        expectedRevision,
        commandId: crypto.randomUUID(),
        kind,
        body: "Yes",
        ...extra,
      });
    expect(
      (await respond(dm, 2, "reply", { note: "Keep private" })).status,
    ).toBe(200);
    expect((await respond(player, 3, "say")).status).toBe(200);
    expect(JSON.stringify((await lookup()).data)).not.toContain("Keep private");
    const snapshot = () =>
      [
        "records",
        "territories",
        "finance_accounts",
        "character_sheets",
        "mail_messages",
        "characters",
      ].map((table) => db.prepare("SELECT * FROM " + table).all());
    const state = snapshot();
    expect(
      (
        await assistant("reply", {
          ...input,
          turn: 4,
          commandId: "close",
          end: true,
          body: "",
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await assistant("reply", {
          ...input,
          turn: 5,
          commandId: "resume",
          reopen: true,
          body: "",
        })
      ).status,
    ).toBe(200);
    const ruling = {
      ...input,
      turn: 6,
      commandId: "decision",
      end: true,
      body: "Spend 25 gp. Add 1 spear, 10 troops, 600 XP and 3 HP.",
    };
    const done = await assistant("reply", ruling);
    expect(done.status, JSON.stringify(done.data)).toBe(200);
    expect((await assistant("reply", ruling)).data).toEqual(done.data);
    expect((await respond(dm, 6, "resolve")).status).toBe(409);
    expect((await lookup()).data.data.closed).toBe(true);
    expect((await queue()).items).toHaveLength(0);
    expect(snapshot()).toEqual(state);
    expect((await read()).land.projects[0]).toMatchObject({
      status: "done",
      result: ruling.body,
    });
  });

  it("14.6 scopes a holding rename to its current owner and preserves all other fields", async () => {
    const { db, read, player, dm, change, request } = await landSetup();
    const original = await read();
    const raw = () =>
      JSON.parse(
        db.prepare("SELECT data FROM territories WHERE id='territory'").get()!
          .data as string,
      );
    const before = raw();
    const order = {
      op: "rename",
      previous: original.name,
      name: "New Alder Wood",
      characterId: other,
      hexNumber: "B2",
      payChurchTithe: true,
    };
    const payload = {
      characterId: other,
      territoryId: "territory",
      hexId,
      commandId: crypto.randomUUID(),
      revision: original.land.revision,
      order,
    };
    expect((await request("order", payload, player)).status).not.toBe(200);
    await change({ ...order, name: "   " }, player, 400);
    const { retry } = await change(order);
    expect((await retry()).status).toBe(200);
    await change({ ...order, name: "Stale override" }, player, 409);
    expect(raw()).toEqual({
      ...before,
      name: order.name,
      updatedAt: expect.any(String),
    });
    for (const token of [player, dm]) {
      const map = await read(token);
      expect(map.name).toBe(order.name);
      expect(map.cells).toEqual(original.cells);
      expect(map.hexId).toBe(hexId);
      expect(map.balance).toEqual(original.balance);
    }
  });
  it("14.6 keeps a full farm compatible with structures and prevents double farming", async () => {
    const { create, read, progress, finish, request, player } =
      await landSetup("Plain");
    const field = await create("field", { area: 100 });
    const barn = await create("barn", { area: 10 });
    await create("pasture", { area: 1 }, 400);
    expect((await read()).land.projects).toHaveLength(2);
    for (const project of [field, barn]) {
      await progress(project.id);
      await finish(project.id);
    }
    const record = await request(
      "holding",
      { territoryId: "territory", characterId: pc, hexId },
      player,
    );
    expect(record.data.capacity.fields).toMatchObject({
      cereal: 48000,
      cotton: 8000,
      pasture: 24000,
    });
    const dm = await request("holdingReview", { territoryId: "territory" });
    expect(JSON.stringify(dm.data.review.issues)).not.toMatch(
      /available area|conflicting areas/,
    );
  });
  it("09.11 starts a remote order immediately, keeps partial work through pauses and crew changes, and charges no postage", async () => {
    const {
      db,
      move,
      local,
      dm,
      player,
      read,
      create,
      change,
      queue,
      finish,
      facts,
    } = await landSetup();
    expect((await move(0, town)).status).toBe(200);
    const { rates, rateVersion } = (await read()).land;
    const settings = {
      op: "rates",
      rates: { ...rates, clear: 20 },
      rateVersion,
    };
    await change(settings, player, 403);
    await change({ ...settings, rates: { ...rates, clear: 0 } }, dm, 400);
    await change(settings, dm);
    await change(settings, dm, 409);
    await create("clear", { rateVersion }, 409);
    const version = (await read()).land.rateVersion;
    const start = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(start);
    const job = await create("clear", {
      rateVersion: version,
      opened: 1,
      timer: { due: start },
    });
    const project = async () => (await read()).land.projects[0];
    const dates = async () => {
      const r = await call("dates.list", {
        sessionToken: dm,
        filter: "projects",
      });
      expect(r.status, JSON.stringify(r.data)).toBe(200);
      return r.data.items;
    };
    expect(await dates()).toMatchObject([
      { kind: "project", at: start + day, review: true, location: "M4 · 4.4" },
    ]);
    expect(await project()).toMatchObject({
      opened: start,
      started: start,
      status: "active",
      timer: { total: 4 * day, due: start + day },
    });
    expect((await local(1)).status).not.toBe(200);
    expect(db.prepare("SELECT count(*) n FROM mail_postage").get()?.n).toBe(0);
    await change({ ...settings, rateVersion: version, rates }, dm);
    expect((await project()).timer.due).toBe(start + day);
    expect((await job.retry()).status).toBe(200);
    vi.setSystemTime(start + day / 8);
    expect((await project()).progress).toBe(12);
    expect((await facts()).data.work[0]).toEqual({
      cell: "4.4",
      kind: "clear",
      area: 20,
      progress: 12,
      status: "active",
    });
    await change({ op: "pause", id: job.id });
    vi.setSystemTime(start + day * 2);
    expect((await project()).timer.due).toBeUndefined();
    expect(await dates()).toEqual([]);
    expect((await queue()).items).toHaveLength(0);
    await change({ op: "resume", id: job.id });
    expect((await project()).timer.due).toBe(Date.now() + (7 * day) / 8);
    await change({ op: "crew", id: job.id, workers: 8, allocations: [] });
    const due = Date.now() + (7 * day) / 16;
    expect((await project()).timer.due).toBe(due);
    vi.setSystemTime(due - 1);
    expect(await dates()).toMatchObject([{ at: due }]);
    expect((await project()).progress).toBe(99);
    await finish(job.id, {}, 409);
    vi.setSystemTime(due);
    expect(await dates()).toEqual([]);
    expect(await project()).toMatchObject({
      status: "review",
      progress: 100,
      readyAt: due,
    });
    expect((await facts()).data.work[0].status).toBe("review");
    expect((await queue()).items[0]).toMatchObject({
      project: job.id,
      at: due,
    });
    await change({ op: "cancel", id: job.id }, player, 409);
    await change({ op: "note", id: job.id, note: "Private delay" }, dm);
    expect((await queue()).items[0].at).toBe(due);
    vi.setSystemTime(due + day);
    await finish(job.id);
    expect(await project()).toMatchObject({
      status: "done",
      closedAt: due + day,
      readyAt: due,
    });
    expect((await queue()).items).toHaveLength(0);
  });
  it("09.11 releases every worker and squad before review, with no early ore roll or player notice", async () => {
    const { db, dm, read, create, change, queue, finish, progress } =
      await landSetup();
    const count = () =>
      db.prepare("SELECT count(*) n FROM mail_messages").get()!.n as number;
    const before = count();
    const crew = {
      workers: 20,
      allocations: [
        {
          retainerId: "guard",
          rosterGroupId: "line",
          soldierType: "Footman, light",
          men: 10,
        },
      ],
    };
    const p = await create("prospect", crew);
    const board = async () => (await read(dm)).land;
    const free = async () =>
      (await board()).forces.find((f: Row) => f.id === "guard").groups[0].free;
    const t = (await board()).projects[0];
    expect(t.timer.due).toBe(t.opened + day);
    expect(await free()).toBe(10);
    await create("clear", crew, 400);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(t.timer.due + day * 2);
    expect(await free()).toBe(20);
    expect((await queue()).counts.land).toBe(1);
    expect((await board()).projects[0].roll).toBeUndefined();
    expect(count()).toBe(before);
    const reused = await create("clear", crew);
    expect(await free()).toBe(10);
    await progress(p.id, 60);
    const survey = async () =>
      (await board()).projects.find((j: Row) => j.id === p.id);
    expect((await survey()).status).toBe("paused");
    await change({ op: "resume", id: p.id }, undefined, 400);
    await change({ op: "cancel", id: reused.id });
    await change({ op: "resume", id: p.id });
    vi.setSystemTime((await survey()).timer.due);
    expect(await free()).toBe(20);
    const saved = await finish(p.id);
    expect((await saved.retry()).status).toBe(200);
    expect((await survey()).roll).toBeGreaterThan(0);
    expect(count()).toBe(before + 1);
  });
  it("09.11 keeps old and custom work manual unless timed by the DM, without moving existing deadlines", async () => {
    const { db, read, player, dm, structured, change, progress } =
      await landSetup();
    const old = {
      id: "older",
      cell: "4.4",
      status: "active",
      progress: 25,
      area: 10,
      workers: 2,
      allocations: [],
      title: "Clear woodland",
      kind: "clear",
      request: "",
      opened: Date.now() - day * 50,
    };
    db.prepare(
      "INSERT INTO geo_land_log(project,character_id,territory_id,hex_id,cell_key,actor_id,operation,data,private_data) VALUES('older', 'player-character','territory','damocles/M4','4.4','player','progress',?,'{}')",
    ).run(JSON.stringify(old));
    const job = await structured();
    const duration = { op: "duration", id: job.id, workerDays: 2 };
    await change(duration, player, 403);
    await change(duration, dm, 409);
    await change(
      { op: "approve", id: job.id, reason: "Yes", note: "private" },
      dm,
    );
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + day * 3);
    const get = async (id: string) =>
      (await read()).land.projects.find((p: Row) => p.id === id);
    expect((await get(job.id)).progress).toBe(0);
    expect(await get("older")).toEqual(old);
    await change({ ...duration, workerDays: -1 }, dm, 400);
    await change(duration, dm);
    await change({ ...duration, id: "older" }, dm);
    expect((await get("older")).timer.due).toBe(Date.now() + day * 0.75);
    vi.setSystemTime(Date.now() + day / 2);
    expect((await get(job.id)).progress).toBe(25);
    await progress(job.id, 50);
    expect((await get(job.id)).timer.due).toBe(Date.now() + day);
    await change({ ...duration, workerDays: null }, dm);
    vi.setSystemTime(Date.now() + day * 2);
    expect(await get(job.id)).toMatchObject({ progress: 50, status: "active" });
    expect((await get("older")).status).toBe("review");
  });
  it("09.11 blocks new commands for a future-dated owner while an accepted order continues", async () => {
    const { request, read, create, player, change } = await landSetup();
    const p = await create("prospect", { workers: 15 });
    const pos = await request("tabletop", {
      characterId: pc,
      commandId: crypto.randomUUID(),
      placements: [
        {
          characterId: pc,
          ownerId: "player",
          expectedVersion: 0,
          expectedRevision: 0,
          target: town,
          arrived: "2099-03-01",
          available: "2099-03-15",
          note: "Private session",
        },
      ],
    });
    expect(pos.status, JSON.stringify(pos.data)).toBe(200);
    const b = (await read()).land;
    expect(b.timeLock.day).toBe("2099-03-15");
    expect(JSON.stringify(b)).not.toContain("Private session");
    await change({ op: "pause", id: p.id }, player, 409);
    await create("clear", {}, 409);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(b.projects[0].timer.due);
    expect((await read()).land.projects[0].status).toBe("review");
  });
  it("09.8a preserves old ore settings and applies the DM's edited mountain and valley chances privately", async () => {
    const { read, dm, db, change, create, progress, finish } =
      await landSetup("Mountains");
    const { land } = await read(dm);
    expect(land.chance).toMatchObject({
      Mountains: 80,
      Hills: 40,
      Valley: 10,
      Depression: 10,
      Plain: 10,
      Forest: 10,
      "Pine forest": 10,
      Marsh: 10,
      Rough: 10,
      Scrub: 10,
    });
    const { Mountains, Valley, ...legacy } = land.chance;
    const actor = db
      .prepare("SELECT id FROM players WHERE role='dm' LIMIT 1")
      .get()!.id;
    db.prepare("INSERT INTO geo_land_settings(actor_id,data) VALUES(?,?)").run(
      actor,
      JSON.stringify({ ...legacy, Plain: 0, Hills: 6 }),
    );
    const old = (await read(dm)).land;
    expect(old.chance).toMatchObject({ Plain: 0, Hills: 6, Mountains, Valley });
    await change(
      {
        op: "chances",
        setting: old.setting,
        chance: { ...old.chance, Mountains: 100, Valley: 0 },
      },
      dm,
    );
    const p = await create("prospect");
    await progress(p.id);
    await finish(p.id);
    const updated = (await read(dm)).land;
    expect(updated.chance).toMatchObject({
      Mountains: 100,
      Valley: 0,
      Hills: 6,
    });
    expect(updated.projects[0]).toMatchObject({
      terrain: "Mountains",
      chance: 100,
      vein: p.id,
    });
    expect(JSON.stringify((await read()).land)).not.toMatch(/"roll"|"chance"/);
  });
  it("08.13 reserves labor and squads, allows parallel partial work and requires DM confirmation", async () => {
    const { read, player, create, change, progress, finish, queue, dm } =
      await landSetup();
    expect((await read()).land.labor).toBe(20);
    const allocations = [
      {
        retainerId: "guard",
        rosterGroupId: "line",
        soldierType: "Footman, light",
        men: 10,
      },
    ];
    const a = await create("clear", { allocations });
    expect((await a.retry()).status).toBe(200);
    expect(
      (await read()).land.forces.find((f: Row) => f.id === "guard").groups[0]
        .free,
    ).toBe(10);
    await create("field", {}, 400);
    await create("clear", { workers: 17 }, 400);
    await create("clear", { area: 81 }, 400);
    const b = await create("clear", { area: 80 });
    await change({ op: "pause", id: b.id });
    await change({ op: "crew", id: a.id, workers: 20, allocations: [] });
    await change({ op: "resume", id: b.id }, player, 400);
    await change({ op: "progress", id: a.id, progress: 100 }, player, 403);
    await progress(a.id);
    expect((await queue()).counts.land).toBe(1);
    expect(
      (await read()).land.projects.find((p: Row) => p.id === a.id).status,
    ).toBe("review");
    const end = await finish(a.id);
    expect((await end.retry()).status).toBe(200);
    await finish(a.id, {}, 409);
    expect((await read()).memories[0]).toMatchObject({
      terrain: "Forest",
      drawing: 65,
      landmark: "Tower",
    });
    await create("field", { area: 21 }, 400);
    const field = await create("field", { area: 10 });
    await progress(field.id);
    await finish(field.id);
    expect((await read()).memories[0].drawing).toBe(4161);
    await change({ op: "resume", id: b.id });
    await progress(b.id);
    await finish(b.id);
    const full = await read();
    expect(full.memories[0].terrain).toBe("Plain");
    expect(JSON.stringify(full)).not.toContain("Private finding");
    expect(JSON.stringify(await read(dm))).toContain("Private finding");
  });
  it("08.13 limits prospecting to three completed surveys, keeps odds private and unlocks mines only for a known vein", async () => {
    const { read, dm, create, progress, finish, change } = await landSetup();
    const set = async (n: number) => {
      const { land } = await read(dm);
      await change(
        {
          op: "chances",
          chance: { ...land.chance, Forest: n },
          setting: land.setting,
        },
        dm,
      );
    };
    await create("mine", {}, 400);
    await set(0);
    for (let i = 0; i < 3; i++) {
      const p = await create("prospect");
      await create("prospect", {}, 400);
      await progress(p.id);
      const e = await finish(p.id);
      expect((await e.retry()).status).toBe(200);
    }
    await create("prospect", {}, 400);
    await create("mine", {}, 400);
    const result = await read();
    expect(result.land.projects).toHaveLength(3);
    expect(JSON.stringify(result.land)).not.toMatch(
      /"roll"|"chance"|Private finding/,
    );
    expect(
      (await read(dm)).land.projects.every(
        (p: Row) => p.roll >= 1 && p.roll <= 100,
      ),
    ).toBe(true);
  });
  it("08.13 links a discovered vein to its mine", async () => {
    const { read, dm, create, progress, finish, change } = await landSetup();
    const { land } = await read(dm);
    await change(
      {
        op: "chances",
        chance: { ...land.chance, Forest: 100 },
        setting: land.setting,
      },
      dm,
    );
    const p = await create("prospect");
    await progress(p.id);
    await finish(p.id);
    await create("prospect", {}, 400);
    const c = await create("clear");
    await progress(c.id);
    await finish(c.id);
    await create("mine");
    expect((await read()).land.projects[0].vein).toBe(p.id);
  });
  it("08.13 keeps notes private and applies roster, ledger, modifiers and Inbox delivery once in the same batch", async () => {
    const {
      read,
      player,
      dm,
      db,
      structured,
      change,
      progress,
      finish,
      queue,
    } = await landSetup();
    const a = await structured();
    const decision = {
      id: a.id,
      op: "approve",
      note: "DM thoughts",
      reason: "Go ahead",
    };
    await change(decision, player, 403);
    expect((await queue()).items[0].project).toBe(a.id);
    await change(decision, dm);
    expect((await read()).land.projects[0].reason).toBe("Go ahead");
    await change({ op: "crew", id: a.id, workers: 1, allocations: [] });
    await change({ op: "pause", id: a.id });
    await change({ op: "resume", id: a.id });
    expect((await read(dm)).land.projects[0].note).toBe("DM thoughts");
    expect(JSON.stringify(await read())).not.toContain("DM thoughts");
    await change({ op: "terms", force: "guard", service: null }, dm, 400);
    await change({ op: "terms", force: "guard", service: "exempt" }, dm);
    expect(
      (await read()).land.forces.find((f: Row) => f.id === "guard").monthly,
    ).toBe(0);
    await progress(a.id);
    const count = () =>
      db.prepare("SELECT count(*) n FROM mail_messages").get()!.n as number;
    const before = count();
    const effects = {
      military: { label: "Defense", value: 2, percent: false },
      economy: { label: "Farms", value: 10, percent: true },
      troops: {
        force: "guard",
        index: 0,
        delta: 10,
        before: 20,
        type: "Footman, light",
      },
      treasury: { coin: "gp", delta: 40, revision: 0 },
    };
    await finish(
      a.id,
      { ...effects, treasury: { coin: "gp", delta: -19, revision: 0 } },
      409,
    );
    expect(count()).toBe(before);
    expect(
      (await read()).land.forces.find((f: Row) => f.id === "guard").groups[0]
        .men,
    ).toBe(20);
    const end = await finish(a.id, effects);
    expect((await end.retry()).status).toBe(200);
    expect(count()).toBe(before + 1);
    const r = await read();
    expect(r.balance.gp).toBe(40);
    expect(r.land.forces.find((f: Row) => f.id === "guard").groups[0].men).toBe(
      30,
    );
    expect(r.land.projects[0].effects).toEqual(effects);
    await change({ op: "terms", force: "guard", service: "pledged" }, dm);
    expect(
      (await read()).land.forces.find((f: Row) => f.id === "guard").monthly,
    ).toBe(57);
    const deny = await structured();
    await change(
      { ...decision, id: deny.id, op: "deny", reason: "Wrong location" },
      dm,
    );
    expect((await read()).land.projects[0].status).toBe("denied");
    const n = count();
    await change({ op: "note", id: a.id, note: "Quiet decision" }, dm);
    expect(count()).toBe(n);
    expect(JSON.stringify(await read())).not.toMatch(
      /DM thoughts|Quiet decision/,
    );
  });
  it("08.13 lets only the DM set a controlled census, rejects stale and disputed orders, and guards private notes", async () => {
    const { read, change, create, player, dm, request, db } = await landSetup();
    const population = { op: "population", residents: 25 };
    await change(population, player, 403);
    await change(population, dm);
    const b = (await read()).land;
    expect(b.labor).toBe(12);
    expect(b.census).toBeUndefined();
    expect((await read(dm)).land.census.controlled).toBe(25);
    const a = await create("clear");
    await change({ op: "population", residents: 5 }, dm, 400);
    await change({ op: "note", id: a.id, note: "Private" }, player, 403);
    await change(
      { op: "terms", force: "guard", service: "exempt" },
      player,
      403,
    );
    const cmd = {
      territoryId: "territory",
      hexId,
      characterId: pc,
      commandId: crypto.randomUUID(),
      revision: b.revision,
      order: { op: "pause", id: a.id },
    };
    expect((await request("order", cmd, player)).status).toBe(409);
    const next = (await read()).land.revision;
    db.exec("UPDATE territories SET active=0 WHERE id='territory'");
    expect(
      (await request("order", { ...cmd, revision: next }, player)).status,
    ).toBe(404);
    expect((await a.retry()).status).toBe(404);
  });
  it("08.14 restricts work to the controlling character and DM, including a change of control during a read", async () => {
    const { db, dm, create, progress, change, move, local, facts, known } =
      await landSetup();
    db.exec(
      "UPDATE characters SET player_id='player' WHERE id='other-character'",
    );
    await move(0, cell);
    await move(0, cell, "place", other);
    const job = await create("clear");
    await progress(job.id, 45);
    await change({ op: "note", id: job.id, note: "Hidden reserve" }, dm);
    const expected = [
      { cell: "4.4", kind: "clear", progress: 45, area: 20, status: "active" },
    ];
    expect((await local(1)).data.work).toEqual(expected);
    expect((await facts()).data.work).toEqual(expected);
    expect((await known()).data.work).toBeUndefined();
    expect((await local(1, other)).data.work).toBeUndefined();
    await change({ op: "pause", id: job.id });
    expect((await local(1)).data.work[0].status).toBe("paused");
    race(() => db.exec("UPDATE territories SET active=0 WHERE id='territory'"));
    const lost = await local(1);
    expect(lost.status).not.toBe(200);
    expect(lost.data.work).toBeUndefined();
    expect((await local(1)).data.work).toBeUndefined();
  });
  it("08.14 changes ground only on confirmation and keeps a distant observer's last report", async () => {
    const {
      db,
      request,
      create,
      progress,
      finish,
      move,
      local,
      known,
      facts,
      read,
    } = await landSetup();
    db.exec(
      "UPDATE characters SET player_id='player' WHERE id='other-character'",
    );
    // Seed published linework. The DM fact form preserves existing routes.
    db.exec(`INSERT INTO geo_sight_facts(hex_id,cell_key,actor_id,description,activity,observable,terrain,landmark,drawing)
      VALUES('damocles/M4','4.4','dm','Deep forest','',1,'Forest','Tower',65)`);
    await request("report", {
      place: cell,
      characterId: other,
      commandId: crypto.randomUUID(),
      source: "Summer patrol",
      date: "Summer",
      description: "Last seen wooded",
      art: { terrain: "Forest" },
    });
    await move(0, cell);
    const partial = await create("clear");
    await progress(partial.id);
    await finish(partial.id);
    expect((await local(1)).data.work[0]).toMatchObject({
      status: "done",
      area: 20,
    });
    const job = await create("clear", { area: 80 });
    await progress(job.id);
    expect((await facts()).data.facts[0].terrain).toBe("Forest");
    expect((await local(1)).data.work[0].status).toBe("review");
    const saved = await finish(job.id);
    expect((await saved.retry()).status).toBe(200);
    expect((await facts()).data.facts[0]).toMatchObject({
      terrain: "Plain",
      drawing: 65,
      landmark: "Tower",
    });
    expect((await read()).memories[0]).toMatchObject({
      terrain: "Plain",
      drawing: 65,
      landmark: "Tower",
    });
    const distant = JSON.stringify((await known(other)).data);
    expect(distant).toContain("Last seen wooded");
    expect(distant).not.toMatch(/Plain|cleared|Land project|Hidden reserve/);
  });
  async function discoverySetup() {
    const base = await setup();
    const { db, request, facts } = base;
    const draft = {
      cells: {
        "4.4": {
          terrain: "Pine forest",
          landmark: "Tower",
          siteName: "Marble Watch",
          access: "private",
          inhabitants: "Secret wolves",
          notes: "Private diary",
          activity: "Riders",
          sites: [
            { landmark: "Cave", siteName: "Hidden Door", access: "private" },
          ],
        },
      },
    };
    expect(
      (
        await request("editor.change", {
          hexId,
          operation: "save",
          expectedVersion: 0,
          base: 0,
          draft,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await request("editor.change", {
          hexId,
          operation: "publish",
          expectedVersion: 1,
          base: 0,
        })
      ).status,
    ).toBe(200);
    const version = (await facts()).data.facts.find(
      (f: Row) => f.place.cellKey === "4.4",
    ).version;
    const recipient = (id: string) =>
      db
        .prepare(
          "SELECT id characterId,player_id playerId,json_extract(data,'$.name') name FROM characters WHERE id=?",
        )
        .get(id)!;
    const payload = (level: string, ids = [pc]) => ({
      commandId: crypto.randomUUID(),
      characterId: pc,
      place: cell,
      description: "Tower · Marble Watch",
      source: "At the table",
      date: "14 Highsummer 576",
      reveal: {
        recipients: ids.map(recipient),
        selection: {
          level,
          version,
          terrain: false,
          sites: [0],
          ways: [],
          destinations: [],
          fields: false,
          inhabitants: false,
          note: "",
        },
      },
    });
    const mail = () =>
      db
        .prepare(
          "SELECT m.notice_for,t.subject,m.body,a.character_id FROM mail_messages m JOIN mail_threads t ON t.id=m.thread_id JOIN mail_members a ON a.thread_id=t.id WHERE m.source_kind='map.discovery' ORDER BY m.id",
        )
        .all();
    const reports = () =>
      db
        .prepare(
          "SELECT character_id,cell_key,art,disclosure FROM geo_sight_memory WHERE disclosure IS NOT NULL ORDER BY id",
        )
        .all();
    return { ...base, payload, mail, reports };
  }
  it("08.10 shares all 61 published tiles as one dated map and rejects stale, duplicate and private data", async () => {
    const { db, request, player, facts, move } = await setup();
    const draft = {
      cells: Object.fromEntries(
        addresses.map((key) => [
          key,
          {
            terrain: key === "4.4" ? "Pine forest" : "Hills",
            ...(key === "4.4"
              ? {
                  landmark: "Keep",
                  siteName: "Watch",
                  ruled: true,
                  sites: [
                    { landmark: "Dungeon", siteName: "Vault" },
                    {
                      landmark: "Tower",
                      access: "private",
                      siteName: "Secret",
                    },
                  ],
                }
              : {}),
            ...(key === "5.4"
              ? { landmark: "Castle", access: "private", siteName: "Secret" }
              : {}),
            notes: "Diary",
            inhabitants: "19 wolves",
          },
        ]),
      ),
    };
    expect(
      (
        await request("editor.change", {
          hexId,
          operation: "save",
          expectedVersion: 0,
          base: 0,
          draft,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await request("editor.change", {
          hexId,
          operation: "publish",
          expectedVersion: 1,
          base: 0,
        })
      ).status,
    ).toBe(200);
    await move(0, cell);
    const cells = (await facts()).data.facts.map((f: Row) => ({
      key: f.place.cellKey,
      version: f.version,
    }));
    const recipients = [
      db
        .prepare(
          "SELECT id characterId,player_id playerId,json_extract(data,'$.name') name FROM characters WHERE id=?",
        )
        .get(pc),
    ];
    const payload = {
      characterId: pc,
      commandId: crypto.randomUUID(),
      source: "At the table",
      date: "Today",
      description: "M4 · 61 subhexes",
      place: { hexId },
      reveal: {
        recipients,
        area: {
          cells,
          level: "Surveyed",
          landmarks: true,
          routes: true,
          fields: true,
        },
      },
    };
    expect((await request("report", payload, player)).status).not.toBe(200);
    const stale = structuredClone(payload);
    stale.reveal.area.cells[60].version++;
    expect((await request("report", stale)).status).toBe(409);
    const duplicate = structuredClone(payload);
    duplicate.reveal.area.cells[1] = cells[0];
    expect((await request("report", duplicate)).status).toBe(409);
    expect((await request("report", payload)).status).toBe(200);
    expect((await request("report", payload)).status).toBe(200);
    const data = (
      await request("local", { hexId, characterId: pc, visit: 1 }, player)
    ).data;
    const reports = data.remembered.filter((r: Row) => r.level === "Surveyed");
    expect(reports).toHaveLength(61);
    expect(reports.find((r: Row) => r.place.cellKey === "4.4")).toMatchObject({
      terrain: "Pine forest",
      landmark: "Keep",
    });
    const mail = db
      .prepare(
        "SELECT body FROM mail_messages WHERE source_kind='map.discovery'",
      )
      .all();
    expect(mail).toHaveLength(1);
    expect(mail[0].body).toContain("4.4 · Pine forest · Keep · Watch · Ruins");
    expect(JSON.stringify([reports, mail])).not.toMatch(
      /Secret|Vault|wolves|Diary|Dungeon|Castle/,
    );
    expect(
      db
        .prepare("SELECT count(*) n FROM geo_sight_memory WHERE character_id=?")
        .get(other)?.n,
    ).toBe(0);
  });
  it("10.4 preserves inherited field area without exposing instructions or letting a second project reuse it", async () => {
    const { db, create, read } = await landSetup("Plain");
    db.exec(`INSERT INTO geo_land_log(project,character_id,territory_id,hex_id,cell_key,actor_id,operation,data,private_data)
      VALUES('existing','other-character','territory','damocles/M4','4.4','dm','test','{"id":"existing","cell":"4.4","status":"done","kind":"pasture","area":90,"request":"OLDER INSTRUCTIONS"}','{"note":"PRIVATE DETAILS"}')`);
    const board = (await read()).land;
    expect(board.inherited).toEqual([
      { kind: "pasture", status: "done", cell: "4.4", area: 90 },
    ]);
    expect(JSON.stringify(board)).not.toMatch(
      /OLDER INSTRUCTIONS|PRIVATE DETAILS|other-character/,
    );
    await create("field", { area: 11 }, 400);
    await create("field", { area: 10 });
  });
  it("10.4 counts only confirmed acreage, preserves private notes and supports exact crop splits", async () => {
    const { db, request, dm, player, create, change, progress, finish, read } =
      await landSetup("Plain");
    const address = { territoryId: "territory", characterId: pc, hexId };
    const inspect = async () =>
      (await request("holdingReview", { territoryId: "territory" })).data
        .capacity;
    const get = async () =>
      (await request("holding", address, player)).data.capacity;
    db.exec(
      `UPDATE territories SET data=json_set(data,'$.assets',json('[{"type":"Farmland","quantity":1,"name":"Secret farm"}]')) WHERE id='territory'`,
    );
    const field = await create("field", { area: 10 });
    await progress(field.id);
    expect(await get()).toMatchObject({ inProgress: 1, sites: [], goods: [] });
    const plan = {
      op: "plant",
      id: field.id,
      mix: { cereal: 1, cotton: 98, pasture: 1 },
    };
    await change(plan, player, 400);
    await finish(field.id);
    const initial = await get();
    expect(initial.fields).toEqual({
      cereal: 4800,
      cotton: 800,
      pasture: 2400,
      orchard: 0,
      idle: 0,
    });
    expect(initial.provisional).toEqual([
      { label: "Farmland", quantity: 1, matched: 0, unit: "farms" },
    ]);
    const source = (await inspect()).provisional[0].id;
    const match = { op: "match", id: field.id, source };
    await change(match, player, 403);
    await change({ ...match, source: "unknown" }, dm, 400);
    const link = await change(match, dm);
    expect((await link.retry()).status).toBe(200);
    expect((await get()).provisional).toEqual([]);
    expect((await get()).fields).toEqual(initial.fields);
    await change(
      { ...plan, mix: { cereal: 99, cotton: 0, pasture: 0 } },
      player,
      400,
    );
    await change(
      { ...plan, mix: { cereal: 99.5, cotton: 0.5, pasture: 0 } },
      player,
      400,
    );
    const saved = await change(plan);
    expect((await saved.retry()).status).toBe(200);
    expect((await get()).fields).toMatchObject({
      cereal: 80,
      cotton: 7840,
      pasture: 80,
    });
    expect((await inspect()).sites[0].match).toBe(source);
    expect(JSON.stringify([await get(), await read()])).not.toMatch(
      /Secret farm|Private finding/,
    );
    await change({ ...match, source: null }, dm);
    expect((await get()).provisional).toHaveLength(1);
    for (const kind of ["pasture", "orchard"]) {
      const job = await create(kind, { area: 5 });
      await progress(job.id);
      await finish(job.id);
      await change({ ...plan, id: job.id }, player, 400);
    }
    expect((await get()).fields).toMatchObject({
      pasture: 4080,
      orchard: 4000,
    });
    expect((await get()).goods).toEqual([
      "grain",
      "cotton",
      "pastureFood",
      "wool",
      "fruit",
    ]);
    db.exec(
      "UPDATE records SET data=json_set(data,'$.fieldCapacity',8,'$.fieldExpansionCompletedAt','2026-01-01','$.cerealFields',8) WHERE id='hex-0'",
    );
    const overlap = await get();
    expect(overlap.legacyFields).toBe(0);
    expect(overlap.fields.cereal).toBe(80);
    expect(overlap.provisional).toContainEqual(
      expect.objectContaining({ quantity: 8, unit: "fields" }),
    );
  });
  it("10.5 holds the three starting grants, lets a DM record existing work, and freezes a running clock without catch-up", async () => {
    const { db, request, player, dm, read, change, create } = await landSetup(
      "Plain",
      true,
    );
    expect(
      db
        .prepare("SELECT hex_id FROM geo_initial_holds ORDER BY hex_id")
        .all()
        .map((r) => r.hex_id),
    ).toEqual(["damocles/I2", "damocles/M4", "damocles/S13"]);
    const review = async () =>
      (await request("holdingReview", { territoryId: "territory" })).data;
    const initial = await review();
    expect(initial.heldAt).toBeTypeOf("number");
    expect(await checkpointFood(d1(), pc, Date.now())).toBeUndefined();
    expect(
      await checkpointCensuses(d1(), pc, new Date(), "2027-03", "2026-10"),
    ).toEqual([]);
    const activate = { op: "setup", pending: false };
    await change(activate, player, 403);
    await create("field", {}, 409);
    const placement = { op: "placeImprovement", kind: "field", cell: "4.4" };
    await change(placement, player, 403);
    const placed = await change(placement, dm);
    expect((await placed.retry()).status).toBe(200);
    await change(placement, dm, 400);
    await change({ ...placement, kind: "inn" }, dm);
    const setup = await review();
    expect(setup.capacity.fields.cereal).toBe(48000);
    expect(setup.treasury).toEqual(initial.treasury);
    const projects = (await read()).land.projects;
    expect(projects).toHaveLength(2);
    expect(
      projects.every(
        (p: Row) => p.status === "done" && p.workers === 0 && !p.timer,
      ),
    ).toBe(true);
    await change(activate, dm);
    expect((await review()).heldAt).toBeUndefined();
    await change({ ...placement, kind: "well" }, dm, 400);
    const a = await create("prospect", { area: 0 });
    const project = async () =>
      (await read()).land.projects.find((p: Row) => p.id === a.id);
    const due = (await project()).timer.due;
    await change({ op: "setup", pending: true }, dm);
    const pause = (await review()).heldAt;
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(due + day);
      expect((await project()).status).toBe("active");
      await change(activate, dm);
      expect((await project()).timer.due).toBe(due + Date.now() - pause);
    } finally {
      vi.useRealTimers();
    }
  });
  async function conquest() {
    const base = await landSetup("Plain");
    const { db, request } = base;
    db.exec(`INSERT INTO characters(id,player_id,active,data) SELECT 'winner',player_id,1,'{"characterId":"winner","name":"New Lord"}' FROM characters WHERE id='player-character';
 INSERT INTO account_events SELECT id,0,'holding-opening',NULL,'player','opening','opening','2026-01-01',
 '{"transactions":[{"label":"Reserve","kind":"income","coins":{"pp":1,"gp":42,"sp":3,"cp":2}}]}'
 FROM finance_accounts WHERE entity_id='territory' AND kind='territory' AND slot='primary';`);
    const review = async (territoryId = "territory") =>
      (await request("holdingReview", { territoryId })).data;
    const prepare = async (plan: Row, territoryId = "territory") => {
      const input = { territoryId, plan: { reason: "Referee notes", ...plan } };
      const r = await request("controlPreview", input);
      expect(r.status, JSON.stringify(r.data).slice(0, 350)).toBe(200);
      const payload = {
        ...input,
        stamp: r.data.stamp,
        commandId: crypto.randomUUID(),
      };
      const post = () => request("control", payload);
      return {
        effect: r.data.effect,
        post,
        commit: async () => {
          const result = await post();
          expect(result.status, JSON.stringify(result.data).slice(0, 450)).toBe(
            200,
          );
          return result.data.destination;
        },
      };
    };
    return {
      ...base,
      prepare,
      review,
      all: (await review()).parcels.map((p: Row) => p.key),
    };
  }
  it("10.13 pauses orders on hold and keeps discussions with the original participants after conquest", async () => {
    const { prepare, player, dm, create, change, queue, request } =
      await conquest();
    const { id } = await create("custom", { request: "Personal request" });
    const thread = "order:" + id,
      address = { characterId: pc, thread, sessionToken: dm };
    await change({ op: "setup", pending: true }, dm);
    expect((await call("chat.read", address)).data.order.held).toBe(true);
    expect(
      (
        await call("chat.send", {
          ...address,
          commandId: "on-hold",
          expectedRevision: 1,
          kind: "resolve",
          body: "Finish",
        })
      ).status,
    ).toBe(409);
    await change({ op: "setup", pending: false }, dm);
    expect((await queue()).items).toHaveLength(1);
    const action = await prepare({
      mode: "transfer",
      target: "winner",
      cells: ["4.4"],
    });
    const territoryId = await action.commit();
    expect(
      (await call("chat.read", { ...address, sessionToken: player })).status,
    ).toBe(403);
    expect(
      (
        await call("chat.read", {
          ...address,
          sessionToken: player,
          characterId: "winner",
        })
      ).status,
    ).toBe(403);
    expect((await queue()).items).toHaveLength(0);
    const property = await request(
      "property",
      { characterId: "winner", hexId, territoryId },
      player,
    );
    expect(property.status).toBe(200);
    expect(JSON.stringify(property.data)).not.toContain("Personal request");
  });
  it("10.10 keeps the discovery and stock with a captured mine and releases its crew", async () => {
    const { prepare, review, change, create, progress, finish, dm, db } =
      await conquest();
    const deposit = { mineral: "gold", grade: 73 };
    await change({ op: "recordVein", cell: "4.4", deposit }, dm);
    const { id } = await create("mine");
    await progress(id);
    await finish(id);
    await change({ op: "miners", id, miners: 2, hire: "standard" });
    const stock = [{ ...deposit, lb: 7 }];
    db.prepare("INSERT INTO settings(key,value) VALUES(?,?)").run(
      "jobs.ore." + id,
      JSON.stringify(stock),
    );
    const action = await prepare({
      mode: "transfer",
      target: "winner",
      cells: ["4.4"],
    });
    expect(action.effect.workers).toBe(2);
    const next = await review(await action.commit());
    expect(next.characterId).toBe("winner");
    expect(next.monthlyAccounts.next.mines[0]).toMatchObject({
      deposit,
      miners: 0,
      opening: stock,
    });
    expect((await review()).monthlyAccounts.next.mines).toBeUndefined();
  });
  it("10.6 splits a treasury once, rejects excess and preserves the whole grant", async () => {
    const { prepare, review, all, db, request, player } = await conquest();
    const plan = {
      mode: "transfer",
      target: "winner",
      cells: all,
      take: { gp: 12, pp: 1 },
      remove: { gp: 20, sp: 3 },
      message: "The keep has fallen.",
    };
    expect(
      (
        await request(
          "controlPreview",
          { territoryId: "territory", plan },
          player,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await request("controlPreview", {
          territoryId: "territory",
          plan: { ...plan, reason: "Loss", take: { gp: 23 } },
        })
      ).status,
    ).toBe(400);
    const p = await prepare(plan);
    expect(p.effect.left).toEqual({ gp: 10, sp: 0, cp: 2, pp: 0 });
    await p.commit();
    await p.commit();
    expect(await review()).toMatchObject({
      controlled: true,
      characterId: "winner",
      treasury: { balance: p.effect.left },
      review: { current: 40 },
    });
    expect(
      db.prepare("SELECT count(*) n FROM geo_control_history").get()!.n,
    ).toBe(1);
    expect(
      db
        .prepare(
          "SELECT body FROM mail_messages WHERE source_kind='territory.control'",
        )
        .all(),
    ).toEqual([{ body: plan.message }]);
    expect(
      db
        .prepare(
          "SELECT pp,gp FROM account_totals JOIN finance_accounts a ON a.id=account_id WHERE a.entity_id='player-character' AND a.kind='character'",
        )
        .get(),
    ).toMatchObject({ pp: 1, gp: 12 });
    expect(
      (
        await request(
          "holding",
          { territoryId: "territory", characterId: pc, hexId },
          player,
        )
      ).status,
    ).toBe(404);
  });
  it("10.6 releases crews on the center alone, allows instant NPC work and a later grant", async () => {
    const { prepare, review, create, request, player, read } = await conquest();
    await create("field");
    const plan = { mode: "transfer", target: "npc", cells: ["4.4"] };
    const p = await prepare(plan);
    expect(p.effect.workers).toBe(4);
    const captured = await p.commit();
    expect((await read()).cells).toHaveLength(60);
    expect((await review()).treasury.balance.gp).toBe(42);
    expect(await review(captured)).toMatchObject({
      npc: true,
      review: { current: 40 },
    });
    expect(
      (
        await request(
          "holding",
          { territoryId: captured, characterId: pc, hexId },
          player,
        )
      ).status,
    ).toBe(404);
    await (
      await prepare({ mode: "place", kind: "inn", cells: ["4.4"] }, captured)
    ).commit();
    await (await prepare({ ...plan, target: "winner" }, captured)).commit();
    expect((await review(captured)).parcels[0].work).toMatchObject([
      { kind: "inn", status: "done" },
    ]);
    expect((await review(captured)).characterId).toBe("winner");
  });
  it("10.6 raids remove only selected fields, reject stale changes and retain residents", async () => {
    const { prepare, review, db, change, dm } = await conquest();
    db.exec(
      `UPDATE records SET data=json_set(data,'$.terrain','Plain','$.establishedFields',1) WHERE kind='hex' AND territory_id='territory' AND hex_key='4.4'`,
    );
    const plan = { mode: "raid", cells: ["4.4"], destroy: ["mapped:4.4"] };
    const old = await prepare(plan);
    await change({ op: "setup", pending: true }, dm);
    await change({ op: "placeImprovement", cell: "4.4", kind: "barracks" }, dm);
    expect((await old.post()).status).toBe(409);
    const fresh = await prepare(plan);
    expect(fresh.effect.support).toEqual([300, 0]);
    await fresh.commit();
    const done = await review();
    expect(done.capacity.sites).toHaveLength(0);
    expect(done.review.current).toBe(40);
    expect(done.parcels.find((p: Row) => p.key === "4.4").work).toMatchObject([
      { kind: "barracks" },
    ]);
  });
  it("10.6 keeps the road and inn when prepared fields burn, then lets the owner rebuild", async () => {
    const { prepare, review, read, db, dm, change, facts, request } =
      await conquest();
    await request("report", {
      characterId: pc,
      commandId: crypto.randomUUID(),
      place: { hexId, cellKey: "4.5" },
      date: "Summer",
      source: "Survey",
      description: "Crossroads",
      art: { terrain: "Plain", drawing: 3 },
    });
    db.exec(`INSERT INTO geo_sight_facts(hex_id,cell_key,actor_id,description,activity,observable,terrain,drawing)
  SELECT 'damocles/M4','4.5',id,'Crossroads','',0,'Plain',3 FROM players WHERE role='dm' LIMIT 1`);
    await change({ op: "setup", pending: true }, dm);
    const field = await change(
      { op: "placeImprovement", cell: "4.5", kind: "field" },
      dm,
    );
    const inn = await change(
      { op: "placeImprovement", cell: "4.5", kind: "inn" },
      dm,
    );
    const here = async () =>
      (await facts()).data.facts.find((f: Row) => f.place.cellKey === "4.5");
    expect(await here()).toMatchObject({
      drawing: 4099,
      landmark: "Travel inn",
    });
    await (
      await prepare({ mode: "raid", cells: ["4.5"], destroy: [field.id] })
    ).commit();
    expect(await here()).toMatchObject({ drawing: 3, landmark: "Travel inn" });
    const memories = (await read()).memories;
    expect(memories.some((m: Row) => m.landmark === "Travel inn")).toBe(true);
    expect(memories.some((m: Row) => m.drawing & 4096)).toBe(false);
    expect((await review()).capacity.sites.length).toBe(0);
    await change({ op: "placeImprovement", cell: "4.5", kind: "field" }, dm);
    expect((await review()).capacity.sites.length).toBe(1);
    await (
      await prepare({ mode: "raid", cells: ["4.5"], destroy: [inn.id] })
    ).commit();
    expect((await here()).landmark).toBeUndefined();
    expect((await here()).drawing).toBe(4099);
  });
  it("10.6 blocks orders on lost land, supports reconquest and keeps captured residents out of sight", async () => {
    const { prepare, review, request, player, create, read } = await conquest();
    const plan = { mode: "transfer", target: "winner", cells: ["4.4", "4.5"] };
    const id = await (await prepare(plan)).commit();
    expect((await review(id)).review.current).toBe(40);
    const unscouted = await request(
      "holding",
      { territoryId: id, characterId: "winner", hexId },
      player,
    );
    expect(unscouted.status).toBe(200);
    expect(
      unscouted.data.parcels.find((p: Row) => p.key === "4.4").count,
    ).toBeUndefined();
    expect(unscouted.data.workforce.labor).toBe(0);
    await create("field", {}, 400);
    const split = await (
      await prepare({ mode: "transfer", target: pc, cells: ["4.4"] }, id)
    ).commit();
    expect(split).toBe("territory");
    expect((await read()).cells).toHaveLength(60);
    expect((await review()).review.current).toBe(40);
  });
  it("10.6 can destroy unfinished work and remove all coins without a player notice", async () => {
    const { prepare, review, all, create, read, db } = await conquest();
    const project = await create("field");
    const raid = await prepare({
      mode: "raid",
      cells: ["4.4"],
      destroy: [project.id],
    });
    await raid.commit();
    expect((await read()).land.workforce.available).toBe(20);
    const capture = await prepare({
      mode: "transfer",
      target: "npc",
      cells: all,
      remove: { gp: 42, pp: 1, cp: 2, sp: 3 },
    });
    await capture.commit();
    const result = await review();
    expect(result.npc).toBe(true);
    expect(result.harvest).toBeUndefined();
    expect(result.treasury.balance).toEqual({ pp: 0, gp: 0, sp: 0, cp: 0 });
    expect(
      db
        .prepare(
          "SELECT count(*) n FROM mail_messages WHERE source_kind='territory.control'",
        )
        .get()!.n,
    ).toBe(0);
  });
  it("10.7 forecasts silver in place of missing farm rent and leaves waived food for residents", async () => {
    const { db, request, player, dm, change } = await landSetup("Plain");
    db.exec(`UPDATE characters SET data=json_set(data,'$.class','Fighter','$.level',9) WHERE id='player-character';
    UPDATE records SET data=json_set(data,'$.terrain','Plain','$.establishedFields',1,'$.taxablePopulation',40)
    WHERE kind='hex' AND hex_key='4.4' AND territory_id='territory'`);
    const address = { territoryId: "territory", characterId: pc, hexId };
    const read = async () => (await request("holding", address, player)).data;
    const before = await read();
    const f = before.harvest;
    expect(f.rent).toMatchObject({
      share: 10,
      duesSp: 280,
      food: 10950,
      left: 0,
    });
    expect(before.rentRoll).toEqual([
      { key: "4.4", tier: "Thorp", taxable: 40, silverWeight: 1200 },
    ]);
    expect(f.rent).toMatchObject({
      baseSilverSp: 84,
    });
    expect(f.rent.silverSp).toBeCloseTo(127.96667);
    expect(f.rent.goodsSp).toBeCloseTo(152.03333);
    expect(f.rent.shortfallSp).toBeCloseTo(43.96667);
    expect(f.food).toBe(109500 - 10950);
    const order = { op: "rent", today: f.today, harvest: f.next, share: 5 };
    for (const share of [-1, 11, 5.5, null, "5"])
      await change({ ...order, share }, player, 400);
    await change({ ...order, today: f.today - 1 }, player, 409);
    const { retry } = await change(
      { ...order, soil: "rich", reserves: 12345 },
      player,
    );
    expect((await retry()).status).toBe(200);
    const after = await read();
    expect(after.harvest.rent).toMatchObject({
      share: 5,
      food: 5475,
      left: 5475,
      silverSp: f.rent.silverSp,
    });
    expect(after.harvest.plan).toEqual(f.plan);
    expect(after.harvest.opening).toEqual(f.opening);
    expect(after.harvest.food).toBe(f.food + 5475);
    expect(after.harvest.supported).toBeGreaterThan(f.supported);
    expect(after.workforce).toEqual(before.workforce);
    expect(after.treasury).toEqual(before.treasury);
    await change({ op: "setup", pending: true }, dm);
    await change({ ...order, share: 0 }, player, 409);
    await change({ ...order, share: 0 }, dm);
    expect((await read()).harvest.rent).toMatchObject({
      share: 0,
      goodsSp: 0,
      silverSp: f.rent.silverSp,
    });
  });
  it("10.5 follows player ownership, leaving DM lands and their map records outside the economy", async () => {
    const { db, request } = await landSetup("Plain");
    const review = async () =>
      (await request("holdingReview", { territoryId: "territory" })).data;
    const owner = db
      .prepare("SELECT player_id FROM characters WHERE id=?")
      .get(pc)!.player_id;
    expect((await review()).harvest).toBeDefined();
    db.prepare(
      "UPDATE characters SET player_id=(SELECT id FROM players WHERE role='dm' LIMIT 1) WHERE id=?",
    ).run(pc);
    const unmanaged = await review();
    expect(unmanaged.controlled).toBe(false);
    expect(unmanaged.capacity).toBeUndefined();
    expect(unmanaged.harvest).toBeUndefined();
    expect(unmanaged.workforce).toBeUndefined();
    expect(await checkpointFood(d1(), pc, Date.now())).toBeUndefined();
    expect(await checkpointCensuses(d1(), pc, new Date(), "2026-11")).toEqual(
      [],
    );
    db.prepare("UPDATE characters SET player_id=? WHERE id=?").run(owner, pc);
    expect((await review()).harvest.residents).toBe(40);
  });
  it("10.5 lets owners save and stop a timed preview without authorizing payments or changing DM settings", async () => {
    const { db, request, change, player, dm } = await landSetup("Plain");
    const address = { territoryId: "territory", characterId: pc, hexId };
    const read = async () => (await request("holding", address, player)).data;
    const before = await read();
    const { today, next: harvest } = before.harvest;
    await change(
      {
        op: "forecast",
        today,
        harvest,
        soil: "rich",
        help: "clerical",
        reserves: 77777,
      },
      dm,
    );
    const order = {
      op: "attract",
      today,
      harvest,
      budget: { gp: 10, months: 3, help: "none" },
      soil: "common",
      reserves: 0,
    };
    await change(order, dm, 403);
    await change({ ...order, budget: { gp: -10, months: 3 } }, player, 400);
    await change({ ...order, budget: { gp: 10, months: 0.1 } }, player, 400);
    const saved = await change(order);
    expect((await saved.retry()).status).toBe(200);
    const after = await read();
    expect(after.harvest).toMatchObject({
      attraction: { gp: 10, months: 3, remaining: 3 },
      opening: 77777,
      plan: { soil: "rich", help: "clerical" },
    });
    expect(after.treasury).toEqual(before.treasury);
    expect(after.workforce).toEqual(before.workforce);
    expect(
      db
        .prepare(
          "SELECT count(*) n FROM geo_land_settings WHERE json_extract(data,'$.attraction') IS NOT NULL",
        )
        .get()?.n,
    ).toBe(1);
    await change({ ...order, budget: null });
    expect((await read()).harvest.attraction).toBeUndefined();
  });
  it("10.5 resumes with the same stores and residents after a long hold, including changes made during setup", async () => {
    const { request, change, dm, player } = await landSetup("Plain");
    const address = { territoryId: "territory", characterId: pc, hexId };
    const read = async (token = player) => {
      const response = await request("holding", address, token);
      expect(response.status, response.data.error).toBe(200);
      return response.data.harvest;
    };
    const before = await read();
    const plan = {
      op: "forecast",
      soil: "common",
      help: "none",
      today: before.today,
      harvest: before.next,
      reserves: 800,
    };
    await change(plan, dm);
    await change({ op: "growth", basisPoints: 10000 }, dm);
    await (await checkpointFood(d1(), pc, Date.now()))!.run();
    await change({ op: "setup", pending: true }, dm);
    const afterHarvest = (before.following + 1) * day + 16 * 3600000;
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(afterHarvest);
      expect(await checkpointFood(d1(), pc, Date.now())).toBeUndefined();
      const paused = await read(await signin());
      expect(paused).toMatchObject({ opening: 800, residents: 40 });
      await change(
        { ...plan, today: paused.today, harvest: paused.next, reserves: 1200 },
        await signin("dm"),
      );
      vi.setSystemTime(afterHarvest + 20 * day);
      await change({ op: "setup", pending: false }, await signin("dm"));
      const fresh = await signin();
      expect(await read(fresh)).toMatchObject({ opening: 1200, residents: 40 });
      vi.setSystemTime(afterHarvest + 21 * day);
      expect((await read(fresh)).opening).toBe(1160);
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.5 banks each earned surplus once, keeps it after losing fields, and never replaces exhausted stores", async () => {
    const { db, request, player } = await landSetup("Plain");
    const address = { territoryId: "territory", characterId: pc, hexId };
    const read = async () =>
      (await request("holding", address, player)).data.harvest;
    const farm = (n: number) =>
      db.exec(`UPDATE records SET data=json_set(data,'$.terrain','Plain','$.establishedFields',${n},'$.taxablePopulation',20)
      WHERE kind='hex' AND hex_key='4.4' AND territory_id='territory'`);
    farm(1);
    const initial = await read();
    const at = (n: number) => n * day + 16 * 3600000;
    const tick = async (n: number) =>
      (await checkpointFood(d1(), pc, at(n)))?.run();
    await tick(initial.today);
    await tick(initial.next);
    expect(await tick(initial.next)).toBeUndefined();
    const state = () =>
      JSON.parse(
        String(
          db
            .prepare(
              "SELECT value FROM settings WHERE key LIKE 'jobs.household.%'",
            )
            .get()?.value,
        ),
      ).owner;
    expect(state()).toMatchObject({ amount: 0, food: 109500, residents: 40 });
    await tick(initial.next + 32);
    expect(state().amount).toBe(109500 - 32 * 40);
    farm(0);
    await tick(initial.following);
    expect(state()).toMatchObject({
      food: 0,
      amount: 109500 - (initial.following - initial.next) * 40,
    });
    await tick(initial.following + 50);
    expect(state().amount).toBe(
      109500 - (initial.following - initial.next + 50) * 40,
    );
    await tick(initial.following + 3000);
    expect(state().amount).toBe(0);
    await tick(initial.following + 3100);
    expect(state().amount).toBe(0);
  });
  it("10.5 restricts forecast settings to the DM, keeps a dated zero separate and never posts stock or income", async () => {
    const { db, request, change, dm, player } = await landSetup("Plain");
    const address = { territoryId: "territory", characterId: pc, hexId };
    const read = async () => (await request("holding", address, player)).data;
    db.exec(`UPDATE records SET data=json_set(data,'$.terrain','Plain','$.establishedFields',1,'$.taxablePopulation',20)
      WHERE kind='hex' AND hex_key='4.4' AND territory_id='territory'`);
    const before = await read();
    const initial = before.harvest;
    expect(initial.residents).toBe(40);
    expect(initial.opening).toBe(40 * (initial.next - initial.today));
    expect(initial.food).toBe(109500);
    const order = {
      op: "forecast",
      today: initial.today,
      harvest: initial.next,
      soil: "rich",
      help: "clerical",
      reserves: 0,
    };
    await change(order, player, 403);
    await change({ ...order, reserves: -1 }, dm, 400);
    await change({ ...order, reserves: 1.2 }, dm, 400);
    await change({ ...order, help: "both" }, dm, 400);
    await change({ ...order, soil: "perfect" }, dm, 400);
    await change({ ...order, today: initial.today - 1 }, dm, 409);
    const receipt = await change(order, dm);
    expect((await receipt.retry()).status).toBe(200);
    const revised = await read();
    expect(revised.harvest).toMatchObject({
      opening: 0,
      plan: { soil: "rich", help: "clerical" },
      recorded: { amount: 0 },
    });
    expect(revised.harvest.food).toBe(
      Math.floor((4.8 * 61 + 2.4 * 32) * 365 * 1.1 + 0.000001),
    );
    expect(revised.treasury).toEqual(before.treasury);
    expect(revised.workforce).toEqual(before.workforce);
    expect((await read()).harvest).toEqual(revised.harvest);
    expect(
      db
        .prepare(
          "SELECT count(*) n FROM geo_land_settings WHERE json_extract(data,'$.soil') IS NOT NULL",
        )
        .get()!.n,
    ).toBe(1);
    await change({ ...order, reserves: undefined, help: "druidic" }, dm);
    expect((await read()).harvest).toMatchObject({
      opening: 0,
      food: revised.harvest.food,
    });
    await change({ ...order, reserves: null, help: "none" }, dm);
    const restored = (await read()).harvest;
    expect(restored.opening).toBe(initial.opening);
    expect(restored.recorded).toBeUndefined();
    expect(restored.food).toBeLessThan(revised.harvest.food);
  });
  it("10.4 exposes the same current tax basis in player and DM holding records", async () => {
    const { db, request, player } = await landSetup("Plain");
    const address = { territoryId: "territory", characterId: pc, hexId };
    db.exec(`UPDATE characters SET data=json_set(data,'$.class','Fighter','$.level',9) WHERE id='player-character';
      UPDATE territories SET data=json_set(data,'$.payChurchTithe',1) WHERE id='territory'`);
    const read = async () => (await request("holding", address, player)).data;
    const dm = await request("holdingReview", { territoryId: "territory" });
    const expected = { taxRateSp: 7, payChurchTithe: true };
    expect(dm.data).toMatchObject(expected);
    expect(await read()).toMatchObject(expected);
    db.exec(`UPDATE characters SET data=json_set(data,'$.level',8) WHERE id='player-character';
      UPDATE territories SET data=json_set(data,'$.payChurchTithe',0) WHERE id='territory'`);
    expect(await read()).toMatchObject({ taxRateSp: 0, payChurchTithe: false });
  });
  it("10.4 counts revealed fields from publication once, preserves a crop plan across imports and permits buildings", async () => {
    const { db, request, player, dm, read, change, create, progress, finish } =
      await landSetup("Plain");
    const address = { territoryId: "territory", characterId: pc, hexId };
    const capacity = async (owner = true) => {
      const r = owner
        ? await request("holding", address, player)
        : await request("holdingReview", { territoryId: "territory" });
      expect(r.status, JSON.stringify(r.data.error)).toBe(200);
      return r.data.capacity;
    };
    const edit = async (operation: string, cells?: Row) => {
      const {
        data: { version, base },
      } = await request("editor", { hexId });
      const r = await request("editor.change", {
        hexId,
        operation,
        expectedVersion: version,
        base,
        ...(cells ? { draft: { cells } } : {}),
      });
      expect(r.status, JSON.stringify(r.data.error)).toBe(200);
    };
    const field = { terrain: "Plain", drawing: 4096 };
    const cells = {
      "4.4": field,
      "2.5": field,
      "5.5": { terrain: "Plain", drawing: 0 },
    };
    await edit("save", cells);
    expect((await capacity(false)).sites).toEqual([]);
    await edit("publish");
    expect((await capacity(false)).sites).toHaveLength(2);
    expect((await capacity()).sites).toEqual([]);
    expect((await request("holding", address, player)).data.harvest.food).toBe(
      0,
    );
    expect(
      (await request("holdingReview", { territoryId: "territory" })).data
        .harvest.food,
    ).toBe(219000);
    expect((await read()).land.mappedFields).toBeUndefined();
    const report = await request("report", {
      characterId: pc,
      place: cell,
      commandId: crypto.randomUUID(),
      description: "Existing farm",
      date: "Summer",
      source: "At the table",
      art: field,
    });
    expect(report.status).toBe(200);
    const book = await capacity();
    expect(book.sites).toHaveLength(1);
    expect(book.fields).toMatchObject({
      cereal: 48000,
      cotton: 8000,
      pasture: 24000,
    });
    expect(book.goods).toEqual(["grain", "cotton", "pastureFood", "wool"]);
    expect((await read()).land.mappedFields).toEqual(["4.4"]);
    const plan = {
      op: "plant",
      id: book.sites[0].id,
      mix: { cereal: 75, cotton: 0, pasture: 25 },
    };
    await change({ ...plan, id: "mapped:2.5" }, player, 409);
    await change(
      { ...plan, mix: { cereal: 75, cotton: 1, pasture: 25 } },
      player,
      400,
    );
    for (const kind of ["field", "orchard", "pasture"])
      await create(kind, {}, 400);
    db.exec(
      `UPDATE territories SET data=json_set(data,'$.assets',json('[{"type":"Farm","quantity":1,"name":"Private match"}]')) WHERE id='territory'`,
    );
    const source = (await capacity(false)).provisional[0].id;
    await change({ op: "match", id: plan.id, source }, dm);
    const saved = await change(plan);
    expect((await saved.retry()).status).toBe(200);
    expect((await capacity()).provisional).toEqual([]);
    expect(JSON.stringify(await capacity())).not.toContain("Private match");
    expect((await read()).land.projects).toHaveLength(0);
    await edit("save", cells);
    await edit("publish");
    expect((await capacity()).fields).toMatchObject({
      cereal: 60000,
      cotton: 0,
      pasture: 20000,
    });
    const inn = await create("inn");
    await progress(inn.id);
    await finish(inn.id);
    expect((await capacity()).fields).toMatchObject({
      cereal: 60000,
      cotton: 0,
      pasture: 20000,
    });
    await edit("save", { ...cells, "4.4": { terrain: "Plain" } });
    expect((await capacity()).sites).toHaveLength(1);
    await edit("publish");
    expect((await capacity()).sites).toHaveLength(0);
    expect((await read()).land.mappedFields).toBeUndefined();
  });
  it("10.4 keeps a partial field at its actual size when the DM republishes its symbol", async () => {
    const { request, player, create, progress, finish } =
      await landSetup("Plain");
    const p = await create("field", { area: 10 });
    await progress(p.id);
    await finish(p.id);
    const {
      data: { version, base, published },
    } = await request("editor", { hexId });
    expect(published.cells["4.4"].drawing & 4096).toBe(4096);
    expect(
      (
        await request("editor.change", {
          hexId,
          operation: "save",
          draft: published,
          expectedVersion: version,
          base,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await request("editor.change", {
          hexId,
          operation: "publish",
          expectedVersion: version + 1,
          base,
        })
      ).status,
    ).toBe(200);
    const {
      data: { capacity },
    } = await request(
      "holding",
      { characterId: pc, territoryId: "territory", hexId },
      player,
    );
    expect(capacity.sites).toHaveLength(1);
    expect(capacity.fields).toMatchObject({
      cereal: 4800,
      cotton: 800,
      pasture: 2400,
    });
    await create("field", { area: 90 });
  });
  it("10.4 verifies old fields only once at the settlement, separates unmapped capacity and excludes fog", async () => {
    const { db, request, player } = await landSetup();
    const read = async () =>
      (
        await request(
          "holding",
          { territoryId: "territory", characterId: pc, hexId },
          player,
        )
      ).data.capacity;
    db.exec(`UPDATE records SET data=json_set(data,'$.fieldCapacity',8,'$.cerealFields',4,'$.cottonFields',1,'$.pastureFields',3) WHERE id='hex-0';
     UPDATE records SET data=json_set(data,'$.farmlandSettlementHexId','hex-0','$.farmlandCompletedAt','2026-03-01','$.dmRevealed',0,'$.establishedFields',1) WHERE id='hex-1'`);
    expect((await read()).legacyFields).toBe(0);
    expect((await read()).provisional).toHaveLength(1);
    db.exec(
      "UPDATE records SET data=json_set(data,'$.dmRevealed',1) WHERE id='hex-1'",
    );
    expect(await read()).toMatchObject({
      legacyFields: 80000,
      provisional: [],
      fields: { cereal: 40000, cotton: 10000, pasture: 30000 },
    });
    db.exec(
      "UPDATE records SET data=json_set(data,'$.fieldCapacity',16) WHERE id='hex-0'",
    );
    expect(await read()).toMatchObject({
      legacyFields: 80000,
      provisional: [{ quantity: 8, unit: "fields" }],
    });
    db.exec(
      "UPDATE records SET data=json_set(data,'$.fieldExpansionCompletedAt','2026-02-15','$.establishedFields',1) WHERE id='hex-0'",
    );
    expect(await read()).toMatchObject({
      legacyFields: 160000,
      sites: [],
      fields: { idle: 80000 },
    });
    db.exec(
      "UPDATE records SET data=json_set(data,'$.cerealFields',80) WHERE id='hex-0'",
    );
    expect((await read()).legacyFields).toBe(0);
  });
  it("10.4 distinguishes timber, surveys, verified mines and DM-only mineral grading", async () => {
    const { request, read, dm, player, create, change, progress, finish } =
      await landSetup();
    const get = async () =>
      (
        await request(
          "holding",
          { territoryId: "territory", characterId: pc, hexId },
          player,
        )
      ).data.capacity;
    const build = async (kind: string) => {
      const a = await create(kind, { area: 10 });
      await progress(a.id);
      await finish(a.id);
      return a.id;
    };
    await build("timber");
    await build("clear");
    const { land } = await read(dm);
    await change(
      {
        op: "chances",
        chance: { ...land.chance, Forest: 100 },
        setting: land.setting,
      },
      dm,
    );
    const survey = await build("prospect");
    const discovery = (await read()).land.projects.find(
      (p: Row) => p.id === survey,
    );
    expect(discovery.deposit.grade).toBeGreaterThanOrEqual(1);
    expect(discovery.deposit.grade).toBeLessThanOrEqual(100);
    expect(await get()).toMatchObject({ timberArea: 10, goods: ["timber"] });
    const id = await build("mine");
    const grade = { op: "deposit", id, deposit: { mineral: "iron", grade: 2 } };
    expect((await get()).sites.find((s: Row) => s.id === id).deposit).toEqual(
      discovery.deposit,
    );
    await change(grade, player, 403);
    await change({ ...grade, deposit: { mineral: "coin", grade: 1 } }, dm, 400);
    await change(
      { ...grade, deposit: { mineral: "gold", grade: -1 } },
      dm,
      400,
    );
    await change(grade, dm);
    expect((await get()).goods).toEqual(["iron", "timber"]);
    expect((await get()).sites.find((s: Row) => s.id === id).deposit).toEqual(
      grade.deposit,
    );
  });
  it("10.8c previews an order without writing and saves independent policies for confirmed orchards", async () => {
    const { request, change, create, progress, finish, dm, player, db } =
      await landSetup("Plain");
    const address = { territoryId: "territory", characterId: pc, hexId };
    const view = async (token = player) =>
      (await request("holding", address, token)).data;
    const before = await view();
    const half = (
      await request("holding", { ...address, orchardArea: 50 }, player)
    ).data;
    expect(half.freight.orchard).toMatchObject({ area: 50, plantingCp: 50000 });
    expect(half.freight.orchard.stages.feed.map((s: Row) => s.fruitLb)).toEqual(
      [2000, 4800, 8000],
    );
    expect(
      (await request("holding", { ...address, orchardArea: 101 }, player))
        .status,
    ).toBe(400);
    expect(await view()).toEqual(before);
    expect(db.prepare("SELECT count(*) n FROM geo_land_log").get()!.n).toBe(0);
    await create("orchard", { orchardPolicy: "invalid" }, 400);
    const first = await create("orchard", { area: 50, orchardPolicy: "cash" });
    await change(
      { op: "orchardPolicy", id: first.id, policy: "feed" },
      player,
      400,
    );
    await progress(first.id);
    await finish(first.id);
    const second = await create("orchard", { area: 50 });
    await progress(second.id);
    await finish(second.id);
    const current = await view();
    expect(current.harvest.goods.fruit).toBe(4000);
    expect(current.harvest.fruit.eaten).toBe(2000);
    await change(
      { op: "orchardPolicy", id: first.id, policy: "bogus" },
      player,
      400,
    );
    const saved = await change({
      op: "orchardPolicy",
      id: first.id,
      policy: "sell",
    });
    expect((await saved.retry()).status).toBe(200);
    const revised = await view();
    expect(revised.harvest.fruit.sold).toBe(2000);
    expect(
      revised.capacity.sites.find((s: Row) => s.id === second.id).orchardPolicy,
    ).toBe("feed");
    expect(revised.treasury).toEqual(before.treasury);
    expect(JSON.stringify(revised)).not.toMatch(
      /Private finding|override|otherMarkets/,
    );
    await change({ op: "setup", pending: true }, dm);
    await change(
      { op: "orchardPolicy", id: first.id, policy: "feed" },
      player,
      409,
    );
    await change({ op: "orchardPolicy", id: first.id, policy: "feed" }, dm);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime((revised.harvest.following + 2) * day);
      expect((await view(await signin())).harvest.goods.fruit).toBe(4000);
      await change({ op: "setup", pending: false }, await signin("dm"));
      const fresh = (await view(await signin())).harvest;
      expect(fresh.goods.fruit).toBe(4000);
      vi.setSystemTime((fresh.next + 2) * day);
      expect((await view(await signin())).harvest.goods.fruit).toBe(9600);
      vi.setSystemTime((fresh.following + 2) * day);
      expect((await view(await signin())).harvest.goods.fruit).toBe(16000);
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.8c a raid removes the harvest and replanting starts over with one estimate", async () => {
    const { change, dm, review, prepare, create, progress, finish } =
      await conquest();
    await change({ op: "setup", pending: true }, dm);
    await change({ op: "placeImprovement", kind: "orchard", cell: "4.4" }, dm);
    await change({ op: "setup", pending: false }, dm);
    const before = await review();
    const id = before.capacity.sites[0].id;
    await (
      await prepare({ mode: "raid", cells: ["4.4"], destroy: [id] })
    ).commit();
    const razed = await review();
    expect(razed.harvest.goods.fruit).toBe(0);
    expect(razed.freight.orchard.plantingCp).toBe(100000);
    const replacement = await create("orchard", { area: 100 });
    await progress(replacement.id);
    await finish(replacement.id);
    const after = await review();
    expect(after.harvest.goods.fruit).toBe(4000);
    expect(after.treasury).toEqual(before.treasury);
  });
  it("10.8c starts DM-placed orchards at full production, including on hold", async () => {
    const { request, dm, change, player } = await landSetup("Plain", true);
    await change({ op: "placeImprovement", kind: "orchard", cell: "4.4" }, dm);
    const data = (
      await request(
        "holding",
        { territoryId: "territory", characterId: pc, hexId },
        player,
      )
    ).data;
    expect(data.harvest.goods.fruit).toBe(16000);
    expect(data.harvest.fruit.food).toBeGreaterThan(0);
    expect(data.freight.orchard.current.soldLb).toBe(data.harvest.fruit.sold);
  });
  async function setupTrade(held = false) {
    const base = await landSetup("Plain", held);
    const { change, request, player, dm } = base;
    const view = async (token = player) =>
      (token === dm
        ? await request("holdingReview", { territoryId: "territory" }, dm)
        : await request(
            "holding",
            { territoryId: "territory", characterId: pc, hexId },
            token,
          )
      ).data;
    const order = async (cmd: Row, token = player, status = 200) => {
      const r = await view(token);
      return change(
        {
          op: "supply",
          version: r.supplyPlan.version,
          harvest: r.harvest.next,
          ...cmd,
        },
        token,
        status,
      );
    };
    const home = (await view()).supplyPlan.partners.find(
      (p: Row) => p.hub === "N5",
    );
    const terms = {
      good: "grain",
      priceCp: tradeQuote(home, "grain", true, 1000).priceCp,
      amount: 1000,
      included: false,
      harvests: 2,
    };
    const offer = {
      action: "offer",
      terms,
      buying: true,
      custom: false,
      hub: "N5",
    };
    return { ...base, view, order, offer, terms };
  }
  function endow(db: DatabaseSync, id = "territory") {
    db.prepare(
      `INSERT INTO account_events SELECT id,coalesce((SELECT revision FROM account_totals WHERE account_id=finance_accounts.id),0),'test-reserve',NULL,'player','opening','opening','2026-01-01',
 '{"transactions":[{"label":"Reserve","kind":"income","coins":{"pp":0,"gp":10000,"sp":0,"cp":0}}]}'
 FROM finance_accounts WHERE entity_id=? AND kind='territory' AND slot='primary'`,
    ).run(id);
  }
  async function settlementTest(farm = true, gold = true, amount = 50000) {
    vi.useFakeTimers({ toFake: ["Date"] });
    const on = (date: string) =>
      vi.setSystemTime(new Date(date + "T16:00:00Z"));
    on("2027-01-01");
    const base = await setupTrade();
    const { db, view, change, dm } = base;
    db.exec("UPDATE characters SET active=0 WHERE id='other-character'");
    if (gold) endow(db);
    db.exec(`UPDATE records SET data=json_set(data,'$.terrain','Plain','$.establishedFields',${farm ? 1 : 0},'$.taxablePopulation',20)
        WHERE kind='hex' AND territory_id='territory' AND hex_key='4.4'`);
    const { today, next: harvest } = (await view()).harvest;
    const forecast = {
      op: "forecast",
      today,
      harvest,
      soil: "common",
      help: "none",
      reserves: amount,
    };
    await change(forecast, dm);
    await change({ op: "growth", basisPoints: 6000 }, dm);
    await runScheduled(d1());
    const tick = async (date: string) => {
      on(date);
      await runScheduled(d1());
      return view(await signin());
    };
    const plan = {
      op: "attract",
      today,
      harvest,
      authorize: true,
      budget: { gp: 40, months: 2 },
    };
    return { ...base, tick, plan, forecast, on };
  }
  const makeLord = (db: DatabaseSync) =>
    db.exec(
      `UPDATE characters SET data=json_set(data,'$.class','Fighter','$.level',9) WHERE id='player-character'`,
    );
  function seedStores(db: DatabaseSync, grain = 120, wool = 20) {
    db.prepare(
      "INSERT INTO geo_land_settings(character_id,force_id,actor_id,data) VALUES('player-character','trade/stores/territory','player',?)",
    ).run(
      JSON.stringify({
        owner: { id: "territory", pc, hex: hexId },
        through: -1,
        goods: { grain, wool, pastureFood: 0, cotton: 0, fruit: 0 },
      }),
    );
  }
  it("10.10a commits actual graded ore once and the DM returns only the unused portion", async () => {
    try {
      const {
        view,
        change,
        order,
        dm,
        player,
        create,
        progress,
        finish,
        tick,
      } = await settlementTest(false);
      const deposit = { mineral: "gold", grade: 50 };
      await change({ op: "recordVein", cell: "4.4", deposit }, dm);
      const { id } = await create("mine");
      await progress(id);
      await finish(id);
      await change({ op: "oreReserve", id, ...deposit, lb: "all" });
      await change({ op: "miners", id, miners: 3, hire: "standard" });
      const before = await tick("2027-01-31");
      expect(before.supplyPlan.commodities.lines.at(-1)).toMatchObject({
        good: "gold",
        grade: 50,
        available: 21,
        committed: 0,
      });
      const allocate = {
        action: "allocateStock",
        lot: { good: "gold", mine: id, grade: 50 },
        purpose: "military",
        note: "Ceremonial insignia",
        amount: 20,
        projectLb: 10,
      };
      const actor = await signin();
      await order({ ...allocate, amount: 10 }, actor, 400);
      await order({ ...allocate, amount: 22, projectLb: 11 }, actor, 409);
      const result = await order(allocate, actor);
      expect((await result.retry()).status).toBe(200);
      const during = await view(actor);
      expect(during.supplyPlan.commodities.lines.at(-1)).toMatchObject({
        available: 1,
        committed: 20,
      });
      expect(during.monthlyAccounts.next.mines[0].stock[0].lb).toBe(22);
      const resolve = {
        action: "resolveStock",
        id: during.supplyPlan.commodities.entries[0].id,
        used: 12,
        note: "Finished",
      };
      await order(resolve, actor, 403);
      // Use a fresh DM session for both the view and command after time advances.
      const referee = await signin("dm");
      const rule = async (status: number) => {
        const plan = (await view(actor)).supplyPlan;
        return change(
          {
            op: "supply",
            version: plan.version,
            harvest: during.harvest.next,
            ...resolve,
          },
          referee,
          status,
        );
      };
      await rule(200);
      await rule(409);
      const after = (await view(actor)).supplyPlan.commodities;
      expect(after.lines.at(-1)).toMatchObject({ available: 9, committed: 0 });
      expect(after.entries[0]).toMatchObject({ used: 12, ruling: "Finished" });
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.10a separates rent gifts, DM commitments and household stocks and rejects stale offers", async () => {
    const { db, view, order, dm, player } = await setupTrade();
    seedStores(db);
    const before = await view();
    const lot = { good: "grain" };
    const gift = {
      action: "giveStock",
      lot,
      amount: 30,
      recipient: "institution",
      name: "Abbey",
      note: "Alms",
    };
    await order(gift, dm, 403);
    await order(gift);
    await order({ ...gift, amount: 91 }, player, 409);
    await order({
      ...gift,
      amount: 5,
      recipient: "character",
      name: "Test other",
    });
    expect(
      db
        .prepare(
          "SELECT count(*) n FROM geo_land_settings WHERE force_id GLOB 'parcel/*' AND character_id='other-character'",
        )
        .get()?.n,
    ).toBe(1);
    const req = {
      action: "allocateStock",
      purpose: "construction",
      amount: 15,
      note: "For the crew",
      lot,
    };
    await order(
      { ...req, purpose: "artisan", thread: "no-such-thread" },
      player,
      400,
    );
    await order(req);
    const after = await view();
    expect(after.supplyPlan.stores.grain).toBe(70);
    expect(after.harvest.opening).toBe(before.harvest.opening);
    expect(after.supplyPlan.commodities.lines[0]).toMatchObject({
      available: 70,
      committed: 15,
    });
    const id = after.supplyPlan.commodities.entries[0].id;
    await order({ action: "resolveStock", id, used: 0, note: "Released" }, dm);
    expect((await view()).supplyPlan.stores.grain).toBe(85);
  });
  it("10.10a records a material offer and ruling in the selected active proprietor conversation", async () => {
    const { db, view, order, dm } = await setupTrade();
    seedStores(db);
    db.exec(`INSERT OR IGNORE INTO geo_directory_revisions(site_id,version,actor_id,command_id,details) VALUES('printed/I5',1,'dm','site-commission','{}');
    INSERT INTO geo_dialogue_lines(thread,encounter,revision,character_id,player_id,visit,site_id,directory_version,service_id,place,speaker,actor_id,kind,body)
    VALUES('artisan','visit',1,'player-character','player',1,'printed/I5',1,'smith','Damocles','Artisan','player','say','Commission')`);
    const stock = (await view()).supplyPlan.commodities;
    expect(stock.chats).toEqual([
      { thread: "artisan", label: "Damocles · Artisan" },
    ]);
    const sent = await order({
      action: "allocateStock",
      lot: { good: "wool" },
      purpose: "artisan",
      amount: 5,
      note: "Travel cloak",
      thread: "artisan",
    });
    expect((await sent.retry()).status).toBe(200);
    const pending = (await view(dm)).supplyPlan.commodities.entries[0];
    expect(pending.thread).toBe("artisan");
    await order(
      {
        action: "resolveStock",
        id: pending.id,
        used: 4,
        note: "Cloak complete",
      },
      dm,
    );
    expect((await view()).supplyPlan.stores.wool).toBe(16);
    const lines = db
      .prepare(
        "SELECT kind,body FROM geo_dialogue_lines WHERE thread='artisan' ORDER BY revision",
      )
      .all();
    expect(lines.map((x) => x.kind)).toEqual(["say", "say", "reply"]);
    expect(lines[1].body).toContain("Travel cloak");
    expect(lines[2].body).toContain("Cloak complete");
  });
  it("10.10a offers only profitable unreserved farm goods once per month", async () => {
    try {
      const { db, order, view, on } = await settlementTest();
      seedStores(db);
      await order({ action: "stockPolicy", lot: { good: "wool" }, keep: 5 });
      for (const percent of [101, -1, 0.5, "10", null])
        await order(
          { action: "stockPolicy", lot: { good: "wool" }, keep: { percent } },
          await signin(),
          400,
        );
      await order({
        action: "stockPolicy",
        lot: { good: "wool" },
        keep: { percent: 40 },
      });
      await order({
        action: "stockPolicy",
        lot: { good: "grain" },
        keep: "all",
      });
      on("2027-01-31");
      expect(await advanceShipments(d1())).toBe(0);
      expect(await advanceShipments(d1())).toBe(0);
      const v = await view(await signin());
      expect(v.supplyPlan.stores).toMatchObject({ grain: 120, wool: 8 });
      expect(
        v.supplyPlan.commodities.lines.find((l: Row) => l.good === "wool"),
      ).toMatchObject({ stockpilePercent: 40, reserve: 0 });
      expect(v.supplyPlan.shipments).toMatchObject([
        { amount: 12, good: "wool" },
      ]);
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.10a moves stored goods between holdings by dated freight without feeding residents", async () => {
    const { db, view, order, read } = await tradePair();
    endow(db);
    seedStores(db);
    const from = await view(),
      to = await read();
    const r = from.supplyPlan.commodities.routes.find(
      (r: Row) => r.hub === "N5",
    );
    const transfer = {
      action: "moveStock",
      lot: { good: "grain" },
      amount: 60,
      hub: "N5",
      name: "Other",
      today: from.harvest.today,
      days: r.days,
      freight: Math.ceil(60 * r.rate - 1e-8),
    };
    await order(transfer);
    expect((await view()).supplyPlan.stores.grain).toBe(60);
    expect((await read()).supplyPlan.stores?.grain ?? 0).toBe(0);
    expect(await advanceShipments(d1(), Date.now() + day * 8)).toBe(0);
    expect(await advanceShipments(d1(), Date.now() + day * 8)).toBe(0);
    const at = await read();
    expect(at.supplyPlan.stores.grain).toBe(60);
    expect(at.harvest.opening).toBe(to.harvest.opening);
    expect(at.supplyPlan.shipments[0].status).toBe("delivered");
  });
  it("10.10a preserves ore grade in transit and protects arriving ore without needing a mine", async () => {
    const { db, view, order, read, respond } = await tradePair();
    endow(db);
    endow(db, "neighbor");
    db.prepare(
      "INSERT INTO settings(key,value) VALUES('jobs.ore.store/territory',?)",
    ).run(JSON.stringify([{ mineral: "gold", grade: 50, lb: 40 }]));
    const from = await view();
    const r = from.supplyPlan.commodities.routes.find(
      (r: Row) => r.hub === "N5",
    );
    const lot = { good: "gold", mine: "store/territory", grade: 50 };
    await order({
      action: "moveStock",
      lot,
      amount: 10.2,
      hub: "N5",
      name: "Other",
      today: from.harvest.today,
      days: r.days,
      freight: Math.ceil(5.1 * r.rate - 1e-8),
    });
    expect((await view()).supplyPlan.commodities.lines.at(-1)).toMatchObject({
      available: 29.8,
      grade: 50,
    });
    expect(await advanceShipments(d1(), Date.now() + day * 8)).toBe(0);
    const dest = { ...lot, mine: "store/neighbor" };
    expect((await read()).supplyPlan.commodities.lines.at(-1)).toMatchObject({
      ...dest,
      available: 10.2,
      reserve: "all",
    });
    await respond({ action: "stockPolicy", lot: dest, keep: 0 });
    expect((await read()).supplyPlan.commodities.lines.at(-1)).toMatchObject({
      ...dest,
      available: 10.2,
      reserve: 0,
    });
  });
  it("10.10 supports competing I2 and M4 specialist mines locally while very poor veins can lose money", async () => {
    const site = async (id: string) => {
      const market = await marketNetwork(
        d1(),
        "damocles/" + id,
        Date.now(),
        false,
        true,
      );
      return { id, sources: market!.sources };
    };
    const sites = [await site("I2"), await site("M4")];
    for (const mineral of ["coldIron", "adamantite", "mithral"] as const) {
      for (const engineer of ["standard", "dwarven"] as const) {
        const sell = (grade: number, longHaul = false) =>
          clearMineMonth(
            sites.map(({ id, sources }) => ({
              mine: {
                id,
                cell: "4.4",
                miners: 30,
                engineer,
                longHaul,
                since: 0,
                stock: [],
                deposit: { mineral, grade },
              },
              sources,
            })),
            2027 * 12,
          );
        for (const report of sell(5)) expect(report.netCp).toBeLessThan(0);
        for (const report of sell(10)) expect(report.netCp).toBeGreaterThan(0);
        const local = sell(50)[1],
          distant = sell(50, true)[1];
        expect(local.sales.some((s) => s.buyer === "Stonebridge")).toBe(true);
        expect(local.sales.some((s) => s.buyer === "Saker Keep")).toBe(true);
        expect(distant.sales.filter((s) => !s.longHaul)).toEqual(local.sales);
        expect(distant.netCp).toBeGreaterThan(local.netCp);
      }
    }
  });
  it("10.10 shares demand across I2 and M4 regardless of batch order and missed closes", async () => {
    try {
      const { db } = await settlementTest(false);
      const month = 2027 * 12;
      const m4 = { characterId: pc, territoryId: "territory", hexId };
      const i2 = {
        characterId: other,
        territoryId: "northern",
        hexId: "damocles/I2",
      };
      db.exec(`UPDATE characters SET active=1 WHERE id='other-character';
        INSERT OR IGNORE INTO geo_local_maps(hex_id) VALUES('damocles/I2');
        INSERT INTO territories(id,character_id,active,data) VALUES('northern','other-character',1,'{}');
        INSERT INTO geo_territories VALUES('northern','damocles/I2');
        INSERT OR REPLACE INTO settings(key,value)
        VALUES('jobs.household.'||json_array('other-character','northern','damocles/I2'),
         json_object('active',1,'accounts',json_object('start',${month})))`);
      for (const h of [m4, i2]) {
        const vein = h.territoryId + "-vein";
        for (const site of [
          {
            kind: "prospect",
            id: vein,
            deposit: { mineral: "copper", grade: 50 },
          },
          {
            kind: "mine",
            id: h.territoryId + "-mine",
            mining: { miners: 30, engineer: "standard", since: month },
          },
        ]) {
          db.prepare(
            `INSERT INTO geo_land_log(project,character_id,territory_id,hex_id,cell_key,actor_id,operation,data,private_data)
            VALUES(?,?,?,?,'4.4','dm','test',?,'{}')`,
          ).run(
            site.id,
            h.characterId,
            h.territoryId,
            h.hexId,
            JSON.stringify({ ...site, cell: "4.4", status: "done", vein }),
          );
        }
      }
      // Shut both mints to isolate competition for limited county orders.
      for (const hub of ["I5", "AA10"])
        db.prepare(
          "INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)",
        ).run(
          "market.condition.damocles/" + hub,
          JSON.stringify({ version: 1, condition: "closed" }),
        );
      const read = (h: typeof m4) => mineBook(d1(), h, Date.now());
      const alone = await (await read(m4)).close(month);
      expect(alone[0].stock).toEqual([]);
      db.exec("DELETE FROM geo_initial_holds WHERE hex_id='damocles/I2'");
      const forecast = await (await read(m4)).close(month);
      expect(forecast).toHaveLength(1);
      expect(forecast[0].stock[0].lb).toBeGreaterThan(0);
      expect(JSON.stringify(forecast)).not.toContain("northern");
      const settle = async (h: typeof m4, batch: D1PreparedStatement[]) => {
        const book = await read(h);
        const jan = await book.close(month, batch);
        const feb = await book.close(month + 1, batch);
        book.write(batch);
        expect(feb[0].opening).toEqual(jan[0].stock);
        return { jan, feb };
      };
      const batch: D1PreparedStatement[] = [];
      const south = await settle(m4, batch);
      expect(south.jan).toEqual(forecast);
      const north = await settle(i2, batch);
      expect(north.jan[0].stock[0].lb).toBeLessThan(south.jan[0].stock[0].lb);
      await d1().batch(batch);
      db.exec(
        "DELETE FROM settings WHERE key GLOB 'jobs.ore.*' OR key GLOB 'jobs.oreSales.*'",
      );
      const first: D1PreparedStatement[] = [],
        second: D1PreparedStatement[] = [];
      expect(await settle(i2, first)).toEqual(north);
      await d1().batch(first);
      expect(await settle(m4, second)).toEqual(south);
      await d1().batch(second);
      for (const row of db
        .prepare("SELECT value FROM settings WHERE key GLOB 'jobs.oreSales.*'")
        .all())
        expect(JSON.parse(String(row.value)).waiting).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.10 saves campaign mine rates only for the DM and applies them to quotes, crews and actual settlement", async () => {
    try {
      const { db, change, view, player, dm, create, finish, progress, tick } =
        await settlementTest(false);
      const before = await view(dm);
      const rates = before.review.mineRates;
      expect(rates).toMatchObject({
        version: 0,
        commissionPercent: 10,
        yields: { gold: 7, silver: 35, platinum: 5 },
        prices: { gold: 5000, silver: 500, copper: 40, platinum: 25000 },
      });
      expect(
        before.review.minePreview.sources.find((s: Row) => s.book.hub === "I5")
          .outbound.miles,
      ).toBe(135);
      const rule = {
        op: "mineRates",
        ...rates,
        commissionPercent: 15,
        prices: { ...rates.prices, gold: 6000, iron: 12 },
        yields: { ...rates.yields, gold: 10 },
      };
      await change(rule, player, 403);
      await change({ ...rule, commissionPercent: 101 }, dm, 400);
      await change({ ...rule, commissionPercent: -1 }, dm, 400);
      await change({ ...rule, commissionPercent: 1.5 }, dm, 400);
      await change({ ...rule, prices: { ...rule.prices, gold: -1 } }, dm, 400);
      await change(
        { ...rule, yields: { ...rule.yields, silver: 0.5 } },
        dm,
        400,
      );
      await change({ ...rule, yields: {} }, dm, 400);
      await change({ op: "setup", pending: true }, dm);
      const saved = await change(rule, dm);
      expect((await saved.retry()).status).toBe(200);
      await change(rule, dm, 409);
      expect((await view(dm)).review.mineRates).toMatchObject({
        version: 1,
        commissionPercent: 15,
      });
      expect((await view()).review).toBeUndefined();
      await change({ op: "setup", pending: false }, dm);
      await change(
        {
          op: "recordVein",
          cell: "4.4",
          deposit: { mineral: "gold", grade: 50 },
        },
        dm,
      );
      const { id } = await create("mine");
      await progress(id);
      await finish(id);
      await change({ op: "miners", id, hire: "standard", miners: 2 });
      expect((await view()).monthlyAccounts.next.mines[0].commissionCp).toBe(0);
      // Close the nearby mint so the entire load must travel to Beryll.
      db.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)").run(
        "market.condition.damocles/I5",
        JSON.stringify({ version: 1, condition: "closed" }),
      );
      const active = await view();
      expect(active.market.quotes.iron.baseCp).toBe(12);
      const forecast = active.monthlyAccounts.next.mines[0];
      expect(forecast).toMatchObject({
        extractedLb: 20,
        grossCp: 60000,
        commissionPercent: 15,
        commissionCp: 9000,
      });
      expect(active.monthlyAccounts.crewEstimates[id][2]).toBe(forecast.netCp);
      const jan = await tick("2027-01-31");
      expect(jan.monthlyAccounts.last.mines[0]).toEqual(forecast);
      expect(jan.monthlyAccounts.last.dueCp).toBe(
        33600 + forecast.freightCp + 9000,
      );
      await change(
        { op: "mineRates", ...rates, version: 1 },
        await signin("dm"),
      );
      const after = await view(await signin());
      expect(after.monthlyAccounts.last).toEqual(jan.monthlyAccounts.last);
      expect(after.monthlyAccounts.next.mines[0]).toMatchObject({
        extractedLb: 14,
        grossCp: 35000,
        commissionCp: 3500,
      });
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.10 fills a lord's quality-adjusted ore reserve before sales and releases it on a stopped mine", async () => {
    try {
      const { change, view, player, dm, create, finish, progress, tick } =
        await settlementTest(false);
      const deposit = { mineral: "gold", grade: 50 };
      await change({ op: "recordVein", cell: "4.4", deposit }, dm);
      const { id } = await create("mine");
      await progress(id);
      await finish(id);
      const order = { op: "oreReserve", id, ...deposit };
      const project = { ...order, basis: "project", lb: 10 };
      await change(project, dm, 403);
      for (const invalid of [
        { grade: 100, lb: 10 },
        { mineral: "iron", lb: "all" },
        { lb: -1 },
        { lb: 0.1 },
        { lb: 0, basis: "project" },
        { lb: "all", basis: "project" },
        { lb: 4, basis: "invalid" },
      ])
        await change({ ...order, ...invalid }, player, 400);
      const { retry } = await change(project);
      expect((await retry()).status).toBe(200);
      await change({ op: "miners", id, miners: 2, hire: "standard" });
      const forecast = (await view()).monthlyAccounts.next.mines[0];
      const reserve = { ...deposit, lb: 20, projectLb: 10 };
      expect(forecast).toMatchObject({
        reserves: [reserve],
        extractedLb: 14,
        sales: [],
        stock: [{ ...deposit, lb: 14 }],
      });
      const jan = await tick("2027-01-31");
      expect(jan.monthlyAccounts.last.mines[0]).toEqual(forecast);
      const feb = await tick("2027-02-28");
      expect(feb.monthlyAccounts.last.mines[0]).toMatchObject({
        reserves: [reserve],
        extractedLb: 14,
        sales: [{ ...deposit, lb: 8 }],
        stock: [{ ...deposit, lb: 20 }],
      });
      const lord = await signin();
      await change({ op: "engineer", action: "dismiss", id }, lord);
      expect((await view(lord)).monthlyAccounts.next.mines[0]).toMatchObject({
        miners: 0,
        reserves: [reserve],
        sales: [],
      });
      await change({ ...order, lb: 0 }, lord);
      const released = await view(lord);
      expect(released.monthlyAccounts.last).toEqual(feb.monthlyAccounts.last);
      expect(released.monthlyAccounts.next.mines[0].reserves).toBeUndefined();
      const mar = await tick("2027-03-31");
      expect(mar.monthlyAccounts.last.mines[0]).toMatchObject({
        miners: 0,
        extractedLb: 0,
        sales: [{ ...deposit, lb: 20 }],
        stock: [],
      });
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.10 reserves only available residents and sells stored ore with no miners after buyers return", async () => {
    try {
      const {
        change,
        view,
        db,
        player,
        dm,
        tick,
        create,
        progress,
        finish,
        on,
      } = await settlementTest(false);
      const deposit = { mineral: "mithral", grade: 80 };
      const record = { op: "recordVein", cell: "4.4", deposit };
      await change(record, player, 403);
      await change({ ...record, deposit: { ...deposit, grade: 101 } }, dm, 400);
      await change(record, dm);
      await change(record, dm, 400);
      const { id } = await create("mine");
      await progress(id);
      await finish(id);
      const before = await view();
      expect(before.monthlyAccounts.next.mines[0]).toMatchObject({
        deposit,
        miners: 0,
        netCp: 0,
      });
      const crew = { op: "miners", id, miners: 2 };
      const start = { ...crew, hire: "standard" };
      const freight = { op: "mineFreight", id, longHaul: false };
      expect(before.monthlyAccounts.next.mines[0].longHaul).toBe(true);
      await change(freight, dm, 403);
      await change({ ...freight, longHaul: "false" }, player, 400);
      await change(freight);
      await change(crew, dm, 403);
      await change(crew, player, 400);
      await change({ ...crew, hire: "dwarven" }, player, 400);
      await change({ ...start, miners: 31 }, player, 400);
      await change(
        { ...start, miners: before.workforce.available + 1 },
        player,
        400,
      );
      const { retry } = await change(start);
      expect((await retry()).status).toBe(200);
      const active = await view();
      expect(active.workforce.available).toBe(before.workforce.available - 2);
      expect(active.monthlyAccounts.next.mines[0].longHaul).toBe(false);
      expect(active.monthlyAccounts.crewEstimates[id][2]).toBe(
        active.monthlyAccounts.next.mines[0].netCp,
      );
      const market = (await view(dm)).market;
      for (const { hub } of [market, ...market.otherMarkets])
        db.prepare(
          "INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)",
        ).run(
          "market.condition.damocles/" + hub,
          JSON.stringify({ version: 1, condition: "closed" }),
        );
      const forecast = (await view()).monthlyAccounts.next;
      expect(forecast.mines[0]).toMatchObject({
        miners: 2,
        extractedLb: 10,
        wagesCp: 1600,
        engineerCp: 30000,
        maintenanceCp: 2000,
        netCp: -33600,
        stock: [{ ...deposit, lb: 10 }],
      });
      const jan = await tick("2027-01-31");
      expect(jan.monthlyAccounts.last).toEqual(forecast);
      expect(jan.monthlyAccounts.last.dueCp).toBe(33600);
      expect((await tick("2027-01-31")).treasury).toEqual(jan.treasury);
      await change({ op: "engineer", action: "dismiss", id }, await signin());
      db.exec(
        "DELETE FROM settings WHERE key LIKE 'market.condition.damocles/%'",
      );
      const feb = await tick("2027-02-28");
      const idle = feb.monthlyAccounts.last.mines[0];
      expect(idle).toMatchObject({
        longHaul: false,
        miners: 0,
        extractedLb: 0,
        wagesCp: 0,
        engineerCp: 0,
        maintenanceCp: 0,
        opening: [{ ...deposit, lb: 10 }],
      });
      expect(idle.netCp).toBeGreaterThan(0);
      expect(idle.netCp).toEqual(idle.grossCp - idle.freightCp);
      const coins = (b: Row) => b.gp * 200 + b.sp * 10 + b.cp;
      expect(coins(feb.treasury.balance) - coins(jan.treasury.balance)).toEqual(
        idle.netCp + feb.monthlyAccounts.last.silverSp * 10,
      );
      expect((await tick("2027-02-28")).treasury).toEqual(feb.treasury);
      on("2027-03-02");
      await change(start, await signin());
      await change({ op: "setup", pending: true }, await signin("dm"));
      await change({ ...crew, miners: 1 }, await signin(), 409);
      const paused = await tick("2027-05-31");
      expect(paused.monthlyAccounts.last).toEqual(feb.monthlyAccounts.last);
      expect(paused.treasury).toEqual(feb.treasury);
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.10 routes recruitment to the DM and retains a paid engineer until explicit dismissal", async () => {
    try {
      const {
        change,
        view,
        dm,
        player,
        create,
        progress,
        finish,
        queue,
        tick,
        on,
      } = await settlementTest(false);
      await change(
        {
          op: "recordVein",
          cell: "4.4",
          deposit: { mineral: "gold", grade: 85 },
        },
        dm,
      );
      const { id } = await create("mine");
      await progress(id);
      await finish(id);
      const crew = { op: "miners", id, miners: 2 };
      const attract = { op: "engineer", action: "attract", id };
      const readMine = async () => (await view()).monthlyAccounts.next.mines[0];
      const first = await change(attract);
      expect((await queue()).items[0].project).toBe(first.id);
      expect((await readMine()).recruiting).toBe(first.id);
      await change(attract, player, 400);
      await change({ op: "approve", id: first.id }, player, 403);
      await change(
        { op: "deny", id: first.id, reason: "No one available", note: "" },
        dm,
      );
      await change({ ...crew, hire: "dwarven" }, player, 400);
      const second = await change(attract);
      await change(
        { op: "approve", id: second.id, reason: "Available", note: "private" },
        dm,
      );
      expect(await readMine()).toMatchObject({
        dwarfAvailable: true,
        engineerCp: 0,
        miners: 0,
      });
      expect((await queue()).items).toHaveLength(0);
      const estimate = (await view()).monthlyAccounts.dwarvenEstimates[id][2];
      await change({ ...crew, hire: "dwarven" });
      expect(await readMine()).toMatchObject({
        engineer: "dwarven",
        engineerCp: 60000,
        extractedLb: 16.8,
        netCp: estimate,
      });
      const active = await view();
      await change({ ...crew, miners: 0 });
      expect((await view()).workforce.available).toBe(
        active.workforce.available + 2,
      );
      expect(await readMine()).toMatchObject({
        miners: 0,
        engineer: "dwarven",
        engineerCp: 60000,
        maintenanceCp: 0,
        extractedLb: 0,
        netCp: -60000,
      });
      await change(crew);
      await change({ ...crew, miners: 0 });
      const jan = await tick("2027-01-31");
      expect(jan.monthlyAccounts.last.dueCp).toBe(60000);
      on("2027-02-01");
      await change({ op: "engineer", action: "dismiss", id }, await signin());
      const feb = await tick("2027-02-28");
      expect(feb.monthlyAccounts.last.dueCp).toBe(0);
      await change({ ...crew, hire: "dwarven" }, await signin(), 400);
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.9 posts the projected coin substitution once, carries fractions and preserves voluntary relief", async () => {
    try {
      const { db, view, tick, change, dm } = await settlementTest(true, false);
      makeLord(db);
      await change({ op: "growth", basisPoints: 0 }, dm);
      db.exec(
        "UPDATE records SET data=json_set(data,'$.taxablePopulation',40) WHERE kind='hex' AND territory_id='territory' AND hex_key='4.4'",
      );
      const f = (await view()).harvest;
      expect(f.rent.shortfallSp).toBeGreaterThan(0);
      await change({ op: "rent", today: f.today, harvest: f.next, share: 5 });
      const before = await view();
      expect(before.harvest.rent.reliefSp).toBeGreaterThan(0);
      expect(before.harvest.rent.silverSp).toBe(f.rent.silverSp);
      const jan = await tick("2027-01-31");
      expect(jan.monthlyAccounts.last).toEqual(before.monthlyAccounts.next);
      // Forty residents can buy a robe, cap, cloak and hat each year.
      expect(purseValueInCopper(jan.treasury.balance)).toBe(
        Math.floor(f.rent.silverSp) * 10 + 63,
      );
      expect(jan.monthlyAccounts.last.carrySp).toBeCloseTo(f.rent.silverSp % 1);
      expect((await tick("2027-01-31")).treasury).toEqual(jan.treasury);
      expect(
        purseValueInCopper((await tick("2027-02-28")).treasury.balance),
      ).toBe(Math.floor(2 * f.rent.silverSp) * 10 + 126);
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.9 settles local textile sales without an agreement once per month and archives both shares", async () => {
    try {
      const { db, view, tick, change, dm } = await settlementTest(true, false);
      makeLord(db);
      await change({ op: "growth", basisPoints: 0 }, dm);
      db.exec(
        "UPDATE records SET data=json_set(data,'$.fieldCapacity',8,'$.cerealFields',4,'$.cottonFields',1,'$.pastureFields',3) WHERE kind='hex' AND territory_id='territory' AND hex_key='4.4'",
      );
      const before = await view();
      expect(before.supplyPlan.agreements).toHaveLength(0);
      expect(before.monthlyAccounts.next.localTextiles).toHaveLength(2);
      const n = before.workforce.residents;
      const income = (months: number) =>
        Math.floor((n * 70 * months) / 120) +
        Math.floor((n * 120 * months) / 120);
      const total = (r: Row) =>
        r.treasury.balance.sp * 10 + r.treasury.balance.cp;
      const jan = await tick("2027-01-31");
      expect(jan.monthlyAccounts.last).toEqual(before.monthlyAccounts.next);
      expect(total(jan)).toBe(
        jan.monthlyAccounts.last.silverSp * 10 + income(1),
      );
      expect((await tick("2027-01-31")).treasury).toEqual(jan.treasury);
      const march = await tick("2027-03-31");
      const archive = march.monthlyAccounts.archive;
      expect(archive).toHaveLength(3);
      expect(archive[2].statement).toEqual(jan.monthlyAccounts.last);
      expect(total(march)).toBe(
        archive.reduce(
          (sum: number, a: Row) => sum + a.statement.silverSp * 10,
          0,
        ) + income(3),
      );
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.9 covers a zero harvest in silver and takes the tithe once on a frozen census", async () => {
    try {
      const { db, view, tick, change, dm } = await settlementTest(false, false);
      makeLord(db);
      db.exec(
        `UPDATE territories SET data=json_set(data,'$.payChurchTithe',json('true')) WHERE id='territory'`,
      );
      await change({ op: "growth", basisPoints: 0 }, dm);
      const start = await view();
      expect(start.monthlyAccounts.next).toMatchObject({
        silverSp: 126,
        titheCp: 140,
        carrySp: 0,
        taxable: 20,
      });
      expect(start.treasury.balance.sp).toBe(0);
      const jan = await tick("2027-01-31");
      expect(jan.treasury.balance).toEqual({ pp: 0, gp: 0, sp: 126, cp: 0 });
      expect(jan.monthlyAccounts.last).toEqual(start.monthlyAccounts.next);
      expect((await tick("2027-01-31")).treasury).toEqual(jan.treasury);
      const march = await tick("2027-03-31");
      expect(march.treasury.balance.sp).toBe(378);
      expect(march.monthlyAccounts.last.carrySp).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.14 flags a missing link without initializing a holding or showing inactive holdings", async () => {
    const { request, db } = await setup();
    db.exec(
      "INSERT INTO territories VALUES('lost','player-character',1,'{\"name\":\"Lost Fort\"}')",
    );
    const check = async () =>
      (await request("economy", { search: "lost fort", filter: "issues" }))
        .data;
    expect(await check()).toMatchObject({
      matches: 1,
      rows: [
        {
          territoryId: "lost",
          issues: ["Check ownership and regional link in World"],
        },
      ],
    });
    expect(
      db
        .prepare(
          "SELECT count(*) n FROM settings WHERE key LIKE 'jobs.household.%lost%'",
        )
        .get()!.n,
    ).toBe(0);
    db.exec("UPDATE territories SET active=0 WHERE id='lost'");
    expect((await check()).matches).toBe(0);
  });
  it("10.14 recovers every missed monthly report once after a failed close and surfaces arrears only to the DM", async () => {
    try {
      const { change, db, tick, request, player } = await settlementTest(
        false,
        false,
        0,
      );
      makeLord(db);
      await change({
        op: "upkeep",
        action: "bill",
        label: "Supplies",
        cp: 4000,
      });
      const reports = () =>
        db
          .prepare(
            `SELECT n.character_id,n.revision,s.subject,m.body FROM notice_events n
        LEFT JOIN mail_messages m ON m.id=n.message_id LEFT JOIN mail_threads s ON s.id=m.thread_id
        WHERE n.topic='holding.month' ORDER BY n.revision`,
          )
          .all();
      expect((await request("economy", {}, player)).status).toBe(403);
      expect((await request("economy", { filter: "wrong" })).status).toBe(400);
      const overview = async (filter = "all") =>
        (await request("economy", { filter, search: "m4" }, await signin("dm")))
          .data;
      expect(await overview()).toMatchObject({
        matches: 1,
        rows: [{ territoryId: "territory", held: false }],
      });
      db.exec(
        "CREATE TRIGGER reject_post BEFORE UPDATE ON settings WHEN NEW.key LIKE 'jobs.population.%' BEGIN SELECT RAISE(ABORT,'test'); END",
      );
      await tick("2027-01-31");
      expect(reports()).toEqual([]);
      db.exec("DROP TRIGGER reject_post");
      const march = await tick("2027-03-31");
      const mail = reports();
      const history = march.monthlyAccounts.archive;
      const dmReview = (
        await request(
          "holdingReview",
          { territoryId: "territory" },
          await signin("dm"),
        )
      ).data;
      expect(dmReview.monthlyAccounts.archive).toEqual(history);
      expect(history.map((a: Row) => a.month)).toEqual(
        [...mail].reverse().map((r) => r.revision),
      );
      expect(history[0].statement).toEqual(march.monthlyAccounts.last);
      expect(history[2].statement.date).toContain("Dawnlight 31");
      expect(march.monthlyAccounts.next.date).not.toEqual(
        history[0].statement.date,
      );
      expect((await tick("2027-03-31")).monthlyAccounts.archive).toEqual(
        history,
      );
      expect(mail).toHaveLength(3);
      for (const [index, row] of mail.entries()) {
        expect(row.character_id).toBe(pc);
        expect(row.subject).toContain("Test Territory · M4");
        expect(row.revision).toBe(Number(mail[0].revision) + index);
        expect(row.body).toContain("Unpaid upkeep");
        expect(row.body).toContain("Known residents");
      }
      expect(mail[0].subject).toContain("Dawnlight 31");
      expect(mail[2].subject).toContain(march.monthlyAccounts.last.date);
      const page = await overview("issues");
      expect(page).toMatchObject({
        matches: 1,
        rows: [
          { date: march.monthlyAccounts.last.date, netCp: 0, treasuryCp: 0 },
        ],
      });
      expect(page.rows[0].issues.join(" ")).toContain("unpaid");
      expect((await tick("2027-03-31")).treasury).toEqual(march.treasury);
      expect(reports()).toEqual(mail);
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.14 retries Inbox publication after a committed close and checks ownership on every read", async () => {
    try {
      const { db, tick, plan, change, view } = await settlementTest();
      await change(plan);
      db.exec(
        "CREATE TRIGGER reject_report BEFORE INSERT ON mail_messages WHEN NEW.source_kind='holding.month' BEGIN SELECT RAISE(ABORT,'test'); END",
      );
      await expect(tick("2027-01-31")).rejects.toThrow();
      db.exec("DROP TRIGGER reject_report");
      const queued = db
        .prepare(
          "SELECT thread_id,message_id,payload FROM notice_events WHERE topic='holding.month'",
        )
        .get()!;
      expect(queued.message_id).toBeNull();
      expect(queued.payload).toContain("Attract settlers");
      const player = await signin();
      const inbox = async (sessionToken = player) =>
        (await call("mail.inbox", { sessionToken })).data.items.filter(
          (i: Row) => i.threadId === queued.thread_id,
        );
      expect(await inbox(await signin("other"))).toHaveLength(0);
      const balance = (await view(player)).treasury;
      expect(balance.balance.gp).toBe(9960);
      expect(await inbox()).toHaveLength(1);
      expect(await inbox()).toHaveLength(1);
      expect((await tick("2027-01-31")).treasury).toEqual(balance);
      db.exec(
        "UPDATE players SET data=json_set(data,'$.territoriesEnabled',json('false')) WHERE id='player'",
      );
      expect(await inbox()).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.14 keeps setup visible but skips reports through held months and resumes with a single current statement", async () => {
    try {
      const { db, tick, request, change, dm, on } = await settlementTest();
      await change({ op: "setup", pending: true }, dm);
      await tick("2027-05-31");
      const count = () =>
        db
          .prepare(
            "SELECT count(*) n FROM notice_events WHERE topic='holding.month'",
          )
          .get()!.n;
      expect(count()).toBe(0);
      expect(
        (await request("economy", { filter: "held" }, await signin("dm"))).data,
      ).toMatchObject({ matches: 1, rows: [{ held: true, issues: [] }] });
      on("2027-06-01");
      await change({ op: "setup", pending: false }, await signin("dm"));
      await tick("2027-06-02");
      await tick("2027-06-30");
      expect(count()).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.9 prices one DM seat, pays roster and bills once before settlers, and rolls back on a failed close", async () => {
    try {
      const { change, view, db, player, dm, tick, plan, request } =
        await settlementTest();
      makeLord(db);
      const map = (await request("local", { hexId }, dm)).data;
      expect(map.estates[0].cells).toContain("4.4");
      const seat = { op: "seat", cell: "4.4", valueGp: 1000 };
      await change(seat, player, 403);
      await change({ ...seat, cell: "9.9" }, dm, 400);
      await change({ ...seat, valueGp: -1 }, dm, 400);
      await change({ ...seat, cell: "3.3", valueGp: 8000 }, dm);
      await change(seat, dm);
      const station = { op: "upkeep", action: "station", retainerId: "guard" };
      await change(station, dm, 403);
      const { retry } = await change(station);
      expect((await retry()).status).toBe(200);
      await change(station, player, 400);
      const bill = { op: "upkeep", action: "bill", label: "Healer", cp: 500 };
      await change(bill);
      await change({ ...bill, label: " healer " }, player, 400);
      await change({ ...bill, cp: 0 }, player, 400);
      await change(plan);
      const preview = (await view()).monthlyAccounts;
      expect(preview.next.dueCp).toBe(2000 + 7600 + 500);
      expect(preview).toEqual((await view(dm)).monthlyAccounts);
      db.exec(
        "CREATE TRIGGER reject_post BEFORE UPDATE ON settings WHEN NEW.key LIKE 'jobs.population.%' BEGIN SELECT RAISE(ABORT,'test'); END",
      );
      const failed = await tick("2027-01-31");
      expect(failed.treasury.balance.gp).toBe(10000);
      expect(failed.monthlyAccounts.last).toBeUndefined();
      db.exec("DROP TRIGGER reject_post");
      const jan = await tick("2027-01-31");
      expect(jan.monthlyAccounts.last).toEqual(preview.next);
      expect(jan.harvest.lastMonth.paid).toBe(40);
      const b = jan.treasury.balance;
      expect(b.gp * 200 + b.sp * 10 + b.cp).toBe(
        2000000 + 420 + 63 - 10100 - 8000,
      );
      expect((await tick("2027-01-31")).treasury).toEqual(jan.treasury);
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.9 shows unpaid upkeep to both roles, freezes on hold and repays debt after stopping a bill", async () => {
    try {
      const { change, view, db, tick, on, dm, request } = await settlementTest(
        false,
        false,
      );
      makeLord(db);
      await change({ op: "growth", basisPoints: 0 }, dm);
      await change({
        op: "upkeep",
        action: "bill",
        label: "Sundries",
        cp: 1580,
      });
      const jan = await tick("2027-01-31");
      expect(jan.monthlyAccounts.last).toMatchObject({
        unpaidCp: 180,
        paidCp: 1400,
        dueCp: 1580,
      });
      expect(jan.treasury.balance).toEqual({ pp: 0, gp: 0, sp: 0, cp: 0 });
      const review = await request(
        "holdingReview",
        { territoryId: "territory" },
        await signin("dm"),
      );
      expect(review.data.monthlyAccounts.last).toEqual(
        jan.monthlyAccounts.last,
      );
      on("2027-02-02");
      await change(
        {
          op: "upkeep",
          action: "stop",
          id: jan.monthlyAccounts.expenses[0].id,
        },
        await signin(),
      );
      await change({ op: "setup", pending: true }, await signin("dm"));
      expect((await tick("2027-05-31")).monthlyAccounts.last).toEqual(
        jan.monthlyAccounts.last,
      );
      on("2027-06-01");
      await change({ op: "setup", pending: false }, await signin("dm"));
      await tick("2027-06-02");
      const june = await tick("2027-06-30");
      expect(june.monthlyAccounts.last).toMatchObject({
        paidCp: 180,
        unpaidCp: 0,
        priorCp: 180,
      });
      expect(june.treasury.balance.sp).toBe(122);
      expect((await view(await signin())).monthlyAccounts.next.priorCp).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.9 excludes exempt forces and never back-bills earlier forecast months", async () => {
    try {
      const { change, db, tick, dm } = await settlementTest(false, false);
      makeLord(db);
      await change({ op: "upkeep", action: "station", retainerId: "guard" });
      await change({ op: "terms", force: "guard", service: "exempt" }, dm);
      db.exec(
        "UPDATE settings SET value=json_remove(value,'$.accounts') WHERE key LIKE 'jobs.household.%'",
      );
      const resumed = await tick("2027-04-02");
      expect(resumed.treasury.balance.sp).toBe(0);
      await tick("2027-04-03");
      const april = await tick("2027-04-30");
      expect(april.monthlyAccounts.last).toMatchObject({
        silverSp: 140,
        dueCp: 0,
      });
      expect(april.treasury.balance.sp).toBe(140);
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.9 assigns one home station across holdings and releases the assignment when stopped", async () => {
    const { request, player, address, view, read } = await tradePair();
    const first = { ...address, hexId, territoryId: "territory" };
    const issue = async (where: Row, order: Row) => {
      const { data } = await request("holding", where, player);
      return request(
        "order",
        {
          ...where,
          commandId: crypto.randomUUID(),
          revision: data.capacity.revision,
          order,
        },
        player,
      );
    };
    const assign = { op: "upkeep", action: "station", retainerId: "guard" };
    expect((await issue(first, assign)).status).toBe(200);
    const original = (await view()).monthlyAccounts;
    expect(original.next.dueCp).toBe(7600);
    expect((await read()).monthlyAccounts.next.dueCp).toBe(0);
    expect((await issue(address, assign)).status).toBe(400);
    expect(
      (
        await issue(first, {
          op: "upkeep",
          action: "stop",
          id: original.expenses[0].id,
        })
      ).status,
    ).toBe(200);
    expect((await issue(address, assign)).status).toBe(200);
    expect((await read()).monthlyAccounts.next.dueCp).toBe(7600);
    expect((await view()).monthlyAccounts.next.dueCp).toBe(0);
  });
  it("10.9 pays a named weekly hireling by completed weeks and blocks a duplicate wallet bill", async () => {
    try {
      const { change, player, db, tick } = await settlementTest();
      db.exec(`INSERT INTO records(kind,id,character_id,updated_at,data) VALUES('retainer','guide','player-character','2026-01-01','{"name":"Guide","retainerId":"guide","type":"individual","costCoin":"sp","wageFrequency":"weekly","wageGp":7}');
      INSERT INTO records(kind,id,character_id,updated_at,data) VALUES('recurring','old-bill','player-character','2026-01-01','{"scheduleId":"old-bill","label":"Scribe","active":true,"gp":2}')`);
      await change(
        { op: "upkeep", action: "bill", label: "Scribe", cp: 400 },
        player,
        400,
      );
      await change({ op: "upkeep", action: "station", retainerId: "guide" });
      const jan = await tick("2027-01-31");
      expect(jan.monthlyAccounts.last.dueCp).toBe(280);
      const march = await tick("2027-03-31");
      expect(march.monthlyAccounts.last.dueCp).toBe(280);
      const april = await tick("2027-04-30");
      expect(april.monthlyAccounts.last.dueCp).toBe(350);
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.9 removes the ruling seat on capture and leaves the former lord's bills behind", async () => {
    const { prepare, review, change, dm } = await conquest();
    await change({ op: "seat", cell: "4.4", valueGp: 1000 }, dm);
    await change({ op: "upkeep", action: "bill", label: "Dogs", cp: 80 });
    const id = await (
      await prepare({ mode: "transfer", cells: ["4.4"], target: "winner" })
    ).commit();
    expect((await review()).monthlyAccounts.next.dueCp).toBe(80);
    expect((await review(id)).monthlyAccounts.next.dueCp).toBe(0);
    await (
      await prepare({
        mode: "transfer",
        cells: (await review()).parcels.map((p: Row) => p.key),
        target: "npc",
      })
    ).commit();
    expect((await review()).monthlyAccounts).toBeUndefined();
  });
  it("10.9 recovers a dated harvest after downtime and only once", async () => {
    try {
      const { db, tick, view } = await settlementTest();
      makeLord(db);
      const fall = await tick("2027-10-02");
      await tick("2027-10-03");
      const { harvest: f } = await view(await signin());
      expect(f.rent.delivery.grain).toBeGreaterThan(0);
      vi.setSystemTime((fall.harvest.next + 2) * day + 12 * 3600000);
      expect(await advanceShipments(d1())).toBe(0);
      expect(await advanceShipments(d1())).toBe(0);
      const result = await view(await signin());
      expect(result.supplyPlan.stores.grain).toBe(f.rent.delivery.grain);
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.9 harvest storage can only credit the net basket after tithe", async () => {
    const { db, view } = await setupTrade();
    makeLord(db);
    db.exec(`UPDATE records SET data=json_set(data,'$.terrain','Plain','$.establishedFields',1) WHERE territory_id='territory' AND hex_key='4.4';
    UPDATE territories SET data=json_set(data,'$.payChurchTithe',1) WHERE id='territory'`);
    const f = (await view()).harvest;
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(f.next * day + 12 * 3600000);
      await advanceShipments(d1());
      await advanceShipments(d1());
      const a = await view(await signin());
      expect(f.rent.delivery.grain).toBeGreaterThan(0);
      expect(a.supplyPlan.stores.grain).toBe(
        Math.floor((f.rent.delivery.grain * 9) / 10),
      );
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.8f activates only a fresh lord's order, rolls back with the marker and posts missed payments once", async () => {
    try {
      const { change, player, dm, db, tick, plan, view } =
        await settlementTest();
      await change(plan, dm, 403);
      await change({ ...plan, authorize: "yes" }, player, 400);
      const { retry } = await change(plan);
      expect((await retry()).status).toBe(200);
      await change({ ...plan, authorize: false }, player, 409);
      expect((await view()).treasury.balance.gp).toBe(10000);
      db.exec(
        "CREATE TRIGGER fail_growth BEFORE UPDATE ON settings WHEN NEW.key LIKE 'jobs.population.%' BEGIN SELECT RAISE(ABORT,'test'); END",
      );
      const failed = await tick("2027-01-31");
      expect(failed.treasury.balance.gp).toBe(10000);
      expect(failed.workforce.residents).toBe(40);
      db.exec("DROP TRIGGER fail_growth");
      const after = await tick("2027-02-28");
      expect(after.harvest.lastMonth).toMatchObject({
        paid: 40,
        residents: 43,
        growth: 3,
        departures: 0,
        missing: 0,
        closing: 50000 - 40 * 31 - 43 * 28,
      });
      expect(after.workforce).toMatchObject({
        residents: 46,
        taxable: 23,
        labor: 11,
      });
      expect(after.harvest.attraction).toBeUndefined();
      expect(after.treasury.balance.gp).toBe(9920);
      expect((await tick("2027-02-28")).treasury).toEqual(after.treasury);
      const march = await tick("2027-03-31");
      expect(march.harvest.lastMonth.paid).toBe(0);
      expect(
        purseValueInCopper(march.treasury.balance) -
          purseValueInCopper(after.treasury.balance),
      ).toEqual(localTextileTotal(march.monthlyAccounts.last));
      expect(march.workforce.residents).toBe(48);
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.8f never promotes a saved preview to a paid order, even with ample food and gold", async () => {
    try {
      const { db, tick, change, plan } = await settlementTest();
      await change({ ...plan, authorize: undefined });
      // Simulate the older record format without a spending flag.
      db.exec(`INSERT INTO geo_land_settings(character_id,force_id,actor_id,data)
        SELECT character_id,force_id,actor_id,json_remove(data,'$.attraction.authorized','$.attraction.paid')
        FROM geo_land_settings WHERE json_extract(data,'$.attraction.gp')=40 ORDER BY id DESC LIMIT 1`);
      const jan = await tick("2027-01-31");
      expect(jan.harvest.lastMonth).toMatchObject({
        growth: 2,
        paid: 0,
        bonus: 0,
      });
      expect(jan.treasury.balance.gp).toBe(10000);
      expect(jan.harvest.attraction.authorized).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.8f starts old forecast balances without charging for pre-upgrade shortages", async () => {
    try {
      const { db, tick } = await settlementTest(false, true, 0);
      db.exec(
        "UPDATE settings SET value=json_remove(value,'$.active') WHERE key LIKE 'jobs.household.%'",
      );
      const feb = await tick("2027-02-01");
      expect(feb.harvest.lastMonth).toBeUndefined();
      expect(feb.workforce.residents).toBe(40);
      const result = await tick("2027-02-28");
      expect(result.harvest.lastMonth).toMatchObject({
        missing: 40 * 28,
        departures: 4,
      });
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.8f keeps old previews free, respects a zero stock count and caps repeat departures", async () => {
    try {
      const { tick, change, plan } = await settlementTest(false, true, 0);
      await change({ ...plan, authorize: undefined });
      const jan = await tick("2027-01-31");
      expect(jan.harvest.lastMonth).toMatchObject({
        missing: 1240,
        departures: 4,
        paid: 0,
        growth: 0,
      });
      expect(jan.workforce).toMatchObject({ residents: 36, taxable: 18 });
      const feb = await tick("2027-02-28");
      expect(feb.harvest.lastMonth).toMatchObject({
        missing: 1008,
        departures: 3,
        paid: 0,
      });
      expect(feb.workforce.residents).toBe(33);
      expect(feb.treasury.balance.gp).toBe(10000);
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.8f keeps a fed holding steady when it has only reserves and no annual surplus", async () => {
    try {
      const { tick } = await settlementTest(false);
      const feb = await tick("2027-02-28");
      expect(feb.harvest.lastMonth).toMatchObject({
        missing: 0,
        departures: 0,
        paid: 0,
        growth: 0,
      });
      expect(feb.workforce.residents).toBe(40);
      expect(feb.harvest.growthRoom).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.8f extends an unfunded term without drawing from the purse and lets the owner stop early", async () => {
    try {
      const { db, change, tick, plan } = await settlementTest(true, false);
      await change(plan);
      const jan = await tick("2027-01-31");
      expect(jan.harvest.lastMonth).toMatchObject({
        growth: 2,
        paid: 0,
        skipped: expect.stringContaining("treasury"),
      });
      expect(jan.harvest.attraction).toMatchObject({
        authorized: true,
        remaining: 2,
      });
      endow(db);
      const feb = await tick("2027-02-28");
      expect(feb.harvest.attraction.remaining).toBe(1);
      expect(feb.treasury.balance.gp).toBe(9960);
      await change(
        {
          op: "attract",
          today: feb.harvest.today,
          harvest: feb.harvest.next,
          budget: null,
        },
        await signin(),
      );
      const march = await tick("2027-03-31");
      expect(march.harvest.attraction).toBeUndefined();
      expect(
        purseValueInCopper(march.treasury.balance) -
          purseValueInCopper(feb.treasury.balance),
      ).toEqual(localTextileTotal(march.monthlyAccounts.last));
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.8f skips hungry months and an extended hold without charging or losing a payment", async () => {
    try {
      const { tick, change, plan, forecast, on } = await settlementTest(
        true,
        true,
        0,
      );
      await change(plan);
      const jan = await tick("2027-01-31");
      expect(jan.harvest.lastMonth).toMatchObject({
        paid: 0,
        departures: 4,
        skipped: expect.stringContaining("surplus"),
      });
      expect(jan.harvest.attraction.remaining).toBe(2);
      on("2027-02-01");
      await change({ op: "setup", pending: true }, await signin("dm"));
      const held = await tick("2027-08-31");
      expect(held.workforce.residents).toBe(36);
      expect(held.treasury.balance.gp).toBe(10000);
      expect(held.harvest.attraction.remaining).toBe(2);
      on("2027-10-01");
      const token = await signin("dm");
      await change({ op: "setup", pending: false }, token);
      const open = await tick("2027-10-01");
      await change(
        {
          ...forecast,
          today: open.harvest.today,
          harvest: open.harvest.next,
          reserves: 50000,
        },
        token,
      );
      await tick("2027-10-02");
      const oct = await tick("2027-10-31");
      expect(oct.harvest.lastMonth).toMatchObject({ paid: 36, departures: 0 });
      expect(oct.harvest.attraction.remaining).toBe(1);
      expect(oct.treasury.balance.gp).toBe(9964);
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.8f closes a hungry month after real deliveries and keeps the missed meals before a late load", async () => {
    try {
      const { tick, order, offer, change, view, dm, forecast } =
        await settlementTest(false);
      const harvest = forecast.harvest;
      const untilHarvest = 40 * (harvest - forecast.today - 2);
      await change({ ...forecast, reserves: untilHarvest }, dm);
      await runScheduled(d1());
      await order(offer);
      const d = (await view()).supplyPlan.agreements[0];
      await order({ action: "startTrade", id: d.id, quote: d.quote });
      const sept = await tick("2027-09-30");
      expect(sept.harvest.lastMonth.delivered).toBe(0);
      const arrived = await tick("2027-10-31");
      const last = arrived.harvest.lastMonth;
      expect(last.delivered).toBe(1000);
      expect(last.missing).toBeGreaterThan(0);
      expect(last.closing).toBeGreaterThan(0);
      expect(last.departures).toBe(Math.min(4, Math.ceil(last.missing / 31)));
      expect(arrived.workforce.residents).toBe(40 - last.departures);
      const repeated = await tick("2027-10-31");
      expect(repeated.harvest.lastMonth).toEqual(last);
      expect(repeated.harvest.opening).toBe(last.closing);
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.8f checks the exact gap across a reset and preserves a receipt even with food left", async () => {
    try {
      const { tick, change, on, forecast } = await settlementTest(
        false,
        true,
        50,
      );
      on("2027-01-03");
      await change(
        { ...forecast, today: forecast.today + 2, reserves: 4000 },
        await signin("dm"),
      );
      await runScheduled(d1());
      const jan = await tick("2027-01-31");
      expect(jan.harvest.lastMonth).toMatchObject({
        missing: 30,
        departures: 1,
        closing: 4000 - 29 * 40,
      });
      expect(jan.workforce.residents).toBe(39);
      const feb = await tick("2027-02-28");
      expect(feb.harvest.lastMonth).toMatchObject({
        missing: 0,
        departures: 0,
        closing: 4000 - 29 * 40 - 28 * 39,
      });
      expect(feb.workforce.residents).toBe(39);
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.8f counts revised residents from the correction day without changing earlier meals", async () => {
    try {
      const { tick, change, on } = await settlementTest(false, true, 2000);
      on("2027-01-11");
      await change(
        { op: "change", cell: "4.4", delta: 20, reason: "Arrivals" },
        await signin("dm"),
      );
      const jan = await tick("2027-01-31");
      expect(jan.harvest.lastMonth).toMatchObject({
        residents: 60,
        missing: 0,
        growth: 0,
        closing: 2000 - 40 * 10 - 60 * 21,
      });
      expect(jan.workforce).toMatchObject({ residents: 60, taxable: 30 });
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.8f shares the food gap once and keeps private communities out of the player's costs", async () => {
    try {
      const { tick, change, dm, db } = await settlementTest(false, true, 0);
      await change(
        {
          op: "count",
          cell: "4.3",
          residents: 60,
          taxable: 0,
          confirmed: true,
          reason: "Exempt village",
        },
        dm,
      );
      await change(
        {
          op: "count",
          cell: "8.4",
          residents: 400,
          taxable: 400,
          confirmed: false,
          reason: "Secret",
        },
        dm,
      );
      const jan = await tick("2027-01-31");
      expect(jan.harvest.lastMonth).toMatchObject({
        residents: 100,
        departures: 10,
        missing: 3100,
      });
      const report = db
        .prepare(
          "SELECT body FROM mail_messages WHERE source_kind='holding.month'",
        )
        .get()!.body;
      expect(report).toContain("100 → 90");
      expect(report).not.toMatch(/Secret|8\.4|400|500/);
      expect(jan.workforce).toMatchObject({
        residents: 90,
        taxable: 18,
        labor: 9,
      });
      expect(
        jan.parcels.find((p: Row) => p.key === "4.3").count.residents,
      ).toBe(54);
      expect(
        jan.parcels.find((p: Row) => p.key === "8.4").count,
      ).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.8e requires fresh authority, reserves treasury once, delivers once and renews", async () => {
    const { db, view, order, offer, dm, player } = await setupTrade();
    await order(offer);
    const d = (await view()).supplyPlan.agreements[0];
    const start = { action: "startTrade", id: d.id, quote: d.quote };
    await order(start, player, 409);
    endow(db);
    await order(start, dm, 403);
    await order({ ...start, quote: "fake" }, player, 409);
    expect((await view()).treasury.balance.gp).toBe(10000);
    const { retry } = await order(start);
    expect((await retry()).status).toBe(200);
    await order(start, player, 409);
    const paid = await view();
    expect(paid.supplyPlan.shipments).toHaveLength(1);
    expect(paid.supplyPlan.agreements[0].funded).toBe(true);
    expect(paid.treasury.balance.gp).toBeLessThan(10000);
    expect(paid.market.quotes.grain.reserved).toBe(1000);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const t = paid.harvest.next * day + 12 * 3600000;
      vi.setSystemTime(t);
      expect(await advanceShipments(d1())).toBe(0);
      const r = await view(await signin());
      expect(r.supplyPlan.shipments[0].dispatched).toBeGreaterThan(0);
      vi.setSystemTime(t + 6 * day);
      expect(await advanceShipments(d1())).toBe(0);
      expect(await advanceShipments(d1())).toBe(0);
      const full = await view(await signin());
      expect(full.supplyPlan.shipments[0]).toMatchObject({
        arrived: 1000,
        status: "delivered",
      });
      expect(full.harvest.opening).toBeGreaterThan(0);
      expect(full.treasury).toEqual(paid.treasury);
      vi.setSystemTime(paid.harvest.following * day + 12 * 3600000);
      expect(await advanceShipments(d1())).toBe(0);
      const again = await view(await signin());
      expect(again.supplyPlan.shipments).toHaveLength(2);
      expect(again.treasury.balance.gp).toBeLessThan(paid.treasury.balance.gp);
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.8e covers a food shortfall once at the delivered price without an agreement", async () => {
    const { db, view, order, dm, player } = await setupTrade();
    endow(db);
    const before = await view(),
      q = before.freight.year.backup;
    expect(q.missing).toBeGreaterThan(0);
    expect(q.reserveUnits).toBe(Math.round(q.units / 10));
    expect(q.costCp).toBe(Math.ceil((q.units + q.reserveUnits) / 20));
    expect(
      before.freight.year.deliveries.every(
        (d: Row) => d.householdPurchase && !d.foodCp,
      ),
    ).toBe(true);
    const buy = { action: "coverShortfall", period: "year", quote: q.quote };
    await order(buy, dm, 403);
    await order({ ...buy, quote: "changed" }, player, 409);
    expect((await view()).treasury).toEqual(before.treasury);
    const { retry } = await order(buy);
    expect((await retry()).status).toBe(200);
    await order(buy, player, 409);
    const paid = await view();
    expect(paid.freight.year.backup).toBeUndefined();
    expect(paid.supplyPlan.agreements).toHaveLength(0);
    expect(paid.harvest.reserveRemaining).toBe(q.reserveUnits);
    const shipments = paid.supplyPlan.shipments;
    expect(shipments.reduce((n: number, s: Row) => n + s.amount, 0)).toBe(
      q.units,
    );
    expect(
      shipments.reduce((n: number, s: Row) => n + s.price + s.freight, 0),
    ).toBe(q.costCp);
    const b = paid.treasury.balance;
    expect(b.gp * 200 + b.sp * 10 + b.cp).toBe(2000000 - q.costCp);
  });
  it("10.8e orders an extra tenth once, spreading it across the next twelve closes", async () => {
    try {
      const { view, order, tick, change, dm } = await settlementTest(
        false,
        true,
        6000,
      );
      await change({ op: "growth", basisPoints: 0 }, dm);
      const q = (await view()).freight.year.backup;
      expect(q.reserveUnits).toBeGreaterThan(0);
      await order({ action: "coverShortfall", period: "year", quote: q.quote });
      const paid = await view();
      expect(paid.harvest.reserveRemaining).toBe(q.reserveUnits);
      expect(paid.harvest.reserveDue).toBe(Math.ceil(q.reserveUnits / 12));
      const jan = await tick("2027-01-31");
      const added = jan.harvest.lastMonth.reserveAdded;
      expect(added).toBe(paid.harvest.reserveDue);
      expect(jan.harvest.lastMonth.closing).toBe(
        6000 - 31 * paid.harvest.residents + added,
      );
      expect(jan.monthlyAccounts.archive[0].statement.foodImportsCp).toBe(
        q.costCp,
      );
      expect(jan.monthlyAccounts.next.foodImportsCp).toBeUndefined();
      expect((await tick("2027-01-31")).harvest.reserveRemaining).toBe(
        q.reserveUnits - added,
      );
      const final = await tick("2027-12-31");
      expect(final.harvest.reserveRemaining).toBe(0);
      expect(final.monthlyAccounts.archive).toHaveLength(12);
      expect(
        final.monthlyAccounts.archive.filter(
          (a: Row) => a.statement.foodImportsCp,
        ),
      ).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.8e carries payments after a month closes to the next open statement", async () => {
    try {
      const { view, order, tick, change, dm } = await settlementTest(
        false,
        true,
        6000,
      );
      await change({ op: "growth", basisPoints: 0 }, dm);
      const jan = await tick("2027-01-31");
      const q = jan.freight.year.backup;
      await order(
        { action: "coverShortfall", period: "year", quote: q.quote },
        await signin(),
      );
      const open = (await view(await signin())).monthlyAccounts;
      expect(open.last).toEqual(jan.monthlyAccounts.last);
      expect(open.next.foodImportsCp).toBe(q.costCp);
      const feb = await tick("2027-02-28");
      expect(feb.monthlyAccounts.last.foodImportsCp).toBe(q.costCp);
      expect(feb.monthlyAccounts.next.foodImportsCp).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.8e honors merchant decisions and settles only by DM ruling", async () => {
    const { db, order, view, dm, player, request } = await setupTrade();
    const issues = async () =>
      (await request("economy", { search: "M4" })).data.rows.find(
        (r: Row) => r.territoryId === "territory",
      ).issues;
    endow(db);
    const before = await view(),
      q = before.freight.year.backup;
    const fund = { action: "fundOffer", period: "year", quote: q.quote };
    await order(fund, player, 409);
    await order({ ...fund, action: "backup", accept: true });
    expect((await view()).treasury).toEqual(before.treasury);
    await order(fund);
    await order(fund, player, 409);
    const paid = await view();
    expect(paid.freight.year.backup).toBeUndefined();
    const s = paid.supplyPlan.shipments[0];
    const interrupt = { action: "rule", id: s.id, ruling: "interrupt" };
    await order(interrupt, player, 403);
    await order(interrupt, dm);
    const held = await view();
    expect(held.supplyPlan.shipments[0].status).toBe("interrupted");
    expect(held.treasury).toEqual(paid.treasury);
    expect(await issues()).toContain("Shipment interrupted");
    await order({ ...interrupt, ruling: "resume" }, dm);
    expect(await issues()).not.toContain("Shipment interrupted");
    await order(interrupt, dm);
    const { retry } = await order({ ...interrupt, ruling: "return" }, dm);
    expect((await retry()).status).toBe(200);
    const r = await view();
    expect(r.supplyPlan.shipments[0].status).toBe("returned");
    expect(r.harvest.reserveRemaining).toBeLessThan(
      paid.harvest.reserveRemaining,
    );
    expect(await issues()).not.toContain("Shipment interrupted");
    const b = r.treasury.balance;
    expect(b.gp * 200 + b.sp * 10 + b.cp).toBe(2000000);
    expect(
      db
        .prepare(
          "SELECT count(*) n FROM mail_messages WHERE source_kind='trade.shipment'",
        )
        .get()?.n,
    ).toBe(4);
  });
  it("10.8e stops on a changed shipment and sends one actionable decision", async () => {
    const { db, view, order, offer, dm, change } = await setupTrade();
    endow(db);
    await order(offer);
    const d = (await view()).supplyPlan.agreements[0];
    await order({ action: "startTrade", id: d.id, quote: d.quote });
    const funded = await view();
    await change(
      { op: "market", hub: "N5", condition: "closed", version: 0 },
      dm,
    );
    const t = funded.harvest.next * day + 12 * 3600000;
    expect(await advanceShipments(d1(), t)).toBe(0);
    expect(await advanceShipments(d1(), t)).toBe(0);
    const after = await view();
    expect(after.supplyPlan.shipments[0].status).toBe("interrupted");
    expect(after.supplyPlan.agreements[0].issueFunding).toContain("closed");
    expect(
      db
        .prepare(
          "SELECT count(*) n FROM mail_messages WHERE source_kind='trade.shipment'",
        )
        .get()?.n,
    ).toBe(1);
    await order(
      { action: "rule", id: after.supplyPlan.shipments[0].id, ruling: "lost" },
      dm,
    );
    expect((await view()).treasury).toEqual(funded.treasury);
  });
  it("10.8e collects the lord's share once and lets the lord release stored food", async () => {
    const { db, order, view } = await setupTrade();
    db.exec(`UPDATE characters SET data=json_set(data,'$.class','Fighter','$.level',9) WHERE id='player-character';
    UPDATE records SET data=json_set(data,'$.terrain','Plain','$.establishedFields',1,'$.taxablePopulation',40)
    WHERE kind='hex' AND hex_key='4.4' AND territory_id='territory'`);
    const f = (await view()).harvest;
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(f.next * day + 12 * 3600000);
      expect(await advanceShipments(d1())).toBe(0);
      expect(await advanceShipments(d1())).toBe(0);
      const token = await signin();
      const a = await view(token);
      expect(a.supplyPlan.stores.grain).toBe(f.rent.delivery.grain);
      await order({ action: "useStock", good: "grain", amount: 50 }, token);
      const b = await view(token);
      expect(b.harvest.opening).toBe(a.harvest.opening + 50);
      expect(b.supplyPlan.stores.grain).toBe(f.rent.delivery.grain - 50);
      await order(
        { action: "useStock", good: "grain", amount: 999999 },
        token,
        400,
      );
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.8e freezes reserved loads, resumes without back charges and can halt future deliveries", async () => {
    const { db, view, change, order, offer, dm } = await setupTrade();
    endow(db);
    await order(offer);
    const d = (await view()).supplyPlan.agreements[0];
    await order({ action: "startTrade", id: d.id, quote: d.quote });
    const initial = await view();
    await change({ op: "setup", pending: true }, dm);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime((initial.harvest.next + 90) * day + 12 * 3600000);
      expect(await advanceShipments(d1())).toBe(0);
      const token = await signin();
      expect((await view(token)).supplyPlan.shipments[0].dispatched).toBe(0);
      await change({ op: "setup", pending: false }, await signin("dm"));
      const fresh = await view(token);
      expect(fresh.treasury).toEqual(initial.treasury);
      expect(fresh.supplyPlan.agreements[0].funded).toBe(true);
      await order({ action: "haltTrade", id: d.id }, token);
      vi.setSystemTime((fresh.harvest.following + 1) * day + 12 * 3600000);
      expect(await advanceShipments(d1())).toBe(0);
      const end = await view(await signin());
      expect(end.supplyPlan.shipments).toHaveLength(1);
      expect(end.supplyPlan.shipments[0].status).toBe("delivered");
      expect(end.treasury).toEqual(initial.treasury);
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.8e holds a partial convoy and a loss ruling refunds only remaining cargo", async () => {
    const { db, view, order, offer, terms } = await setupTrade();
    endow(db);
    await order({
      ...offer,
      custom: true,
      terms: { ...terms, amount: 9000, priceCp: 1.1 },
    });
    const id = (await view()).supplyPlan.agreements[0].id;
    await order({ action: "accept", id }, await signin("dm"));
    const d = (await view()).supplyPlan.agreements[0];
    await order({ action: "startTrade", id, quote: d.quote });
    const funded = await view();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime((funded.harvest.next + 1) * day + 12 * 3600000);
      expect(await advanceShipments(d1())).toBe(0);
      const token = await signin(),
        referee = await signin("dm");
      const s = (await view(token)).supplyPlan.shipments[0];
      expect(s.arrived).toBeGreaterThan(0);
      expect(s.arrived).toBeLessThan(s.amount);
      await order({ action: "rule", id: s.id, ruling: "interrupt" }, referee);
      vi.setSystemTime(Date.now() + 12 * day);
      expect(await advanceShipments(d1())).toBe(0);
      expect((await view(token)).supplyPlan.shipments[0].arrived).toBe(
        s.arrived,
      );
      await order({ action: "rule", id: s.id, ruling: "refund" }, referee);
      const end = await view(token),
        b = end.treasury.balance;
      expect(b.gp * 200 + b.sp * 10 + b.cp).toBe(
        2000000 - Math.floor((s.paid * s.arrived) / s.amount),
      );
      await order({ action: "continueTrade", id }, token);
      expect(
        (await view(token)).supplyPlan.agreements[0].issueFunding,
      ).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.8d accepts a county quote once, offers only the gap, saves a decision and reopens a changed quote", async () => {
    const { view, order, offer, terms, dm, player, change } =
      await setupTrade();
    const start = await view();
    expect(start.supplyPlan.agreements).toHaveLength(0);
    await order({ ...offer, terms: { ...terms, priceCp: 0.07 } }, player, 409);
    await order({ ...offer, terms: { ...terms, amount: -1 } }, player, 400);
    const { retry } = await order(offer);
    expect((await retry()).status).toBe(200);
    const a = await view(),
      year = a.freight.year;
    const d = a.supplyPlan.agreements[0];
    expect(d).toMatchObject({
      status: "active",
      remaining: 2,
      planned: 1000,
      partner: "Stonebridge",
    });
    expect(a.supplyPlan.agreements).toHaveLength(1);
    expect(a.market.quotes.grain.reserved).toBe(1000);
    expect(year.deliveries[0]).toMatchObject({ amount: 1000, agreement: d.id });
    expect(year.backup.units).toBe(year.gap - 1000);
    const answer = {
      action: "backup",
      period: "year",
      quote: year.backup.quote,
      accept: false,
    };
    await order({ ...answer, version: 0 }, player, 409);
    await order(answer);
    expect((await view()).freight.year.backup.accepted).toBe(false);
    await order({ ...answer, accept: true });
    expect((await view()).freight.year.backup.accepted).toBe(true);
    await change(
      { op: "market", hub: "N5", condition: "closed", version: 0 },
      dm,
    );
    const closed = await view();
    expect(closed.supplyPlan.agreements[0]).toMatchObject({
      planned: 0,
      issue: expect.stringMatching(/closed/),
    });
    expect(closed.freight.year.backup.accepted).toBeUndefined();
    await order(answer, player, 409);
    await order({ action: "cancel", id: d.id });
    expect((await view()).treasury).toEqual(start.treasury);
  });
  it("10.8d requires referee approval for custom prices and counts included freight once", async () => {
    const { view, order, terms, offer, dm, player, request } =
      await setupTrade();
    await order({
      ...offer,
      custom: true,
      terms: { ...terms, included: true, priceCp: 0.75 },
    });
    const [p] = (await view()).supplyPlan.agreements;
    expect(p).toMatchObject({ respond: false, status: "pending", planned: 0 });
    expect((await view(dm)).supplyPlan.agreements[0].respond).toBe(true);
    const inventory = (await request("legacy", {}, dm)).data.territories;
    expect(
      inventory.find((h: Row) => h.territoryId === "territory").tradeRequests,
    ).toBe(1);
    const answer = { action: "accept", id: p.id };
    await order(answer, player, 403);
    await order(answer, dm);
    const r = await view();
    expect(r.freight.year.deliveries[0]).toMatchObject({
      amount: 1000,
      foodCp: 750,
      freightCp: 0,
    });
    await order({
      action: "policy",
      policy: { reserveDays: 7, sellSurplus: false },
    });
    const stored = await view();
    // Do not silently buy an extra week when covering a shortage.
    expect(stored.freight.year.target).toBe(stored.harvest.residents * 7);
    expect(stored.freight.year.closing).toBe(0);
    expect(stored.freight.year.backup.units).toBe(
      stored.freight.year.gap - 1000,
    );
  });
  it("10.8d allows instant DM setup while frozen and keeps owner orders off", async () => {
    const { view, order, terms, offer, dm, player } = await setupTrade(true);
    const a = await view();
    await order(offer, player, 409);
    await order(
      {
        ...offer,
        custom: true,
        terms: { ...terms, harvests: null, priceCp: 0.55 },
      },
      dm,
    );
    const b = await view();
    expect(b.supplyPlan.agreements[0]).toMatchObject({
      status: "active",
      remaining: null,
      planned: 1000,
    });
    expect(b.heldAt).toBe(a.heldAt);
    expect(b.treasury).toEqual(a.treasury);
    expect(b.harvest).toEqual(a.harvest);
    expect(b.supplyPlan).toEqual((await view()).supplyPlan);
  });
  async function tradePair() {
    const { view, order, terms, offer, db, request, player } =
      await setupTrade();
    db.exec(`UPDATE territories SET data=json_set(data,'$.name','Fields') WHERE id='territory';
      UPDATE records SET data=json_set(data,'$.terrain','Plain','$.establishedFields',1) WHERE territory_id='territory' AND hex_key='4.4';
      INSERT INTO geo_local_maps(hex_id) VALUES('damocles/N5');
      INSERT INTO territories(id,character_id,active,data) VALUES('neighbor','player-character',1,'{"territoryId":"neighbor","characterId":"player-character","name":"Other","hexNumber":"N5"}');
      INSERT INTO geo_territories VALUES('neighbor','damocles/N5');
      INSERT INTO records(kind,id,character_id,territory_id,hex_key,updated_at,data) VALUES('hex','neighbor-hex','player-character','neighbor','4.4','2026-01-01','{"hexPopulationValue":80,"taxablePopulation":80,"dmRevealed":true,"territoryId":"neighbor","hexId":"neighbor-hex","hexNumber":"4.4","characterId":"player-character","terrain":"Plain"}');`);
    const address = {
      characterId: pc,
      territoryId: "neighbor",
      hexId: "damocles/N5",
    };
    const read = async () => (await request("holding", address, player)).data;
    const respond = async (cmd: Row) => {
      const r = await read();
      const response = await request(
        "order",
        {
          ...address,
          revision: r.capacity.revision,
          commandId: crypto.randomUUID(),
          order: {
            op: "supply",
            version: r.supplyPlan.version,
            harvest: r.harvest.next,
            ...cmd,
          },
        },
        player,
      );
      expect(response.status, JSON.stringify(response.data)).toBe(200);
    };
    return {
      view,
      order,
      read,
      respond,
      db,
      terms,
      offer,
      player,
      request,
      address,
    };
  }
  for (const good of ["cotton", "wool"] as const) {
    for (const rent of [false, true]) {
      it(
        "10.8e settles " +
          (rent ? "the full price of rent " : "a 10% share of resident ") +
          good +
          " once on delivery",
        async () => {
          const { view, order, read, respond, db, offer, terms } =
            await tradePair();
          makeLord(db);
          endow(db, "neighbor");
          const initial = await view();
          await order({
            ...offer,
            terms: {
              ...terms,
              good,
              rent,
              amount: 10,
              priceCp: good === "cotton" ? 100 : 65,
              included: good === "wool",
            },
            buying: false,
            custom: true,
            partner: "Other",
          });
          const id = (await read()).supplyPlan.agreements[0].id;
          await respond({ action: "accept", id });
          const seller = await view();
          const sale = seller.supplyPlan.agreements[0];
          expect(sale.planned, sale.issue).toBe(10);
          await order({ action: "startTrade", id, quote: sale.quote });
          const buyer = await read();
          await respond({
            action: "startTrade",
            id,
            quote: buyer.supplyPlan.agreements[0].quote,
          });
          const booked = await view();
          expect(booked.treasury).toEqual(initial.treasury);
          expect(booked.harvest.rent).toEqual(initial.harvest.rent);
          const time = seller.harvest.next * day + 12 * 3600000;
          expect(await advanceShipments(d1(), time)).toBe(0);
          expect(await advanceShipments(d1(), time + 6 * day)).toBe(0);
          expect(await advanceShipments(d1(), time + 6 * day)).toBe(0);
          const result = await view();
          const lot = result.supplyPlan.shipments[0];
          expect(lot.status).toBe("delivered");
          const net = lot.price - (good === "wool" ? sale.freightCp : 0);
          expect(lot.proceeds).toBe(net);
          expect(lot.textileShareCp).toBe(
            rent ? undefined : Math.floor(net / 10),
          );
          expect(booked.monthlyAccounts.next.sales).toBeUndefined();
          expect(result.monthlyAccounts.next.sales).toEqual([
            {
              label:
                (good === "cotton" ? "Raw cotton" : "Raw wool") +
                (rent ? " · manor sales" : " · 10% of residents’ sales"),
              cp: rent ? net : Math.floor(net / 10),
            },
          ]);
          const balance = result.treasury.balance;
          expect(balance.gp * 200 + balance.sp * 10 + balance.cp).toBe(
            rent ? net : Math.floor(net / 10),
          );
          expect(result.supplyPlan.stores[good]).toBeCloseTo(
            seller.harvest.rent.delivery[good] - (rent ? 10 : 0),
          );
        },
      );
    }
  }
  for (const rent of [true, false])
    it(
      "10.8e direct delivery pays " +
        (rent ? "the lord's treasury" : "only producers"),
      async () => {
        const { view, order, read, respond, db, offer, terms } =
          await tradePair();
        db.exec(
          "UPDATE characters SET data=json_set(data,'$.class','Fighter','$.level',9) WHERE id='player-character'",
        );
        endow(db, "neighbor");
        await order({
          ...offer,
          terms: { ...terms, rent },
          buying: false,
          custom: true,
          partner: "Other",
        });
        const id = (await read()).supplyPlan.agreements[0].id;
        await respond({ action: "accept", id });
        const seller = await view();
        expect((await read()).supplyPlan.agreements[0].needsSeller).toBe(true);
        await order({
          action: "startTrade",
          id,
          quote: seller.supplyPlan.agreements[0].quote,
        });
        const buyer = await read();
        await respond({
          action: "startTrade",
          id,
          quote: buyer.supplyPlan.agreements[0].quote,
        });
        expect((await view()).treasury).toEqual(seller.treasury);
        const t = seller.harvest.next * day + 12 * 3600000;
        expect(await advanceShipments(d1(), t)).toBe(0);
        expect(await advanceShipments(d1(), t + 6 * day)).toBe(0);
        expect(await advanceShipments(d1(), t + 6 * day)).toBe(0);
        const result = await view();
        const lot = result.supplyPlan.shipments[0];
        expect(lot.status).toBe("delivered");
        expect(result.supplyPlan.stores.grain).toBe(
          seller.harvest.rent.delivery.grain - (rent ? 1000 : 0),
        );
        const balance = result.treasury.balance;
        expect(balance.sp * 10 + balance.cp).toBe(rent ? lot.price : 0);
        expect((await read()).treasury.balance.gp).toBeLessThan(10000);
      },
    );
  it("10.8d shares a direct proposal with the other holding, allows counteroffers and protects food for residents", async () => {
    const {
      view,
      order,
      read,
      respond,
      offer,
      terms,
      request,
      player,
      address,
    } = await tradePair();
    await order({ ...offer, buying: false, custom: true, partner: "Other" });
    const r = await read();
    expect(r.supplyPlan).toBeDefined();
    const [p] = r.supplyPlan.agreements;
    expect(
      (await request("property", address, player)).data.tradeRequests,
    ).toBe(1);
    expect(p).toMatchObject({
      buying: true,
      respond: true,
      status: "pending",
      partner: "Fields",
    });
    await respond({
      action: "counter",
      id: p.id,
      terms: { ...terms, priceCp: 0.8 },
    });
    expect((await view()).supplyPlan.agreements[0].respond).toBe(true);
    await order({
      action: "counter",
      id: p.id,
      terms: { ...terms, priceCp: 0.9 },
    });
    await respond({ action: "accept", id: p.id });
    expect((await read()).freight.year.deliveries[0]).toMatchObject({
      agreement: p.id,
      amount: 1000,
      unitCp: 0.9,
    });
    const exporter = await view();
    expect(exporter.supplyPlan.agreements[0].planned).toBe(1000);
    expect(exporter.freight.year.closing).toBe(
      exporter.harvest.supply.year.closing - 1000,
    );
    await order({
      action: "policy",
      policy: { reserveDays: 365, sellSurplus: true },
    });
    await respond({ action: "cancel", id: p.id });
    expect((await view()).supplyPlan.agreements[0].status).toBe("canceled");
    await order({ ...offer, buying: false, custom: true, partner: "Other" });
    const pending = (await read()).supplyPlan.agreements.find(
      (v: Row) => v.status === "pending",
    );
    await respond({ action: "decline", id: pending.id });
    expect(
      (await view()).supplyPlan.agreements.find((v: Row) => v.id === pending.id)
        .status,
    ).toBe("declined");
  });
  it("10.8d reserves county stock and daily space across holdings without disclosing agreement details", async () => {
    const { db, view, order, offer, terms, request, player } =
      await setupTrade();
    db.exec(`INSERT INTO geo_local_maps(hex_id) VALUES('damocles/N5');
     INSERT INTO territories(id,character_id,active,data) VALUES('neighbor','player-character',1,'{"characterId":"player-character","name":"Other","hexNumber":"N5"}');
     INSERT INTO geo_territories VALUES('neighbor','damocles/N5');
     INSERT INTO records(kind,id,character_id,territory_id,hex_key,updated_at,data) VALUES('hex','neighbor-hex','player-character','neighbor','4.4','2026-01-01','{"hexPopulationValue":1000,"taxablePopulation":1000,"hexNumber":"4.4","territoryId":"neighbor","characterId":"player-character"}');`);
    const address = {
      characterId: pc,
      territoryId: "neighbor",
      hexId: "damocles/N5",
    };
    const read = async () => (await request("holding", address, player)).data;
    const original = await view();
    const p = original.supplyPlan.partners.find((p: Row) => p.hub === "N5");
    const priceCp = tradeQuote(p, "grain", true, 291000).priceCp;
    await order({ ...offer, terms: { ...terms, amount: 291000, priceCp } });
    const id = (await view()).supplyPlan.agreements[0].id;
    const theirs = await read();
    expect(theirs.supplyPlan.agreements).toEqual([]);
    expect(JSON.stringify(theirs)).not.toContain(id);
    expect(theirs.market.quotes.grain.reserved).toBe(291000);
    expect(
      theirs.freight.year.deliveries.find(
        (d: Row) => d.good === "grain" && d.hub === "N5",
      ).amount,
    ).toBe(1000);
    await order({ action: "cancel", id });
    const q = (await view()).freight.year.backup;
    await order({
      action: "backup",
      accept: true,
      period: "year",
      quote: q.quote,
    });
    const buyer = await read();
    expect(buyer.market.quotes.grain.reserved).toBe(q.units);
    expect(JSON.stringify(buyer)).not.toContain(q.quote);
    await order({
      action: "backup",
      accept: false,
      period: "year",
      quote: q.quote,
    });
    expect((await read()).market.quotes.grain.reserved).toBeUndefined();
  });
  it("10.8d skips paused harvests, expires a one-harvest agreement and never rolls a payment", async () => {
    const { view, order, offer, terms, dm, change } = await setupTrade(true);
    const start = await view();
    await order({ ...offer, terms: { ...terms, harvests: 1 } }, dm);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(Date.now() + 400 * day);
      expect(
        (await view(await signin())).supplyPlan.agreements[0].remaining,
      ).toBe(1);
      await change({ op: "setup", pending: false }, await signin("dm"));
      const active = await view(await signin());
      expect(active.supplyPlan.agreements[0].remaining).toBe(1);
      vi.setSystemTime(Date.now() + 400 * day);
      const expired = await view(await signin());
      expect(expired.supplyPlan.agreements[0].status).toBe("expired");
      expect(expired.market.quotes.grain.reserved).toBeUndefined();
      expect(expired.treasury).toEqual(start.treasury);
    } finally {
      vi.useRealTimers();
    }
  });
  it("10.8d clears the former owner's agreements and reserve targets on conquest", async () => {
    const { prepare, review, change, all, dm } = await conquest();
    const command = async (order: Row) => {
      const r = await review();
      await change(
        {
          op: "supply",
          version: r.supplyPlan.version,
          harvest: r.harvest.next,
          ...order,
        },
        dm,
      );
    };
    await command({
      action: "policy",
      policy: { reserveDays: 5, sellSurplus: false },
    });
    await command({
      action: "offer",
      terms: {
        good: "grain",
        amount: 1000,
        priceCp: 0.75,
        harvests: null,
        included: true,
      },
      custom: true,
      buying: true,
      hub: "N5",
    });
    expect((await review()).supplyPlan.agreements).toHaveLength(1);
    await (
      await prepare({
        mode: "transfer",
        target: "winner",
        cells: all,
        take: {},
        remove: {},
      })
    ).commit();
    const result = await review();
    expect(result.characterId).toBe("winner");
    expect(result.supplyPlan).toMatchObject({
      agreements: [],
      policy: { reserveDays: 0, sellSurplus: true },
    });
  });
  it("10.8d shares fresh carrying space and blocks a second sale of reserved fruit", async () => {
    const { view, change, dm, order, offer, terms } = await setupTrade(true);
    const project = await change(
      { op: "placeImprovement", kind: "orchard", cell: "4.4" },
      dm,
    );
    await change({ op: "orchardPolicy", id: project.id, policy: "cash" }, dm);
    const first = await view();
    const deal = {
      ...offer,
      buying: false,
      custom: true,
      terms: { ...terms, good: "fruit", amount: 3000, priceCp: 15 },
    };
    await order(deal, dm);
    const second = await view();
    expect(second.supplyPlan.agreements[0].planned).toBe(3000);
    expect(second.freight.orchard.available).toBe(
      first.freight.orchard.available,
    );
    expect(second.freight.orchard.current.soldLb).toBe(
      first.freight.orchard.current.soldLb,
    );
    expect(second.freight.orchard.current.fruitSalesCp).toBeGreaterThanOrEqual(
      45000,
    );
    await order(deal, dm, 400);
    expect((await view()).supplyPlan.agreements).toHaveLength(1);
  });
  it("10.8a shares one automatic market, protects overrides and leaves accounts untouched on hold", async () => {
    const { db, request, change, player, dm } = await landSetup("Plain", true);
    const address = { hexId, territoryId: "territory", characterId: pc };
    const owner = async () => (await request("holding", address, player)).data;
    const first = await owner();
    const book = first.market;
    expect(book).toMatchObject({
      hub: "N5",
      name: "Stonebridge",
      miles: 27,
      closed: false,
    });
    expect(book).not.toHaveProperty("override");
    expect(book).not.toHaveProperty("otherMarkets");
    expect(book.quotes.grain.supply - book.quotes.grain.demand).toBe(292000);
    expect(
      book.quotes.pastureFood.supply - book.quotes.pastureFood.demand,
    ).toBe(73000);
    expect((await owner()).market).toEqual(book);
    const rule = { op: "market", hub: book.hub, condition: "poor", version: 0 };
    await change(rule, player, 403);
    await change({ ...rule, hub: "J2" }, dm, 400);
    await change({ ...rule, condition: "invalid" }, dm, 400);
    const { retry } = await change(rule, dm);
    expect((await retry()).status).toBe(200);
    await change(rule, dm, 409);
    const reduced = await owner();
    expect(reduced.market.quotes.grain.supply).toBeLessThan(
      book.quotes.grain.supply,
    );
    expect(reduced.market.quotes.wool).toEqual(book.quotes.wool);
    expect(
      reduced.market.quotes.grain.supply - reduced.market.quotes.grain.demand,
    ).toBe(146000);
    expect(reduced.market).not.toHaveProperty("override");
    const review = (
      await request("holdingReview", { territoryId: "territory" })
    ).data;
    expect(review.market.override).toEqual({ condition: "poor", version: 1 });
    await change({ ...rule, version: 1, condition: "closed" }, dm);
    expect((await owner()).market).toMatchObject({
      closed: true,
      quotes: { grain: { supply: 0, demand: 0 } },
    });
    await change({ ...rule, version: 2, condition: "normal" }, dm);
    const final = await owner();
    expect(final.market).toEqual(book);
    expect(final.treasury).toEqual(first.treasury);
    expect(final.heldAt).toBe(first.heldAt);
    expect(final.workforce).toEqual(first.workforce);
    expect(
      db.prepare("SELECT count(*) n FROM geo_land_log").get(),
    ).toMatchObject({ n: 0 });
  });
  it("10.8b lets only the DM change another printed supplier without touching the home market", async () => {
    const { request, player, dm, change } = await landSetup("Plain", true);
    const review = async () =>
      (await request("holdingReview", { territoryId: "territory" })).data
        .market;
    const home = await review();
    const rule = {
      op: "market",
      hub: home.hub,
      targetHub: "J2",
      condition: "depleted",
      version: 0,
    };
    await change(rule, player, 403);
    await change({ ...rule, targetHub: "M4" }, dm, 400);
    await change(rule, dm);
    await change(rule, dm, 409);
    const changed = await review();
    expect(changed.override).toEqual(home.override);
    expect(changed.quotes).toEqual(home.quotes);
    expect(changed.otherMarkets.find((m: Row) => m.hub === "J2")).toMatchObject(
      { condition: "depleted", version: 1 },
    );
    const supplier = await marketFor(d1(), "damocles/J2", Date.now(), false);
    expect(supplier?.closed).toBe(false);
    expect(supplier?.quotes.grain.supply).toBe(supplier?.quotes.grain.demand);
    expect(supplier?.quotes.pastureFood.supply).toBe(
      supplier?.quotes.pastureFood.demand,
    );
    expect(supplier?.quotes.wool.demand).toBeGreaterThan(0);
    expect(supplier).not.toHaveProperty("otherMarkets");
  });
  it("10.8b finds alternate suppliers during a closure on a paused holding without spending or changing records", async () => {
    const { request, player, dm, change } = await landSetup("Plain", true);
    const address = { hexId, territoryId: "territory", characterId: pc };
    const owner = async () => (await request("holding", address, player)).data;
    const before = await owner();
    await change(
      { op: "market", hub: "N5", condition: "closed", version: 0 },
      dm,
    );
    const after = await owner();
    expect(after.market.closed).toBe(true);
    const year = after.freight.year;
    expect(year.gap).toBeGreaterThan(0);
    expect(year.freightCp).toBeGreaterThan(0);
    expect(year.deliveries.every((d: Row) => d.hub !== "N5")).toBe(true);
    expect(
      year.deliveries.reduce((n: number, d: Row) => n + d.amount, 0) +
        year.missing,
    ).toBe(year.gap);
    expect(JSON.stringify(after.freight)).not.toMatch(
      /override|characterId|restrictions|notes|hexPopulation|private/i,
    );
    expect((await owner()).freight).toEqual(after.freight);
    for (const k of ["heldAt", "treasury", "workforce", "harvest"])
      expect(after[k]).toEqual(before[k]);
  });
  it("10.8a replaces a provisional county share only next period, never for drafts or repeated publication", async () => {
    const { request } = await landSetup();
    const hub = "damocles/N5";
    const now = Date.now();
    const next = now + 32 * day;
    const quote = (at = now) => marketFor(d1(), hexId, at, false);
    const original = await quote();
    async function edit(n: number) {
      const {
        data: { base, version },
      } = await request("editor", { hexId: hub });
      const cells = Object.fromEntries(
        addresses.map((k) => [
          k,
          {
            terrain: "Plain",
            hexPopulation: k === "4.4" ? n : 0,
            notes: "PRIVATE MARKET",
          },
        ]),
      );
      const save = await request("editor.change", {
        hexId: hub,
        operation: "save",
        expectedVersion: version,
        base,
        draft: { cells },
      });
      expect(save.status, JSON.stringify(save.data)).toBe(200);
      expect(await quote()).toEqual(original);
      const publish = await request("editor.change", {
        hexId: hub,
        operation: "publish",
        expectedVersion: version + 1,
        base,
      });
      expect(publish.status, JSON.stringify(publish.data)).toBe(200);
      expect(await quote()).toEqual(original);
      return (await quote(next))!;
    }
    const grown = await edit(12345);
    expect(grown.quotes.fruit.demand).toBeGreaterThan(
      original!.quotes.fruit.demand,
    );
    expect(JSON.stringify(grown)).not.toMatch(
      /12345|PRIVATE MARKET|4\.4|cells|residents/,
    );
    expect(await edit(12345)).toEqual(grown);
    const empty = await edit(0);
    expect(empty.quotes.fruit.demand).toBeLessThan(
      original!.quotes.fruit.demand,
    );
    for (const quote of [original!, grown, empty]) {
      expect(quote.quotes.grain.supply - quote.quotes.grain.demand).toBe(
        292000,
      );
      expect(
        quote.quotes.pastureFood.supply - quote.quotes.pastureFood.demand,
      ).toBe(73000);
    }
  });
  it("10.3 publishes a first census before anyone owns or visits the hex", async () => {
    const { db, request, player } = await setup();
    const hexId = "damocles/I2";
    const read = () =>
      db
        .prepare(
          "SELECT count(*) cells,count(o.residents) recorded,sum(o.residents) residents,sum(o.taxable) taxable FROM geo_cells c LEFT JOIN geo_census_openings o USING(hex_id,cell_key) WHERE c.hex_id=?",
        )
        .get(hexId);
    const cells = Object.fromEntries(
      addresses.map((key) => [
        key,
        {
          terrain: "Plain",
          hexPopulation: key === "2.4" ? 360 : 0,
          taxablePopulation: key === "2.4" ? 320 : 0,
        },
      ]),
    );
    const change = (operation: string, expectedVersion: number) =>
      request("editor.change", {
        hexId,
        operation,
        expectedVersion,
        base: 0,
        ...(operation === "save" ? { draft: { cells } } : {}),
      });
    expect((await change("save", 0)).status).toBe(200);
    expect(read()).toMatchObject({ cells: 0, recorded: 0 });
    expect((await change("publish", 1)).status).toBe(200);
    expect(read()).toMatchObject({
      cells: 61,
      recorded: 61,
      residents: 360,
      taxable: 320,
    });
    expect((await change("publish", 1)).status).toBe(409);
    const created = await call("territory.create", {
      sessionToken: player,
      characterId: pc,
      commandId: crypto.randomUUID(),
      name: "Larkspur Keep",
      hexNumber: "I2",
    });
    expect(created.status).toBe(200);
    const { territoryId } = created.data.territory;
    const linked = await request("linkTerritory", {
      territoryId,
      characterId: pc,
      label: "I2",
      hexId,
    });
    expect(linked.status).toBe(200);
    const result = await request("holdingReview", { territoryId });
    expect(result.data.review).toMatchObject({
      current: 360,
      currentTaxable: 320,
      legacyPopulation: 0,
      issues: [],
    });
  });
  it("10.3 counts resident communities once and keeps site breakdowns private through publication", async () => {
    const { db, request, player } = await setup();
    db.exec(`INSERT INTO geo_local_maps(hex_id) VALUES('damocles/M4');
      INSERT INTO geo_territories VALUES('territory','damocles/M4');
      UPDATE records SET data=json_set(data,'$.dmRevealed',json('true')) WHERE id='hex-0'`);
    const groups = [
      { siteName: "Vale", kind: "Taxable residents", count: 60 },
      { group: "Druid Circle", kind: "Tax-exempt residents", count: 40 },
      { siteName: "Briar Fort", kind: "Hostiles", count: 20 },
      { siteName: "Vale", kind: "Travelers", count: 8 },
      { group: "Wolves", kind: "Creatures", count: 6 },
    ];
    const cell = {
      terrain: "Plain",
      landmark: "Village",
      siteName: "Vale",
      sites: [{ landmark: "Fort", siteName: "Briar Fort", access: "private" }],
      populationGroups: groups,
      hexPopulation: 100,
      taxablePopulation: 60,
    };
    const save = (c: Row) =>
      request("editor.change", {
        hexId,
        operation: "save",
        expectedVersion: 0,
        base: 0,
        draft: { cells: { "4.4": c } },
      });
    const inspect = async () =>
      (await request("holdingReview", { territoryId: "territory" })).data;
    expect((await save({ ...cell, hexPopulation: 120 })).status).toBe(400);
    expect((await save(cell)).status).toBe(200);
    expect(JSON.stringify(await inspect())).not.toContain("Druid Circle");
    expect(
      (
        await request("editor.change", {
          hexId,
          operation: "publish",
          expectedVersion: 1,
          base: 0,
        })
      ).status,
    ).toBe(200);
    const dmRecord = await inspect();
    expect(
      dmRecord.parcels.find((p: Row) => p.key === "4.4").review
        .populationGroups,
    ).toEqual(groups);
    expect(
      (await request("editor", { hexId })).data.published.cells["4.4"]
        .populationGroups,
    ).toEqual(groups);
    const record = (
      await request(
        "holding",
        { characterId: pc, hexId, territoryId: "territory" },
        player,
      )
    ).data;
    expect(record.workforce).toMatchObject({
      residents: 100,
      taxable: 60,
      labor: 30,
    });
    expect(record.rentRoll).toEqual([
      { key: "4.4", tier: "Thorp", taxable: 60, silverWeight: 1800 },
    ]);
    expect(dmRecord.rentRoll).toEqual(record.rentRoll);
    expect(JSON.stringify(record)).not.toMatch(
      /Briar Fort|Druid Circle|Wolves|populationGroups|Hostiles/,
    );
  });
  it("10.3 retains the opening population, hides unobserved cells, requires review and preserves the taxable share", async () => {
    const { db, request, player, dm, facts, move, local } =
      await discoverySetup();
    const address = { characterId: pc, hexId, territoryId: "territory" };
    db.exec(`INSERT INTO geo_territories VALUES('territory','damocles/M4');
      UPDATE records SET data=json_set(data,'$.hexPopulationValue',200) WHERE id='hex-0';
      UPDATE geo_editor_maps SET published=json_set(published,'$.cells."4.4".hexPopulation',210,'$.cells."4.4".taxablePopulation',105,
        '$.cells."2.0".hexPopulation',824,'$.cells."2.0".taxablePopulation',678) WHERE hex_id='damocles/M4'`);
    const get = async () => (await request("holding", address, player)).data;
    const inspect = async () =>
      (await request("holdingReview", { territoryId: "territory" })).data;
    const parcel = (r: Row, key = "4.4") =>
      r.parcels.find((p: Row) => p.key === key);
    const edit = async (order: Row) => ({
      ...address,
      order,
      commandId: crypto.randomUUID(),
      revision: (await inspect()).review.revision,
    });
    // A second upload can arrive before anyone saves a census or the scheduler runs.
    db.exec(
      `UPDATE geo_editor_maps SET published=json_set(published,'$.cells."2.0".hexPopulation',850) WHERE hex_id='damocles/M4'`,
    );
    const hidden = parcel(await inspect(), "2.0");
    expect(hidden.count).toMatchObject({
      opening: 824,
      residents: 824,
      taxable: 678,
    });
    expect(hidden.review.census).toMatchObject({
      conflict: true,
      incoming: 850,
    });
    expect(parcel(await inspect()).review.census.conflict).toBe(true);
    expect((await get()).workforce.labor).toBe(0);
    expect(parcel(await get(), "2.0").count).toBeUndefined();
    const count = await edit({
      op: "count",
      cell: "4.4",
      residents: 200,
      taxable: 100,
      reason: "DM SECRET",
      confirmed: true,
    });
    expect((await request("order", count, player)).status).toBe(403);
    const ok = await request("order", count, dm);
    expect(ok.status, JSON.stringify(ok.data)).toBe(200);
    expect((await request("order", count, dm)).status).toBe(200);
    expect(parcel(await inspect()).review.census.conflict).toBe(false);
    const totals = { residents: 200, taxable: 100 };
    expect((await facts()).data.parcelCounts).toMatchObject({
      "4.4": totals,
      "2.0": { residents: 824, taxable: 678 },
    });
    await move(0, { hexId });
    expect((await local(1)).data.parcelCounts).toEqual({ "4.4": totals });
    expect(
      (await request("property", address, player)).data.land.parcelCounts,
    ).toEqual({ "4.4": totals });
    expect((await get()).workforce).toMatchObject({
      labor: 50,
      taxable: 100,
      residents: 200,
    });
    expect((await get()).rentRoll).toEqual([
      { key: "4.4", tier: "Hamlet", taxable: 100, silverWeight: 4000 },
    ]);
    expect((await inspect()).rentRoll).toEqual((await get()).rentRoll);
    const change = await edit({
      op: "change",
      cell: "4.4",
      delta: 10,
      reason: "DM SECRET",
    });
    expect((await request("order", change)).status).toBe(200);
    expect(
      (await request("order", { ...change, commandId: crypto.randomUUID() }))
        .status,
    ).toBe(409);
    expect(
      (await request("order", await edit({ ...count.order, taxable: 201 })))
        .status,
    ).toBe(400);
    expect(
      (await request("order", await edit({ ...change.order, delta: -211 })))
        .status,
    ).toBe(400);
    db.exec(
      `UPDATE geo_editor_maps SET published=json_set(published,'$.cells."4.4".hexPopulation',999,'$.cells."4.4".taxablePopulation',600)`,
    );
    const visible = await get();
    expect(parcel(visible).count).toMatchObject({
      opening: 200,
      residents: 210,
      taxable: 105,
    });
    expect(visible.workforce.labor).toBe(52);
    expect(JSON.stringify(visible)).not.toMatch(
      /DM SECRET|"(?:residents|taxable|opening)":(?:824|678|850|999)\b/,
    );
    expect(parcel(await inspect()).review.census).toMatchObject({
      conflict: true,
      incoming: 999,
    });
    const before = await inspect();
    expect(before.review.current).toBe(1034);
    expect(
      (
        await request(
          "order",
          await edit({
            op: "move",
            cell: "4.4",
            destination: "2.0",
            people: 20,
            reason: "DM SECRET",
          }),
        )
      ).status,
    ).toBe(200);
    expect((await inspect()).review.current).toBe(1034);
    expect(parcel(await get(), "2.0").count).toBeUndefined();
    expect((await get()).workforce).toMatchObject({
      residents: 190,
      taxable: 95,
      labor: 47,
    });
    expect(
      (
        await request(
          "order",
          await edit({
            ...count.order,
            cell: "2.0",
            residents: 844,
            taxable: 600,
          }),
        )
      ).status,
    ).toBe(200);
    expect((await get()).workforce.labor).toBe(347);
  });
  it("10.3 withholds unreviewed labor, combines crews and preserves existing assignments during a shortage", async () => {
    const { db, read, dm, player, change, create, progress } =
      await landSetup();
    db.exec(
      `UPDATE records SET data=json_remove(data,'$.taxablePopulation') WHERE id='hex-0'`,
    );
    expect((await read()).land.workforce).toMatchObject({
      pending: true,
      labor: 0,
    });
    await create("clear", {}, 400);
    await change(
      {
        op: "count",
        cell: "4.4",
        residents: 160,
        taxable: 121,
        confirmed: true,
        reason: "Register",
      },
      dm,
    );
    const a = await create("clear");
    db.exec(
      `UPDATE records SET data=json_set(data,'$.farmlandStartedAt','2026-01-01') WHERE id='hex-1'`,
    );
    const pool = {
      residents: 160,
      taxable: 121,
      labor: 60,
      farmland: 50,
      projects: 4,
      available: 6,
    };
    expect((await read()).land.workforce).toMatchObject(pool);
    const status = (
      await call(
        "territory-status",
        { sessionToken: player, characterId: pc },
        "GET",
      )
    ).data;
    expect(
      status.territories.find((x: Row) => x.territoryId === "territory")
        .workforce,
    ).toMatchObject(pool);
    await change(
      { op: "change", cell: "4.4", delta: -100, reason: "Flight", taxable: 60 },
      dm,
    );
    expect((await read()).land.workforce).toMatchObject({
      shortfall: 24,
      available: 0,
    });
    await progress(a.id);
    expect((await read()).land.workforce).toMatchObject({
      projects: 0,
      shortfall: 20,
    });
    db.exec(
      `UPDATE records SET data=json_set(data,'$.farmlandCompletedAt','2027-01-01') WHERE id='hex-1'`,
    );
    expect((await read()).land.workforce.available).toBe(30);
  });
  it("10.3 rolls both holdings back when an arrival fails and records a retry only once", async () => {
    const { db, request, change, dm } = await landSetup();
    db.exec(`INSERT OR IGNORE INTO geo_local_maps(hex_id) VALUES('damocles/F5');
      INSERT INTO territories(id,character_id,active,data) VALUES('new','other-character',1,'{"territoryId":"new","characterId":"other-character","name":"Second"}');
      INSERT INTO geo_territories VALUES('new','damocles/F5');`);
    const info = async (territoryId: string) =>
      (await request("holdingReview", { territoryId })).data;
    const address = async (territoryId: string) => {
      const v = await info(territoryId);
      expect(v.controlled, JSON.stringify(v.review?.issues)).toBe(true);
      return {
        territoryId,
        characterId: v.characterId,
        hexId: v.hexId,
        revision: v.review.revision,
      };
    };
    const order = {
      op: "count",
      cell: "4.4",
      residents: 100,
      taxable: 40,
      reason: "Opening",
      confirmed: true,
    };
    await change(order, dm);
    const r = await request("order", {
      ...(await address("new")),
      commandId: crypto.randomUUID(),
      order: { ...order, taxable: 80 },
    });
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    const move = {
      ...(await address("territory")),
      commandId: crypto.randomUUID(),
      order: {
        op: "move",
        cell: "4.4",
        destination: "4.4",
        toHolding: await address("new"),
        people: 25,
        reason: "Migration",
      },
    };
    db.exec(
      `CREATE TRIGGER fail_arrival BEFORE INSERT ON geo_census_log WHEN NEW.territory_id='new' BEGIN SELECT raise(ABORT,'test'); END`,
    );
    expect((await request("order", move)).status).not.toBe(200);
    expect((await info("territory")).workforce.residents).toBe(100);
    expect((await info("new")).workforce.residents).toBe(100);
    db.exec("DROP TRIGGER fail_arrival");
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await request("order", move);
      expect(result.status, JSON.stringify(result.data)).toBe(200);
    }
    expect((await info("territory")).workforce).toMatchObject({
      residents: 75,
      taxable: 30,
    });
    expect((await info("new")).workforce).toMatchObject({
      residents: 125,
      taxable: 100,
    });
  });
  it("10.2 joins a single active holding without changing records or exposing the DM census", async () => {
    const { db, request, player, local, mail, reports } =
      await discoverySetup();
    const address = { characterId: pc, hexId, territoryId: "territory" };
    const dmRead = () => request("holdingReview", { territoryId: "territory" });
    const ownerRead = () => request("holding", address, player);
    expect((await dmRead()).data).toMatchObject({
      controlled: false,
      parcels: [],
    });
    expect((await ownerRead()).status).toBe(404);
    db.exec(`INSERT INTO geo_territories VALUES('territory','damocles/M4');
      UPDATE territories SET data=json_set(data,'$.assets',json('[{"type":"Mine","quantity":1,"name":"Old pit","notes":"SECRET"}]')) WHERE id='territory';
      UPDATE records SET data=json_set(data,'$.hexPopulationValue',24,'$.cerealFields',4,'$.fieldCapacity',2,'$.settlementName','Oak Rise') WHERE id='hex-0';
      UPDATE records SET data=json_set(data,'$.hexPopulationValue',839,'$.settlementName','Hidden Town','$.farmlandStartedAt','2026','$.farmlandSettlementHexId','hex-0') WHERE id='hex-1';
      UPDATE geo_editor_maps SET published=json_set(published,'$.cells."4.4".hexPopulation',29,'$.cells."4.4".taxablePopulation',0),draft='{"cells":{"4.4":{"hexPopulation":999}}}' WHERE hex_id='damocles/M4';
      INSERT INTO geo_land_settings(character_id,force_id,actor_id,data)
       VALUES('player-character','census:territory','dm','{"hexId":"damocles/M4","residents":15}');
      INSERT INTO account_events SELECT id,0,'holding-opening',NULL,'player','opening','opening','2026-01-01',
       '{"transactions":[{"label":"Reserve","kind":"income","coins":{"pp":1,"gp":42,"sp":3,"cp":2}}]}'
       FROM finance_accounts WHERE entity_id='territory' AND kind='territory' AND slot='primary';`);
    const snapshot = () => [
      mail(),
      reports(),
      ...[
        "records",
        "geo_land_settings",
        "account_events",
        "geo_editor_maps",
        "geo_territories",
        "geo_movements",
        "territories",
      ].map((t) => db.prepare("SELECT * FROM " + t).all()),
    ];
    const before = snapshot();
    const owner = await ownerRead();
    expect(owner.status, JSON.stringify(owner.data)).toBe(200);
    expect(owner.data).toMatchObject({
      controlled: true,
      code: "M4",
      knownResidents: 24,
      treasury: { balance: { pp: 1, gp: 42, sp: 3, cp: 2 } },
    });
    expect(owner.data.parcels).toHaveLength(61);
    expect(
      owner.data.parcels.find((p: Row) => p.key === "4.4").legacy.settlement,
    ).toBe("Oak Rise");
    expect(owner.data.parcels.find((p: Row) => p.key === "2.0")).toEqual({
      key: "2.0",
      work: [],
    });
    expect(JSON.stringify(owner.data)).not.toMatch(
      /Old pit|Marble|Hidden|SECRET|taxable|review|controlledResidents/,
    );
    const dm = await dmRead();
    expect(dm.status, JSON.stringify(dm.data)).toBe(200);
    expect(dm.data.review).toMatchObject({
      controlledResidents: 15,
      census: { sum: 29, recorded: 1 },
      taxable: { sum: 0, recorded: 1 },
    });
    expect(
      dm.data.parcels.find((p: Row) => p.key === "2.0").legacy.farmland.target,
    ).toBe("4.4");
    expect(
      dm.data.parcels.find((p: Row) => p.key === "4.4").review.sites,
    ).toHaveLength(2);
    expect(dm.data.assets[0].name).toBe("Old pit");
    expect(JSON.stringify(dm.data.review.issues)).toMatch(
      /exceed recorded capacity/,
    );
    expect(JSON.stringify(dm.data.review.issues)).toMatch(/populations differ/);
    expect(JSON.stringify(dm.data)).not.toMatch(
      /SECRET|Private diary|Secret wolves/,
    );
    expect(
      (await request("holdingReview", { territoryId: "territory" }, player))
        .status,
    ).toBe(403);
    expect(
      (await request("holding", { ...address, hexId: "damocles/F5" }, player))
        .status,
    ).toBe(404);
    expect((await local(0)).status).toBe(403);
    expect((await ownerRead()).data).toEqual(owner.data);
    expect(snapshot()).toEqual(before);
    db.exec(
      "UPDATE records SET data=json_set(data,'$.settlement','Dungeon','$.settlementName','Sunken Crypt') WHERE id='hex-0'",
    );
    expect(JSON.stringify((await ownerRead()).data)).not.toMatch(
      /Sunken Crypt|Dungeon/,
    );
    expect(JSON.stringify((await dmRead()).data)).toContain("Sunken Crypt");
  });
  it("10.2 refuses disputed land, stale owners and inactive holdings while preserving a DM review", async () => {
    const { db, request, player } = await setup();
    db.exec(`INSERT OR IGNORE INTO geo_local_maps(hex_id) VALUES('damocles/M4');
      INSERT INTO geo_territories VALUES('territory','damocles/M4');
      INSERT INTO territories(id,character_id,active,data) VALUES('rival','other-character',1,'{}');
      INSERT INTO geo_territories VALUES('rival','damocles/M4');`);
    const read = () =>
      request(
        "holding",
        { characterId: pc, hexId, territoryId: "territory" },
        player,
      );
    const review = () => request("holdingReview", { territoryId: "territory" });
    expect((await read()).status).toBe(404);
    expect((await review()).data).toMatchObject({
      controlled: false,
      parcels: [],
    });
    db.exec("UPDATE territories SET active=0 WHERE id='rival'");
    expect((await read()).status).toBe(200);
    db.exec(
      "UPDATE territories SET data=json_set(data,'$.characterId','other-character') WHERE id='territory'",
    );
    expect((await read()).status).toBe(404);
    expect(
      (await request("holdings", { characterId: pc }, player)).data.holdings,
    ).toEqual([]);
    expect(
      (
        await request(
          "property",
          { characterId: pc, hexId, territoryId: "territory" },
          player,
        )
      ).status,
    ).toBe(404);
    expect((await review()).data.controlled).toBe(false);
    db.exec("UPDATE territories SET active=0 WHERE id='territory'");
    expect((await read()).status).toBe(404);
    expect((await review()).data.parcels).toEqual([]);
  });
  it("10.2 retains confirmed work across a change of holder, without exposing old instructions or duplicating revisions", async () => {
    const { db, request, player } = await setup();
    db.exec(`INSERT OR IGNORE INTO geo_local_maps(hex_id) VALUES('damocles/M4');
      INSERT INTO geo_territories VALUES('territory','damocles/M4');`);
    const append =
      db.prepare(`INSERT INTO geo_land_log(project,character_id,territory_id,hex_id,cell_key,actor_id,operation,data,private_data)
      VALUES(?,?,'territory','damocles/M4','4.4','dm','test',?,'{"notes":"PRIVATE"}')`);
    for (const [id, holder, kind, status, area] of [
      ["farm", other, "field", "active", 75],
      ["farm", other, "field", "done", 75],
      ["former", other, "mine", "active", 10],
      ["cancelled", pc, "mill", "cancelled", 5],
      ["pasture", pc, "pasture", "active", 30],
    ] as const)
      append.run(
        id,
        holder,
        JSON.stringify({
          id,
          cell: "4.4",
          kind,
          status,
          area,
          request: "OLD INSTRUCTIONS",
          progress: 100,
          closedAt: status === "done" ? 12345 : undefined,
          timer: id === "pasture" ? { due: 1 } : undefined,
        }),
      );
    const history = () =>
      db.prepare("SELECT * FROM geo_land_log ORDER BY id").all();
    const before = history();
    const ownerRead = () =>
      request(
        "holding",
        { characterId: pc, hexId, territoryId: "territory" },
        player,
      );
    const owner = await ownerRead();
    expect(owner.status, JSON.stringify(owner.data)).toBe(200);
    expect(
      owner.data.parcels.find((p: Row) => p.key === "4.4").work,
    ).toMatchObject([
      {
        id: "farm",
        status: "done",
        kind: "field",
        area: 75,
        closedAt: 12345,
        revision: before[1].id,
      },
      { id: "pasture", status: "review", kind: "pasture", area: 30 },
    ]);
    expect(JSON.stringify(owner.data)).not.toMatch(
      /PRIVATE|OLD INSTRUCTIONS|former|cancelled|other-character/,
    );
    const dm = await request("holdingReview", { territoryId: "territory" });
    expect(JSON.stringify(dm.data.review.issues)).toMatch(/previous owner/);
    expect(JSON.stringify(dm.data.review.issues)).toMatch(/available area/);
    expect(history()).toEqual(before);
    race(() => db.exec("UPDATE territories SET active=0 WHERE id='territory'"));
    const lost = await ownerRead();
    expect(lost.status).toBe(403);
    expect(lost.data.parcels).toBeUndefined();
  });
  it("08.12 grants an owner dated property information without presence or new discoveries and rechecks ownership", async () => {
    const { db, request, player, local, mail, reports } =
      await discoverySetup();
    db.exec(`UPDATE territories SET data=json_set(data,'$.assets',json('[{"type":"mine","name":"Old pit","quantity":1,"notes":"internal notes"}]')) WHERE id='territory';
      INSERT INTO geo_territories VALUES('territory','damocles/M4');
      UPDATE characters SET player_id='player' WHERE id='other-character';`);
    const read = (characterId = pc, id = hexId, territoryId = "territory") =>
      request("property", { territoryId, hexId: id, characterId }, player);
    const first = await read();
    expect(first.status, JSON.stringify(first.data)).toBe(200);
    expect(first.data).toMatchObject({
      code: "M4",
      region: "Kingdom of Damocles",
      characterId: pc,
      territoryId: "territory",
      assetCount: 1,
      memories: [],
      scouted: [],
    });
    expect(first.data.cells).toHaveLength(61);
    expect(first.data.balance).toEqual({ pp: 0, gp: 0, sp: 0, cp: 0 });
    db.exec(`INSERT INTO account_events
      SELECT id,0,'treasury-opening',NULL,'player','opening','opening','2026-01-01',
      '{"transactions":[{"label":"Reserve","kind":"income","coins":{"pp":1,"gp":42,"sp":3,"cp":2}}]}'
      FROM finance_accounts WHERE entity_id='territory' AND kind='territory' AND slot='primary'`);
    expect(JSON.stringify(first.data)).not.toMatch(
      /Riders|Marble|wolves|Hidden|Tower|internal|Pine|Old pit|activity|facts|observed|draft/,
    );
    expect((await local(0)).status).toBe(403);
    const give = (place: object, description: string) =>
      request("report", {
        place,
        description,
        commandId: crypto.randomUUID(),
        characterId: pc,
        source: "Caravan",
        date: "Spring",
        ...(place === lake ? { art: { terrain: "Pond", drawing: 65 } } : {}),
      });
    expect((await give(lake, "Old crossing")).status).toBe(200);
    expect((await give({ hexId }, "General regional news")).status).toBe(200);
    const before = [mail(), reports()];
    const next = await read();
    expect(next.data.balance).toEqual({ pp: 1, gp: 42, sp: 3, cp: 2 });
    expect(next.data.memories).toHaveLength(1);
    expect(next.data.memories[0]).toMatchObject({
      cellKey: "3.4",
      description: "Old crossing",
      date: "Spring",
      terrain: "Pond",
      drawing: 65,
    });
    expect(JSON.stringify(next.data)).not.toMatch(
      /General regional|Hidden|activity|Riders/,
    );
    expect((await read(other)).status).toBe(404);
    expect((await read(pc, "damocles/F5")).status).toBe(404);
    expect((await read(pc, hexId, "unrelated")).status).toBe(404);
    expect([mail(), reports()]).toEqual(before);
    race(() => db.exec("UPDATE territories SET active=0 WHERE id='territory'"));
    expect((await read()).status).toBe(403);
    expect((await read()).status).toBe(404);
  });
  it("08.10 accepts a regional rumor without a source subhex and rejects an unplaced travel destination", async () => {
    const { request, payload, mail, reports, known } = await discoverySetup();
    const rumor = payload("Rumored");
    const description = "Sailors whisper of a sunken temple.";
    const input = {
      ...rumor,
      place: { hexId },
      description,
      reveal: {
        ...rumor.reveal,
        selection: {
          ...rumor.reveal.selection,
          version: 0,
          sites: [],
          note: description,
        },
      },
    };
    expect((await request("report", input)).status).toBe(200);
    expect((await known()).data.accounts[0]).toMatchObject({
      level: "Rumored",
      description,
    });
    expect(reports()[0]).toMatchObject({ cell_key: null, art: null });
    expect(mail()[0].subject).toBe("Discovery · Rumored · M4");
    input.reveal.selection.level = "Visited";
    expect(
      (await request("report", { ...input, commandId: crypto.randomUUID() }))
        .status,
    ).toBe(400);
    expect(mail()).toHaveLength(1);
  });
  it("08.10 sends a private regional rumor once per selected PC with no precise map, hidden features or other recipients", async () => {
    const { request, payload, mail, reports, known, player, db, local, move } =
      await discoverySetup();
    const input = payload("Rumored", [pc, other]);
    expect((await request("report", input, player)).status).toBe(403);
    expect((await request("report", input)).status).toBe(200);
    expect((await request("report", input)).status).toBe(200);
    expect(
      (await request("report", { ...input, date: "16 Highsummer" })).status,
    ).toBe(409);
    expect(reports()).toHaveLength(2);
    for (const row of reports())
      expect(row).toMatchObject({ cell_key: null, art: null });
    expect(mail()).toEqual(
      [pc, other].map((id, i) => ({
        notice_for: i ? "other" : "player",
        character_id: id,
        subject: "Discovery · Rumored · M4",
        body: "Tower · Marble Watch\n\nAt the table · 14 Highsummer 576",
      })),
    );
    expect(
      db.prepare("SELECT count(*) n FROM notification_outbox").get()?.n,
    ).toBe(0);
    const remote = (await known()).data;
    expect(remote.accounts[0]).toMatchObject({
      level: "Rumored",
      description: input.description,
    });
    expect(JSON.stringify(remote)).not.toMatch(
      /4\.4|Hidden|Private|Riders|wolves|other-character/,
    );
    await move(0, { hexId });
    const memory = (await local(1)).data.remembered;
    expect(memory).toHaveLength(1);
    expect(memory[0].place).toEqual({ hexId });
    expect(JSON.stringify(memory)).not.toMatch(
      /landmark|drawing|terrain|Hidden|wolves|4\.4/,
    );
  });
  it("08.10 checks the entire preview and rejects stale or reassigned targets without partial mail or memory", async () => {
    const { request, payload, mail, reports, db, save } =
      await discoverySetup();
    const input = payload("Located", [pc, other]);
    for (const bad of [
      payload("Unknown"),
      payload("Located", [pc, pc]),
      { ...payload("Rumored"), art: { landmark: "Tower" } },
      { ...input, description: "Private diary" },
    ]) {
      expect((await request("report", bad)).status).toBeGreaterThanOrEqual(400);
    }
    db.exec(
      "UPDATE characters SET player_id='player' WHERE id='other-character'",
    );
    expect((await request("report", input)).status).toBe(409);
    const fresh = payload("Surveyed", [pc, other]);
    await save(cell, "Changed", false, input.reveal.selection.version);
    expect((await request("report", fresh)).status).toBe(409);
    expect(mail()).toHaveLength(0);
    expect(reports()).toHaveLength(0);
  });
  it("08.10 rolls back all reports and mail if the final delivery fails, then retries safely", async () => {
    const { request, payload, db, mail, reports } = await discoverySetup();
    const input = payload("Visited", [pc, other]);
    db.exec(
      "CREATE TRIGGER interrupt_discovery BEFORE INSERT ON mail_messages WHEN NEW.notice_for='other' BEGIN SELECT raise(ABORT,'interrupted delivery'); END;",
    );
    expect((await request("report", input)).status).toBeGreaterThanOrEqual(400);
    expect(mail()).toEqual([]);
    expect(reports()).toEqual([]);
    db.exec("DROP TRIGGER interrupt_discovery");
    expect((await request("report", input)).status).toBe(200);
    expect(mail()).toHaveLength(2);
    expect(reports()).toHaveLength(2);
  });
  it("08.10 searches one PC's approved site labels after leaving and gates travel at Visited or Surveyed", async () => {
    const { request, payload, mail, db, move, player, local, save } =
      await discoverySetup();
    db.exec(
      "UPDATE characters SET player_id='player' WHERE id='other-character'",
    );
    const search = async (characterId = pc, query = "marble") =>
      (await request("discoveries", { characterId, query }, player)).data.sites;
    await move(0, town);
    const depart = () =>
      request("move", {
        characterId: pc,
        operation: "depart",
        expectedVersion: 1,
        commandId: crypto.randomUUID(),
        target: cell,
        knownSite: "Tower · Marble Watch",
      });
    for (const level of ["Rumored", "Located", "Visited", "Surveyed"]) {
      expect((await request("report", payload(level))).status).toBe(200);
      const hits = await search();
      expect(hits).toHaveLength(1);
      const result = hits[0];
      expect(result).toMatchObject({
        level,
        hexId,
        label: "Tower · Marble Watch",
      });
      if (level === "Rumored" || level === "Located") {
        expect(result.cellKey).toBeUndefined();
        expect((await depart()).status).toBe(403);
      } else expect(result.cellKey).toBe("4.4");
      expect(await search(other)).toEqual([]);
      expect(await search(pc, "Hidden")).toEqual([]);
    }
    expect((await local(1)).status).toBe(403);
    const both = payload("Located", [pc, other]);
    expect((await request("report", both)).status).toBe(200);
    expect(
      mail()
        .slice(-2)
        .map((r) => r.character_id),
    ).toEqual([pc, other]);
    await save(cell, "A distant fire", false, both.reveal.selection.version);
    expect((await search())[0].level).toBe("Surveyed");
    expect((await depart()).status).toBe(409);
    expect(
      (
        await call("sheet.update", {
          sessionToken: player,
          characterId: pc,
          section: "basics",
          expectedRevision: 1,
          changes: fields,
          commandId: "ready-to-travel",
        })
      ).status,
    ).toBe(200);
    expect((await depart()).status).toBe(200);
    expect((await local(2)).status).toBe(403);
  });
  it("09.8a preserves distinct landforms on publication, observation, memory and repainting without revealing a hidden tile", async () => {
    const { request, move, local, facts } = await setup();
    const draft = {
      cells: {
        "4.4": {
          terrain: "Valley",
          observable: true,
          drawing: 65,
          notes: "Secret patrol",
        },
        "3.4": {
          terrain: "Mountains",
          observable: true,
          description: "Cold pass",
        },
        "3.3": { terrain: "Hills" },
        "4.3": { terrain: "Depression" },
        "5.3": {
          terrain: "Mountains",
          landmark: "Village",
          siteName: "Peakstead",
        },
      },
    };
    const write = async (draft: object) => {
      const { base, version } = (await request("editor", { hexId })).data;
      expect(
        (
          await request("editor.change", {
            hexId,
            operation: "save",
            expectedVersion: version,
            base,
            draft,
          })
        ).status,
      ).toBe(200);
      expect(
        (
          await request("editor.change", {
            hexId,
            operation: "publish",
            expectedVersion: version + 1,
            base,
          })
        ).status,
      ).toBe(200);
    };
    await write(draft);
    const published = (await request("editor", { hexId })).data.published;
    for (const [key, source] of Object.entries(draft.cells)) {
      expect(published.cells[key].terrain).toBe(source.terrain);
    }
    expect((await move(0, cell)).status).toBe(200);
    const first = (await local(1)).data;
    expect(first.observed[0]).toMatchObject({ terrain: "Valley", drawing: 65 });
    expect(first.charted[0].description).toContain("Peakstead");
    expect(JSON.stringify(first)).not.toMatch(
      /Mountains|Hills|Depression|landform|Secret patrol/,
    );
    expect((await move(1, lake)).status).toBe(200);
    expect((await local(2)).data.observed[0]).toMatchObject({
      terrain: "Mountains",
    });
    await write({
      cells: {
        ...draft.cells,
        "4.4": { terrain: "Depression" },
        "3.4": { terrain: "Hills" },
      },
    });
    const current = (await facts()).data.facts;
    expect(current.find((r: Row) => r.place.cellKey === "4.4").terrain).toBe(
      "Depression",
    );
    expect(current.find((r: Row) => r.place.cellKey === "3.4").terrain).toBe(
      "Hills",
    );
    expect((await local(2)).data.remembered).toEqual(
      expect.arrayContaining([expect.objectContaining({ terrain: "Valley" })]),
    );
  });
  it("08.7b remembers visited ground and the passing hamlet while leaving nearby terrain and scouting details hidden", async () => {
    const { request, move, local, known, facts } = await setup();
    const draft = {
      cells: {
        "4.4": {
          terrain: "Pine forest",
          drawing: 4097,
          landmark: "Hamlet",
          siteName: "Reed Bank",
          description: "Hidden hills",
          activity: "Secret riders",
          inhabitants: "Wolves",
          notes: "Private diary",
          observable: false,
        },
        "3.4": { terrain: "Marsh", landmark: "Village", siteName: "Ash" },
        "2.4": {
          terrain: "Rough",
          landmark: "Thorp",
          siteName: "Secret thorp",
        },
      },
    };
    expect(
      (
        await request("editor.change", {
          hexId,
          operation: "save",
          expectedVersion: 0,
          base: 0,
          draft,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await request("editor.change", {
          hexId,
          operation: "publish",
          expectedVersion: 1,
          base: 0,
        })
      ).status,
    ).toBe(200);
    expect(
      (await facts()).data.facts.find((f: Row) => f.place.cellKey === "4.4"),
    ).toMatchObject({
      observable: false,
      terrain: "Pine forest",
      drawing: 4097,
    });
    await move(0, cell);
    const read = (await local(1)).data;
    expect(read.observed).toEqual([]);
    expect(read.charted.map((f: Row) => f.description).sort()).toEqual([
      "Hamlet · Reed Bank",
      "Village · Ash",
    ]);
    const privateData = /drawing|hills|Secret|Wolves|Private|Rough/i;
    expect(JSON.stringify(read)).not.toMatch(privateData);
    expect(JSON.stringify(read)).not.toContain("Marsh");
    expect(read.remembered).toContainEqual(
      expect.objectContaining({ place: cell, terrain: "Pine forest" }),
    );
    await move(1, lake);
    const later = (await local(2)).data;
    expect(later.remembered).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ place: cell, terrain: "Pine forest" }),
        expect.objectContaining({ place: lake, terrain: "Marsh" }),
        expect.objectContaining({
          landmark: "Hamlet",
          description: "Hamlet · Reed Bank",
        }),
      ]),
    );
    expect(JSON.stringify(later)).not.toMatch(privateData);
    await move(2, town);
    const away = (await known()).data;
    expect(away.accounts[0].description).toBe("Hamlet · Reed Bank");
    expect(JSON.stringify(away)).not.toMatch(privateData);
    expect(JSON.stringify(away)).not.toMatch(/forest|Marsh/i);
  });
  async function scoutingSetup() {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-03-13T13:00:00Z"));
    vi.spyOn(Math, "random").mockReturnValue(0.02);
    await openWallet();
    const base = await setup();
    const { db, request, player, move, local, dm } = base;
    expect(
      (
        await call("sheet.update", {
          sessionToken: player,
          characterId: pc,
          section: "basics",
          expectedRevision: 1,
          changes: fields,
          commandId: "fit",
        })
      ).status,
    ).toBe(200);
    db.exec(
      `INSERT INTO records(kind,id,character_id,updated_at,data) VALUES('retainer','guard','player-character','today','{"retainerId":"guard","type":"force","active":true,"name":"Watch","roster":[{"soldierType":"Spears","armor":"Chain mail","men":20}]}')`,
    );
    expect((await move(0, { hexId, cellKey: "2.4" })).status).toBe(200);
    const start = (patch: Row = {}) =>
      request(
        "scout",
        {
          ...cell,
          characterId: pc,
          visit: 1,
          operation: "start",
          personal: true,
          allocations: [
            { retainerId: "guard", soldierType: "Spears", men: 20, inches: 48 },
          ],
          commandId: "march",
          trip: { due: 1 },
          ...patch,
        },
        player,
      );
    const view = async () => (await local(1)).data;
    const queue = async () =>
      (await call("decisions.list", { sessionToken: dm, filter: "scout" }))
        .data;
    return { ...base, start, view, queue };
  }

  it("09.12 leaves manual orders alone and waits a full Eastern day when searching at the starting position", async () => {
    const { db, start, view } = await scoutingSetup();
    db.exec(
      `INSERT INTO records(kind,id,character_id,hex_key,updated_at,data) VALUES('map-scout','manual','player-character','damocles/M4','old','{"id":"manual","characterId":"player-character","hexId":"damocles/M4","cellKey":"3.4","status":"active","personal":false,"allocations":[]}')`,
    );
    expect((await start({ cellKey: "2.4", allocations: [] })).status).toBe(200);
    const order = (await view()).orders.find((o: Row) => o.trip);
    expect(order.trip.miles).toBe(0);
    expect(order.trip.due).toBe(Date.parse("2027-03-14T12:00:00Z"));
    await returnScouts(d1(), order.trip.due + day);
    expect(
      (await view()).orders.find((o: Row) => o.id === "manual"),
    ).toMatchObject({ status: "active" });
  });
  it("09.12 holds scouts through the return and delivers only the frozen, sanitized survey once after downtime", async () => {
    const { db, start, view, dm, queue, player, request } =
      await scoutingSetup();
    const publish =
      db.prepare(`INSERT INTO geo_sight_facts(hex_id,cell_key,actor_id,description,activity,observable,saved_ms,terrain,discovery)
    VALUES('damocles/M4','4.4','dm','Hidden description','Private activity',0,?,?,?)`);
    publish.run(
      Date.now() - 1,
      "Forest",
      JSON.stringify({
        mode: "scout",
        landmark: "Camp",
        siteName: "Woodcutters",
        sites: [
          { landmark: "Ruins", siteName: "Sunken 12", access: "scout" },
          { landmark: "Tower", siteName: "Secret tower", access: "private" },
        ],
        inhabitants: "43 goblins in a nest",
        ways: [
          { label: "Bridge", crossing: "Bridge" },
          {
            label: "Road north",
            destination: "damocles/F5",
            exit: { kind: "Road", direction: "N" },
          },
          { label: "Secret ford", secret: true },
        ],
      }),
    );
    const begin = await start();
    expect(begin.status, JSON.stringify(begin.data)).toBe(200);
    const before = await view();
    expect(before.remembered).toEqual([]);
    expect(before.forces).toBeUndefined();
    expect((await start()).data).toEqual(begin.data);
    const [{ trip, id }] = before.orders;
    expect(trip).toMatchObject({
      origin: "2.4",
      miles: 6,
      milesPerDay: 9,
      departure: Date.now(),
    });
    expect(trip.arrival).toBe(Date.now() + 6 * 3600000);
    expect(trip.searched - trip.arrival).toBe(23 * 3600000);
    expect(trip.due).toBe(Date.parse("2027-03-15T15:00:00Z"));
    const dates = await call("dates.list", { sessionToken: dm, filter: "all" });
    expect(dates.data.items.filter((d: Row) => d.at === trip.due)).toEqual([
      expect.objectContaining({ kind: "scouting", men: 20 }),
    ]);
    publish.run(
      trip.searched + 1,
      "Plain",
      JSON.stringify({ mode: "visit", inhabitants: "Bears" }),
    );
    expect(await returnScouts(d1(), trip.due - 1)).toBe(0);
    expect((await view()).orders[0].id).toBe(id);
    expect(
      db.prepare("SELECT released_at FROM character_commitments").get(),
    ).toMatchObject({ released_at: null });
    db.exec(
      "CREATE TRIGGER block_report BEFORE INSERT ON mail_messages BEGIN SELECT raise(ABORT,'fail notice'); END",
    );
    expect(await returnScouts(d1(), trip.due)).toBe(1);
    expect((await view()).remembered).toEqual([]);
    expect((await view()).orders).toHaveLength(1);
    db.exec("DROP TRIGGER block_report");
    await Promise.all([
      returnScouts(d1(), trip.due + day),
      returnScouts(d1(), trip.due + day),
    ]);
    const after = await view();
    expect(after.orders).toBeUndefined();
    expect(after.forces[0].men).toBe(20);
    expect(
      db.prepare("SELECT released_at FROM character_commitments").get(),
    ).toMatchObject({ released_at: new Date(trip.due).toISOString() });
    expect(after.remembered).toEqual([
      expect.objectContaining({
        kind: "scouting",
        level: "Surveyed",
        terrain: "Forest",
        landmark: "Camp",
        crossing: "Bridge",
      }),
    ]);
    const notices = db
      .prepare(
        "SELECT body FROM mail_messages WHERE source_kind='map.discovery'",
      )
      .all();
    expect(notices).toHaveLength(1);
    expect(notices[0].body).toContain(after.remembered[0].description);
    expect(notices[0].body).toMatch(
      /Woodcutters.*Ruins.*Bridge.*Road north.*Goblins.*lair/,
    );
    expect(JSON.stringify([after.remembered, notices])).not.toMatch(
      /Secret|Hidden|Sunken|Dungeon|43 goblins|Private|Bears|F5/i,
    );
    expect((await queue()).items).toEqual([]);
    expect(
      (
        await request(
          "scout",
          {
            ...cell,
            characterId: pc,
            orderId: id,
            commandId: "late",
            operation: "end",
          },
          player,
        )
      ).status,
    ).toBe(409);
  });
  it("09.12 holds a dungeon under a camp for one DM decision and sends only approved search-time findings", async () => {
    const { db, start, view, queue, request, player } = await scoutingSetup();
    const publish =
      db.prepare(`INSERT INTO geo_sight_facts(hex_id,cell_key,actor_id,description,activity,observable,saved_ms,terrain,discovery)
      VALUES('damocles/M4','4.4','dm','Hidden description','Private activity',0,?,?,?)`);
    publish.run(
      Date.now(),
      "Forest",
      JSON.stringify({
        mode: "scout",
        landmark: "Camp",
        siteName: "Woodcutters",
        sites: [
          { landmark: "Dungeon", siteName: "Buried crypt", access: "private" },
          { landmark: "Dungeon", siteName: "Sunken vault", access: "scout" },
        ],
        inhabitants: "43 goblins",
        ways: [{ label: "Secret ford", secret: true }],
      }),
    );
    expect((await start()).status).toBe(200);
    const [{ trip, id }] = (await view()).orders;
    publish.run(
      trip.searched + 1,
      "Plain",
      JSON.stringify({ mode: "visit", inhabitants: "Bears" }),
    );
    await Promise.all([
      returnScouts(d1(), trip.due),
      returnScouts(d1(), trip.due + day),
    ]);
    const pending = await view();
    expect(pending.orders[0].status).toBe("review");
    expect(pending.forces[0].men).toBe(20);
    expect(pending.remembered).toEqual([]);
    expect(JSON.stringify(pending)).not.toMatch(
      /searchFact|Woodcutters|Dungeon|Ruins|Sunken|crypt|goblins/i,
    );
    const notices = () =>
      db
        .prepare(
          "SELECT body FROM mail_messages WHERE source_kind='map.discovery'",
        )
        .all();
    expect(notices()).toEqual([]);
    const review = await queue();
    expect(review.items).toHaveLength(1);
    const { name, playerId, characterId, orderId } = review.items[0];
    expect(orderId).toBe(id);
    const local = (await request("local", { hexId })).data;
    const fact = local.orders[0].searchFact;
    expect(fact.terrain).toBe("Forest");
    const report = {
      place: cell,
      orderId,
      characterId,
      commandId: "allow-one",
      source: "Scouting",
      date: "Autumn",
      description: "Forest · Camp · Woodcutters · Dungeon · Sunken vault",
      reveal: {
        recipients: [{ name, playerId, characterId }],
        selection: {
          version: fact.version,
          level: "Surveyed",
          terrain: true,
          fields: false,
          inhabitants: false,
          sites: [0, 2],
          revealedDungeons: [2],
          ways: [],
          destinations: [],
          note: "",
        },
      },
    };
    expect((await request("report", report, player)).status).toBe(403);
    expect(
      (
        await request("report", {
          ...report,
          description: "Forest · Dungeon · Buried crypt",
        })
      ).status,
    ).toBe(409);
    db.exec(
      "CREATE TRIGGER block_report BEFORE INSERT ON mail_messages BEGIN SELECT raise(ABORT,'fail notice'); END",
    );
    expect((await request("report", report)).status).not.toBe(200);
    expect((await queue()).items).toHaveLength(1);
    expect((await view()).remembered).toEqual([]);
    db.exec("DROP TRIGGER block_report");
    const sent = await request("report", report);
    expect(sent.status, JSON.stringify(sent.data)).toBe(200);
    expect((await request("report", report)).status).toBe(200);
    expect((await queue()).items).toEqual([]);
    expect(notices()).toHaveLength(1);
    expect(notices()[0].body).toContain(report.description);
    const after = await view();
    expect(after.remembered[0].description).toBe(report.description);
    expect(JSON.stringify([after.remembered, notices()])).not.toMatch(
      /Secret|Hidden|Buried|crypt|Ruins|goblins|Private|Bears/i,
    );
  });
  it("09.12 releases returning scouts with no published map, queues one DM decision and makes recall final", async () => {
    const { db, start, view, queue, player, request } = await scoutingSetup();
    expect((await start()).status).toBe(200);
    const [order] = (await view()).orders;
    const end = {
      ...cell,
      characterId: pc,
      orderId: order.id,
      commandId: "recall",
      operation: "end",
    };
    expect((await request("scout", end, player)).status).toBe(200);
    await returnScouts(d1(), order.trip.due);
    expect((await view()).forces[0].men).toBe(20);
    expect((await queue()).items).toEqual([]);
    expect((await start({ commandId: "retry" })).status).toBe(200);
    const [{ id, trip }] = (await view()).orders;
    await returnScouts(d1(), trip.due);
    await returnScouts(d1(), trip.due + day);
    const review = await queue();
    expect(review.items).toEqual([
      expect.objectContaining({
        orderId: id,
        kind: "scout",
        cellKey: "4.4",
        hexId,
        characterId: pc,
      }),
    ]);
    expect(review.counts.scout).toBe(1);
    expect(
      (await call("decisions.list", { filter: "scout", sessionToken: player }))
        .status,
    ).toBe(403);
    expect(
      db
        .prepare(
          "SELECT count(*) n FROM character_commitments WHERE released_at IS NULL",
        )
        .get()?.n,
    ).toBe(0);
    expect((await view()).forces[0].men).toBe(20);
    expect((await view()).remembered).toEqual([]);
    expect(
      (
        await request(
          "scout",
          { ...end, orderId: id, commandId: "too-late" },
          player,
        )
      ).status,
    ).toBe(409);
    const report = {
      place: cell,
      orderId: id,
      characterId: pc,
      commandId: "write",
      source: "Scouting",
      description: "Wolf tracks",
      date: "Autumn",
      reveal: {
        recipients: [
          {
            name: review.items[0].name,
            playerId: review.items[0].playerId,
            characterId: pc,
          },
        ],
        selection: {
          version: 0,
          level: "Surveyed",
          terrain: false,
          fields: false,
          inhabitants: false,
          sites: [],
          ways: [],
          destinations: [],
          note: "Wolf tracks",
        },
      },
    };
    const sent = await request("report", report);
    expect(sent.status, JSON.stringify(sent.data)).toBe(200);
    expect((await request("report", report)).status).toBe(200);
    expect((await view()).remembered).toHaveLength(1);
    expect((await queue()).items).toEqual([]);
    expect(
      db
        .prepare(
          "SELECT count(*) n FROM mail_messages WHERE source_kind='map.discovery'",
        )
        .get()?.n,
    ).toBe(1);
  });
  it("08.7b commits PC and troops only on site and releases both with one explicit DM report", async () => {
    await openWallet();
    const { db, request, player, move, local, facts } = await setup();
    expect(
      (
        await call("sheet.update", {
          sessionToken: player,
          characterId: pc,
          section: "basics",
          expectedRevision: 1,
          changes: fields,
          commandId: "ready",
        })
      ).status,
    ).toBe(200);
    db.exec(
      `INSERT INTO records(kind,id,character_id,updated_at,data) VALUES('retainer','guard','player-character','today','{"retainerId":"guard","type":"force","active":true,"name":"Company","roster":[{"soldierType":"Spears","men":20}]}')`,
    );
    const unit = { retainerId: "guard", soldierType: "Spears", men: 10 };
    const input = {
      ...cell,
      characterId: pc,
      visit: 1,
      operation: "start",
      personal: true,
      allocations: [unit],
      commandId: "start",
    };
    const start = (patch: Row = {}) =>
      request("scout", { ...input, ...patch }, player);
    expect((await start()).status).toBe(403);
    await move(0, cell);
    expect((await start({ allocations: [unit, unit] })).status).toBe(409);
    expect(
      (await start({ allocations: [{ ...unit, retainerId: "unknown" }] }))
        .status,
    ).toBe(409);
    const firstScout = await start();
    expect(firstScout.status, JSON.stringify(firstScout.data)).toBe(200);
    expect((await start()).status).toBe(200);
    const here = (await local(1)).data;
    expect(here.observed).toEqual([]);
    expect(here.remembered).toEqual([]);
    expect(here.forces[0].men).toBe(10);
    expect(here.orders).toHaveLength(1);
    // Even another character on the same login in the same place is separate.
    db.exec(
      "UPDATE characters SET player_id='player' WHERE id='other-character'",
    );
    expect((await move(0, cell, "place", other)).status).toBe(200);
    expect((await local(1, other)).data.orders).toBeUndefined();
    expect(
      (
        await start({
          characterId: other,
          operation: "end",
          orderId: here.orders[0].id,
          commandId: "wrong-pc",
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await start({
          cellKey: "3.4",
          personal: false,
          allocations: [{ ...unit, men: 20 }],
          commandId: "overbook",
        })
      ).status,
    ).toBe(409);
    expect((await facts()).data.orders).toEqual(here.orders);
    expect((await request("maps", {})).data.maps[0].scouts).toBe(1);
    expect((await move(1, town, "depart")).status).toBe(409);
    const report = {
      place: cell,
      orderId: here.orders[0].id,
      characterId: pc,
      commandId: "found",
      source: "Scouting",
      description: "Wolves",
      art: { terrain: "Pine forest" },
      date: "First day",
    };
    expect((await request("report", report, player)).status).toBe(403);
    expect((await request("report", { ...report, place: lake })).status).toBe(
      409,
    );
    expect((await request("report", report)).status).toBe(200);
    expect((await request("report", report)).status).toBe(200);
    const seen = (await local(1)).data;
    expect(seen.remembered).toHaveLength(1);
    expect(seen.remembered[0]).toMatchObject({
      kind: "scouting",
      terrain: "Pine forest",
      description: "Wolves",
    });
    expect(seen.orders).toBeUndefined();
    expect((await local(1, other)).data.remembered).toEqual([]);
    expect(seen.forces[0].men).toBe(20);
    for (const personal of [true, false]) {
      expect(
        (
          await start({
            personal,
            commandId: crypto.randomUUID(),
            allocations: personal ? [] : [unit],
          })
        ).status,
      ).toBe(200);
      const orderId = (await local(1)).data.orders[0].id;
      expect(
        (
          await start({
            operation: "end",
            orderId,
            commandId: crypto.randomUUID(),
          })
        ).status,
      ).toBe(200);
      expect(
        (
          await request("report", {
            ...report,
            orderId,
            commandId: crypto.randomUUID(),
          })
        ).status,
      ).toBe(409);
    }
    expect((await local(1)).data.remembered).toHaveLength(1);
    expect((await move(1, town, "depart")).status).toBe(200);
  });
  it("08.7 separates private drafts, preview and publication and preserves historic drawings", async () => {
    const { db, request, player, move, local, facts, save } = await setup();
    const change = (
      operation: string,
      expectedVersion: number,
      draft?: object,
      base = 0,
    ) =>
      request("editor.change", {
        hexId,
        expectedVersion,
        base,
        operation,
        draft,
      });
    const editor = () => request("editor", { hexId });
    expect((await request("maps", {}, player)).status).toBe(403);
    expect((await request("maps", {})).data.maps).toEqual([]);
    const preview = () => request("editor.preview", { hexId, characterId: pc });
    const draft = {
      cells: {
        "4.4": {
          terrain: "Plain",
          drawing: 4097,
          observable: true,
          notes: "Secret DM material",
          hexPopulation: 923,
          taxablePopulation: 617,
          suggestion: "Secret fort",
          proposed: "Fort",
        },
        "5.4": { terrain: "Marsh", drawing: 8, landmark: "Tomb" },
      },
    };
    for (const [action, args] of [
      ["editor", {}],
      [
        "editor.change",
        { expectedVersion: 0, base: 0, operation: "save", draft },
      ],
      ["editor.preview", { characterId: pc }],
    ] as const) {
      expect((await request(action, { hexId, ...args }, player)).status).toBe(
        403,
      );
    }
    expect((await preview()).data.present).toBe(false);
    expect((await move(0, cell)).status).toBe(200);
    expect((await editor()).data.version).toBe(0);
    expect((await change("save", 0, draft)).data.version).toBe(1);
    expect((await editor()).data.draft).toEqual(draft);
    const board = (sessionToken?: string) =>
      request(
        "local",
        {
          hexId,
          previewDraft: true,
          ...(sessionToken ? { characterId: pc, visit: 1 } : {}),
        },
        sessionToken,
      );
    const previewMap = (await board()).data;
    expect(previewMap.facts).toEqual([]);
    expect(previewMap.draftCells).toHaveLength(2);
    expect(previewMap.draftCells[0]).toMatchObject({
      terrain: "Plain",
      drawing: 4097,
    });
    expect(JSON.stringify(previewMap)).not.toMatch(
      /Secret|hexPopulation|taxablePopulation/,
    );
    const playerMap = await board(player);
    expect(playerMap.status).toBe(200);
    expect(playerMap.data.draftCells).toBeUndefined();
    expect(JSON.stringify(playerMap.data)).not.toMatch(
      /Secret|Plain|Marsh|Tomb/,
    );
    expect((await request("maps", {})).data.maps).toEqual([
      { hexId, draft: true, published: false },
    ]);
    expect((await preview()).data.allowed).toEqual(["4.4"]);
    expect((await local(1)).data.observed).toEqual([]);
    expect((await facts()).data.facts).toEqual([]);
    expect((await change("save", 0, draft)).status).toBe(409);
    expect((await change("publish", 1)).data.version).toBe(2);
    expect((await board()).data.draftCells).toBeUndefined();
    expect((await request("maps", {})).data.maps).toEqual([
      { hexId, draft: false, published: true },
    ]);
    expect((await change("publish", 1)).status).toBe(409);
    const result = await local(1);
    expect(result.data.observed).toEqual([
      {
        place: cell,
        description: "Plain · Fields · Road",
        activity: "",
        terrain: "Plain",
        drawing: 4097,
      },
    ]);
    expect(JSON.stringify(result.data)).not.toMatch(
      /Secret|Tomb|Fort|Marsh|notes|suggestion|hexPopulation|taxablePopulation/,
    );
    const w = (await editor()).data;
    expect(w.draft).toBeUndefined();
    expect(w.published.cells["4.4"].notes).toBe("Secret DM material");
    expect(w.published.cells["4.4"]).toMatchObject({
      hexPopulation: 923,
      taxablePopulation: 617,
    });
    expect((await facts()).data.facts).toHaveLength(2);
    draft.cells["4.4"].taxablePopulation = 0;
    expect((await change("save", 2, draft, w.base)).status).toBe(200);
    expect((await change("publish", 3, undefined, w.base)).status).toBe(200);
    expect((await editor()).data.base).toBe(w.base);
    expect((await editor()).data.published.cells["4.4"].taxablePopulation).toBe(
      0,
    );
    expect(db.prepare("select count(*) n from geo_sight_memory").get()?.n).toBe(
      1,
    );
    await move(1, lake);
    const current = (await facts()).data.facts.find(
      (f: any) => f.place.cellKey === "4.4",
    );
    expect(
      (await save(cell, "After clearing", true, current.version)).status,
    ).toBe(200);
    expect((await editor()).data.published.cells["4.4"].drawing).toBe(4097);
    expect((await local(2)).data.remembered[0]).toMatchObject({
      terrain: "Plain",
      drawing: 4097,
    });
  });
  it("08.7 validates drafts, rejects stale publication and supports discard without overwriting another change", async () => {
    const { request, save, facts } = await setup();
    const change = (
      operation: string,
      expectedVersion: number,
      draft?: object,
      base = 0,
    ) =>
      request("editor.change", {
        hexId,
        expectedVersion,
        base,
        operation,
        draft,
      });
    for (const cells of [
      { "0.0": {} },
      { "4.4": { drawing: 8192 } },
      { "4.4": { terrain: "fake" } },
      { "2.0": { observable: 1 } },
      { "4.4": { secret: true } },
      { "4.4": { hexPopulation: 3, taxablePopulation: 4 } },
      { "4.4": { hexPopulation: -1 } },
      { "4.4": { taxablePopulation: 0.25 } },
      { "4.4": { taxablePopulation: "1" } },
    ])
      expect((await change("save", 0, { cells })).status).toBe(400);
    expect(
      (
        await change("save", 0, {
          cells: {},
          reference: "data:text/html,hello",
        })
      ).status,
    ).toBe(400);
    expect(
      (await change("save", 0, { cells: { "4.4": { issue: "Missing" } } }))
        .status,
    ).toBe(200);
    expect((await change("publish", 1)).status).toBe(400);
    expect(
      (await change("save", 1, { cells: { "4.4": { terrain: "Forest" } } }))
        .status,
    ).toBe(200);
    await save(cell, "New record");
    expect((await change("publish", 2)).status).toBe(409);
    const w = (await request("editor", { hexId })).data;
    expect(w.stale).toBe(true);
    expect((await change("publish", 2, undefined, w.base)).status).toBe(409);
    expect((await change("discard", 2, undefined, w.base)).status).toBe(200);
    expect((await facts()).data.facts[0].description).toBe("New record");
    expect((await request("editor", { hexId })).data.draft).toBeUndefined();
  });
  it("08.6 only observes the destination at every address on a fully populated 61-cell map", async () => {
    const { db, move, facts, local, known } = await setup();
    db.exec(`INSERT INTO geo_local_maps(hex_id) VALUES('damocles/M4');
      INSERT INTO geo_sight_facts(hex_id,cell_key,actor_id,description,activity,observable,terrain,landmark)
      SELECT hex_id,cell_key,'dm','Description '||cell_key,'Current '||cell_key,1,'Forest','Tower'
      FROM geo_cells WHERE hex_id='damocles/M4';`);
    const rows = (await facts()).data.facts;
    expect(rows).toHaveLength(61);
    const keys: string[] = [];
    for (const { place } of rows) {
      const key = place.cellKey;
      expect((await move(keys.length, place)).status).toBe(200);
      const response = await local(keys.length + 1);
      expect(response.status).toBe(200);
      expect(response.data.observed).toEqual([
        {
          place,
          description: "Description " + key,
          activity: "Current " + key,
          terrain: "Forest",
          landmark: "Tower",
        },
      ]);
      expect(
        response.data.remembered.map((entry: any) => entry.place.cellKey),
      ).toEqual(keys);
      expect(JSON.stringify(response.data.remembered)).not.toContain(
        "Current ",
      );
      keys.unshift(key);
    }
    expect((await move(61, town)).status).toBe(200);
    expect((await local(61)).status).toBe(403);
    const accounts = (await known()).data.accounts;
    expect(accounts).toHaveLength(61);
    for (const entry of accounts)
      expect(Object.keys(entry).sort()).toEqual([
        "date",
        "description",
        "kind",
        "source",
      ]);
  }, 15000);

  // Invalidate permission after assembling the response but before release.
  // Exercise the real final session and visit check, including a return to
  // the same coordinates that would fool a simple hex equality test.
  for (const [name, change] of [
    [
      "reassignment",
      "UPDATE characters SET player_id='other' WHERE id='player-character'",
    ],
    ["archival", "UPDATE characters SET active=0 WHERE id='player-character'"],
    ["sign-out", "DELETE FROM sessions WHERE player_id='player'"],
    [
      "a different visit",
      `INSERT INTO geo_movements(character_id,version,actor_id,command_id,request_hash,operation,hex_id,cell_key)
        VALUES ('player-character',2,'dm','new-visit',hex(zeroblob(32)),'place','damocles/M4','4.4')`,
    ],
    [
      "withdrawing an observable fact",
      `INSERT INTO geo_sight_facts(hex_id,cell_key,actor_id,description,activity,observable)
        VALUES ('damocles/M4','4.4','dm','Hidden state','',0)`,
    ],
  ]) {
    it("08.6 blocks a local response after " + name, async () => {
      const { db, save, move, local } = await setup();
      expect((await save(cell, "Private view")).status).toBe(200);
      expect((await move(0, cell)).status).toBe(200);
      expect((await local(1)).data.observed[0].description).toBe(
        "Private view",
      );
      race(() => db.exec(change));
      const blocked = await local(1);
      expect(blocked.status).toBe(403);
      expect(JSON.stringify(blocked.data)).not.toMatch(
        /Private view|Smoke rising|observed|remembered|scouted/,
      );
    });
  }
  it("08.5 reveals only ground on a precise visit and remembers it after departure", async () => {
    const { move, local, request, facts } = await setup();
    const write = (terrain: string, expectedVersion = 0) =>
      request("fact", {
        place: cell,
        description: "Secret bandits",
        terrain,
        landmark: "Dungeon",
        observable: false,
        activity: "A hidden wagon",
        expectedVersion,
      });
    expect((await write("Forest")).status).toBe(200);
    await move(0, { hexId });
    expect((await local(1)).data.remembered).toEqual([]);
    await move(1, cell);
    const visit = (await local(2)).data;
    expect(visit.remembered).toMatchObject([
      { terrain: "Forest", source: "Visit", description: "Forest" },
    ]);
    expect(JSON.stringify(visit)).not.toMatch(/Dungeon|bandits|wagon/);
    await move(2, lake);
    expect(
      (await write("Hills", (await facts()).data.facts[0].version)).status,
    ).toBe(200);
    const later = (await local(3)).data;
    expect(later.remembered).toMatchObject([{ terrain: "Forest" }]);
    expect(JSON.stringify(later)).not.toMatch(/Hills|Dungeon|bandits|wagon/);
    await move(3, cell);
    expect((await local(4)).data.remembered[0].terrain).toBe("Hills");
  });
  it("08.5 keeps the observed terrain and never reads the current hidden landmark into a memory", async () => {
    const { request, move, local, known, facts } = await setup();
    const write = (art: object, expectedVersion = 0, observable = true) =>
      request("fact", {
        place: cell,
        description: "Oak wood",
        activity: "Lumberjacks",
        expectedVersion,
        observable,
        ...art,
      });
    expect((await write({ terrain: "Invalid" })).status).toBe(400);
    expect((await write({ landmark: 42 })).status).toBe(400);
    expect((await write({ place: town, landmark: "Town" })).status).toBe(400);
    const before = { terrain: "Forest", landmark: "Keep" };
    expect((await write(before)).status).toBe(200);
    await move(0, cell);
    expect((await local(1)).data.observed[0]).toMatchObject(before);
    const version = (await facts()).data.facts[0].version;
    expect(
      (await write({ terrain: "Plain", landmark: "Dungeon" }, version, false))
        .status,
    ).toBe(200);
    const seen = (await local(1)).data;
    expect(seen.observed).toEqual([]);
    expect(seen.remembered[0]).toMatchObject(before);
    expect(JSON.stringify(seen)).not.toMatch(/Dungeon|Lumberjacks|Plain/);
    expect(JSON.stringify((await known()).data)).not.toMatch(
      /terrain|landmark|4\.4/,
    );
  });
  it("08.7a separates settlement labels, scout snapshots and individual discoveries", async () => {
    const { db, move, request, local, known, player } = await setup();
    await move(0, cell);
    db.exec(`INSERT INTO territories(id,character_id,active,data) VALUES('domain','player-character',1,'{}');
    INSERT INTO geo_territories VALUES ('domain','damocles/M4');`);
    const publish = async (camp: boolean) => {
      const { base, version } = (await request("editor", { hexId })).data;
      const change = (
        operation: string,
        expectedVersion: number,
        draft?: object,
      ) =>
        request("editor.change", {
          hexId,
          base,
          expectedVersion,
          operation,
          draft,
        });
      const map = {
        cells: {
          "4.4": {
            terrain: "Forest",
            observable: true,
            drawing: 65,
            ...(camp
              ? {
                  landmark: "Camp",
                  siteName: "Market camp",
                  inhabitants: "Merchants and wolves",
                  sites: [
                    {
                      landmark: "Dungeon",
                      siteName: "Vault of Ash",
                      access: "scout",
                    },
                    {
                      landmark: "Dungeon",
                      siteName: "Hidden Tower",
                      access: "private",
                    },
                  ],
                }
              : {}),
            notes: "Referee only",
          },
          "2.0": {
            terrain: "Plain",
            landmark: "Village",
            siteName: "Orchard",
            activity: "Hidden activity",
            description: "Hidden details",
            inhabitants: "Bandits",
          },
          "3.4": {
            terrain: "Pond",
            landmark: "Castle",
            ruled: true,
            siteName: "Raven Hall",
          },
          "2.2": {
            terrain: "Plain",
            landmark: "Tower",
            ruled: false,
            siteName: "Deserted",
          },
          "3.2": { terrain: "Plain", landmark: "Hamlet", siteName: "Windmill" },
        },
      };
      expect((await change("save", version, map)).status).toBe(200);
      expect((await change("publish", version + 1)).status).toBe(200);
    };
    await publish(true);
    const before = (await local(1)).data;
    expect(before.charted.map((c: Row) => c.description).sort()).toEqual([
      "Castle · Raven Hall",
      "Village · Orchard",
    ]);
    expect(before.observed[0].terrain).toBe("Forest");
    expect(JSON.stringify(before)).not.toMatch(
      /market|camp|wolves|merchants|referee|hidden|bandits|deserted|windmill/i,
    );
    db.exec(`INSERT INTO records(kind,id,character_id,territory_id,updated_at,data) VALUES('scouting','trip','player-character','domain','today','{"hexNumber":"4.4","status":"pending"}');
    UPDATE records SET data=json_set(data,'$.status','completed') WHERE id='trip';`);
    expect(JSON.stringify((await local(1)).data)).not.toContain("wolves");
    await publish(false);
    db.exec(
      `UPDATE records SET data=json_set(data,'$.resultsViewedAt','today') WHERE id='trip';`,
    );
    const after = (await local(1)).data;
    expect(
      after.remembered.find((m: Row) => m.kind === "scouting"),
    ).toMatchObject({
      landmark: "Camp",
      description:
        "Forest · Camp · Market camp · Ruins · Road E to 5.4 · River E to 5.4 · Merchants and wolves",
    });
    expect(JSON.stringify(after)).not.toMatch(
      /Referee|Hidden|Bandits|Deserted|Dungeon|Vault of Ash/,
    );
    const facts = (await request("local", { hexId })).data.facts;
    expect(facts.find((f: Row) => f.place.cellKey === "4.4")).toMatchObject({
      terrain: "Forest",
      drawing: 65,
    });
    expect(JSON.stringify(facts)).not.toContain("Market camp");
    const report = {
      characterId: pc,
      commandId: "story",
      place: { hexId, cellKey: "2.2" },
      date: "Midsummer",
      source: "At the table",
      description: "Old watch",
      art: { terrain: "Plain", landmark: "Tower" },
    };
    expect((await request("report", report, player)).status).toBe(403);
    expect(
      (await request("report", { ...report, art: { secret: "no" } })).status,
    ).toBe(400);
    expect((await request("report", report)).status).toBe(200);
    expect(
      (await local(1)).data.remembered.find((m: Row) => m.kind === "report"),
    ).toMatchObject({ landmark: "Tower", description: "Old watch" });
    await move(1, town);
    expect((await local(1)).status).toBe(403);
    const remote = JSON.stringify((await known()).data);
    expect(remote).toContain("Old watch");
    expect(remote).not.toMatch(/Tower|Orchard|Raven Hall|2\.2/);
  });
  it("08.11 inventories old reports without opening them and keeps reviewed memories private and repeatable", async () => {
    const { db, request, player, local, move, known } = await setup();
    db.exec(`INSERT INTO territories(id,character_id,active,data) VALUES
      ('legacy','player-character',1,'{"name":"Pine Vale","hexNumber":"M4"}'),
      ('rival','other-character',1,'{"name":"Island","hexNumber":"M4"}');
      INSERT INTO records(kind,id,character_id,territory_id,updated_at,hex_key,data) VALUES
      ('hex','original','player-character','legacy','then','2','{"hexNumber":"2.0","inhabitants":"Secret current card"}'),
      ('hex','manual','player-character','legacy','then','3.4','{"hexNumber":"3.4","dmRevealed":true}'),
      ('hex','center','player-character','legacy','then','4.4','{"hexNumber":"4.4"}');`);
    const opened = "2025-03-01",
      territoryId = "legacy",
      characterId = pc;
    const add = db.prepare(
      "INSERT INTO records(kind,id,character_id,territory_id,updated_at,data) VALUES('scouting',?,'player-character','legacy','then',?)",
    );
    for (const [id, key, status, viewed] of [
      ["first", "2", "completed", opened],
      ["again", "2.0", "completed", opened],
      ["pending", "5.4", "completed", ""],
      ["failure", "4.4", "failed", opened],
      ["lost", "0.0", "completed", opened],
      ["alias", "6.4", "completed", opened],
      ["no-card", "3.5", "completed", opened],
    ])
      add.run(
        id,
        JSON.stringify({
          missionId: id,
          characterId: id === "alias" ? "old-id" : pc,
          hexNumber: key,
          resultsViewedAt: viewed,
          status,
          missionOutcome: "Secret result",
        }),
      );
    const inventory = () => request("legacy", {});
    const original = () =>
      db
        .prepare(
          "SELECT * FROM records WHERE territory_id='legacy' ORDER BY id",
        )
        .all();
    const snapshot = original();
    const link = { territoryId, characterId, hexId, label: "M4" };
    expect((await request("legacy", {}, player)).status).toBe(403);
    expect((await request("linkTerritory", link, player)).status).toBe(403);
    const dry = (await inventory()).data;
    expect(
      dry.territories.find((t: Row) => t.territoryId === territoryId).problem,
    ).toBe("Competing claims");
    expect(JSON.stringify(dry)).not.toMatch(/Secret current|Secret result/);
    expect(original()).toEqual(snapshot);
    expect((await request("linkTerritory", link)).status).toBe(200);
    expect((await request("linkTerritory", link)).status).toBe(200);
    expect(
      (await request("linkTerritory", { ...link, hexId: "damocles/F5" }))
        .status,
    ).toBe(409);
    expect(
      (
        await request("linkTerritory", {
          ...link,
          territoryId: "rival",
          characterId: other,
        })
      ).status,
    ).toBe(409);
    const rows = (await inventory()).data.rows;
    const record = (id: string) => rows.find((r: Row) => r.id === id);
    expect(record("pending").state).toBe("Pending");
    expect(record("failure").state).toBe("Failed");
    expect(record("lost").state).toBe("Check");
    expect(record("alias").issue).toMatch(/alias/);
    expect(record("no-card").issue).toMatch(/No old card/);
    expect(record("manual")).toMatchObject({
      manual: true,
      previouslyVisible: true,
    });
    expect(record("center")).toMatchObject({
      center: true,
      previouslyVisible: true,
    });
    expect(record("first")).toMatchObject({ cellKey: "2.0", state: "Opened" });
    const claims = async (id = pc) =>
      request("holdings", { characterId: id }, player);
    const owned = (await claims()).data.holdings.find(
      (h: Row) => h.territoryId === territoryId,
    );
    expect(new Set(owned.cells).size).toBe(61);
    expect(owned.cells).toContain("2.0");
    expect((await local(0)).status).toBe(403);
    db.exec(
      "UPDATE characters SET player_id='player' WHERE id='other-character'",
    );
    expect((await claims(other)).data.holdings).toEqual([]);
    const report = {
      territoryId,
      characterId,
      hexId,
      cellKey: "2.0",
      mission: "first",
      opened,
      source: "Patrol",
      date: "First spring",
      description: "Wolf tracks near ruins",
      terrain: "Forest",
      landmark: "Ruins",
    };
    const approve = (patch: Row = {}) =>
      request("legacyReport", { ...report, ...patch });
    expect((await request("legacyReport", report, player)).status).toBe(403);
    for (const patch of [
      { mission: "pending", cellKey: "5.4" },
      { mission: "failure", cellKey: "4.4" },
      { opened: "yesterday" },
      { characterId: other },
      { cellKey: "4.4" },
      { mission: "alias", cellKey: "6.4" },
    ])
      expect((await approve(patch)).status).toBe(409);
    for (const patch of [
      { landmark: "Dungeon" },
      { description: "13 goblins" },
      { description: "A dungeon" },
      { source: "Hidden dungeon" },
    ])
      expect((await approve(patch)).status).toBe(400);
    expect((await approve()).status).toBe(200);
    expect((await approve()).status).toBe(200);
    expect((await approve({ description: "Replacement" })).status).toBe(409);
    expect((await known()).data.accounts).toHaveLength(1);
    expect((await known(other)).data.accounts).toHaveLength(0);
    expect((await move(0, cell)).status).toBe(200);
    const view = (await local(1)).data;
    expect(view.scouted).toEqual(["2.0", "3.5"]);
    expect(view.scoutedDates).toEqual({ "2.0": opened, "3.5": opened });
    expect(view.remembered).toHaveLength(1);
    expect(view.remembered[0]).toMatchObject({
      place: { hexId, cellKey: "2.0" },
      date: "First spring",
      description: report.description,
      source: "Patrol",
      landmark: "Ruins",
      terrain: "Forest",
    });
    expect(JSON.stringify(view)).not.toContain("Secret");
    expect(original()).toEqual(snapshot);
    race(() => db.exec("UPDATE territories SET active=0 WHERE id='legacy'"));
    expect((await claims()).status).toBe(403);
    expect((await claims()).data.holdings).toEqual([]);
    expect((await known()).data.accounts).toHaveLength(1);
  });

  it("08.5 carries only viewed, linked scouting coordinates for the present PC", async () => {
    const { db, move, local, known } = await setup();
    await move(0, cell);
    db.exec(`INSERT INTO territories(id,character_id,active,data) VALUES('domain','player-character',1,'{}'),('unlinked','player-character',1,'{}'),('theirs','other-character',1,'{}');
    INSERT INTO geo_territories VALUES ('domain','damocles/M4'),('theirs','damocles/M4');`);
    const insert = db.prepare(
      "INSERT INTO records(kind,id,character_id,territory_id,updated_at,data) VALUES('scouting',?,?,?,'today',?)",
    );
    for (const [
      index,
      [
        hexNumber,
        territory = "domain",
        status = "completed",
        resultsViewedAt = "2025-01-01",
      ],
    ] of [
      ["2"],
      ["2.0"],
      ["6.4"],
      ["0.0"],
      ["1.4", "domain", "completed", ""],
      ["5.3", "unlinked"],
      ["3.3", "theirs"],
      ["7.3", "domain", "pending"],
    ].entries()) {
      insert.run(
        "old" + index,
        territory === "theirs" ? other : pc,
        territory,
        JSON.stringify({
          hexNumber,
          status,
          resultsViewedAt,
          encounteredInhabitants: "Secret",
        }),
      );
    }
    const view = (await local(1)).data;
    expect(view.scouted).toEqual(["2.0", "6.4"]);
    expect(view.observed).toEqual([]);
    expect(JSON.stringify(view)).not.toContain("Secret");
    await move(1, lake);
    expect((await local(1)).status).toBe(409);
    expect((await known()).data).not.toHaveProperty("scouted");
    await move(2, town);
    expect((await local(2)).status).toBe(403);
    expect(
      db
        .prepare(
          "SELECT count(*) n FROM records WHERE kind='scouting' AND id GLOB 'old*'",
        )
        .get()?.n,
    ).toBe(8);
  });
  it("08.4 returns exact sights only, without hidden names, neighboring cells or a sibling PC's memory", async () => {
    const { db, save, move, known, local, player, request, facts } =
      await setup();
    expect((await request("local", { hexId }, player)).status).toBe(400);
    expect((await local(0)).status).toBe(403);
    expect((await known(other)).status).toBe(403);
    db.exec(
      "UPDATE characters SET player_id='player' WHERE id='other-character'",
    );
    expect((await save(cell, "Intact keep")).status).toBe(200);
    expect((await save(lake, "Lake")).status).toBe(200);
    expect(
      (await save({ hexId, cellKey: "4.3" }, "Hidden camp", false)).status,
    ).toBe(200);
    expect((await facts()).data.facts).toHaveLength(3);
    await move(0, cell);
    await move(0, lake, "place", other);
    expect((await local(1)).data).toEqual({
      ok: true,
      role: "player",
      mapped: false,
      hexId,
      characterId: pc,
      visit: 1,
      observed: [
        { place: cell, description: "Intact keep", activity: "Smoke rising" },
      ],
      remembered: [],
    });
    expect((await local(1, other)).data.observed[0].description).toBe("Lake");
    expect(JSON.stringify((await known(other)).data)).not.toMatch(
      /keep|Hidden|Smoke|4\.4/,
    );
    await move(1, { hexId, cellKey: "4.3" });
    expect((await local(2)).data.observed).toEqual([]);
    expect(JSON.stringify((await local(2)).data)).not.toContain("Hidden camp");
    expect((await local(1)).status).toBe(409);
    expect(
      (
        await request(
          "fact",
          {
            place: cell,
            description: "Fake",
            observable: true,
            expectedVersion: 0,
            activity: "",
          },
          player,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await request(
          "visibility",
          {
            characterId: pc,
            hexId,
            visit: 2,
            factId: 1,
            enabled: true,
            expectedVersion: 0,
          },
          player,
        )
      ).status,
    ).toBe(403);
    expect((await save({ hexId }, "Invalid")).status).toBe(400);
    expect((await save({ ...cell, cellKey: "0.0" }, "Invalid")).status).toBe(
      400,
    );
    expect((await save({ ...town, siteId: "hidden" }, "Invalid")).status).toBe(
      400,
    );
  });
  it("08.4 departure preserves a dated account without activity, and arrival reveals only that settlement", async () => {
    const { request, player, db, save, move, local, known, facts } =
      await setup();
    expect(
      (
        await call("sheet.update", {
          sessionToken: player,
          characterId: pc,
          section: "basics",
          expectedRevision: 1,
          changes: fields,
          commandId: "ready",
        })
      ).status,
    ).toBe(200);
    await move(0, cell);
    await save(cell, "Intact keep");
    const version = (await facts()).data.facts[0].version;
    expect((await save(cell, "Stale", true, 0)).status).toBe(409);
    expect((await save(cell, "Rebuilt", true, version)).status).toBe(200);
    await save(town, "Busy market");
    await save({ hexId: town.hexId, cellKey: "4.4" }, "Outside the gates");
    expect((await move(1, town, "depart")).status).toBe(200);
    expect((await local(1)).status).toBe(403);
    expect((await local(2)).status).toBe(403);
    expect((await local(2, pc, town.hexId)).status).toBe(403);
    // The DM can prepare the destination during travel. The PC only
    // observes the settlement upon arrival.
    expect(
      (await save({ hexId: town.hexId, cellKey: "3.3" }, "Unseen woods"))
        .status,
    ).toBe(200);
    expect((await known(pc, town.hexId)).data.accounts).toEqual([]);
    const before = (await known()).data;
    expect(before.accounts).toEqual([
      {
        description: "Rebuilt",
        kind: "observation",
        source: "Firsthand observation",
        date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      },
    ]);
    await save(
      cell,
      "Razed",
      true,
      (await facts()).data.facts[0].version,
      "Raid in progress",
    );
    expect((await known()).data).toEqual(before);
    expect((await move(2, undefined, "arrive")).status).toBe(200);
    expect((await local(3, pc, town.hexId)).data.observed).toEqual([
      { place: town, description: "Busy market", activity: "Smoke rising" },
    ]);
    expect(
      (await request("local", { characterId: pc, hexId: town.hexId, visit: 3 }))
        .status,
    ).toBe(409);
    expect(
      db.prepare("SELECT count(*) AS n FROM geo_sight_memory").get()?.n,
    ).toBe(3);
  });
  it("08.4 regional-only placement grants explicit observation for one visit and revokes a racing read", async () => {
    const { db, grant, local, move, save, known, facts } = await setup();
    await save(cell, "Gate");
    await save(lake, "Concealed", false);
    await move(0, { hexId });
    expect((await local(1)).data.observed).toEqual([]);
    const options = (await facts(1)).data.facts;
    const gate = options.find((f: any) => f.observable).version;
    expect(
      (await grant(options.find((f: any) => !f.observable).version)).status,
    ).toBe(409);
    expect((await grant(gate)).status).toBe(200);
    expect((await grant(gate)).status).toBe(409);
    expect((await local(1)).data.observed).toHaveLength(1);
    const choice = async () =>
      (await facts(1)).data.facts.find((f: any) => f.observable).choice.version;
    expect((await grant(gate, false, await choice())).status).toBe(200);
    expect((await local(1)).data.observed).toEqual([]);
    expect((await grant(gate, true, await choice())).status).toBe(200);
    race(() =>
      db
        .prepare(
          "INSERT INTO geo_sight_grants(character_id,visit,fact_id,actor_id,enabled) VALUES(?,1,?,'dm',0)",
        )
        .run(pc, gate),
    );
    const blocked = await local(1);
    expect(blocked.status).toBe(403);
    expect(JSON.stringify(blocked.data)).not.toContain("Smoke");
    expect((await grant(gate, true, await choice())).status).toBe(200);
    await move(1, town);
    await move(2, { hexId });
    expect((await local(3)).data.observed).toEqual([]);
    expect((await known()).data.accounts[0].description).toBe("Gate");
    expect((await grant(gate)).status).toBe(409);
    await move(3, lake);
    expect((await grant(gate, true, 0, 4)).status).toBe(409);
  });
  it("08.4 DM reports are individual, repeat-safe and independent of the current truth and physical access", async () => {
    const { db, dm, player, save, known, local, request } = await setup();
    await save(cell, "Hidden fact", false);
    const input = {
      characterId: pc,
      place: cell,
      description: "A rumor",
      source: "Ferryman",
      date: "6 Highsummer",
      commandId: "report-one",
    };
    expect((await request("report", input, player)).status).toBe(403);
    expect((await request("report", input)).status).toBe(200);
    expect((await request("report", input)).status).toBe(200);
    expect(
      (await request("report", { ...input, description: "Changed" })).status,
    ).toBe(409);
    const requestHash = await commandHash({ action: "world.report", ...input });
    expect(
      (
        await call("recovery.check", {
          sessionToken: dm,
          characterId: pc,
          originalAction: "world.report",
          reference: input.commandId,
          requestHash,
        })
      ).data.confirmed,
    ).toBe(true);
    expect((await known()).data.accounts).toEqual([
      {
        kind: "report",
        description: "A rumor",
        source: "Ferryman",
        date: "6 Highsummer",
      },
    ]);
    expect((await local(0)).status).toBe(403);
    expect(
      db.prepare("SELECT count(*) AS n FROM geo_sight_memory").get()?.n,
    ).toBe(1);
    const latest = (await request("local", { hexId })).data.facts[0].version;
    await save(cell, "Visible keep", true, latest);
    await request("move", {
      characterId: pc,
      operation: "place",
      target: cell,
      commandId: "arrive",
      expectedVersion: 0,
    });
    expect((await known()).data.accounts.map((r: any) => r.kind)).toEqual([
      "observation",
      "report",
    ]);
    expect((await local(1)).data.remembered[0].description).toBe("A rumor");
    race(() =>
      db.exec(
        "UPDATE characters SET player_id='other' WHERE id='player-character'",
      ),
    );
    expect((await known()).status).toBe(403);
  });
}
