import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readFileSync, existsSync } from "node:fs";
import { createServer } from "node:net";
import { runLocalJobs } from "./local-jobs.mjs";
const cwd = fileURLToPath(new URL("../", import.meta.url));
process.chdir(cwd);
const op = process.argv[2] ?? "dev";
if (process.argv.length > 3 || !["dev", "api", "migrate", "seed"].includes(op))
  throw Error("Local mode only. Extra arguments are blocked.");
const cfg = JSON.parse(readFileSync("wrangler.jsonc", "utf8"));
const [db] = cfg.d1_databases;
if (
  cfg.name !== "pcm-local-api" ||
  cfg.d1_databases.length !== 1 ||
  db.binding !== "DB" ||
  db.database_id !== "00000000-0000-4000-8000-000000000000" ||
  db.database_name !== "pcm-local-synthetic" ||
  db.remote !== false ||
  cfg.workers_dev !== false ||
  cfg.main !== "worker/index.ts"
)
  throw Error("Local configuration changed. Refusing to start.");
const env = {
  ...process.env,
  WRANGLER_SEND_METRICS: "false",
  WRANGLER_LOG_PATH: cwd + ".wrangler/logs",
  PCM_LOCAL_DEV: "yes",
};
for (const key of Object.keys(env))
  if (/^(CLOUDFLARE_|CF_|VITE_)/i.test(key)) delete env[key];
const wrangler = "node_modules/wrangler/bin/wrangler.js";
const options = { cwd, env, stdio: "inherit" };
function run(...args) {
  const r = spawnSync(process.execPath, args, options);
  if (r.status !== 0) throw r.error ?? Error("Local setup failed");
}
if (op === "migrate")
  run(wrangler, "d1", "migrations", "apply", "DB", "--local");
else if (op === "seed") {
  if (existsSync("migration-output/local-seed.sql"))
    throw Error("Seed already generated. Refusing to overwrite local data.");
  run("scripts/seed-d1.mjs");
  run(
    wrangler,
    "d1",
    "execute",
    "DB",
    "--local",
    "--file",
    "migration-output/local-seed.sql",
  );
} else {
  for (const port of op === "dev" ? [5174, 8788] : [8788])
    await new Promise((resolve, reject) => {
      const server = createServer().once("error", reject);
      server.listen(port, "127.0.0.1", () => server.close(resolve));
    });
  const children = [];
  const jobs = new AbortController();
  function stop() {
    jobs.abort();
    for (const child of children)
      if (child.exitCode === null && !child.killed) child.kill();
  }
  function start(...args) {
    const child = spawn(process.execPath, args, options);
    children.push(child);
    child.once("exit", (code) => {
      if (code) process.exitCode = code;
      stop();
    });
  }
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  start(
    wrangler,
    "dev",
    "--local",
    "--test-scheduled",
    "--ip",
    "127.0.0.1",
    "--port",
    "8788",
    "--inspector-port",
    "9231",
  );
  if (op === "dev") start("node_modules/vite/bin/vite.js", "--mode", "d1");
  await runLocalJobs(jobs.signal);
}
