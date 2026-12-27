import { afterEach, expect, it, vi } from "vitest";
import { createMockBootstrap } from "../src/app/mockData";
import { validateResponse } from "../src/app/validation";
import { requestCampaign } from "../src/app/transport";
import { demoRequest, getDemoBootstrap } from "../src/app/demoApi";
import { appStorage } from "../src/app/storage";
const data = createMockBootstrap();
const characterId = data.selectedCharacterId;
const request = (
  action: string,
  payload: Record<string, unknown>,
  result: unknown,
) =>
  requestCampaign(
    "https://campaign.example.test/",
    {
      method: "POST",
      body: JSON.stringify({ action, characterId, ...payload }),
    },
    vi.fn().mockResolvedValue(Response.json(result)),
  );
afterEach(() => {
  appStorage.clear();
  vi.unstubAllEnvs();
});

it("06.6 rejects misdirected balances, duplicate funds and mismatched treasury receipts", () => {
  const balance = { pp: 0, gp: 7, sp: 0, cp: 0 };
  const t = {
    accountId: "fund",
    territoryId: "keep",
    name: "Keep",
    balance,
    total: 1,
    revision: 1,
  };
  const w = {
    accountId: "purse",
    characterId: "ada",
    playerId: "player",
    name: "Ada",
    playerName: "Lee",
    balance: null,
    version: 0,
    total: 0,
    openObligations: 0,
    treasuries: [t],
  };
  const check = (changes: object) =>
    validateResponse(
      "finance.wallets",
      { ok: true, wallets: [{ ...w, ...changes }] },
      "ada",
      { characterId: "ada" },
    );
  expect(() => check({})).not.toThrow();
  for (const change of [
    { characterId: "other" },
    { openObligations: -1 },
    { treasuries: [t, t] },
    { treasuries: [{ ...t, balance: { ...balance, gp: -1 } }] },
  ])
    expect(() => check(change)).toThrow();
  const receipt = (changes: object) =>
    validateResponse(
      "finance.adjustTreasury",
      {
        ok: true,
        characterId: "ada",
        treasuryAccountId: "fund",
        revision: 2,
        operationId: "paid",
        ...changes,
      },
      "ada",
      { treasuryAccountId: "fund", revision: 1 },
    );
  expect(() => receipt({})).not.toThrow();
  for (const change of [
    { characterId: "other" },
    { treasuryAccountId: "purse" },
    { revision: 1 },
  ])
    expect(() => receipt(change)).toThrow();
});

it("04.11 rejects malformed timers or adjustments before the sheet uses them", async () => {
  const entry = {
    id: "c",
    name: "Slowed",
    source: "Spell",
    by: "dm",
    start: 100,
    until: 200,
    ended: null,
    scope: "",
    notes: "",
    blocks: false,
    category: "Spell",
    adjustments: [{ target: "attack", mode: "add", value: -2 }],
  };
  const read = (change: object) =>
    request(
      "conditions.read",
      {},
      {
        ok: true,
        characterId,
        now: 150,
        revision: 1,
        sheetRevision: 1,
        entries: [{ ...entry, ...change }],
      },
    );
  expect(await (await read({})).json()).toMatchObject({ revision: 1 });
  for (const change of [
    { until: 100 },
    { adjustments: [null] },
    { adjustments: [{ target: "attack", mode: "add", value: "2" }] },
    { scope: 12 },
  ])
    await expect(read(change)).rejects.toMatchObject({ code: "validation" });
});

it.each([
  "auth.login",
  "auth.password.change",
  "auth.register",
  "auth.recovery.question",
  "character.create",
  "character.register",
  "character.availability",
  "sheet.read",
  "sheet.update",
  "sheet.review",
  "sheet.inbox",
  "gear.read",
  "magic.read",
  "magic.change",
  "progress.read",
  "progress.change",
  "conditions.read",
  "conditions.change",
  "gear.change",
  "character.update",
  "character.delete",
  "transaction.create",
  "transaction.delete",
  "recurring.create",
  "recurring.update",
  "recurring.cancel",
  "retainer.create",
  "retainer.update",
  "retainer.delete",
  "journal.create",
  "journal.update",
  "journal.delete",
  "territory.delete",
  "wallet.backup.load",
  "wallet.backup.save",
  "tab.push",
  "campaign.update",
  "discord.webhook.update",
  "journal.discord.send",
])("rejects an incomplete successful %s response", (action) => {
  expect(() => validateResponse(action, { ok: true }, characterId)).toThrow();
});

it("rejects another character's backup even when its schedules are empty", async () => {
  await expect(
    request(
      "wallet.backup.load",
      {},
      {
        ok: true,
        characterId: "other-character",
        backedUpAt: "2026-10-14",
        transactions: [
          {
            id: 1,
            kind: "income",
            label: "Savings",
            coins: { pp: 0, gp: 999, sp: 0, cp: 0 },
          },
        ],
        recurringExpenses: [],
      },
    ),
  ).rejects.toMatchObject({ code: "validation" });
});
it("accepts a valid backup with legacy transactions lacking characterId", async () => {
  expect(
    (
      await request(
        "wallet.backup.load",
        {},
        {
          ok: true,
          characterId,
          backedUpAt: "2026-10-14",
          transactions: [
            {
              id: 1,
              kind: "income",
              label: "Savings",
              coins: { pp: 0, gp: 10, sp: 0, cp: 0 },
            },
          ],
          recurringExpenses: [],
        },
      )
    ).ok,
  ).toBe(true);
});
it.each([
  ["journal.update", { entryId: "expected-entry" }, { entry: data.journal[0] }],
  [
    "retainer.update",
    { retainerId: "expected-retainer" },
    { retainer: data.retainers[0], schedule: null },
  ],
  [
    "territory.fields.update",
    { hexId: "expected-hex" },
    { hex: data.territoryHexes[0] },
  ],
  [
    "character.update",
    { characterId: "expected-character" },
    { character: data.characters[0] },
  ],
])(
  "rejects a wrong-record %s acknowledgement",
  async (action, payload, records) => {
    await expect(
      request(action, payload, { ok: true, ...records }),
    ).rejects.toMatchObject({ code: "validation" });
  },
);
it.each([
  ["journal.delete", { entryId: "expected" }, { deletedEntryId: "other" }],
  ["retainer.delete", { retainerId: "expected" }, { retainerId: "other" }],
  [
    "character.delete",
    { characterId: "expected" },
    { deletedCharacterId: "other" },
  ],
])(
  "rejects a wrong-record %s deletion acknowledgement",
  async (action, payload, fields) => {
    await expect(
      request(action, payload, { ok: true, ...fields }),
    ).rejects.toMatchObject({ code: "validation" });
  },
);
it("accepts correctly matched updates and deletions", async () => {
  const entry = data.journal[0];
  expect(
    (
      await request(
        "journal.update",
        { entryId: entry.entryId },
        { ok: true, entry },
      )
    ).ok,
  ).toBe(true);
  expect(
    (
      await request(
        "journal.delete",
        { entryId: entry.entryId },
        { ok: true, deletedEntryId: entry.entryId },
      )
    ).ok,
  ).toBe(true);
});
it("rejects partial journal records even with matching IDs", async () => {
  await expect(
    request(
      "journal.update",
      { entryId: "entry" },
      { ok: true, entry: { entryId: "entry", characterId } },
    ),
  ).rejects.toMatchObject({ code: "validation" });
});
it("validates both login branches and the signed-in player", async () => {
  expect(
    (
      await request(
        "auth.login",
        { playerId: data.currentPlayer.playerId },
        {
          ok: true,
          mustChangePassword: false,
          sessionToken: "token",
          currentPlayer: data.currentPlayer,
          players: data.players,
          characters: data.characters,
        },
      )
    ).ok,
  ).toBe(true);
  expect(
    (
      await request(
        "auth.login",
        {},
        {
          ok: true,
          mustChangePassword: true,
          passwordChangeToken: "change-token",
        },
      )
    ).ok,
  ).toBe(true);
  // Login may omit roster lists; the normal account refresh loads them later.
  expect(
    (
      await request(
        "auth.login",
        { playerId: data.currentPlayer.playerId },
        {
          ok: true,
          mustChangePassword: false,
          sessionToken: "token",
          currentPlayer: data.currentPlayer,
        },
      )
    ).ok,
  ).toBe(true);
  await expect(
    request(
      "auth.login",
      { playerId: "someone-else" },
      {
        ok: true,
        mustChangePassword: false,
        sessionToken: "token",
        currentPlayer: data.currentPlayer,
        players: data.players,
        characters: data.characters,
      },
    ),
  ).rejects.toMatchObject({ code: "validation" });
});
it("checks the returned account email when no player ID was selected", async () => {
  const response = {
    ok: true,
    mustChangePassword: false,
    sessionToken: "token",
    currentPlayer: { ...data.currentPlayer, email: "player@example.test" },
  };
  expect(
    (await request("auth.login", { email: " PLAYER@EXAMPLE.TEST " }, response))
      .ok,
  ).toBe(true);
  await expect(
    request("auth.login", { email: "other@example.test" }, response),
  ).rejects.toMatchObject({ code: "validation" });
  await expect(
    request(
      "auth.login",
      { email: "player@example.test" },
      {
        ...response,
        currentPlayer: data.currentPlayer,
      },
    ),
  ).rejects.toMatchObject({ code: "validation" });
});
it("does not save a session from an incomplete password-change response", async () => {
  vi.stubEnv("VITE_DEMO_MODE", "false");
  vi.stubEnv("VITE_APPS_SCRIPT_URL", "https://campaign.example.test/");
  vi.resetModules();
  vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ ok: true }));
  const api = await import("../src/google-sheets-api");
  await expect(
    api.changeInitialPassword({
      passwordChangeToken: "change-token",
      newPassword: "new",
      recoveryQuestion: "Question",
      recoveryAnswer: "Answer",
    }),
  ).rejects.toMatchObject({ code: "validation" });
  expect(api.getSessionToken()).toBe("");
});
it.each(["journal", "retainer"])(
  "demo rejects a stale %s update and delete without changing the record",
  async (kind) => {
    const before = getDemoBootstrap();
    const record = kind === "journal" ? before.journal[0] : before.retainers[0];
    const payload =
      kind === "journal"
        ? {
            entryId: before.journal[0].entryId,
            title: "Overwrite",
            category: "",
            notes: "Overwrite",
          }
        : { retainerId: before.retainers[0].retainerId, name: "Overwrite" };
    for (const verb of ["update", "delete"]) {
      const result = await demoRequest("https://demo.invalid/sheets", {
        method: "POST",
        body: JSON.stringify({
          action: `${kind}.${verb}`,
          characterId: before.selectedCharacterId,
          expectedUpdatedAt: "stale-version",
          ...payload,
        }),
      });
      expect(await result.json()).toMatchObject({
        ok: false,
        error: expect.stringContaining("Conflict"),
      });
    }
    const after = getDemoBootstrap();
    expect(kind === "journal" ? after.journal[0] : after.retainers[0]).toEqual(
      record,
    );
  },
);
it("demo accepts a matching version then rejects a second edit using the previous version", async () => {
  const before = getDemoBootstrap();
  const entry = before.journal[0];
  const payload = {
    action: "journal.update",
    characterId: before.selectedCharacterId,
    entryId: entry.entryId,
    expectedUpdatedAt: entry.updatedAt,
    title: "Updated",
    category: entry.category,
    notes: entry.notes,
  };
  const send = () =>
    demoRequest("https://demo.invalid/sheets", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  expect(await (await send()).json()).toMatchObject({
    ok: true,
    entry: { title: "Updated" },
  });
  expect(await (await send()).json()).toMatchObject({
    ok: false,
    error: expect.stringContaining("Conflict"),
  });
});
