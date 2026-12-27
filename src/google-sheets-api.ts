import { sessionCacheId, selectionPrefix } from "../shared/selection";
import { canonicalJSON } from "../shared/records.mjs";
import type {
  Scores,
  CareerInput,
  Registration,
} from "../shared/characterSheet";
import { campaignPermissions } from "../shared/permissions";
import { AppError } from "./app/errors";
import { clearDataIssues, diagnosticsScope } from "./app/dataDiagnostics";
import { normalizeSheetResponse, validateResponse } from "./app/validation";
import { requestCampaign, cancelAllReads } from "./app/transport";
import { apiBackend, apiUrl, isDemoMode } from "./app/runtime";
import { appStorage, appStorageKey } from "./app/storage";
import {
  withD1Command,
  fingerprint as requestFingerprint,
} from "./app/d1Commands";
import {
  operations,
  isApiAction,
  apiVersion,
  versionHeader,
  type ActionsFor,
} from "../shared/apiContracts";
import type { ApiInput, ApiResult } from "../shared/apiTypes";
export type * from "../shared/campaign";
import type {
  SheetCharacter,
  SheetPlayer,
  SheetBootstrap,
  SheetTerritoryStatus,
  SheetWalletData,
} from "../shared/campaign";
export async function updateTerritoryChurchTithe(
  input: ApiInput<"territory.tithe.update">,
) {
  return postSheetAction("territory.tithe.update", input);
}
// The backend is fixed for the life of the page. Demo fixtures stay out of D1 startup.
const demo = isDemoMode ? await import("./app/demoApi") : null;
const SCRIPT_URL = isDemoMode ? "https://demo.invalid/sheets" : apiUrl;
function requestSheet(url: string, options?: RequestInit) {
  if (apiBackend === "d1" && !isDemoMode) {
    const headers = new Headers(options?.headers);
    headers.set(versionHeader, apiVersion);
    const init = { ...options, headers };
    if (init.method === "POST" && typeof init.body === "string") {
      const { action } = JSON.parse(init.body);
      if (isApiAction(action) && operations[action].identity === "commandId")
        return withD1Command(init, (next) => requestCampaign(url, next, fetch));
    }
    return requestCampaign(url, init, fetch);
  }
  return requestCampaign(url, options, demo?.demoRequest ?? fetch);
}
// requestCampaign validates the action-specific payload before returning
// the response. Keep JSON decoding consistent in browsers and Worker tests.
async function campaignResult<T>(
  response: Response,
  fallback: string,
): Promise<T> {
  const data: unknown = await response.json();
  if (!data || typeof data !== "object" || !("ok" in data) || data.ok !== true)
    throw new AppError("validation", fallback);
  return data as T;
}

const ACCESS_KEY =
  apiBackend === "sheets"
    ? import.meta.env.VITE_PCM_ACCESS_KEY?.trim() || ""
    : "";
const SESSION_KEY = "pcm-session-token";
const BOOTSTRAP_CACHE_PREFIX = "pcm-bootstrap-cache:v1:";
const BOOTSTRAP_CACHE_LATEST_PREFIX = selectionPrefix;
const SHARED_ROSTER_CACHE_PREFIX = "pcm-shared-roster:v2:";
const BOOTSTRAP_CACHE_VERSION = 1;

type BootstrapCacheEnvelope = {
  version: number;
  sessionFingerprint: string;
  playerId: string;
  characterId: string;
  savedAt: string;
  data: SheetBootstrap;
};

function sessionFingerprint(token = getSessionToken()) {
  return sessionCacheId(token);
}

export function bootstrapCacheKey(
  characterId: string,
  fingerprint = sessionFingerprint(),
) {
  return `${BOOTSTRAP_CACHE_PREFIX}${fingerprint}:${characterId || "none"}`;
}

function latestBootstrapCacheKey(fingerprint = sessionFingerprint()) {
  return `${BOOTSTRAP_CACHE_LATEST_PREFIX}${fingerprint}`;
}
// Selection belongs to the verified session, even when the detailed cache
// has not been populated yet. A preview is never a selection.
export function rememberCharacter(id: string) {
  if (!getSessionToken()) return;
  try {
    appStorage.setItem(latestBootstrapCacheKey(), id);
  } catch {
    // appStorage retains the choice in memory and reports a device storage
    // warning. Switching should still work in this tab.
  }
}
export function rememberedCharacter(characters: SheetCharacter[]) {
  const id = appStorage.getItem(latestBootstrapCacheKey());
  return id && characters.some((c) => c.characterId === id) ? id : "";
}

type SharedRosterCache = {
  version: 2;
  sessionFingerprint: string;
  playerId: string;
  savedAt: string;
  currentPlayer: SheetPlayer;
  players: SheetPlayer[];
  characters: SheetCharacter[];
};

export function getDraftScope() {
  return (
    appStorage.getItem("pcm-draft-account") ||
    loadSharedRosterCache()?.currentPlayer.playerId ||
    getSessionToken() ||
    "anonymous"
  );
}

function sharedRosterCacheKey(fingerprint = sessionFingerprint()) {
  return `${SHARED_ROSTER_CACHE_PREFIX}${fingerprint}`;
}

export const accessChangedEvent = "pcm-access-changed";
let accessRevision = 0;
export function getAccessRevision() {
  return accessRevision;
}
const d1 = apiBackend === "d1" && !isDemoMode;
type Roster = Pick<SheetBootstrap, "currentPlayer" | "players" | "characters">;
function differentScope(previous: SheetPlayer, next: SheetPlayer) {
  return (
    previous.playerId !== next.playerId ||
    previous.role !== next.role ||
    !!previous.isSiteAdmin !== !!next.isSiteAdmin ||
    !!previous.isReferee !== !!next.isReferee ||
    campaignPermissions(previous).territories !==
      campaignPermissions(next).territories
  );
}
function rosterChanged(previous: Roster, next: Roster) {
  return (
    differentScope(previous.currentPlayer, next.currentPlayer) ||
    previous.characters.some(
      (c) =>
        !next.characters.some(
          (n) => n.characterId === c.characterId && n.playerId === c.playerId,
        ),
    )
  );
}

// Another tab may replace the shared roster before this tab's next poll.
export function watchSessionChanges(refresh: () => void) {
  if (!d1) return;
  const changed = (event: StorageEvent) => {
    if (event.key !== null && event.key !== appStorageKey(SESSION_KEY)) {
      if (
        event.key !== appStorageKey(sharedRosterCacheKey()) ||
        !event.oldValue
      )
        return;
      const current = loadSharedRosterCache();
      try {
        const previous = JSON.parse(event.oldValue) as Roster;
        if (current && !rosterChanged(previous, current)) return;
      } catch {
        /* Verify with the server if the old roster cannot be read. */
      }
    }
    accessRevision++;
    cancelAllReads();
    refresh();
  };
  window.addEventListener("storage", changed);
  return () => window.removeEventListener("storage", changed);
}
// Invalidate derived data only. Pending drafts, commands and the session are separate.
// A verified change to ownership remounts the controller. Only this tab's
// immediately following DM session may resume the management screen.
let managementReturn: { revision: number; message: string } | undefined;
export function rosterConfirmation() {
  return managementReturn?.revision === accessRevision
    ? managementReturn.message
    : "";
}
export function dismissRosterConfirmation() {
  managementReturn = undefined;
}
function acceptServerRoster(next: Roster, confirmation?: string) {
  const previous = loadSharedRosterCache();
  const changed = d1 && previous && rosterChanged(previous, next);
  if (changed) {
    accessRevision++;
    cancelAllReads();
    clearBootstrapCache();
    if (
      confirmation &&
      previous.currentPlayer.playerId === next.currentPlayer.playerId &&
      previous.currentPlayer.role === "dm" &&
      next.currentPlayer.role === "dm"
    ) {
      managementReturn = { revision: accessRevision, message: confirmation };
    }
  }
  saveSharedRosterCache(next);
  if (changed && typeof window !== "undefined")
    window.dispatchEvent(new Event(accessChangedEvent));
}
function matchesRoster(data: SheetBootstrap, roster: Roster | null) {
  if (!d1 || !roster) return true;
  const access = campaignPermissions(roster.currentPlayer);
  return (
    !differentScope(data.currentPlayer, roster.currentPlayer) &&
    data.permissions.isDm === access.isDm &&
    data.permissions.territories === access.territories &&
    (!data.selectedCharacterId ||
      roster.characters.some(
        (c) =>
          c.characterId === data.selectedCharacterId &&
          data.characters.some(
            (old) =>
              old.characterId === c.characterId && old.playerId === c.playerId,
          ),
      ))
  );
}
// Repeated permission checks must see cross-tab writes. Reuse the parsed
// roster only for identical storage bytes and only in read-only checks.
let checkedRoster: { raw: string; data: SharedRosterCache } | undefined;
export function loadSharedRosterCache() {
  return readRosterCache(false);
}
export function rosterForCheck() {
  return readRosterCache(true);
}
function readRosterCache(reuse: boolean): {
  currentPlayer: SheetPlayer;
  players: SheetPlayer[];
  characters: SheetCharacter[];
} | null {
  const token = getSessionToken();
  if (!token) return null;
  const fingerprint = sessionFingerprint(token);
  try {
    const raw = appStorage.getItem(sharedRosterCacheKey(fingerprint));
    if (!raw && demo) {
      const { currentPlayer, players, characters } = demo.getDemoBootstrap();
      return { currentPlayer, players, characters };
    }
    if (!raw) return null;
    const cached: SharedRosterCache =
      reuse && checkedRoster?.raw === raw
        ? checkedRoster.data
        : JSON.parse(raw);
    if (
      cached.version !== 2 ||
      cached.sessionFingerprint !== fingerprint ||
      !cached.currentPlayer?.playerId ||
      cached.playerId !== cached.currentPlayer.playerId ||
      !Array.isArray(cached.players) ||
      !Array.isArray(cached.characters)
    )
      return null;
    if (reuse) checkedRoster = { raw, data: cached };
    return {
      currentPlayer: cached.currentPlayer,
      players: cached.players,
      characters: cached.characters,
    };
  } catch {
    return null;
  }
}

export function saveSharedRosterCache(input: {
  currentPlayer: SheetPlayer;
  players: SheetPlayer[];
  characters: SheetCharacter[];
}) {
  const token = getSessionToken();
  if (!token || !input.currentPlayer?.playerId) return;
  const fingerprint = sessionFingerprint(token);
  const cached: SharedRosterCache = {
    version: 2,
    sessionFingerprint: fingerprint,
    playerId: input.currentPlayer.playerId,
    savedAt: new Date().toISOString(),
    currentPlayer: input.currentPlayer,
    players: input.players || [],
    characters: input.characters || [],
  };
  try {
    appStorage.setItem("pcm-draft-account", input.currentPlayer.playerId);
    appStorage.setItem(
      sharedRosterCacheKey(fingerprint),
      JSON.stringify(cached),
    );
  } catch {
    // Account-roster caching must never prevent the app from working.
  }
}

export function loadCachedSheetData(
  characterId?: string,
): SheetBootstrap | null {
  const token = getSessionToken();
  if (!token) return null;
  const fingerprint = sessionFingerprint(token);
  const resolvedCharacterId =
    characterId ||
    appStorage.getItem(latestBootstrapCacheKey(fingerprint)) ||
    "";
  if (!resolvedCharacterId) return demo?.getDemoBootstrap(characterId) ?? null;
  try {
    const raw = appStorage.getItem(
      bootstrapCacheKey(resolvedCharacterId, fingerprint),
    );
    if (!raw) return demo?.getDemoBootstrap(resolvedCharacterId) ?? null;
    const cached = JSON.parse(raw) as BootstrapCacheEnvelope;
    if (
      cached.version !== BOOTSTRAP_CACHE_VERSION ||
      cached.sessionFingerprint !== fingerprint ||
      cached.characterId !== resolvedCharacterId ||
      !cached.data?.ok ||
      !cached.data.currentPlayer?.playerId ||
      cached.playerId !== cached.data.currentPlayer.playerId
    )
      return null;
    normalizeSheetResponse(cached.data);
    validateResponse(
      "bootstrap",
      cached.data,
      resolvedCharacterId === "none" ? undefined : resolvedCharacterId,
    );
    const sharedRoster = loadSharedRosterCache();
    if (!matchesRoster(cached.data, sharedRoster)) return null;
    return sharedRoster
      ? {
          ...cached.data,
          currentPlayer: sharedRoster.currentPlayer,
          players: sharedRoster.players,
          characters: sharedRoster.characters,
        }
      : cached.data;
  } catch {
    return null;
  }
}

export function saveCachedSheetData(data: SheetBootstrap, makeLatest = true) {
  const token = getSessionToken();
  const characterId = data.selectedCharacterId || "none";
  if (!token || !data.ok || !data.currentPlayer?.playerId) return;
  const fingerprint = sessionFingerprint(token);
  if (d1 && !matchesRoster(data, rosterForCheck())) return;
  const envelope: BootstrapCacheEnvelope = {
    version: BOOTSTRAP_CACHE_VERSION,
    sessionFingerprint: fingerprint,
    playerId: data.currentPlayer.playerId,
    characterId,
    savedAt: new Date().toISOString(),
    data,
  };
  try {
    appStorage.setItem(
      bootstrapCacheKey(characterId, fingerprint),
      JSON.stringify(envelope),
    );
    // An administrative tool can cache its data, but is never a running PC.
    if (makeLatest && !(d1 && data.currentPlayer.role === "dm"))
      appStorage.setItem(latestBootstrapCacheKey(fingerprint), characterId);
  } catch {
    // A full or unavailable cache must never prevent the live app from working.
  }
}

export function clearBootstrapCache() {
  checkedRoster = undefined;
  for (let index = appStorage.length - 1; index >= 0; index -= 1) {
    const key = appStorage.key(index);
    if (
      key?.startsWith(BOOTSTRAP_CACHE_PREFIX) ||
      key?.startsWith(BOOTSTRAP_CACHE_LATEST_PREFIX) ||
      key?.startsWith(SHARED_ROSTER_CACHE_PREFIX)
    ) {
      appStorage.removeItem(key);
    }
  }
}

export function getSessionToken() {
  return isDemoMode ? "demo-session" : appStorage.getItem(SESSION_KEY) || "";
}

export function clearSession() {
  accessRevision++;
  clearDataIssues(diagnosticsScope(getSessionToken()));
  try {
    appStorage.setItem("pcm-draft-account", getDraftScope());
  } catch {
    /* Storage feedback preserves an in-memory rescue copy. */
  }
  cancelAllReads();
  appStorage.removeItem(SESSION_KEY);
  clearBootstrapCache();
}

function saveSessionToken(token: string) {
  appStorage.setItem(SESSION_KEY, token);
  rememberCharacter("");
}

export function hasSheetsConnection() {
  return Boolean(SCRIPT_URL);
}

async function getCampaignAction<A extends ActionsFor<"GET">>(
  action: A,
  input: ApiInput<A>,
  fresh = false,
): Promise<ApiResult<A>> {
  if (!SCRIPT_URL) throw new Error("Campaign API URL is not configured.");
  const url = new URL(SCRIPT_URL);
  url.searchParams.set("action", action);
  if (ACCESS_KEY) url.searchParams.set("accessKey", ACCESS_KEY);
  if (action !== "auth.options")
    url.searchParams.set("sessionToken", getSessionToken());
  for (const [key, value] of Object.entries(input))
    if (value !== undefined) url.searchParams.set(key, String(value));
  // A read after a mutation must not join an older in-flight status request.
  if (fresh) url.searchParams.set("afterMutation", crypto.randomUUID());
  url.searchParams.set("_", String(Date.now()));
  return campaignResult(
    await requestSheet(url.toString(), {
      method: "GET",
      cache: "no-store",
      redirect: "follow",
    }),
    "Could not load the campaign.",
  );
}

export const loadWorldAtlas = () => getCampaignAction("world.atlas", {});
export const loadWorldCalendar = () => getCampaignAction("world.calendar", {});

export async function loadTerritoryStatus(
  characterId: string,
  fresh = false,
): Promise<SheetTerritoryStatus> {
  if (!characterId) throw new Error("Select a character first.");
  const data = await getCampaignAction(
    "territory-status",
    { characterId },
    fresh,
  );
  return data;
}
export async function loadJournalData(characterId: string, fresh = false) {
  if (!characterId) throw new Error("Select a character first.");
  const data = await getCampaignAction(
    "journal-status",
    { characterId },
    fresh,
  );
  return data;
}
export async function loadRetainerData(characterId: string, fresh = false) {
  if (!characterId) throw new Error("Select a character first.");
  const data = await getCampaignAction(
    "retainer-status",
    { characterId },
    fresh,
  );
  return data;
}
export async function loadWalletData(
  characterId: string,
): Promise<SheetWalletData> {
  if (!characterId) throw new Error("Select a character first.");
  const data = await getCampaignAction("wallet", { characterId });
  return data;
}
export async function loadTabSyncRevisions(characterId: string) {
  if (!characterId) throw new Error("Select a character first.");
  const data = await getCampaignAction("sync-revisions", { characterId });
  return data.revisions;
}
export async function loadSheetData(
  characterId?: string,
): Promise<SheetBootstrap> {
  const requestSession = getSessionToken(),
    revision = accessRevision;
  const data = await getCampaignAction("bootstrap", {
    characterId: characterId || undefined,
  });
  if (
    d1 &&
    (getSessionToken() !== requestSession || accessRevision !== revision)
  )
    throw new AppError("cancelled", "The active account changed.");
  if (getSessionToken() === requestSession) {
    if (d1) acceptServerRoster(data);
    saveCachedSheetData(data, false);
  }
  return data;
}
export async function postSheetAction<
  A extends ActionsFor<"POST">,
  Input extends ApiInput<A>,
>(action: A, payload: Input): Promise<ApiResult<A, Input>> {
  if (!SCRIPT_URL) throw new Error("Campaign API URL is not configured.");
  const revision = accessRevision,
    token = getSessionToken();
  const response = await requestSheet(SCRIPT_URL, {
    method: "POST",
    redirect: "follow",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({
      ...payload,
      action,
      accessKey: ACCESS_KEY,
      sessionToken: token,
    }),
  });
  if (!response.ok)
    throw new Error(`Campaign API returned ${response.status}.`);
  const result = await campaignResult<ApiResult<A, Input>>(
    response,
    "Could not update the campaign.",
  );
  if (d1 && (token !== getSessionToken() || revision !== accessRevision))
    throw new AppError(
      "uncertain",
      "Access changed during this request. Refresh before continuing.",
    );
  return result;
}
async function refreshAccount(
  action: "account-roster" | "player-roster",
  confirmation?: string,
) {
  const token = getSessionToken(),
    revision = accessRevision;
  const result = await getCampaignAction(action, {});
  if (d1 && (getSessionToken() !== token || revision !== accessRevision))
    throw new AppError("cancelled", "The active account changed.");
  if (getSessionToken() === token && (d1 || action === "account-roster"))
    acceptServerRoster(result, confirmation);
  return result;
}
export function loadAccountRoster() {
  return refreshAccount("account-roster");
}
export async function checkCharacterAvailability(characterId: string) {
  const token = getSessionToken(),
    revision = accessRevision;
  const result = await getCampaignAction(
    "character.availability",
    { characterId },
    true,
  );
  if (token !== getSessionToken() || revision !== accessRevision)
    throw new AppError("cancelled", "The active account changed.");
  return result;
}
export function loadPlayerRoster(confirmation?: string) {
  return refreshAccount("player-roster", confirmation);
}
export async function loadLoginOptions() {
  return (await getCampaignAction("auth.options", {})).players;
}

export async function login(input: ApiInput<"auth.login">) {
  const result = await postSheetAction("auth.login", input);
  if (result.sessionToken) {
    saveSessionToken(result.sessionToken);
    if (result.currentPlayer) {
      saveSharedRosterCache({
        currentPlayer: result.currentPlayer,
        players: result.players || [],
        characters: result.characters || [],
      });
    }
  }
  return result;
}

export async function registerPlayer(input: ApiInput<"auth.register">) {
  return postSheetAction("auth.register", input);
}

export async function changeInitialPassword(
  input: ApiInput<"auth.password.change">,
) {
  const result = await postSheetAction("auth.password.change", input);
  saveSessionToken(result.sessionToken);
  saveSharedRosterCache({
    currentPlayer: result.currentPlayer,
    players: result.players || [],
    characters: result.characters || [],
  });
  return result;
}

export async function loadRecoveryQuestion(
  input: ApiInput<"auth.recovery.question">,
) {
  return postSheetAction("auth.recovery.question", input);
}

export async function resetForgottenPassword(
  input: ApiInput<"auth.recovery.reset">,
) {
  return postSheetAction("auth.recovery.reset", input);
}

export async function logout() {
  try {
    await postSheetAction("auth.logout", {});
  } finally {
    clearSession();
  }
}

export async function updateCampaignName(campaignName: string) {
  return postSheetAction("campaign.update", {
    campaignName,
  });
}

export async function updatePlayerAccess(
  input: ApiInput<"player.access.update">,
) {
  return postSheetAction("player.access.update", input);
}

export async function updateDiscordWebhook(
  targetPlayerId: string,
  webhookUrl: string,
) {
  return postSheetAction("discord.webhook.update", {
    targetPlayerId,
    webhookUrl,
  });
}

export async function updateCharacterDiscordThread(
  input: ApiInput<"discord.thread.update">,
) {
  return postSheetAction("discord.thread.update", input);
}

export async function sendJournalEntryToDiscord(
  input: ApiInput<"journal.discord.send">,
) {
  return postSheetAction("journal.discord.send", input);
}

export async function saveSheetTransaction(
  input: ApiInput<"transaction.create">,
) {
  if (!SCRIPT_URL) return null;

  const data = await postSheetAction("transaction.create", {
    characterId: input.characterId,
    label: input.label,
    type: input.type,
    pp: input.pp,
    gp: input.gp,
    sp: input.sp,
    cp: input.cp,
    note: input.note || "",
    preserveSigns: Boolean(input.preserveSigns),
    clientMutationId: input.clientMutationId || "",
  });
  return data.transaction;
}

export async function backupLocalWallet(input: ApiInput<"wallet.backup.save">) {
  return postSheetAction("wallet.backup.save", {
    ...input,
    clientMutationId: input.clientMutationId || crypto.randomUUID(),
  });
}

export async function loadLocalWalletBackup(characterId: string) {
  return postSheetAction("wallet.backup.load", { characterId });
}

export async function deleteSheetTransaction(
  input: ApiInput<"transaction.delete">,
) {
  return postSheetAction("transaction.delete", input);
}

export async function saveRecurringExpense(
  input: ApiInput<"recurring.create">,
) {
  return postSheetAction("recurring.create", input);
}

export async function cancelRecurringExpense(
  characterId: string,
  scheduleId: string,
) {
  return postSheetAction("recurring.cancel", {
    characterId,
    scheduleId,
  });
}

export async function updateRecurringExpense(
  input: ApiInput<"recurring.update">,
) {
  return postSheetAction("recurring.update", input);
}

export async function saveRetainer(input: ApiInput<"retainer.create">) {
  return postSheetAction("retainer.create", input);
}

export async function updateRetainer(input: ApiInput<"retainer.update">) {
  return postSheetAction("retainer.update", input);
}

export async function deleteRetainer(
  characterId: string,
  retainerId: string,
  expectedUpdatedAt?: string,
) {
  return postSheetAction("retainer.delete", {
    characterId,
    retainerId,
    expectedUpdatedAt,
  });
}

export async function saveTerritory(input: ApiInput<"territory.create">) {
  return postSheetAction("territory.create", input);
}

export async function updateTerritory(input: ApiInput<"territory.update">) {
  return postSheetAction("territory.update", input);
}

export async function deleteTerritory(
  characterId: string,
  territoryId: string,
) {
  return postSheetAction("territory.delete", {
    characterId,
    territoryId,
  });
}

export async function uploadTerritoryMap(
  input: ApiInput<"territory.map.upload">,
) {
  return postSheetAction("territory.map.upload", input);
}

export async function uploadTerritoryPoiMap(
  input: ApiInput<"territory.poi-map.upload">,
) {
  return postSheetAction("territory.poi-map.upload", input);
}

export async function importTerritoryWorkbook(
  input: ApiInput<"territory.workbook.import">,
) {
  return postSheetAction("territory.workbook.import", input);
}

export async function uploadCharacterPortrait(
  input: ApiInput<"character.portrait.upload">,
) {
  return postSheetAction("character.portrait.upload", input);
}

export async function deleteCharacterPortrait(characterId: string) {
  return postSheetAction("character.portrait.delete", { characterId });
}

export async function startScoutingMission(input: ApiInput<"scouting.start">) {
  return postSheetAction("scouting.start", input);
}

export async function createCustomMission(
  input: ApiInput<"mission.custom.create">,
) {
  return postSheetAction("mission.custom.create", input);
}

export async function completeScoutingMissionForTesting(
  input: ApiInput<"scouting.complete-test">,
) {
  return postSheetAction("scouting.complete-test", input);
}

export async function promoteScoutingSerjeants(
  input: ApiInput<"scouting.promote-serjeants">,
) {
  return postSheetAction("scouting.promote-serjeants", input);
}

export async function viewScoutingMissionResults(
  input: ApiInput<"scouting.view-results">,
) {
  return postSheetAction("scouting.view-results", input);
}

export async function dismissScoutingMission(
  input: ApiInput<"scouting.dismiss">,
) {
  return postSheetAction("scouting.dismiss", input);
}

export async function upsertTerritoryHex(
  input: ApiInput<"territory.hex.upsert">,
) {
  return postSheetAction("territory.hex.upsert", input);
}

export async function saveTerritoryManagement(
  input: ApiInput<"territory.management.update">,
) {
  return postSheetAction("territory.management.update", input);
}

export async function saveTerritoryFieldAllocation(
  input: ApiInput<"territory.fields.update">,
) {
  return postSheetAction("territory.fields.update", input);
}

export async function startSettlementFieldExpansion(
  input: ApiInput<"territory.fields.expand">,
) {
  return postSheetAction("territory.fields.expand", input);
}

export async function startFarmlandDevelopment(
  input: ApiInput<"territory.farmland.start">,
) {
  return postSheetAction("territory.farmland.start", input);
}

export async function rollTerritoryRecruitment(
  input: ApiInput<"territory.recruitment.roll">,
) {
  return postSheetAction("territory.recruitment.roll", input);
}

export async function completeTerritoryRecruitment(
  input: ApiInput<"territory.recruitment.complete">,
) {
  return postSheetAction("territory.recruitment.complete", input);
}

export async function denyTerritoryRecruitment(
  input: ApiInput<"territory.recruitment.deny">,
) {
  return postSheetAction("territory.recruitment.deny", input);
}

export async function resetTerritoryRecruitment(
  input: ApiInput<"territory.recruitment.reset">,
) {
  return postSheetAction("territory.recruitment.reset", input);
}

export async function readCharacterSheet(characterId: string, fresh = false) {
  const result = await getCampaignAction("sheet.read", { characterId }, fresh);
  return result.sheet;
}

export type CharacterCreation = {
  confirmedSameNameIds?: string[];
  scores: Scores;
  exceptionalStrength?: number;
  additionalClasses?: CareerInput[];
  playerName: string;
  targetPlayerId?: string;
  name: string;
  className: string;
  level: number;
  clientMutationId?: string;
};
export async function saveSheetCharacter(input: CharacterCreation) {
  if (!isDemoMode && apiBackend !== "d1")
    throw new AppError(
      "unsupported",
      "Character sheets require the campaign database.",
    );
  const payload: Registration = {
    targetPlayerId: input.targetPlayerId || undefined,
    name: input.name.trim(),
    classes: [
      { label: input.className.trim(), level: input.level },
      ...(input.additionalClasses ?? []),
    ],
    scores: input.scores,
    exceptionalStrength: input.exceptionalStrength,
  };
  const legacyKey = `pcm-character-create:v1:${getDraftScope()}`;
  const fingerprint = canonicalJSON(payload);
  let key = legacyKey,
    mutationId = input.clientMutationId;
  if (d1 && !mutationId) {
    // An unrelated second character must not replace a lost first response.
    const token = getSessionToken(),
      scope = getDraftScope();
    const hash = await requestFingerprint(fingerprint);
    if (token !== getSessionToken() || scope !== getDraftScope())
      throw new AppError("cancelled", "The active account changed.");
    key = legacyKey + ":" + hash;
    const legacy = appStorage.getItem(legacyKey);
    if (legacy) {
      try {
        if (JSON.parse(legacy)?.fingerprint === fingerprint) key = legacyKey;
      } catch {
        /* Preserve unknown legacy data. */
      }
    }
    const previous = appStorage.getItem(key);
    if (previous) {
      try {
        const saved = JSON.parse(previous);
        if (typeof saved.mutationId !== "string" || !saved.mutationId)
          throw Error();
        mutationId = saved.mutationId;
      } catch {
        throw new AppError(
          "storage",
          "Cannot read the previous creation ID. Check the campaign roster before creating this character.",
        );
      }
    } else {
      mutationId = crypto.randomUUID();
      appStorage.setItemDurably(
        key,
        JSON.stringify({
          mutationId,
          requestHash: hash,
          ownerId:
            payload.targetPlayerId ||
            loadSharedRosterCache()?.currentPlayer.playerId,
        }),
      );
    }
  }
  const data = await postSheetAction("character.register", {
    ...payload,
    ...(input.confirmedSameNameIds?.length
      ? { confirmedSameNameIds: input.confirmedSameNameIds }
      : {}),
    clientMutationId: mutationId,
  });
  if (apiBackend === "d1" && !isDemoMode && mutationId) {
    try {
      if (
        JSON.parse(appStorage.getItem(key) || "null")?.mutationId === mutationId
      )
        appStorage.removeItem(key);
    } catch {
      /* A confirmed request remains safe to retry with its original ID. */
    }
  }
  return data.character;
}

export async function updateSheetCharacter(input: {
  characterId: string;
  name: string;
  className: string;
  level: number;
  expectedVersion?: number;
}) {
  if (
    apiBackend === "d1" &&
    !isDemoMode &&
    !Number.isSafeInteger(input.expectedVersion)
  )
    throw new AppError(
      "rejected",
      "Refresh the character roster before saving these changes.",
    );
  const result = await postSheetAction("character.update", {
    characterId: input.characterId,
    name: input.name,
    class: input.className,
    level: input.level,
    expectedVersion: input.expectedVersion,
  });
  return result.character;
}

export async function deleteSheetCharacter(
  characterId: string,
  expectedVersion?: number,
) {
  if (
    apiBackend === "d1" &&
    !isDemoMode &&
    !Number.isSafeInteger(expectedVersion)
  )
    throw new AppError(
      "rejected",
      "Refresh the character roster before deleting this character.",
    );
  return postSheetAction("character.delete", { characterId, expectedVersion });
}

export async function saveJournalEntry(input: {
  characterId: string;
  clientMutationId?: string;
  title: string;
  tags: string[];
  notes: string;
}) {
  const result = await postSheetAction("journal.create", {
    characterId: input.characterId,
    clientMutationId: input.clientMutationId,
    title: input.title,
    category: input.tags.join(", "),
    notes: input.notes,
  });
  return result.entry;
}

export async function updateJournalEntry(input: {
  expectedUpdatedAt?: string;
  entryId: string;
  characterId: string;
  title: string;
  tags: string[];
  notes: string;
}) {
  const result = await postSheetAction("journal.update", {
    expectedUpdatedAt: input.expectedUpdatedAt,
    entryId: input.entryId,
    characterId: input.characterId,
    title: input.title,
    category: input.tags.join(", "),
    notes: input.notes,
  });
  return result.entry;
}

export async function deleteJournalEntry(input: ApiInput<"journal.delete">) {
  return postSheetAction("journal.delete", input);
}

export async function loadBackendStatus(): Promise<
  import("../shared/backendStatus").BackendStatus
> {
  if (apiBackend !== "d1" || isDemoMode)
    throw new Error("Backend status is available for live D1 campaigns.");
  return getCampaignAction("backend.status", {});
}
