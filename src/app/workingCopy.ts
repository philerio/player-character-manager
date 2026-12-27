import {
  bootstrapCacheKey,
  getSessionToken,
  loadCachedSheetData,
  loadSharedRosterCache,
} from "../google-sheets-api";
import { apiBackend, isDemoMode } from "./runtime";
import {
  appStorageKeys,
  appStorage,
  workingCopyRecords,
  saveWorkingCopyFile,
} from "./storage";
import { territoryKeys, timerKeys } from "./territoryStorage";
import { pendingSaves } from "./d1Commands";

// Recovery includes memory-only edits when storage is full. Use the same
// account, character and territory boundaries as the open campaign.
export function currentWorkingCopy() {
  if (apiBackend !== "d1" || isDemoMode) return workingCopyRecords();
  const allowed = new Set<string>();
  const token = getSessionToken(),
    roster = loadSharedRosterCache();
  if (roster && token) {
    const actor = roster.currentPlayer.playerId;
    const creationPrefix = "pcm-character-create:v1:" + actor + ":";
    for (const key of appStorageKeys()) {
      if (!key.startsWith(creationPrefix)) continue;
      try {
        const row = JSON.parse(appStorage.getItem(key) || "null");
        if (
          row?.mutationId &&
          /^[a-f0-9]{64}$/.test(row.requestHash) &&
          key === creationPrefix + row.requestHash &&
          (row.ownerId === actor || roster.currentPlayer.role === "dm")
        )
          allowed.add(key);
      } catch {
        /* Keep unknown recovery records on the device. */
      }
    }
    for (const { characterId: id } of roster.characters) {
      allowed.add("pcm-journal-draft:" + actor + ":" + id);
      for (const scope of [actor, token])
        allowed.add("pcm-retainer-draft:" + scope + ":" + id);
      allowed.add("pcm-local-wallet:v1:" + id);
      for (const key of territoryKeys(id)) allowed.add(key);
      for (const key of timerKeys(id)) allowed.add(key);
      for (const { key } of pendingSaves(actor, id)) allowed.add(key);
      allowed.add("pcm-tab-sync-revisions:v1:" + actor + ":" + id);
      if (loadCachedSheetData(id)) allowed.add(bootstrapCacheKey(id));
    }
  }
  return workingCopyRecords(allowed);
}
export function downloadWorkingCopy() {
  saveWorkingCopyFile(currentWorkingCopy());
}
