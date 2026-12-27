import { campaignPermissions } from "../../shared/permissions";
import { apiBackend, isDemoMode } from "./runtime";
import { territoryHexKey } from "./territoryRules";
import { appStorage } from "./storage";

import {
  getDraftScope,
  rosterForCheck,
  getSessionToken,
  type SheetTerritory,
  type SheetScoutingMission,
  type SheetCustomMission,
  type SheetTerritoryHex,
} from "../google-sheets-api";

export type TerritoryLocalOperation =
  | {
      id: string;
      kind: "tithe";
      territoryId: string;
      payChurchTithe: boolean;
      expectedTithe?: boolean;
    }
  | {
      id: string;
      kind: "fields";
      expectedFields?: number[];
      territoryId: string;
      hexId: string;
      cerealFields: number;
      cottonFields: number;
      pastureFields: number;
    }
  | {
      id: string;
      kind: "hex";
      territoryId: string;
      localHexId: string;
      hexNumber: string;
      mapX: number;
      mapY: number;
      title?: string;
      contents?: string;
      dmRevealed?: boolean;
      revealOnly?: boolean;
      expectedUpdatedAt?: string;
    }
  | {
      id: string;
      kind: "scouting-start";
      localMissionId: string;
      territoryId: string;
      hexNumber: string;
      mapX: number;
      mapY: number;
      allocations: Array<{
        retainerId: string;
        rosterGroupId?: string;
        soldierType: string;
        men: number;
      }>;
      officerRetainerId?: string;
      // Preserved solely to replay a pre-03.7 command with its original hash.
      startedAt?: string;
      durationDays?: number;
    }
  | {
      id: string;
      kind: "custom-start";
      localMissionId: string;
      territoryId: string;
      objective: string;
      missionLocation: string;
      startDate: string;
      durationDays: number;
      allocations: Array<{
        retainerId: string;
        rosterGroupId?: string;
        soldierType: string;
        men: number;
      }>;
      officerRetainerId?: string;
      additionalNotes?: string;
    }
  | { id: string; kind: "scouting-view"; missionId: string }
  | { id: string; kind: "scouting-dismiss"; missionId: string };

export type TerritoryLocalDraft = {
  autoSave?: boolean;
  characterId: string;
  territories: SheetTerritory[];
  scoutingMissions: SheetScoutingMission[];
  customMissions: SheetCustomMission[];
  territoryHexes: SheetTerritoryHex[];
  operations: TerritoryLocalOperation[];
  uncertainOperations?: string[];
  updatedAt: string;
};

/** Published maps and reveals must not wait for local field/scouting edits. */
export function mergePublishedTerritoryReveals(
  draft: TerritoryLocalDraft,
  remote: SheetTerritoryHex[],
  remoteTerritories: SheetTerritory[] = [],
): TerritoryLocalDraft {
  const key = (hex: SheetTerritoryHex) =>
    `${hex.territoryId}:${territoryHexKey(hex.hexNumber)}`;
  const hexes = new Map(draft.territoryHexes.map((hex) => [key(hex), hex]));
  for (const hex of remote) {
    if (hex.characterId !== draft.characterId || hex.dmRevealed !== true)
      continue;
    const local = hexes.get(key(hex));
    // Local allocations/content and operation IDs remain intact.
    hexes.set(key(hex), {
      ...hex,
      ...local,
      dmRevealed: true,
      isDiscovered: true,
    });
  }
  const published = new Map(
    remoteTerritories
      .filter((territory) => territory.characterId === draft.characterId)
      .map((territory) => [territory.territoryId, territory]),
  );
  const territories = draft.territories.map((territory) => {
    const source = published.get(territory.territoryId);
    if (!source || territory.mapUrl || territory.mapFileId) return territory;
    // Fill an unconfigured map without replacing a more recent local upload
    // when an older status request finishes. Other draft fields remain local.
    return {
      ...territory,
      mapUrl: source.mapUrl,
      mapFileId: source.mapFileId,
      mapFileName: source.mapFileName,
      poiMapUrl: source.poiMapUrl,
      poiMapFileId: source.poiMapFileId,
      poiMapFileName: source.poiMapFileName,
    };
  });
  return { ...draft, territories, territoryHexes: [...hexes.values()] };
}

const TERRITORY_DRAFT_PREFIX = "pcm-territory-draft:v1:";

// Separate DM working copies can contain unrevealed maps. Older untagged
// drafts stay recoverable by the same account at the appropriate access level.
export function territoryKeys(characterId: string) {
  const normal = TERRITORY_DRAFT_PREFIX + getDraftScope() + ":" + characterId;
  const previous =
    TERRITORY_DRAFT_PREFIX +
    (getSessionToken() || "anonymous") +
    ":" +
    characterId;
  const roster = apiBackend === "d1" && !isDemoMode ? rosterForCheck() : null;
  if (!roster) return [normal, previous];
  const permissions = campaignPermissions(roster.currentPlayer);
  if (
    !permissions.territories ||
    !roster.characters.some((c) => c.characterId === characterId)
  )
    return [];
  const keys = [normal + ":" + roster.currentPlayer.role];
  for (const key of new Set([normal, previous])) {
    const raw = appStorage.getItem(key);
    if (!raw) continue;
    try {
      const draft = JSON.parse(raw) as TerritoryLocalDraft;
      const dmOnly =
        draft.operations.some((op) => op.kind === "hex") ||
        draft.territoryHexes.some(
          (hex) =>
            hex.isDiscovered === false ||
            "dmOnlyInformation" in hex ||
            "reaction" in hex,
        ) ||
        draft.territories.some(
          (t) => "workbookFileId" in t || "poiMapFileId" in t,
        ) ||
        draft.scoutingMissions.some(
          (m) => "encounterRoll" in m || "reactionRoll" in m,
        );
      if (!dmOnly || permissions.isDm) keys.push(key);
    } catch {
      /* Leave unreadable drafts available for recovery. */
    }
  }
  return keys;
}

export function loadTerritoryDraft(
  characterId: string,
): TerritoryLocalDraft | null {
  if (!characterId || typeof window === "undefined") return null;
  try {
    const raw = territoryKeys(characterId)
      .map((key) => appStorage.getItem(key))
      .find(Boolean);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TerritoryLocalDraft;
    if (
      parsed.characterId !== characterId ||
      !Array.isArray(parsed.territories) ||
      !Array.isArray(parsed.scoutingMissions) ||
      !Array.isArray(parsed.customMissions) ||
      !Array.isArray(parsed.territoryHexes) ||
      !Array.isArray(parsed.operations) ||
      [
        ...parsed.territories,
        ...parsed.territoryHexes,
        ...parsed.scoutingMissions,
        ...parsed.customMissions,
      ].some((r) => r?.characterId !== characterId) ||
      parsed.operations.some(
        (op) =>
          !op?.id ||
          ![
            "hex",
            "fields",
            "tithe",
            "custom-start",
            "scouting-start",
            "scouting-view",
            "scouting-dismiss",
          ].includes(op.kind),
      )
    )
      return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveTerritoryDraft(draft: TerritoryLocalDraft) {
  if (typeof window === "undefined") return;
  const [key] = territoryKeys(draft.characterId);
  if (!key)
    throw new Error("Territory access has changed. Refresh before editing.");
  if (
    appStorage.getItem(key) !== null &&
    !loadTerritoryDraft(draft.characterId)
  )
    throw new Error(
      "The previous territory draft cannot be read. Download the working copy before editing.",
    );
  appStorage.setItem(key, JSON.stringify(draft));
}

export function clearTerritoryDraft(characterId: string) {
  if (!characterId || typeof window === "undefined") return;
  if (!loadTerritoryDraft(characterId)) return;
  for (const key of territoryKeys(characterId)) appStorage.removeItem(key);
}

export function localMissionStamp() {
  return new Date().toISOString();
}

export type LocalScoutingTimer = {
  characterId: string;
  clientMissionId: string;
  serverMissionId?: string;
  territoryId: string;
  hexNumber: string;
  mapX: number;
  mapY: number;
  allocations: Array<{
    retainerId: string;
    rosterGroupId?: string;
    soldierType: string;
    men: number;
  }>;
  officerRetainerId?: string;
  startedAt: string;
  durationDays: number;
  completesAt: string;
};

const SCOUTING_TIMER_PREFIX = "pcm-scouting-timers:v1:";

// A temporary row in the draft can survive a crash before the timer is
// written. Only the campaign can replace its local ID with a mission ID.
function provisionalMission(id?: string, clientId?: string) {
  return (
    apiBackend === "d1" &&
    !isDemoMode &&
    (typeof id !== "string" || id === clientId || id.startsWith("local-"))
  );
}

export function timerKeys(characterId: string) {
  const session =
    SCOUTING_TIMER_PREFIX +
    (getSessionToken() || "anonymous") +
    ":" +
    characterId;
  if (apiBackend !== "d1" || isDemoMode) return [session];
  const roster = rosterForCheck();
  if (
    !roster ||
    !campaignPermissions(roster.currentPlayer).territories ||
    !roster.characters.some((c) => c.characterId === characterId)
  )
    return [];
  return [
    "pcm-scouting-timers:v2:" +
      roster.currentPlayer.playerId +
      ":" +
      characterId +
      ":" +
      roster.currentPlayer.role,
    session,
  ];
}

function parseTimers(
  key: string,
  characterId: string,
): LocalScoutingTimer[] | null {
  try {
    const raw = appStorage.getItem(key);
    if (raw === null) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) &&
      parsed.every(
        (t) =>
          t?.characterId === characterId &&
          typeof t.clientMissionId === "string" &&
          t.clientMissionId &&
          typeof t.territoryId === "string" &&
          typeof t.hexNumber === "string" &&
          Array.isArray(t.allocations) &&
          Number.isFinite(Date.parse(t.completesAt)),
      )
      ? parsed
      : null;
  } catch {
    return null;
  }
}
export function loadLocalScoutingTimers(
  characterId: string,
): LocalScoutingTimer[] {
  if (!characterId || typeof window === "undefined") return [];
  const keys = timerKeys(characterId),
    timers: LocalScoutingTimer[] = [];
  for (const key of keys) {
    const source = parseTimers(key, characterId);
    if (!source) continue;
    for (const timer of source) {
      if (provisionalMission(timer.serverMissionId, timer.clientMissionId))
        delete timer.serverMissionId;
      if (!timers.some((t) => t.clientMissionId === timer.clientMissionId))
        timers.push(timer);
    }
  }
  return timers;
}

function saveLocalScoutingTimers(
  characterId: string,
  timers: LocalScoutingTimer[],
) {
  if (!characterId || typeof window === "undefined") return;
  const [key, old] = timerKeys(characterId);
  if (!key || !parseTimers(key, characterId))
    throw new Error(
      "Cannot safely update scouting timers. Keep your working copy.",
    );
  if (timers.length) appStorage.setItem(key, JSON.stringify(timers));
  else appStorage.removeItem(key);
  if (old && parseTimers(old, characterId)) appStorage.removeItem(old);
}

export function upsertLocalScoutingTimer(timer: LocalScoutingTimer) {
  const timers = loadLocalScoutingTimers(timer.characterId);
  const next = [
    timer,
    ...timers.filter((item) => item.clientMissionId !== timer.clientMissionId),
  ];
  saveLocalScoutingTimers(timer.characterId, next);
}

export function removeLocalScoutingTimer(
  characterId: string,
  clientMissionId: string,
) {
  saveLocalScoutingTimers(
    characterId,
    loadLocalScoutingTimers(characterId).filter(
      (item) => item.clientMissionId !== clientMissionId,
    ),
  );
}

// A completed patrol at the same location may be an entirely different order.
export function reconcileLocalScoutingTimersWithAuthoritative(
  characterId: string,
  missions: SheetScoutingMission[],
) {
  if (!characterId) return;
  const timers = loadLocalScoutingTimers(characterId);
  for (const timer of timers) {
    const matches = missions.filter(
      (row) =>
        row.characterId === characterId &&
        !provisionalMission(row.missionId, row.clientMissionId) &&
        row.territoryId === timer.territoryId &&
        territoryHexKey(row.hexNumber) === territoryHexKey(timer.hexNumber) &&
        (timer.serverMissionId
          ? timer.serverMissionId === row.missionId
          : !!row.clientMissionId &&
            row.clientMissionId === timer.clientMissionId),
    );
    if (matches.length !== 1) continue;
    const confirmed = matches[0];
    if (confirmed.status === "active") {
      if (!timer.serverMissionId)
        upsertLocalScoutingTimer({
          ...timer,
          serverMissionId: confirmed.missionId,
        });
    } else if (
      [
        "completed",
        "failed",
        "cancelled",
        "review",
        "reported",
        "closed",
      ].includes(confirmed.status)
    ) {
      removeLocalScoutingTimer(characterId, timer.clientMissionId);
    }
  }
}

export function migrateExistingScoutingTimers(
  characterId: string,
  missions: SheetScoutingMission[],
) {
  if (!characterId || typeof window === "undefined") return;

  const [current, legacy] = timerKeys(characterId);
  if (!current || !parseTimers(current, characterId)) return;
  // Keep unmatched old orders available to working-copy recovery. No new
  // browser timers are ever inferred from a mission or a local placeholder.
  if (legacy && parseTimers(legacy, characterId)?.length) {
    saveLocalScoutingTimers(characterId, loadLocalScoutingTimers(characterId));
  }
  reconcileLocalScoutingTimersWithAuthoritative(characterId, missions);
}

/** Persist a confirmed version for later queued edits, including edits made during a request. */
export function checkpointTerritoryHex(
  characterId: string,
  sent: Extract<TerritoryLocalOperation, { kind: "hex" }>,
  hex: SheetTerritoryHex,
) {
  const latest = loadTerritoryDraft(characterId);
  if (!latest)
    throw new Error("The territory draft disappeared during synchronization.");
  const matches = (row: { territoryId: string; hexNumber: string }) =>
    row.territoryId === sent.territoryId &&
    territoryHexKey(row.hexNumber) === territoryHexKey(sent.hexNumber);
  const hasLaterEdits = latest.operations.some(
    (row) =>
      (row.kind === "fields" &&
        [sent.localHexId, hex.hexId].includes(row.hexId)) ||
      (row.kind === "hex" &&
        row.id !== sent.id &&
        matches(row) &&
        row.dmRevealed === undefined &&
        !row.revealOnly),
  );
  const next = {
    ...latest,
    operations: latest.operations.map((row) =>
      row.kind === "fields" &&
      row.hexId === sent.localHexId &&
      row.territoryId === sent.territoryId
        ? { ...row, hexId: hex.hexId }
        : row.kind === "hex" && matches(row) && row.id !== sent.id
          ? {
              ...row,
              localHexId: hex.hexId,
              expectedUpdatedAt: hex.updatedAt || hex.createdAt,
            }
          : row,
    ),
    territoryHexes: latest.territoryHexes.map((row) =>
      matches(row)
        ? hasLaterEdits
          ? { ...row, hexId: hex.hexId, updatedAt: hex.updatedAt }
          : { ...row, ...hex }
        : row,
    ),
  };
  saveTerritoryDraft(next);
  return next;
}
export function acknowledgeTerritoryOperation(
  characterId: string,
  operation: TerritoryLocalOperation,
  mission?: SheetScoutingMission | SheetCustomMission,
) {
  const latest = loadTerritoryDraft(characterId);
  if (!latest)
    throw new Error("The territory draft disappeared during synchronization.");
  const localId = "localMissionId" in operation ? operation.localMissionId : "";
  const replace = <T extends SheetScoutingMission | SheetCustomMission>(
    items: T[],
  ): T[] =>
    mission
      ? items.map((row) =>
          row.missionId === localId ? ({ ...row, ...mission } as T) : row,
        )
      : items;
  const next = {
    ...latest,
    operations: latest.operations
      .filter((row) => row.id !== operation.id)
      .map((row) =>
        mission && "missionId" in row && row.missionId === localId
          ? { ...row, missionId: mission.missionId }
          : row,
      ),
    uncertainOperations: latest.uncertainOperations?.filter(
      (id) => id !== operation.id,
    ),
    scoutingMissions:
      operation.kind === "scouting-start"
        ? replace(latest.scoutingMissions)
        : latest.scoutingMissions,
    customMissions:
      operation.kind === "custom-start"
        ? replace(latest.customMissions)
        : latest.customMissions,
    updatedAt: new Date().toISOString(),
  };
  saveTerritoryDraft(next);
  return next;
}
