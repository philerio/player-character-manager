import type { Row } from "./ruleContext";
import { type Player, territoryFlag } from "./permissions";
import { scoutInhabitants, scoutingDetail } from "../shared/scoutSigns";
import { scoutPhase } from "../shared/scouting";

export function hexKey(value: string) {
  const key = value.trim().toLowerCase();
  return key && Number.isFinite(Number(key)) ? String(Number(key)) : key;
}

export function publicPlayer(player: Player) {
  const data = JSON.parse(player.data);
  return {
    playerId: player.id,
    displayName: String(data.displayName || ""),
    email: player.email,
    role: player.role,
    active: !!player.active,
    territoriesEnabled: territoryFlag(player),
    retainersEnabled: true,
    discordWebhookConfigured: !!player.webhook_configured,
  };
}
export function publicCharacter(
  row: {
    id?: string;
    player_id?: string;
    data: string;
    version?: number;
    sheet_revision?: number;
    webhook_configured?: number;
  },
  dm: boolean,
) {
  const data = JSON.parse(row.data);
  const result: Row = {
    characterId: row.id ?? data.characterId,
    version: row.version ?? 1,
    ...(row.sheet_revision ? { sheetRevision: row.sheet_revision } : {}),
    ...(Array.isArray(data.classLevels) &&
    data.classLevels.length <= 3 &&
    data.classLevels.every(Number.isSafeInteger)
      ? { classLevels: data.classLevels }
      : {}),
    playerId: row.player_id ?? data.playerId,
    name: data.name,
    class: data.class,
    level: data.level,
    portraitFileId: data.portraitFileId || "",
    portraitFileName: data.portraitFileName || "",
    discordConfigured: !!data.discordThreadId && !!row.webhook_configured,
  };
  if (data.portraitFileId && /^(?:d1|r2):/.test(data.portraitFileId))
    result.portraitUrl = data.portraitUrl || "";
  else if (data.portraitFileId)
    result.portraitUrl = `https://drive.google.com/thumbnail?id=${encodeURIComponent(data.portraitFileId)}&sz=w500`;
  if (dm) result.discordThreadId = data.discordThreadId || "";
  return result;
}

export function currentPlayer(player: Player) {
  const lastName = JSON.parse(player.data).lastName;
  return {
    ...publicPlayer(player),
    lastName: typeof lastName === "string" ? lastName : "",
    isSiteAdmin: player.site_admin === 1,
    isReferee: player.is_referee === 1,
  };
}

// Player views opt in to fields. A new DM field must not become visible just
// because the importer, a game rule or an old receipt contains it.
const select = (row: Row, fields: readonly string[]): Row =>
  Object.fromEntries(
    fields
      .filter((key) => Object.hasOwn(row, key))
      .map((key) => [key, row[key]]),
  );
const territoryFields = [
  "territoryId",
  "characterId",
  "name",
  "hexNumber",
  "mapFileId",
  "mapUrl",
  "mapFileName",
  "poiMapUrl",
  "scoutingWebhookConfigured",
  "payChurchTithe",
  "population",
  "assets",
  "active",
  "createdAt",
  "updatedAt",
];
const hexFields = [
  "hexId",
  "characterId",
  "territoryId",
  "hexNumber",
  "mapX",
  "mapY",
  "title",
  "contents",
  "terrain",
  "inhabitants",
  "dungeon",
  "settlement",
  "settlementName",
  "details",
  "hexPopulationValue",
  "cerealFields",
  "cottonFields",
  "pastureFields",
  "fieldsInitializedAt",
  "fieldCapacity",
  "fieldExpansionStartedAt",
  "fieldExpansionCompletesAt",
  "fieldExpansionCompletedAt",
  "farmlandSettlementHexId",
  "farmlandStartedAt",
  "farmlandCompletesAt",
  "farmlandCompletedAt",
  "lastPopulationUpdateMonth",
  "createdAt",
  "updatedAt",
  "isDiscovered",
  "dmRevealed",
];
const missionFields = [
  "updatedAt",
  "missionId",
  "clientMissionId",
  "characterId",
  "territoryId",
  "hexNumber",
  "mapX",
  "mapY",
  "allocations",
  "men",
  "status",
  "resultsViewedAt",
  "dismissedAt",
  "missionOutcome",
  "scoutsKilled",
  "survivors",
  "encounterKnownToPlayer",
  "encounteredInhabitants",
  "populationAdded",
  "strandedMen",
  "promotionFeeGp",
  "promotionPaidAt",
  "officerName",
  "officerRetainerId",
  "officerRole",
];
const customFields = [
  "updatedAt",
  "missionId",
  "characterId",
  "territoryId",
  "objective",
  "missionLocation",
  "startDate",
  "startsAt",
  "durationDays",
  "completesAt",
  "allocations",
  "men",
  "officerRetainerId",
  "officerName",
  "officerRole",
  "additionalNotes",
  "status",
  "createdAt",
  "startedAt",
  "completedAt",
  "discordSentAt",
  "clientMutationId",
];
const personnelFields = [
  "clientMutationId",
  "retainerId",
  "characterId",
  "name",
  "type",
  "role",
  "level",
  "wageGp",
  "costCoin",
  "wageFrequency",
  "hiringDate",
  "men",
  "roster",
  "status",
  "createdAt",
  "updatedAt",
  "scheduleId",
  "clericFightingForce",
  "landService",
  "active",
];

export function visibleRetainer(row: Row) {
  return select(row, personnelFields);
}
export function visibleTerritory(row: Row, dm: boolean) {
  const data = { ...row };
  data.scoutingWebhookConfigured = !!(
    data.scoutingWebhookUrl || data.scoutingWebhookConfigured
  );
  delete data.scoutingWebhookUrl;
  for (const name of ["map", "poiMap"])
    if (data[name + "FileId"] && !/^(?:d1|r2):/.test(data[name + "FileId"]))
      data[name + "Url"] =
        `https://drive.google.com/thumbnail?id=${encodeURIComponent(data[name + "FileId"])}&sz=w2400`;
  return dm ? data : select(data, territoryFields);
}
export function visibleScout(row: Row, dm: boolean) {
  if (dm) return { ...row };
  const result = select(row, missionFields);
  if (["review", "reported", "closed"].includes(row.status)) {
    // Only the DM-approved discovery can disclose what this patrol found.
    delete result.encounterKnownToPlayer;
    delete result.encounteredInhabitants;
    delete result.missionOutcome;
  }
  if (row.status === "active" && row.trip) {
    result.scoutPhase = scoutPhase(row.trip, Date.now());
    result.milesOut = row.trip.miles;
  } else if (row.scoutPhase) {
    result.scoutPhase = row.scoutPhase;
    result.milesOut = row.milesOut;
  }
  if (result.encounterKnownToPlayer === false) {
    delete result.encounteredInhabitants;
  } else if (result.encounteredInhabitants)
    result.encounteredInhabitants = scoutInhabitants(
      String(result.encounteredInhabitants),
    );
  if (result.missionOutcome && scoutingDetail(String(result.missionOutcome)))
    delete result.missionOutcome;
  return result;
}
export function visibleCustom(row: Row, dm: boolean) {
  return dm ? { ...row } : select(row, customFields);
}
export function visibleHex(row: Row, dm: boolean) {
  if (dm) return { ...row };
  const result = select(row, hexFields);
  if (result.inhabitants)
    result.inhabitants = scoutInhabitants(String(result.inhabitants));
  const dungeon =
    result.dungeon &&
    !/^(?:no|none|0|false|n\/a|-)$/i.test(String(result.dungeon).trim());
  delete result.dungeon;
  if (dungeon || /dungeon/i.test(String(result.settlement))) {
    result.title = "Ruins";
    delete result.contents;
    delete result.details;
    if (/dungeon/i.test(String(result.settlement))) {
      result.settlement = "Ruins";
      delete result.settlementName;
    }
  }
  for (const k of [
    "title",
    "contents",
    "details",
    "settlement",
    "settlementName",
  ])
    if (result[k] && scoutingDetail(String(result[k]))) delete result[k];
  return result;
}

export function revealedHexes(territories: Row[], scouts: Row[], hexes: Row[]) {
  const active = new Set(territories.map((row) => row.territoryId));
  const keys = new Set<string>();
  const key = (row: Row) =>
    row.territoryId + "::" + hexKey(String(row.hexNumber));
  for (const row of scouts)
    if (row.status === "completed" && row.resultsViewedAt) keys.add(key(row));
  for (const row of hexes)
    if (row.dmRevealed === true || row.dmRevealed === 1) keys.add(key(row));
  return (row: Row) =>
    active.has(row.territoryId) &&
    (keys.has(key(row)) ||
      (!row.captured && hexKey(String(row.hexNumber)) === "4.4"));
}

// Apply projections to new command responses and to previously stored replies.
export function visibleGameResult(source: Row, dm: boolean) {
  const result = { ...source };
  if (result.territory)
    result.territory = visibleTerritory(result.territory, dm);
  if (result.retainer) result.retainer = visibleRetainer(result.retainer);
  if (result.affectedRetainers)
    result.affectedRetainers = result.affectedRetainers.map(visibleRetainer);
  if (result.mission)
    result.mission =
      result.mission.objective !== undefined
        ? visibleCustom(result.mission, dm)
        : visibleScout(result.mission, dm);
  for (const field of ["hex", "plainsHex", "settlementHex"])
    if (result[field]) result[field] = visibleHex(result[field], dm);
  if (result.hexes)
    result.hexes = result.hexes.map((hex: Row) => visibleHex(hex, dm));
  return result;
}
