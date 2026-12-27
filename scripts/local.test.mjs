import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { runLocalJobs } from "./local-jobs.mjs";
import { buildManifest } from "./status-schema.mjs";

test("03.8 database diagnostics match every checked-in migration and final schema definition", () => {
  assert.deepEqual(
    JSON.parse(read("worker/schemaManifest.json")),
    buildManifest(),
    "Run node scripts/status-schema.mjs after changing migrations.",
  );
});

test("03.7 runs jobs on loopback without a browser, retries startup and stops with the server", async () => {
  const controller = new AbortController();
  const calls = [],
    delays = [];
  const request = async (url, options) => {
    calls.push([url, options.method, options.redirect]);
    if (calls.length === 1) throw Error("Starting");
    return new Response("Ran scheduled event");
  };
  await runLocalJobs(controller.signal, request, async (ms) => {
    delays.push(ms);
    if (delays.length === 3) controller.abort();
  });
  assert.deepEqual(delays, [2000, 10000, 10000]);
  assert.deepEqual(
    calls,
    Array(3).fill(["http://127.0.0.1:8788/__scheduled", "POST", "error"]),
  );
  assert.match(read("scripts/local.mjs"), /"--test-scheduled"/);
});
const read = (file) =>
  readFileSync(new URL("../" + file, import.meta.url), "utf8");
function blocked(args, reason) {
  const env = { ...process.env };
  delete env.PCM_LOCAL_DEV;
  const r = spawnSync(process.execPath, args, { encoding: "utf8", env });
  assert.equal(r.status, 1);
  assert.match(r.stderr, reason);
}
test("UI and API deploy entry points fail closed", () => {
  const scripts = JSON.parse(read("package.json")).scripts;
  for (const target of ["ui", "api", "check"]) {
    const [command, ...args] = scripts["deploy:" + target].split(" ");
    assert.equal(command, "node");
    assert.equal(args[0], "scripts/deploy.mjs");
    blocked(args, /Deployment disabled/);
  }
  blocked(["scripts/local-build-guard.mjs"], /publishing is disabled/);
});
test("remote operations cannot be appended to local commands", () => {
  for (const op of ["migrate", "seed", "api", "dev"])
    blocked(["scripts/local.mjs", op, "--remote"], /Extra arguments/);
  blocked(
    ["scripts/d1-backup.mjs", "create", "--remote"],
    /Remote backups disabled/,
  );
});
test("only local bindings and origins are configured", () => {
  const cfg = JSON.parse(read("wrangler.jsonc"));
  assert.equal(cfg.workers_dev, false);
  assert.equal(cfg.vars.ALLOWED_ORIGINS, "http://127.0.0.1:5174");
  assert.equal(cfg.d1_databases.length, 1);
  assert.equal(cfg.d1_databases[0].remote, false);
  assert.equal(
    cfg.d1_databases[0].database_id,
    "00000000-0000-4000-8000-000000000000",
  );
  assert.equal(cfg.build.command, "node scripts/local-build-guard.mjs");
  assert.equal(
    JSON.parse(read("wrangler.ui.jsonc")).build.command,
    "node scripts/deploy.mjs",
  );
  assert.ok(
    read("index.html").includes(
      "connect-src 'self' http://127.0.0.1:8788 ws://127.0.0.1:5174;",
    ),
  );
});
