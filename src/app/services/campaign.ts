import {
  getAccessRevision,
  getDraftScope,
  getSessionToken,
  loadCachedSheetData,
  saveCachedSheetData,
  type SheetBootstrap,
} from "../../google-sheets-api";
import { AppError, type SyncProgress } from "../errors";

export type ResourceName = "journal" | "retainers" | "territories";
export const draftEvents = new EventTarget();
export function staged(name: ResourceName, characterId: string) {
  draftEvents.dispatchEvent(
    new CustomEvent("staged", { detail: { name, characterId } }),
  );
}
export type Progress = (progress: SyncProgress) => void;

// A draft account can outlive sign-out. A new login, even for the same
// player, must never continue an earlier session's sequence of requests.
export function captureSession() {
  const scope = getDraftScope();
  const token = getSessionToken(),
    access = getAccessRevision();
  const current = () =>
    getSessionToken() === token &&
    getDraftScope() === scope &&
    getAccessRevision() === access;
  function check() {
    if (!current())
      throw new AppError(
        "uncertain",
        "The account or session changed during synchronization. Check the original account's working copy before continuing.",
      );
  }
  return { current, check };
}

export function checkCharacter(
  characterId: string,
  row: { characterId: string },
) {
  if (!characterId || row.characterId !== characterId)
    throw new AppError(
      "validation",
      "The data belongs to a different character. Refresh before continuing.",
    );
}

export function requireDraft<T>(draft: T | null): T {
  if (!draft)
    throw new AppError(
      "conflict",
      "The working copy changed during synchronization. Refresh before continuing.",
    );
  return draft;
}

// Coordinate automatic saves, retries and replacement reads in this
// page. Version checks and command IDs still matter across tabs and devices.
const busy = new Set<string>();
export async function withResourceWrite<T>(
  name: ResourceName | "sheet",
  characterId: string,
  work: (session: ReturnType<typeof captureSession>) => Promise<T>,
): Promise<T> {
  if (!characterId)
    throw new AppError("validation", "Select a character first.");
  const key = JSON.stringify([getDraftScope(), characterId, name]);
  if (busy.has(key))
    throw new AppError(
      "conflict",
      "This resource is already syncing. Wait for the current operation to finish.",
    );
  const session = captureSession();
  busy.add(key);
  try {
    const result = await work(session);
    session.check();
    return result;
  } finally {
    busy.delete(key);
  }
}

// Completing a write for a character in the background must not select it.
export function updateResourceCache(
  characterId: string,
  patch: Partial<
    Pick<
      SheetBootstrap,
      | "journal"
      | "retainers"
      | "territories"
      | "territoryHexes"
      | "customMissions"
      | "scoutingMissions"
    >
  >,
) {
  const cache = loadCachedSheetData(characterId);
  if (cache?.selectedCharacterId === characterId)
    saveCachedSheetData({ ...cache, ...patch }, false);
}

// The caller already obtained confirmation to discard the previous draft.
// Never discard edits made while the replacement was being fetched.
export function checkReplacement(before: string, latest: unknown) {
  if (JSON.stringify(latest) !== before)
    throw new AppError(
      "conflict",
      "New edits were made while refreshing. They are preserved. Retry when editing is finished.",
    );
}
