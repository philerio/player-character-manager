// Synthetic SQLite fixtures only. Keep the test exporter independent of the restore writer.
const literal = (v) =>
  v === null
    ? "NULL"
    : typeof v === "number"
      ? String(v)
      : "'" + v.replaceAll("'", "''") + "'";
export function statements(db) {
  const schema = db
    .prepare(
      "SELECT type,name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type,name",
    )
    .all();
  const lines = schema
    .filter((r) => r.type === "table")
    .map((r) => r.sql + ";");
  for (const table of schema.filter((r) => r.type === "table"))
    for (const row of db.prepare(`SELECT * FROM "${table.name}"`).all())
      lines.push(
        `INSERT INTO "${table.name}" VALUES(${Object.values(row).map(literal).join(",")});`,
      );
  lines.push(
    ...schema.filter((r) => r.type !== "table").map((r) => r.sql + ";"),
  );
  return lines;
}
export function dump(db) {
  return ["BEGIN;", ...statements(db), "COMMIT;"].join("\n");
}
