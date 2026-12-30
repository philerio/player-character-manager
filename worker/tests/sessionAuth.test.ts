import { beforeEach, afterEach, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
// @ts-expect-error The importer is a Node CLI module.
import { convertWorkbook } from "../../scripts/import-workbook.mjs";
// @ts-expect-error Synthetic fixture shared with the CLI seed.
import { fixtureSheets } from "../../scripts/d1-fixture.mjs";
import worker, { type Env } from "../index";

let sqlite: DatabaseSync, env: Env;

function statement(sql: string, args: any[] = []): any {
  return {
    bind: (...values: unknown[]) => statement(sql, values),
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
  const result = convertWorkbook(fixtureSheets());
  expect(result.errors).toEqual([]);
  sqlite.exec(result.sql);
  env = {
    CAMPAIGN_BOT_DM_ID: "dm",
    DB: {
      prepare: statement,
      batch: async (statements: any[]) => {
        sqlite.exec("BEGIN");
        try {
          const rows = [];
          for (const item of statements) rows.push(await item.run());
          sqlite.exec("COMMIT");
          return rows;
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
});

async function login() {
  const response = await worker.fetch(
    new Request("http://localhost:8787/", {
      method: "POST",
      body: JSON.stringify({
        action: "auth.login",
        email: "player@example.test",
        password: "local-test-password",
      }),
    }) as any,
    env,
  );
  const data: any = await response.json();
  expect(response.status).toBe(200);
  expect(typeof data.sessionToken).toBe("string");
  return data.sessionToken as string;
}

it("accepts an authenticated read that sends the session in the Authorization header", async () => {
  const sessionToken = await login();
  const response = await worker.fetch(
    new Request(
      "http://localhost:8787/?action=account-roster&characterId=player-character",
      { headers: { Authorization: "Bearer " + sessionToken } },
    ) as any,
    env,
  );
  const data: any = await response.json();
  expect(response.status).toBe(200);
  expect(data.ok).toBe(true);
});

it("rejects a session token in the query string and does not authenticate it", async () => {
  const sessionToken = await login();
  const response = await worker.fetch(
    new Request(
      "http://localhost:8787/?action=account-roster&sessionToken=" +
        encodeURIComponent(sessionToken),
      { headers: { Authorization: "Bearer " + sessionToken } },
    ) as any,
    env,
  );
  const data: any = await response.json();
  expect(response.status).toBe(400);
  expect(data.ok).toBe(false);
  expect(data.error).toMatch(/Authorization header/i);
  expect(JSON.stringify(data)).not.toContain(sessionToken);
});

it("rejects an authenticated read that presents no session token", async () => {
  const response = await worker.fetch(
    new Request(
      "http://localhost:8787/?action=account-roster&characterId=player-character",
    ) as any,
    env,
  );
  const data: any = await response.json();
  expect(response.status).toBe(401);
  expect(data.ok).toBe(false);
});

it("rejects a query-string session token on POST, media and public routes", async () => {
  const sessionToken = await login();
  const post = await worker.fetch(
    new Request("http://localhost:8787/?sessionToken=" + sessionToken, {
      method: "POST",
      body: JSON.stringify({ action: "auth.session", sessionToken }),
    }) as any,
    env,
  );
  expect(post.status).toBe(400);
  const media = await worker.fetch(
    new Request(
      "http://localhost:8787/files/00000000-0000-0000-0000-000000000000?sessionToken=" +
        sessionToken,
    ) as any,
    env,
  );
  expect(media.status).toBe(400);
  const health = await worker.fetch(
    new Request(
      "http://localhost:8787/?action=health&sessionToken=" + sessionToken,
    ) as any,
    env,
  );
  expect(health.status).toBe(400);
});

it("allows the Authorization header for permitted browser origins", async () => {
  const response = await worker.fetch(
    new Request("http://localhost:8787/", {
      method: "OPTIONS",
      headers: { Origin: "http://localhost:5173" },
    }) as any,
    env,
  );
  expect(response.status).toBe(204);
  expect(response.headers.get("Access-Control-Allow-Headers")).toContain(
    "Authorization",
  );
});
