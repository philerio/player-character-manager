// Serve a built copy and a disposable Worker together. No Wrangler profile,
// saved campaigns, external endpoints or real credentials are used.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { gzipSync } from "node:zlib";
import { build } from "vite";
import { sessionCacheId, selectionPrefix } from "../../shared/selection.ts";
import { fixtureSheets } from "../d1-fixture.mjs";
import { convertWorkbook } from "../import-workbook.mjs";

export function syntheticDatabase() {
  const sqlite = new DatabaseSync(":memory:");
  for (const name of readdirSync("worker/migrations")
    .filter((n) => n.endsWith(".sql"))
    .sort())
    sqlite.exec(readFileSync(join("worker/migrations", name), "utf8"));
  const fixture = fixtureSheets();
  fixture.Characters.push({
    ...fixture.Characters[0],
    characterId: "second",
    name: "Zelda",
  });
  const seed = convertWorkbook(fixture);
  if (seed.errors.length) throw Error("Invalid fixture");
  sqlite.exec(seed.sql);
  return sqlite;
}

function campaign() {
  const sqlite = syntheticDatabase();
  const prepare = (sql, args = []) => ({
    bind: (...values) => prepare(sql, values),
    first: async () => sqlite.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
    run: () => {
      const stmt = sqlite.prepare(sql);
      // D1 batch results include SELECT rows (also for WITH queries).
      if (stmt.columns().length) {
        const results = stmt.all(...args);
        const changes = /\bRETURNING\b/i.test(sql) ? results.length : 0;
        return { success: true, results, meta: { changes } };
      }
      return { success: true, meta: { changes: stmt.run(...args).changes } };
    },
  });
  const batch = async (statements) => {
    sqlite.exec("BEGIN");
    try {
      const results = statements.map((item) => item.run());
      sqlite.exec("COMMIT");
      return results;
    } catch (e) {
      sqlite.exec("ROLLBACK");
      throw e;
    }
  };
  return { DB: { prepare, batch }, close: () => sqlite.close() };
}

export async function workerCode() {
  const { output } = await build({
    configFile: false,
    logLevel: "silent",
    build: { ssr: "worker/index.ts", write: false, minify: false },
  });
  return output.find((o) => o.isEntry).code;
}
async function sqliteWorker() {
  const code = await workerCode();
  const { default: worker } = await import(
    "data:text/javascript;base64," + Buffer.from(code).toString("base64")
  );
  return worker;
}
export async function serve(directory, backend) {
  const worker = backend ?? (await sqliteWorker());
  const actions = [];
  const failures = [];
  const assets = new Map();
  let env, origin, refuse;
  const server = createServer(async (req, res) => {
    try {
      if (req.headers.host !== new URL(origin).host)
        return res.writeHead(403).end();
      const url = new URL(req.url, origin);
      if (url.pathname === "/api" || url.pathname.startsWith("/files/")) {
        let body = "";
        for await (const chunk of req) body += chunk;
        const action =
          url.searchParams.get("action") || JSON.parse(body || "{}").action;
        actions.push(action);
        const request = new Request(url, {
          method: req.method,
          headers: req.headers,
          body: body || undefined,
        });
        const response = await worker.fetch(request, env);
        if (!response.ok) failures.push({ action, status: response.status });
        res.writeHead(response.status, {
          ...Object.fromEntries(response.headers),
          "cache-control": "no-store",
        });
        return res.end(Buffer.from(await response.arrayBuffer()));
      }
      const asset = assets.get(url.pathname);
      if (!asset) return res.writeHead(404).end();
      if (refuse && url.pathname.endsWith(".js")) {
        refuse = false;
        return res.writeHead(503, { "cache-control": "no-store" }).end();
      }
      res.writeHead(200, {
        "cache-control":
          url.pathname === "/"
            ? "no-store"
            : "public,max-age=31536000,immutable",
        "content-encoding": "gzip",
        "content-type": asset.type,
      });
      res.end(asset.bytes);
    } catch (e) {
      console.error(e.message);
      res.writeHead(500).end();
    }
  });
  await new Promise((resolve, reject) =>
    server.once("error", reject).listen(0, "127.0.0.1", resolve),
  );
  server.unref();
  origin = "http://127.0.0.1:" + server.address().port;
  const api = origin + "/api";
  function add(route, file, type) {
    const content = readFileSync(join(directory, file), "utf8").replaceAll(
      "http://127.0.0.1:8788",
      api,
    );
    assets.set(route, { type, bytes: gzipSync(content) });
  }
  for (const name of readdirSync(join(directory, "assets"))) {
    if (/\.(css|js)$/.test(name))
      add(
        "/assets/" + name,
        "assets/" + name,
        name.endsWith(".css") ? "text/css" : "text/javascript",
      );
    else if (name.endsWith(".md"))
      add("/assets/" + name, "assets/" + name, "text/markdown; charset=utf-8");
    else if (/\.(png|webp)$/.test(name))
      assets.set("/assets/" + name, {
        type: name.endsWith(".webp") ? "image/webp" : "image/png",
        bytes: gzipSync(readFileSync(join(directory, "assets", name))),
      });
  }
  for (const name of readdirSync(directory))
    if (name.endsWith(".svg")) add("/" + name, name, "image/svg+xml");
    else if (name === "Inhabitants.xlsx")
      assets.set("/" + name, {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        bytes: gzipSync(readFileSync(join(directory, name))),
      });
    else if (name.endsWith(".png"))
      assets.set("/" + name, {
        type: "image/png",
        bytes: gzipSync(readFileSync(join(directory, name))),
      });
  const html = readFileSync(join(directory, "index.html"), "utf8");
  if (backend)
    assets.set("/", {
      type: "text/html; charset=utf-8",
      bytes: gzipSync(
        html.replace(/connect-src [^;]+;/, "connect-src 'self';"),
      ),
    });
  return {
    origin,
    actions,
    failures,
    interrupt: () => {
      refuse = true;
    },
    async reset(role) {
      env?.close();
      env = { ...campaign(), ALLOWED_ORIGINS: origin, DATABASE_WALLET: "true" };
      const post = async (input) => {
        const response = await worker.fetch(
          new Request(api, { method: "POST", body: JSON.stringify(input) }),
          env,
        );
        if (!response.ok) throw Error("Synthetic " + input.action + " failed");
        return response.json();
      };
      const { sessionToken } = await post({
        action: "auth.login",
        email: role + "@example.test",
        password: "local-test-password",
      });
      if (!sessionToken) throw Error("Synthetic login failed");
      // Populate a full first page through the actual wallet service before timing.
      const characterId =
        role === "player" ? "player-character" : "other-character";
      const { accountId } = await post({
        action: "finance.read",
        sessionToken,
        characterId,
      });
      for (let version = 0; version < 50; version++) {
        await post({
          action: "finance.post",
          accountId,
          sessionToken,
          characterId,
          version,
          commandId: crypto.randomUUID(),
          kind: "income",
          label: "Reward",
          amount: 1,
          coin: "gp",
        });
      }
      // This benchmark resumes a verified session after an explicit choice.
      // The integration suite exercises fresh sign-in and selection separately.
      const prefix = "pcm-d1:" + encodeURIComponent(api) + ":";
      const key = prefix + "pcm-session-token";
      const selected = prefix + selectionPrefix + sessionCacheId(sessionToken);
      const init =
        "<script>localStorage.setItem(" +
        JSON.stringify(key) +
        "," +
        JSON.stringify(sessionToken) +
        ");localStorage.setItem(" +
        JSON.stringify(selected) +
        "," +
        JSON.stringify(characterId) +
        ")</script>";
      assets.set("/", {
        type: "text/html; charset=utf-8",
        bytes: gzipSync(
          html
            .replace(/connect-src [^;]+;/, "connect-src 'self';")
            .replace("</head>", init + "</head>"),
        ),
      });
      actions.length = 0;
    },
    close() {
      server.close();
      env?.close();
    },
  };
}
