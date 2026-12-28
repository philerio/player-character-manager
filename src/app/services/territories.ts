import * as client from "../../google-sheets-api";
import type {
  SheetScoutingMission,
  SheetCustomMission,
  SheetTerritoryStatus,
} from "../../google-sheets-api";
import { AppError, definitelyNotApplied } from "../errors";
import { territoryHexKey } from "../territoryRules";
import {
  loadTerritoryDraft,
  saveTerritoryDraft,
  clearTerritoryDraft,
  reconcileLocalScoutingTimersWithAuthoritative,
  migrateExistingScoutingTimers,
  checkpointTerritoryHex,
  acknowledgeTerritoryOperation,
  type TerritoryLocalDraft,
  type TerritoryLocalOperation,
} from "../territoryStorage";
import {
  loadAcceptedTabSyncRevisions,
  saveAcceptedTabSyncRevisions,
} from "../syncStorage";
import { stageTerritoryChanges, type TerritoryState } from "./territoryDrafts";
import {
  captureSession,
  checkCharacter,
  checkReplacement,
  requireDraft,
  updateResourceCache,
  withResourceWrite,
  type Progress,
} from "./campaign";

type TerritoryApi = Pick<
  typeof client,
  | "loadTerritoryStatus"
  | "loadTabSyncRevisions"
  | "updateTerritoryChurchTithe"
  | "saveTerritoryFieldAllocation"
  | "upsertTerritoryHex"
  | "startScoutingMission"
  | "createCustomMission"
  | "viewScoutingMissionResults"
  | "dismissScoutingMission"
>;

type SyncOptions = {
  progress?: Progress;
  changed?: (latest: TerritoryLocalDraft) => void;
};

export function customOrderInput(
  characterId: string,
  operation: Extract<TerritoryLocalOperation, { kind: "custom-start" }>,
) {
  return {
    clientMutationId: operation.id,
    characterId,
    territoryId: operation.territoryId,
    objective: operation.objective,
    missionLocation: operation.missionLocation,
    startDate: operation.startDate,
    durationDays: operation.durationDays,
    allocations: operation.allocations,
    officerRetainerId: operation.officerRetainerId,
    additionalNotes: operation.additionalNotes,
  };
}
export function territoryState(data: SheetTerritoryStatus): TerritoryState {
  return {
    territories: data.territories,
    territoryHexes: data.territoryHexes,
    scoutingMissions: data.scoutingMissions,
    customMissions: data.customMissions ?? [],
  };
}

function acceptStatus(
  characterId: string,
  data: SheetTerritoryStatus,
  revision: number,
) {
  updateResourceCache(characterId, territoryState(data));
  clearTerritoryDraft(characterId);
  const accepted = loadAcceptedTabSyncRevisions(characterId);
  saveAcceptedTabSyncRevisions(characterId, {
    ...accepted,
    territories: Math.max(accepted.territories, revision),
  });
  reconcileLocalScoutingTimersWithAuthoritative(
    characterId,
    data.scoutingMissions,
  );
}

export function createTerritoryService(api: TerritoryApi = client) {
  async function load(id: string, fresh = false) {
    const session = captureSession();
    const data = await api.loadTerritoryStatus(id, fresh);
    session.check();
    checkCharacter(id, data);
    for (const rows of [
      data.territories,
      data.territoryHexes,
      data.scoutingMissions,
      data.customMissions ?? [],
      data.retainers,
    ])
      for (const row of rows) checkCharacter(id, row);
    migrateExistingScoutingTimers(id, data.scoutingMissions);
    return data;
  }

  // Read the revision first so a newer change is never acknowledged by an older snapshot.
  async function readFresh(
    id: string,
    session: ReturnType<typeof captureSession>,
  ) {
    const revisions = await api.loadTabSyncRevisions(id);
    session.check();
    const data = await load(id, true);
    session.check();
    return { data, revision: revisions.territories };
  }

  function replaceDraft(id: string, active: () => boolean) {
    return withResourceWrite("territories", id, async (session) => {
      const before = JSON.stringify(loadTerritoryDraft(id));
      const { data, revision } = await readFresh(id, session);
      session.check();
      if (!active()) return;
      checkReplacement(before, loadTerritoryDraft(id));
      acceptStatus(id, data, revision);
      return data;
    });
  }

  async function submit(
    characterId: string,
    operation: TerritoryLocalOperation,
    session: ReturnType<typeof captureSession>,
  ) {
    let confirmedMission: SheetScoutingMission | SheetCustomMission | undefined;
    if (operation.kind === "tithe") {
      await api.updateTerritoryChurchTithe({
        characterId,
        territoryId: operation.territoryId,
        payChurchTithe: operation.payChurchTithe,
        expectedTithe: operation.expectedTithe,
      });
      window.dispatchEvent(new Event("pcm-holding-refresh"));
    } else if (operation.kind === "fields") {
      await api.saveTerritoryFieldAllocation({
        characterId,
        territoryId: operation.territoryId,
        hexId: operation.hexId,
        expectedFields: operation.expectedFields,
        cerealFields: operation.cerealFields,
        cottonFields: operation.cottonFields,
        pastureFields: operation.pastureFields,
      });
    } else if (operation.kind === "hex") {
      const revealOnly =
        operation.revealOnly || operation.dmRevealed !== undefined;
      const result = await api.upsertTerritoryHex({
        characterId,
        territoryId: operation.territoryId,
        hexNumber: operation.hexNumber,
        mapX: operation.mapX,
        mapY: operation.mapY,
        title: revealOnly ? undefined : operation.title,
        contents: revealOnly ? undefined : operation.contents,
        dmRevealed: operation.dmRevealed,
        revealOnly,
        expectedUpdatedAt: revealOnly ? undefined : operation.expectedUpdatedAt,
      });
      session.check();
      checkCharacter(characterId, result.hex);
      if (
        result.hex.territoryId !== operation.territoryId ||
        territoryHexKey(result.hex.hexNumber) !==
          territoryHexKey(operation.hexNumber)
      )
        throw new AppError(
          "uncertain",
          "The campaign returned a different hex. Your edit is preserved.",
        );
      checkpointTerritoryHex(characterId, operation, result.hex);
    } else if (operation.kind === "scouting-start") {
      const startedMission = await api.startScoutingMission({
        characterId,
        territoryId: operation.territoryId,
        hexNumber: operation.hexNumber,
        mapX: operation.mapX,
        mapY: operation.mapY,
        allocations: operation.allocations,
        officerRetainerId: operation.officerRetainerId,
        clientMissionId: operation.localMissionId,
        // Only an old, interrupted command has these fields. Keep its retry
        // identity intact. The Worker ignores both values when setting time.
        ...(operation.startedAt !== undefined
          ? { startedAt: operation.startedAt }
          : {}),
        ...(operation.durationDays !== undefined
          ? { durationDays: operation.durationDays }
          : {}),
      });
      session.check();
      checkCharacter(characterId, startedMission.mission);
      if (
        startedMission.mission.territoryId !== operation.territoryId ||
        territoryHexKey(startedMission.mission.hexNumber) !==
          territoryHexKey(operation.hexNumber) ||
        (startedMission.mission.clientMissionId &&
          startedMission.mission.clientMissionId !== operation.localMissionId)
      )
        throw new AppError(
          "uncertain",
          "A different scouting order was returned. Check the campaign copy.",
        );
      confirmedMission = startedMission.mission;
      reconcileLocalScoutingTimersWithAuthoritative(characterId, [
        startedMission.mission,
      ]);
    } else if (operation.kind === "custom-start") {
      const latest = requireDraft(loadTerritoryDraft(characterId));
      saveTerritoryDraft({
        ...latest,
        uncertainOperations: [
          ...(latest.uncertainOperations || []),
          operation.id,
        ],
      });
      try {
        const result = await api.createCustomMission(
          customOrderInput(characterId, operation),
        );
        checkCharacter(characterId, result.mission);
        if (
          result.mission.territoryId !== operation.territoryId ||
          (result.mission.clientMutationId &&
            result.mission.clientMutationId !== operation.id)
        )
          throw new AppError(
            "uncertain",
            "The campaign returned a different order. Your draft is preserved.",
          );
        confirmedMission = result.mission;
      } catch (reason) {
        if (session.current() && definitelyNotApplied(reason)) {
          const pending = requireDraft(loadTerritoryDraft(characterId));
          saveTerritoryDraft({
            ...pending,
            uncertainOperations: pending.uncertainOperations?.filter(
              (id) => id !== operation.id,
            ),
          });
        }
        throw reason;
      }
    } else if (operation.kind === "scouting-view") {
      await api.viewScoutingMissionResults({
        characterId,
        missionId: operation.missionId,
      });
    } else if (operation.kind === "scouting-dismiss") {
      await api.dismissScoutingMission({
        characterId,
        missionId: operation.missionId,
      });
    } else
      throw new AppError(
        "validation",
        "This order is not recognized. The working copy is preserved.",
      );
    session.check();

    return confirmedMission;
  }

  function sync(characterId: string, events: SyncOptions = {}) {
    return withResourceWrite("territories", characterId, async (session) => {
      const draft = loadTerritoryDraft(characterId);
      if (!draft?.operations.length) return;
      if (draft.uncertainOperations?.length)
        throw new AppError(
          "uncertain",
          "A custom mission has an unconfirmed result. Your orders are preserved. Check the campaign copy before refreshing. The mission will not be sent again automatically.",
        );
      const pendingReveals: Extract<
        TerritoryLocalOperation,
        { kind: "hex" }
      >[] = [];
      let completed = 0;
      const total = draft.operations.length;

      const progress = () =>
        events.progress?.({
          completed,
          total,
          label: `Saving territory changes ${completed} of ${total}`,
        });
      progress();
      for (const queued of draft.operations) {
        session.check();
        const operation = loadTerritoryDraft(characterId)?.operations.find(
          (row) => row.id === queued.id,
        );
        if (!operation) continue;
        const confirmedMission = await submit(characterId, operation, session);
        session.check();
        // A successful write alone doesn't confirm visibility in a fresh read.
        const isReveal =
          operation.kind === "hex" && operation.dmRevealed === true;
        if (isReveal) pendingReveals.push(operation);
        const latest = isReveal
          ? requireDraft(loadTerritoryDraft(characterId))
          : acknowledgeTerritoryOperation(
              characterId,
              operation,
              confirmedMission,
            );
        events.changed?.(latest);
        completed++;
        progress();
      }
      const { data, revision } = await readFresh(characterId, session);
      session.check();
      const missing: string[] = [];
      for (const operation of pendingReveals) {
        const confirmed = data.territoryHexes.some(
          (hex) =>
            hex.territoryId === operation.territoryId &&
            territoryHexKey(hex.hexNumber) ===
              territoryHexKey(operation.hexNumber) &&
            hex.dmRevealed === true,
        );
        if (confirmed) acknowledgeTerritoryOperation(characterId, operation);
        else missing.push(operation.hexNumber);
      }
      if (missing.length) {
        throw new AppError(
          "validation",
          `The campaign did not confirm hex ${missing.join(", ")} as revealed. Your local unlocks are kept. Review your changes and retry the save. If this continues, check the campaign service.`,
        );
      }

      if (loadTerritoryDraft(characterId)?.operations.length) return;
      acceptStatus(characterId, data, revision);
      return territoryState(data);
    });
  }

  return { load, sync, replaceDraft, stage: stageTerritoryChanges };
}
export const territoryService = createTerritoryService();
