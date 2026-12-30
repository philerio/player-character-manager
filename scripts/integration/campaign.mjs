// Test-only D1 database and Worker. Never read Wrangler settings or use its storage.
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  serve,
  syntheticDatabase,
  workerCode,
} from "../performance/fixture.mjs";
import { statements } from "../d1-test-export.mjs";
import { verifyBackup } from "../d1-backup.mjs";
import assert from "node:assert/strict";

export async function campaign(
  directory = "dist",
  { testBot = false, onBotWake, verifyBotCaller } = {},
) {
  const code = await workerCode();
  const key = testBot ? crypto.randomUUID() : undefined;
  const wakeKey = key && onBotWake ? crypto.randomUUID() : undefined;
  const root = mkdtempSync(join(tmpdir(), "pcm-integration-"));
  let runtime,
    db,
    intercept,
    storage = root;
  const responses = [];
  const app = await serve(directory, {
    async fetch(request) {
      const url = new URL(request.url);
      const body = request.method === "POST" ? await request.text() : undefined;
      if (url.pathname.startsWith("/files/"))
        return runtime.dispatchFetch(request.url);
      const action = url.searchParams.get("action") ?? JSON.parse(body).action;
      const response = await runtime.dispatchFetch(request.url, {
        method: request.method,
        body,
        headers: Object.fromEntries(request.headers),
      });
      const data = await response.text();
      const result = {
        action,
        status: response.status,
        bytes: Buffer.byteLength(data),
      };
      responses.push(result);
      if (intercept) {
        // Exercise a lost acknowledgement after the real local transaction.
        const override = await intercept(result, JSON.parse(data));
        if (override instanceof Response) return override;
      }
      return new Response(data, {
        status: response.status,
        headers: response.headers,
      });
    },
  });
  async function restart() {
    await runtime?.dispose();
    runtime = new Miniflare(
      convertV4MiniflareOptions({
        host: "127.0.0.1",
        port: 0,
        cf: false,
        telemetry: { enabled: false },
        resourcePersistencePath: storage,
        workers: [
          {
            name: "campaign",
            script: code,
            modules: true,
            compatibilityDate: "2026-10-14",
            bindings: {
              DATABASE_WALLET: "true",
              ALLOWED_ORIGINS: app.origin,
              CAMPAIGN_BOT_DM_ID: "dm",
              ...(key ? { CAMPAIGN_BOT_KEY: key } : {}),
              ...(wakeKey ? { CAMPAIGN_BOT_WEBHOOK_KEY: wakeKey } : {}),
            },
            serviceBindings: {
              ...(key && verifyBotCaller
                ? { CAMPAIGN_BOT_CALLER: verifyBotCaller }
                : {}),
              ...(wakeKey
                ? {
                    CAMPAIGN_BOT_WAKE: async (request) => {
                      assert.equal(request.method, "POST");
                      assert.equal(
                        request.url,
                        "https://campaign-bot.invalid/wake",
                      );
                      assert(
                        request.headers.get("Authorization") ===
                          "Bearer " + wakeKey,
                      );
                      assert.deepEqual(JSON.parse(await request.text()), {
                        type: "campaign.work.available",
                      });
                      return onBotWake();
                    },
                  }
                : {}),
            },
            d1Databases: { DB: "pcm-synthetic-039" },
            outboundService: () => new Response(null, { status: 403 }),
          },
        ],
      }),
    );
    db = await runtime.getD1Database("DB");
  }
  async function close() {
    app.close();
    await runtime?.dispose();
    rmSync(root, {
      recursive: true,
      force: true,
      maxRetries: 6,
      retryDelay: 200,
    });
  }
  async function importFixture(base) {
    const sql = statements(base);
    await db.batch(
      ["PRAGMA defer_foreign_keys = ON", ...sql].map((line) =>
        db.prepare(line),
      ),
    );
  }
  try {
    await restart();
    const base = syntheticDatabase();
    try {
      await importFixture(base);
    } finally {
      base.close();
    }
    async function call(action, input = {}, read = false, expected = 200) {
      const url = new URL(app.origin + "/api");
      const payload = { action, ...input };
      const headers = {
        "X-Campaign-API": "1",
        "Content-Type": "application/json",
        Origin: app.origin,
      };
      if (read) {
        const query = { ...payload };
        if (query.sessionToken) {
          headers.Authorization = "Bearer " + query.sessionToken;
          delete query.sessionToken;
        }
        url.search = new URLSearchParams(query);
      }
      const response = await runtime.dispatchFetch(url.href, {
        headers,
        method: read ? "GET" : "POST",
        body: read ? undefined : JSON.stringify(payload),
      });
      const result = await response.json();
      assert(
        [expected].flat().includes(response.status),
        action + " " + response.status + " " + (result.error ?? ""),
      );
      return result;
    }
    return {
      origin: app.origin,
      responses,
      call,
      async bot(message, expected = 200, { direct = false, proof } = {}) {
        assert(key);
        const response = await runtime.dispatchFetch(
          app.origin +
            (direct === "drafts"
              ? "/campaign-bot/drafts"
              : direct
                ? "/campaign-bot/lookup"
                : "/campaign-bot/mcp"),
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Accept: "application/json, text/event-stream",
              Authorization: "Bearer " + key,
              ...(proof ? { "X-Campaign-Proof": proof } : {}),
              "MCP-Protocol-Version": "2025-11-25",
            },
            body: JSON.stringify(
              direct ? message : { jsonrpc: "2.0", ...message },
            ),
          },
        );
        const body = await response.text();
        assert(!body.includes(key));
        if (proof) assert(!body.includes(proof));
        assert.equal(
          response.status,
          expected,
          (message.topic ?? message.method) +
            " " +
            response.status +
            " " +
            (response.ok ? "" : body),
        );
        return body ? JSON.parse(body) : undefined;
      },
      close,
      restart,
      async login(role) {
        const { sessionToken } = await call("auth.login", {
          email: role + "@example.test",
          password: "local-test-password",
        });
        assert(sessionToken);
        return sessionToken;
      },
      get db() {
        return db;
      },
      intercept(handler) {
        intercept = handler;
      },
      async tick() {
        await (await runtime.getWorker()).scheduled();
      },
      async checkRestore(
        characterCount = 500,
        { outbox = 1, reopen = false } = {},
      ) {
        const { results: names } = await db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type='table' AND substr(name,1,7)<>'sqlite_' AND substr(name,1,4)<>'_cf_' ORDER BY name",
          )
          .all();
        const counts = await db.batch(
          names.map(({ name }) =>
            db.prepare(
              'SELECT count(*) n FROM "' + name.replaceAll('"', '""') + '"',
            ),
          ),
        );
        // Use Wrangler's local export operation on this instance's binding.
        const [lines] = await db
          .prepare("PRAGMA miniflare_d1_export(?,?,?);")
          .bind(0, 0)
          .raw();
        const file = join(root, "campaign.sql");
        writeFileSync(file, lines.join("\n"), {
          flag: "wx",
        });
        const { tables } = verifyBackup(file, join(root, "restore"));
        assert.deepEqual(
          Object.keys(tables),
          names.map((t) => t.name),
        );
        names.forEach(({ name }, i) =>
          assert.equal(
            tables[name].rows,
            counts[i].results[0].n,
            name + " export count",
          ),
        );
        assert.equal(tables.characters.rows, characterCount);
        assert.equal(tables.notification_outbox.rows, outbox);
        if (reopen) {
          // Exercise the verified restore file against an empty D1 binding.
          // Keep the original instance separate so no read can fall back to it.
          const recovered = new DatabaseSync(":memory:");
          try {
            recovered.exec("BEGIN");
            recovered.exec(
              readFileSync(join(root, "restore", "restore.sql"), "utf8"),
            );
            recovered.exec("COMMIT");
            storage = join(root, "recovered");
            await restart();
            await importFixture(recovered);
          } finally {
            recovered.close();
          }
        }
        console.log(
          "PASS backup and restore",
          Object.keys(tables).length,
          "tables",
          tables.records.rows,
          "campaign records",
        );
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
