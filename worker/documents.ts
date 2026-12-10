import { ApiError } from "./errors";
import { decodeFile, FILE_PART_SIZE } from "./fileStorage";

type Input = Record<string, unknown>;
type DocumentRow = {
  id: string;
  title: string;
  filename: string;
  created_at: string;
  encoded_data: string;
  part_count: number;
  encoded_length: number;
};
const maxBytes = 5 * 1024 * 1024;
const storageLimit = 32 * 1024 * 1024;

export const documentActions = new Set([
  "documents.list",
  "documents.read",
  "documents.upload",
  "documents.delete",
]);

export async function documentAction(
  db: D1Database,
  player: { id: string; site_admin: number },
  input: Input,
  action: string,
) {
  if (action === "documents.list") {
    const result = await db
      .prepare(
        "SELECT id, title, filename, created_at FROM club_documents ORDER BY created_at DESC, id DESC",
      )
      .all<Omit<DocumentRow, "encoded_data">>();
    return { ok: true, documents: result.results };
  }
  if (action === "documents.read") {
    const id = typeof input.id === "string" ? input.id : "";
    const document = await db
      .prepare(
        "SELECT id, title, filename, created_at, encoded_data, part_count, encoded_length FROM club_documents WHERE id=?",
      )
      .bind(id)
      .first<DocumentRow>();
    if (!document) throw new ApiError(404, "Document not found.");
    if (document.part_count > 0) {
      const parts = await db
        .prepare(
          "SELECT part,data FROM club_document_parts WHERE document_id=? ORDER BY part",
        )
        .bind(id)
        .all<{ part: number; data: string }>();
      if (
        parts.results.length !== document.part_count ||
        parts.results.some((part, index) => part.part !== index)
      )
        throw new ApiError(500, "The saved document is incomplete.");
      document.encoded_data = parts.results.map((part) => part.data).join("");
      if (document.encoded_data.length !== document.encoded_length)
        throw new ApiError(500, "The saved document is incomplete.");
    }
    return {
      ok: true,
      document: {
        id: document.id,
        title: document.title,
        filename: document.filename,
        created_at: document.created_at,
        encoded_data: document.encoded_data,
      },
    };
  }
  if (player.site_admin !== 1)
    throw new ApiError(403, "Site administrator access required.");
  if (action === "documents.delete") {
    const id = typeof input.id === "string" ? input.id : "";
    if (!id) throw new ApiError(400, "Document ID is required.");
    const result = await db
      .prepare("DELETE FROM club_documents WHERE id=?")
      .bind(id)
      .run();
    if (!result.meta.changes) throw new ApiError(404, "Document not found.");
    return { ok: true };
  }
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const filename =
    typeof input.filename === "string" ? input.filename.trim() : "";
  const encoded = typeof input.base64 === "string" ? input.base64 : "";
  if (
    !title ||
    title.length > 120 ||
    !filename ||
    filename.length > 200 ||
    !/\.pdf$/i.test(filename)
  )
    throw new ApiError(400, "Provide a title and PDF file.");
  if (
    !encoded ||
    encoded.length > Math.ceil(maxBytes / 3) * 4 ||
    encoded.length % 4 !== 0 ||
    /[^A-Za-z0-9+/=]/.test(encoded) ||
    /=/.test(encoded.slice(0, -2)) ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded.slice(-4))
  )
    throw new ApiError(400, "Choose a PDF file no larger than 5 MiB.");
  let bytes: Uint8Array;
  try {
    bytes = decodeFile(encoded);
  } catch {
    throw new ApiError(400, "The uploaded file is unreadable.");
  }
  if (
    bytes.length > maxBytes ||
    new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-"
  )
    throw new ApiError(400, "Choose a valid PDF file no larger than 5 MiB.");
  const id = crypto.randomUUID();
  const created = new Date().toISOString();
  const parts: string[] = [];
  for (let offset = 0; offset < encoded.length; offset += FILE_PART_SIZE)
    parts.push(encoded.slice(offset, offset + FILE_PART_SIZE));
  const results = await db.batch([
    db
      .prepare(
        "INSERT INTO club_documents (id,title,filename,encoded_data,created_at,created_by,part_count,encoded_length) SELECT ?,?,?,'',?,?,?,? WHERE (SELECT COALESCE(SUM(length(encoded_data)),0) FROM club_documents)+(SELECT COALESCE(SUM(length(data)),0) FROM club_document_parts)+?<=?",
      )
      .bind(
        id,
        title,
        filename,
        created,
        player.id,
        parts.length,
        encoded.length,
        encoded.length,
        storageLimit,
      ),
    ...parts.map((part, index) =>
      db
        .prepare(
          "INSERT INTO club_document_parts (document_id,part,data) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM club_documents WHERE id=?)",
        )
        .bind(id, index, part, id),
    ),
  ]);
  if (!results[0].meta.changes)
    throw new ApiError(413, "Club document storage is full.");
  return { ok: true, document: { id, title, filename, created_at: created } };
}
