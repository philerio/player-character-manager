import type { AppModal } from "./core";
import { useState } from "react";
import {
  saveCachedSheetData,
  type SheetCharacter,
  type SheetBootstrap,
  type SheetRetainer,
  type SheetTerritory,
  type SheetScoutingMission,
  type SheetCustomMission,
  type SheetTerritoryHex,
} from "../google-sheets-api";
import {
  type TerritoryLocalOperation,
  loadTerritoryDraft,
} from "./territoryStorage";
import { territoryService, territoryState } from "./services/territories";
import type { TerritoryState } from "./services/territoryDrafts";
import {
  saveTerritoryRecord as saveRecord,
  removeTerritoryRecord,
  type TerritoryInput,
} from "./services/territoryRecords";
import { captureSession } from "./services/campaign";
import { useResourceSync, currentSelection } from "./useResourceSync";
import { loadRetainerDraft } from "./retainerStorage";

import type { Dispatch, SetStateAction, RefObject } from "react";

type TerritoriesContext = {
  characterLoadRequestRef?: RefObject<number>;
  selectedCharacter: SheetCharacter | undefined;
  selectedCharacterIdRef: RefObject<string>;
  setRetainers: Dispatch<SetStateAction<SheetRetainer[]>>;
  retainerDraftDirty: boolean;
  setModal: Dispatch<SetStateAction<AppModal>>;
  permissions: {
    isDm: boolean;
    territories: boolean;
    retainers: boolean;
    playerManagement: boolean;
  };
  selectedCharacterId: string;
  cacheBaseRef: RefObject<SheetBootstrap | null>;
};

export function useTerritories(getContext: () => TerritoriesContext) {
  const {
    run,
    progress: territoryProgress,
    syncing: territorySyncing,
    setSyncing: setTerritorySyncing,
    error: territorySyncError,
    setError: setTerritorySyncError,
  } = useResourceSync(getContext);
  const [territories, setTerritories] = useState<SheetTerritory[]>([]);
  const [managedTerritories, setManagedTerritories] = useState<
    SheetTerritory[]
  >([]);
  const [scoutingMissions, setScoutingMissions] = useState<
    SheetScoutingMission[]
  >([]);
  const [customMissions, setCustomMissions] = useState<SheetCustomMission[]>(
    [],
  );
  const [territoryHexes, setTerritoryHexes] = useState<SheetTerritoryHex[]>([]);
  const [territoryDraftDirty, setTerritoryDraftDirty] = useState(false);

  const [territoryLastSyncedAt, setTerritoryLastSyncedAt] = useState("");
  const [editingTerritory, setEditingTerritory] =
    useState<SheetTerritory | null>(null);

  function showState(data: TerritoryState, dirty: boolean) {
    setTerritories(data.territories);
    setScoutingMissions(data.scoutingMissions);
    setCustomMissions(data.customMissions);
    setTerritoryHexes(data.territoryHexes);
    setTerritoryDraftDirty(dirty);
  }

  function persistLocalTerritoryState(
    characterId: string,
    next: Partial<TerritoryState>,
    operation?: TerritoryLocalOperation,
  ) {
    const draft = territoryService.stage(
      characterId,
      { territories, scoutingMissions, customMissions, territoryHexes },
      next,
      operation,
    );
    if (getContext().selectedCharacterIdRef.current !== characterId) return;
    showState(draft, draft.operations.length > 0);
    setTerritorySyncError("");
  }
  function queueTerritoryOperation(
    operation: TerritoryLocalOperation,
    next: Parameters<typeof persistLocalTerritoryState>[1],
  ) {
    const { selectedCharacter } = getContext();

    if (!selectedCharacter) return;
    persistLocalTerritoryState(selectedCharacter.characterId, next, operation);
  }

  async function syncTerritoryData() {
    const id = getContext().selectedCharacter?.characterId;
    if (!id) return;
    await run(id, async (active, progress) => {
      const saved = await territoryService.sync(id, {
        progress,
        changed(draft) {
          if (active()) showState(draft, draft.operations.length > 0);
        },
      });
      if (!active()) return;
      if (saved) {
        showState(saved, false);
        setTerritoryLastSyncedAt(new Date().toISOString());
      } else
        setTerritoryDraftDirty(
          Boolean(loadTerritoryDraft(id)?.operations.length),
        );
    });
  }

  async function refreshTerritoryDataFromCampaign() {
    const { selectedCharacter, setRetainers } = getContext();
    if (!selectedCharacter) return;
    const id = selectedCharacter.characterId;
    if (
      loadTerritoryDraft(id)?.operations.length &&
      !window.confirm(
        "Refresh Player Data will discard the unsynced territory/scouting changes on this device. Continue?",
      )
    )
      return;
    await run(id, async (active) => {
      const data = await territoryService.replaceDraft(id, active);
      if (!data || !active()) return;
      const state = territoryState(data);
      showState(state, false);
      setTerritoryLastSyncedAt(new Date().toISOString());
      persistTerritoryCache(state);
      if (!loadRetainerDraft(id)) setRetainers(data.retainers);
    });
  }

  async function saveTerritoryRecord(input: TerritoryInput) {
    const { selectedCharacter, setModal } = getContext();
    if (!selectedCharacter) return;
    const active = currentSelection(
      getContext(),
      selectedCharacter.characterId,
    );
    await saveTerritoryForCharacter(
      selectedCharacter.characterId,
      editingTerritory,
      input,
    );
    if (!active()) return;
    setEditingTerritory(null);
    setModal(null);
  }
  async function saveTerritoryForCharacter(
    characterId: string,
    existingTerritory: SheetTerritory | null,
    input: TerritoryInput,
  ) {
    const active = currentSelection(getContext(), characterId);
    const session = captureSession();
    const { territory, hexes } = await saveRecord(
      characterId,
      existingTerritory,
      input,
      getContext().permissions.isDm,
    );
    session.check();
    const apply = (items: SheetTerritory[]) =>
      existingTerritory
        ? items.map((item) =>
            item.territoryId === territory.territoryId ? territory : item,
          )
        : [territory, ...items];
    setManagedTerritories(apply);
    if (active()) {
      setTerritories(apply);
      if (hexes)
        setTerritoryHexes((items) => [
          ...items.filter((hex) => hex.territoryId !== territory.territoryId),
          ...hexes,
        ]);
    }
    return territory;
  }
  async function deleteTerritoryRecord(territory: SheetTerritory) {
    const { selectedCharacter, permissions, setModal } = getContext();

    if (!selectedCharacter || !permissions.isDm) return;
    const active = currentSelection(
      getContext(),
      selectedCharacter.characterId,
    );
    await removeTerritoryRecord(selectedCharacter.characterId, territory);
    if (!active()) return;
    setTerritories((items) =>
      items.filter((item) => item.territoryId !== territory.territoryId),
    );
    setTerritoryHexes((items) =>
      items.filter((hex) => hex.territoryId !== territory.territoryId),
    );
    setScoutingMissions((items) =>
      items.filter((mission) => mission.territoryId !== territory.territoryId),
    );
    setCustomMissions((items) =>
      items.filter((mission) => mission.territoryId !== territory.territoryId),
    );
    setEditingTerritory(null);
    setModal(null);
  }

  function persistTerritoryCache(input: {
    territories: SheetTerritory[];
    scoutingMissions: SheetScoutingMission[];
    customMissions: SheetCustomMission[];
    territoryHexes: SheetTerritoryHex[];
  }) {
    const { cacheBaseRef } = getContext();

    const base = cacheBaseRef.current;
    if (
      !base ||
      base.selectedCharacterId !== getContext().selectedCharacterIdRef.current
    )
      return;
    const updatedBase: SheetBootstrap = {
      ...base,
      territories: input.territories,
      scoutingMissions: input.scoutingMissions,
      customMissions: input.customMissions,
      territoryHexes: input.territoryHexes,
    };
    cacheBaseRef.current = updatedBase;
    saveCachedSheetData(updatedBase);
  }

  return {
    territoryProgress,
    persistLocalTerritoryState,
    queueTerritoryOperation,
    syncTerritoryData,
    refreshTerritoryDataFromCampaign,
    saveTerritoryRecord,
    saveTerritoryForCharacter,
    deleteTerritoryRecord,
    persistTerritoryCache,
    territories,
    setTerritories,
    managedTerritories,
    setManagedTerritories,
    scoutingMissions,
    setScoutingMissions,
    customMissions,
    setCustomMissions,
    territoryHexes,
    setTerritoryHexes,
    territoryDraftDirty,
    setTerritoryDraftDirty,
    territorySyncing,
    setTerritorySyncing,
    territorySyncError,
    setTerritorySyncError,
    territoryLastSyncedAt,
    setTerritoryLastSyncedAt,
    editingTerritory,
    setEditingTerritory,
  };
}
