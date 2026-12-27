import type { SheetTerritoryHex } from "../../google-sheets-api";
import {
  loadTerritoryDraft,
  saveTerritoryDraft,
  type TerritoryLocalOperation,
  type TerritoryLocalDraft,
} from "../territoryStorage";
import { staged, checkCharacter } from "./campaign";

export type TerritoryState = Pick<
  TerritoryLocalDraft,
  "territories" | "territoryHexes" | "scoutingMissions" | "customMissions"
>;

export function withBaseline(
  operation: TerritoryLocalOperation,
  visible: TerritoryState,
) {
  // Compare the values that were visible when the edit began. An unrelated
  // map reveal or mission update must not invalidate this specific edit.
  if (operation.kind === "fields" && !operation.expectedFields) {
    const { hexId, territoryId } = operation;
    const row = visible.territoryHexes.find(
      (h) => h.hexId === hexId && h.territoryId === territoryId,
    );
    if (row)
      operation = {
        ...operation,
        expectedFields: [
          row.cerealFields,
          row.cottonFields,
          row.pastureFields,
        ].map((n) => Number(n) || 0),
      };
  } else if (
    operation.kind === "tithe" &&
    operation.expectedTithe === undefined
  ) {
    const { territoryId } = operation;
    const row = visible.territories.find((t) => t.territoryId === territoryId);
    if (row) operation = { ...operation, expectedTithe: !!row.payChurchTithe };
  }
  return operation;
}
export function stageTerritoryChanges(
  characterId: string,
  visible: TerritoryState,
  next: Partial<TerritoryState>,
  operation?: TerritoryLocalOperation,
) {
  // Rebase onto the freshest working copy when two operations are queued
  // before the UI has rendered the first one.
  const existing = loadTerritoryDraft(characterId);
  if (operation) operation = withBaseline(operation, existing ?? visible);
  const nextDraft: TerritoryLocalDraft = {
    autoSave: existing?.operations.length ? existing.autoSave : true,
    characterId,
    territories:
      next.territories ?? existing?.territories ?? visible.territories,
    scoutingMissions:
      next.scoutingMissions ??
      existing?.scoutingMissions ??
      visible.scoutingMissions,
    customMissions:
      next.customMissions ?? existing?.customMissions ?? visible.customMissions,
    territoryHexes:
      next.territoryHexes ?? existing?.territoryHexes ?? visible.territoryHexes,
    uncertainOperations: existing?.uncertainOperations,
    operations: operation
      ? [...(existing?.operations || []), operation]
      : existing?.operations || [],
    updatedAt: new Date().toISOString(),
  };
  if (existing && operation) {
    if (operation.kind === "tithe") {
      nextDraft.territories = existing.territories.map((row) =>
        row.territoryId === operation.territoryId
          ? {
              ...row,
              payChurchTithe: operation.payChurchTithe,
              updatedAt: nextDraft.updatedAt,
            }
          : row,
      );
    } else if (operation.kind === "hex" || operation.kind === "fields") {
      const target =
        operation.kind === "hex" ? operation.localHexId : operation.hexId;
      const incoming = nextDraft.territoryHexes.find(
        (row) => row.hexId === target,
      );
      const previous = existing.territoryHexes.find(
        (row) => row.hexId === target,
      );
      if (incoming) {
        const changed: SheetTerritoryHex =
          operation.kind === "fields"
            ? {
                ...(previous || incoming),
                cerealFields: operation.cerealFields,
                cottonFields: operation.cottonFields,
                pastureFields: operation.pastureFields,
                updatedAt: nextDraft.updatedAt,
              }
            : {
                ...(previous || incoming),
                mapX: operation.mapX,
                mapY: operation.mapY,
                title: operation.title ?? previous?.title,
                contents: operation.contents ?? previous?.contents,
                dmRevealed: operation.dmRevealed ?? previous?.dmRevealed,
                isDiscovered: true,
                updatedAt: nextDraft.updatedAt,
              };
        nextDraft.territoryHexes = [
          changed,
          ...existing.territoryHexes.filter((row) => row.hexId !== target),
        ];
      }
    } else if (operation.kind === "scouting-start") {
      const mission = nextDraft.scoutingMissions.find(
        (row) => row.missionId === operation.localMissionId,
      );
      if (mission)
        nextDraft.scoutingMissions = [
          mission,
          ...existing.scoutingMissions.filter(
            (row) => row.missionId !== mission.missionId,
          ),
        ];
    } else if (operation.kind === "custom-start") {
      const mission = nextDraft.customMissions.find(
        (row) => row.missionId === operation.localMissionId,
      );
      if (mission)
        nextDraft.customMissions = [
          mission,
          ...existing.customMissions.filter(
            (row) => row.missionId !== mission.missionId,
          ),
        ];
    } else {
      const incoming = nextDraft.scoutingMissions.find(
        (row) => row.missionId === operation.missionId,
      );
      nextDraft.scoutingMissions = existing.scoutingMissions.map((row) =>
        row.missionId === operation.missionId && incoming
          ? {
              ...row,
              resultsViewedAt: incoming.resultsViewedAt || row.resultsViewedAt,
              dismissedAt: incoming.dismissedAt || row.dismissedAt,
            }
          : row,
      );
    }
  }
  for (const rows of [
    nextDraft.territories,
    nextDraft.territoryHexes,
    nextDraft.scoutingMissions,
    nextDraft.customMissions,
  ])
    for (const row of rows) checkCharacter(characterId, row);
  saveTerritoryDraft(nextDraft);

  staged("territories", characterId);
  return nextDraft;
}
