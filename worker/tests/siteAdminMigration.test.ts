import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("site administration migration", () => {
  it("preserves campaign roles and defaults existing and new accounts to non-admin", () => {
    const db = new DatabaseSync(":memory:");
    try {
      for (const file of readdirSync("worker/migrations")
        .filter((name) => name.endsWith(".sql") && name < "0007")
        .sort()) {
        db.exec(readFileSync(`worker/migrations/${file}`, "utf8"));
      }
      const insert = db.prepare(
        "INSERT INTO players (id, email, role, active, password_salt, password_hash, data) VALUES (?, ?, ?, 1, 'salt', 'hash', '{}')",
      );
      insert.run("dm", "dm@example.test", "dm");
      insert.run("player", "player@example.test", "player");
      db.exec(
        readFileSync("worker/migrations/0007_site_administration.sql", "utf8"),
      );
      insert.run("new", "new@example.test", "player");
      expect(
        db
          .prepare("SELECT role, site_admin FROM players WHERE id = ?")
          .get("dm"),
      ).toMatchObject({ role: "dm", site_admin: 0 });
      expect(
        db
          .prepare("SELECT role, site_admin FROM players WHERE id = ?")
          .get("player"),
      ).toMatchObject({ role: "player", site_admin: 0 });
      expect(
        db.prepare("SELECT site_admin FROM players WHERE id = ?").get("new"),
      ).toMatchObject({ site_admin: 0 });
      db.prepare("UPDATE players SET site_admin = 1 WHERE id = ?").run(
        "player",
      );
      expect(
        db
          .prepare("SELECT role, site_admin FROM players WHERE id = ?")
          .get("player"),
      ).toMatchObject({ role: "player", site_admin: 1 });
      expect(() =>
        db
          .prepare("UPDATE players SET site_admin = 2 WHERE id = ?")
          .run("player"),
      ).toThrow();
    } finally {
      db.close();
    }
  });
});
