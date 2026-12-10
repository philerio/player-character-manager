import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";

it("preserves campaign roles and seeds referee access for existing DMs", () => {
  const db = new DatabaseSync(":memory:");
  try {
    for (const file of readdirSync("worker/migrations")
      .filter((name) => name.endsWith(".sql") && name < "0010")
      .sort())
      db.exec(readFileSync(`worker/migrations/${file}`, "utf8"));
    const insert = db.prepare(
      "INSERT INTO players(id,email,role,active,password_salt,password_hash,data) VALUES(?,?,?,1,'salt','hash','{}')",
    );
    insert.run("dm", "dm@example.test", "dm");
    insert.run("player", "player@example.test", "player");
    db.exec(readFileSync("worker/migrations/0010_club_roles.sql", "utf8"));
    insert.run("new", "new@example.test", "dm");
    expect(
      db
        .prepare("SELECT role,club_role,is_referee FROM players WHERE id=?")
        .get("dm"),
    ).toMatchObject({ role: "dm", club_role: "player", is_referee: 1 });
    expect(
      db
        .prepare("SELECT role,club_role,is_referee FROM players WHERE id=?")
        .get("player"),
    ).toMatchObject({ role: "player", club_role: "player", is_referee: 0 });
    expect(
      db
        .prepare("SELECT club_role,is_referee FROM players WHERE id=?")
        .get("new"),
    ).toMatchObject({ club_role: "player", is_referee: 0 });
    expect(() =>
      db
        .prepare("UPDATE players SET club_role='guest' WHERE id='player'")
        .run(),
    ).toThrow();
  } finally {
    db.close();
  }
});
