import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import worker, { type Env } from "../index";
import { campaignDay, nextCivilDay } from "../../shared/worldClock";
// @ts-expect-error The importer is a Node CLI module.
import { convertWorkbook } from "../../scripts/import-workbook.mjs";
// @ts-expect-error Synthetic fixture shared with the CLI seed.
import { fixtureSheets } from "../../scripts/d1-fixture.mjs";

let sqlite: DatabaseSync, env: Env;

function statement(sql: string, args: any[] = []): any {
  return {
    bind: (...values: any[]) => statement(sql, values),
    first: async () => sqlite.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
    run: async () => {
      if (/\bRETURNING\b|^\s*SELECT\b/i.test(sql)) {
        const results = sqlite.prepare(sql).all(...args);
        return { success: true, results, meta: { changes: results.length } };
      }
      const result = sqlite.prepare(sql).run(...args);
      return { success: true, meta: { changes: Number(result.changes) } };
    },
  };
}

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync("worker/migrations")
    .filter((file) => file.endsWith(".sql"))
    .sort())
    sqlite.exec(readFileSync(`worker/migrations/${file}`, "utf8"));
  const imported = convertWorkbook(fixtureSheets());
  expect(imported.errors).toEqual([]);
  sqlite.exec(imported.sql);
  env = {
    CAMPAIGN_BOT_DM_ID: "dm",
    DATABASE_WALLET: "true",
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
});

async function call(action: string, input: Record<string, unknown> = {}) {
  const response = await worker.fetch(
    new Request("http://localhost:8787/", {
      method: "POST",
      body: JSON.stringify({ action, ...input }),
    }) as any,
    env,
  );
  return { status: response.status, data: (await response.json()) as any };
}

async function signin(id = "player") {
  const result = await call("auth.login", {
    email: `${id}@example.test`,
    password: "local-test-password",
  });
  expect(result.status, JSON.stringify(result.data)).toBe(200);
  return result.data.sessionToken as string;
}

function purse(characterId: string) {
  return sqlite
    .prepare(
      "SELECT gp FROM account_totals t JOIN payment_purses p ON p.account_id=t.account_id WHERE p.character_id=?",
    )
    .get(characterId) as { gp: number };
}

function scheduleCount(characterId: string) {
  const row = sqlite
    .prepare(
      "SELECT schedules FROM account_totals t JOIN payment_purses p ON p.account_id=t.account_id WHERE p.character_id=?",
    )
    .get(characterId) as { schedules: string };
  const schedules = JSON.parse(row.schedules) as Array<{
    occurrenceCount?: number;
  }>;
  return Number(schedules[0]?.occurrenceCount || 0);
}

async function openWallet(id: string, characterId: string, gp: number) {
  const sessionToken = await signin(id);
  const base = { sessionToken, characterId };
  if (!gp) {
    const opened = await call("finance.read", base);
    expect(opened.status, JSON.stringify(opened.data)).toBe(200);
    return { ...base, accountId: opened.data.accountId as string };
  }
  const funded = await call("finance.post", {
    ...base,
    version: 0,
    kind: "income",
    commandId: crypto.randomUUID(),
    label: "Start",
    amount: gp,
    coin: "gp",
  });
  expect(funded.status, JSON.stringify(funded.data)).toBe(200);
  return { ...base, accountId: funded.data.accountId as string };
}

async function eveningCase(
  today: string,
  tomorrow: string,
  eveningUtc: string,
) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(eveningUtc));
  expect(new Date().toISOString().slice(0, 10)).toBe(tomorrow);
  expect(campaignDay()).toBe(today);
  expect(nextCivilDay(today)).toBe(tomorrow);

  const debtor = await openWallet("player", "player-character", 12);
  const creditor = await openWallet("other", "other-character", 0);
  const recurring = await call("finance.post", {
    ...debtor,
    version: 1,
    kind: "schedule",
    commandId: crypto.randomUUID(),
    label: "Stabling",
    amount: 2,
    coin: "gp",
    frequency: "monthly",
    startDate: tomorrow,
  });
  expect(recurring.status, JSON.stringify(recurring.data)).toBe(200);
  expect(purse("player-character").gp).toBe(12);
  expect(scheduleCount("player-character")).toBe(0);

  const requested = await call("finance.obligation", {
    ...creditor,
    kind: "request",
    commandId: "invoice",
    description: "Supply cart",
    coins: { pp: 0, gp: 10, sp: 0, cp: 0 },
    debtorId: debtor.accountId,
    debtorName: "Test player",
  });
  expect(requested.status, JSON.stringify(requested.data)).toBe(200);
  const obligationId = requested.data.obligationId as string;
  expect(
    (
      await call("finance.obligation", {
        ...debtor,
        obligationId,
        kind: "approve",
        revision: 0,
        commandId: "accept",
      })
    ).status,
  ).toBe(200);
  const scheduled = await call("finance.obligation", {
    ...debtor,
    obligationId,
    kind: "schedule",
    revision: 1,
    commandId: "later",
    date: tomorrow,
  });
  expect(scheduled.status, JSON.stringify(scheduled.data)).toBe(200);

  const eveningRead = await call("finance.read", debtor);
  expect(eveningRead.status, JSON.stringify(eveningRead.data)).toBe(200);
  expect(purse("player-character").gp).toBe(12);
  expect(scheduleCount("player-character")).toBe(0);
  expect(
    sqlite
      .prepare("SELECT status, scheduled_for FROM current_obligations")
      .get(),
  ).toMatchObject({ status: "open", scheduled_for: tomorrow });
  expect(purse("other-character").gp).toBe(0);
  return debtor;
}

it("does not charge tomorrow's wallet expense or collect tomorrow's payment at 8:30 PM Eastern", async () => {
  const debtor = await eveningCase(
    "2026-12-29",
    "2026-12-30",
    "2026-12-30T01:30:00.000Z",
  );
  vi.setSystemTime(new Date("2026-12-30T05:00:00.000Z"));
  expect(campaignDay()).toBe("2026-12-30");
  const morning = await call("finance.read", debtor);
  expect(morning.status, JSON.stringify(morning.data)).toBe(200);
  expect(scheduleCount("player-character")).toBe(1);
  expect(purse("player-character").gp).toBe(0);
  expect(
    sqlite.prepare("SELECT status FROM current_obligations").get(),
  ).toMatchObject({ status: "settled" });
  expect(purse("other-character").gp).toBe(10);
});

it("does not treat a next-day schedule as due on the evening after daylight saving begins", async () => {
  await eveningCase("2026-03-08", "2026-03-09", "2026-03-09T00:30:00.000Z");
});
