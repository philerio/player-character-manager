import { loadSharedRosterCache } from "../../google-sheets-api";
import { apiBackend, isDemoMode } from "../runtime";
import { loadJournalDraft } from "../journalStorage";
import { loadRetainerDraft } from "../retainerStorage";
import { loadTerritoryDraft } from "../territoryStorage";
import { journalService } from "./journal";
import { retainerService } from "./retainers";
import { territoryService, territoryState } from "./territories";
import type { ResourceName } from "./campaign";

// Background refresh applies only the requested resource. Some transports
// also include a roster or other tabs that may have edits of their own.
export const resources = {
  journal: {
    sync: journalService.sync,
    draft: loadJournalDraft,
    load: journalService.load,
  },
  retainers: {
    sync: retainerService.sync,
    draft: loadRetainerDraft,
    load: retainerService.load,
  },
  territories: {
    sync: territoryService.sync,
    draft: loadTerritoryDraft,
    async load(id: string, fresh: boolean) {
      return territoryState(await territoryService.load(id, fresh));
    },
  },
} satisfies Record<ResourceName, unknown>;

export function hasPendingChanges(name: ResourceName, id: string) {
  const draft = resources[name].draft(id);
  return !!draft && (!("operations" in draft) || draft.operations.length > 0);
}

// Before automatic saving, DM drafts for another player's character were
// deliberately held until publication. New edits must not release that queue.
export function needsSaveApproval(name: ResourceName, id: string) {
  if (apiBackend !== "d1" || isDemoMode) return false;
  const roster = loadSharedRosterCache();
  const player = roster?.currentPlayer;
  if (
    player?.role !== "dm" ||
    roster?.characters.find((c) => c.characterId === id)?.playerId ===
      player.playerId
  )
    return false;
  const draft = resources[name].draft(id);
  return (
    !!draft &&
    draft.autoSave !== true &&
    (!("operations" in draft) || draft.operations.length > 0)
  );
}
