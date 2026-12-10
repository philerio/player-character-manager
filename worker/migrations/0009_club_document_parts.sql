-- Existing documents retain their original encoded_data and remain readable.
ALTER TABLE club_documents ADD COLUMN part_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE club_documents ADD COLUMN encoded_length INTEGER NOT NULL DEFAULT 0;
CREATE TABLE club_document_parts (
  document_id TEXT NOT NULL REFERENCES club_documents(id) ON DELETE CASCADE,
  part INTEGER NOT NULL CHECK(part >= 0),
  data TEXT NOT NULL CHECK(length(data) <= 524288),
  PRIMARY KEY(document_id, part)
);
