import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { schemaText } from "../worker/schemaText.ts";

// Replay only the checked-in migrations in a disposable database. Never
// derive a passing diagnostic baseline from the database being checked.
export function buildManifest() {
  const directory = new URL("../worker/migrations/", import.meta.url);
  const migrations = readdirSync(directory)
    .filter((name) => name.endsWith(".sql"))
    .sort();
  const db = new DatabaseSync(":memory:");
  try {
    for (const name of migrations)
      db.exec(readFileSync(new URL(name, directory), "utf8"));
    const rows = db
      .prepare(
        "SELECT type,name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type,name",
      )
      .all();
    const objects = Object.fromEntries(
      rows.map((row) => [
        row.type + ":" + row.name,
        createHash("sha256").update(schemaText(row.sql)).digest("base64url") +
          "=",
      ]),
    );
    return { migrations, objects };
  } finally {
    db.close();
  }
}

if (import.meta.main)
  writeFileSync(
    new URL("../worker/schemaManifest.json", import.meta.url),
    JSON.stringify(buildManifest(), null, 2) + "\n",
  );
