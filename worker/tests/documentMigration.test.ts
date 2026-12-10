import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";

it("preserves existing documents when adding chunk storage", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; CREATE TABLE players(id TEXT PRIMARY KEY); INSERT INTO players VALUES('member')",
    );
    db.exec(readFileSync("worker/migrations/0008_club_documents.sql", "utf8"));
    db.prepare("INSERT INTO club_documents VALUES(?,?,?,?,?,?)").run(
      "document",
      "Rules",
      "rules.pdf",
      "JVBERi0=",
      "2026-01-01",
      "member",
    );
    db.exec(
      readFileSync("worker/migrations/0009_club_document_parts.sql", "utf8"),
    );
    expect(
      db
        .prepare(
          "SELECT encoded_data,part_count,encoded_length FROM club_documents WHERE id=?",
        )
        .get("document"),
    ).toMatchObject({
      encoded_data: "JVBERi0=",
      part_count: 0,
      encoded_length: 0,
    });
  } finally {
    db.close();
  }
});
