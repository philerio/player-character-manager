import { canonicalJSON } from "../../shared/records.mjs";
import { isApiAction, operations } from "../../shared/apiContracts";
import type { ApiInput } from "../../shared/apiTypes";
import { AppError } from "./errors";
import { appStorage, appStorageKeys } from "./storage";

export const pendingSaveEvent = "pcm-save-recovery";
const prefix = "pcm-pending-command:";
export type PendingSave = ApiInput<"recovery.check"> & {
  actor: string;
  startedAt: string;
};
const inFlight = new Set<string>();
function announce() {
  if (typeof window !== "undefined")
    window.dispatchEvent(new Event(pendingSaveEvent));
}
export async function fingerprint(value: string, base64 = false) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
  );
  return base64
    ? btoa(String.fromCharCode(...bytes))
        .replaceAll("+", "-")
        .replaceAll("/", "_")
    : Array.from(bytes, (n) => n.toString(16).padStart(2, "0")).join("");
}
function parse(value: string | null): PendingSave | null {
  if (!value) return null;
  try {
    const saved = JSON.parse(value);
    const action: unknown = saved?.originalAction;
    if (
      saved &&
      isApiAction(action) &&
      operations[action].identity === "commandId" &&
      ["actor", "characterId", "reference", "requestHash", "startedAt"].every(
        (k) => typeof saved[k] === "string" && saved[k],
      )
    )
      return saved;
  } catch {
    /* Older builds stored just the command ID. */
  }
  return null;
}
function pendingForActor(actor: string, characterId?: string) {
  const pending: { key: string; save: PendingSave }[] = [];
  if (!actor) return pending;
  for (const key of appStorageKeys()) {
    if (!key.startsWith(prefix) || inFlight.has(key)) continue;
    const save = parse(appStorage.getItem(key));
    if (
      save &&
      save.actor === actor &&
      (characterId === undefined || save.characterId === characterId)
    )
      pending.push({ key, save });
  }
  return pending;
}
export function pendingSaves(actor: string, characterId: string) {
  return characterId ? pendingForActor(actor, characterId) : [];
}
export function pendingCharacterIds(actor: string) {
  return new Set(pendingForActor(actor).map(({ save }) => save.characterId));
}
export function acknowledgeSave(key: string, save: PendingSave) {
  if (
    key.startsWith(prefix) &&
    !inFlight.has(key) &&
    appStorage.getItem(key) === JSON.stringify(save)
  ) {
    appStorage.removeItem(key);
    announce();
  }
}

// Keep the retry ID and a one-way fingerprint. Never persist credentials, file
// contents, monetary instructions or message text with a command receipt.
export async function withD1Command(
  options: RequestInit,
  send: (options: RequestInit) => Promise<Response>,
) {
  const body = JSON.parse(String(options.body));
  const { sessionToken, accessKey, ...payload } = body;
  const actor = appStorage.getItem("pcm-draft-account") || "";
  const key =
    prefix +
    (await fingerprint(
      canonicalJSON({ account: actor || sessionToken, payload }),
    ));
  const raw = appStorage.getItem(key);
  const existing = parse(raw);
  if (raw && !existing && raw.startsWith("{"))
    throw new AppError(
      "storage",
      "This save reference is unreadable. Keep your working copy and check the campaign.",
    );
  const commandId =
    body.commandId ||
    (body.clientMutationId
      ? body.action + ":" + body.clientMutationId
      : undefined) ||
    (body.clientMissionId
      ? body.action + ":" + body.clientMissionId
      : undefined) ||
    existing?.reference ||
    raw ||
    crypto.randomUUID();
  const finance = body.action.startsWith("finance.");
  const media = [
    "territory.map.upload",
    "territory.poi-map.upload",
    "territory.workbook.import",
    "character.portrait.upload",
    "character.portrait.delete",
    "upload.create",
  ].includes(body.action);
  const { commandId: unused, authPlayer, ...game } = payload;
  const requestHash = await fingerprint(
    canonicalJSON(finance || media ? { ...payload, commandId } : game),
    finance,
  );
  if (actor !== (appStorage.getItem("pcm-draft-account") || ""))
    throw new AppError(
      "cancelled",
      "The account changed before this save could be sent.",
    );
  if (inFlight.has(key) || raw !== appStorage.getItem(key))
    throw new AppError(
      "uncertain",
      "This save is already being checked. Refresh before continuing.",
    );
  // Mail uses account-scoped send receipts. A character recovery prompt cannot
  // resolve them. Keep only the retry ID under the existing account/payload hash.
  const value =
    actor && !body.action.startsWith("mail.")
      ? JSON.stringify({
          actor,
          characterId: body.characterId,
          originalAction: body.action,
          reference: commandId,
          requestHash,
          startedAt: existing?.startedAt ?? new Date().toISOString(),
        } satisfies PendingSave)
      : commandId;
  appStorage.setItemDurably(key, value);
  inFlight.add(key);
  function clear() {
    if (appStorage.getItem(key) === value) appStorage.removeItem(key);
  }
  try {
    const response = await send({
      ...options,
      body: JSON.stringify({ ...body, commandId }),
    });
    clear();
    return response;
  } catch (error) {
    // A second click on a die after the next poll would create a fresh roll.
    // Check the original receipt without sending any part of the turn again.
    const adventure =
      (body.action === "chat.send" && body.thread?.startsWith("adventure:")) ||
      [
        "adventure.open",
        "adventure.finish",
        "adventure.discuss",
        "adventure.return",
      ].includes(body.action);
    if (
      adventure &&
      error instanceof AppError &&
      ["uncertain", "server", "validation", "timeout"].includes(error.code) &&
      actor &&
      actor === appStorage.getItem("pcm-draft-account") &&
      sessionToken &&
      sessionToken === appStorage.getItem("pcm-session-token")
    ) {
      const check = {
        originalAction: body.action,
        characterId: body.characterId,
        reference: commandId,
        requestHash,
      };
      try {
        const reply = await send({
          ...options,
          body: JSON.stringify({
            action: "recovery.check",
            sessionToken,
            accessKey,
            ...check,
          }),
        });
        const saved = (await reply.json()) as Record<string, unknown> | null;
        if (
          reply.ok &&
          saved?.ok === true &&
          saved.confirmed === true &&
          Object.entries(check).every(([k, v]) => saved[k] === v) &&
          actor === appStorage.getItem("pcm-draft-account") &&
          sessionToken === appStorage.getItem("pcm-session-token")
        ) {
          // The receipt proves this exact request committed. Reconstruct only
          // its public acknowledgement. Chat and World reload the actual data.
          const opening = body.action === "adventure.open";
          clear();
          return Response.json({
            ok: true,
            characterId: body.characterId,
            thread: opening ? "adventure:" + body.id : body.thread,
            ...(body.action === "adventure.return"
              ? {
                  destination:
                    body.hexId === null
                      ? "Stayed in place"
                      : "Return confirmed",
                }
              : { revision: opening ? 1 : body.expectedRevision + 1 }),
          });
        }
      } catch {
        // Inconclusive. Retain the original reference for Check save.
      }
    }
    if (
      !raw &&
      error instanceof AppError &&
      [
        "offline",
        "rejected",
        "permission",
        "conflict",
        "unsupported",
        "not-found",
        "rate-limit",
        "session",
      ].includes(error.code)
    )
      clear();
    throw error;
  } finally {
    inFlight.delete(key);
    if (actor) announce();
  }
}
