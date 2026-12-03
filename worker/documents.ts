import { ApiError } from "./errors";
import { decodeFile } from "./fileStorage";

type Input = Record<string, unknown>;
type DocumentRow = {
  id: string;
  title: string;
  filename: string;
  created_at: string;
  encoded_data: string;
};
const maxBytes = 1024 * 1024;
const storageLimit = 32 * 1024 * 1024;

export const documentActions = new Set([
  "documents.list",
  "documents.read",
  "documents.upload",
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
        "SELECT id, title, filename, created_at, encoded_data FROM club_documents WHERE id=?",
      )
      .bind(id)
      .first<DocumentRow>();
    if (!document) throw new ApiError(404, "Document not found.");
    return { ok: true, document };
  }
  if (player.site_admin !== 1)
    throw new ApiError(403, "Site administrator access required.");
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
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
      encoded,
    )
  )
    throw new ApiError(400, "Choose a PDF file no larger than 1 MiB.");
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
    throw new ApiError(400, "Choose a valid PDF file no larger than 1 MiB.");
  const id = crypto.randomUUID();
  const created = new Date().toISOString();
  const result = await db
    .prepare(
      "INSERT INTO club_documents (id,title,filename,encoded_data,created_at,created_by) SELECT ?,?,?,?,?,? WHERE (SELECT COALESCE(SUM(length(encoded_data)),0) FROM club_documents)+?<=?",
    )
    .bind(
      id,
      title,
      filename,
      encoded,
      created,
      player.id,
      encoded.length,
      storageLimit,
    )
    .run();
  if (!result.meta.changes)
    throw new ApiError(413, "Club document storage is full.");
  return { ok: true, document: { id, title, filename, created_at: created } };
}
