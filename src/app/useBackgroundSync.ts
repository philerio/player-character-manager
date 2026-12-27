import { useSaveOnSwitch } from "./useSaveOnSwitch";
import { apiBackend, isDemoMode } from "./runtime";
import type { AppModal, Section } from "./core";
import {
  hasPendingChanges,
  needsSaveApproval,
  resources as campaignResources,
} from "./services/resources";
import {
  draftEvents,
  captureSession,
  type ResourceName,
} from "./services/campaign";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import {
  clearSession,
  getAccessRevision,
  getSessionToken,
  loadCachedSheetData,
  loadSharedRosterCache,
  saveCachedSheetData,
  loadAccountRoster,
  loadTabSyncRevisions,
  type SheetBootstrap,
  type SheetCharacter,
  type SheetPlayer,
  type SheetRetainer,
  type SheetTerritory,
  type SheetTerritoryHex,
  type SheetScoutingMission,
  type SheetCustomMission,
  type SheetJournalEntry,
} from "../google-sheets-api";
import {
  loadTerritoryDraft,
  clearTerritoryDraft,
  saveTerritoryDraft,
  mergePublishedTerritoryReveals,
  reconcileLocalScoutingTimersWithAuthoritative,
} from "./territoryStorage";
import {
  loadAcceptedTabSyncRevisions,
  saveAcceptedTabSyncRevisions,
} from "./syncStorage";
import { hasStorageFailure } from "./storage";
import { cancelCharacterReads } from "./transport";
import { AppError, errorMessage, type SyncProgress } from "./errors";

export type { ResourceName } from "./services/campaign";
export type ResourceState = {
  status: "idle" | "loading" | "cached" | "ready" | "error";
  hasData: boolean;
  error: string;
  updatedAt: string;
  conflict?: boolean;
};
export type Resources = Record<ResourceName, ResourceState>;
const blank = (): ResourceState => ({
  status: "idle",
  hasData: false,
  error: "",
  updatedAt: "",
});
const names: ResourceName[] = ["journal", "retainers", "territories"];
const refreshAge = 120_000;
function inUse(name: ResourceName, section: Section, modal: AppModal) {
  if (name === "retainers")
    return (
      section === "retainers" ||
      section === "territories" ||
      modal === "recurring-expenses" ||
      modal === "retainer"
    );
  if (name === "journal")
    return section === "journal" || modal === "journal-entry";
  return section === "territories" || modal === "territory";
}
type Context = {
  selectedCharacterIdRef: RefObject<string>;
  characterLoadRequestRef: RefObject<number>;
  cacheBaseRef: RefObject<SheetBootstrap | null>;
  selectedCharacter: SheetCharacter | undefined;
  currentPlayer: SheetPlayer | null;
  permissions: SheetBootstrap["permissions"];
  setRosterReady: Dispatch<SetStateAction<boolean>>;
  setRosterRefreshing: Dispatch<SetStateAction<boolean>>;
  setRosterRefreshError: Dispatch<SetStateAction<string>>;
  setAuthenticated: Dispatch<SetStateAction<boolean>>;
  setCurrentPlayer: Dispatch<SetStateAction<SheetPlayer | null>>;
  setPlayers: Dispatch<SetStateAction<SheetPlayer[]>>;
  setCharacters: Dispatch<SetStateAction<SheetCharacter[]>>;
  setPermissions: Dispatch<SetStateAction<SheetBootstrap["permissions"]>>;
  accountPermissions: (
    player: SheetPlayer | null | undefined,
  ) => SheetBootstrap["permissions"];
  setJournalEntries: Dispatch<SetStateAction<SheetJournalEntry[]>>;
  setJournalDraftDirty: Dispatch<SetStateAction<boolean>>;
  setRetainerDraftDirty: Dispatch<SetStateAction<boolean>>;
  setTerritoryDraftDirty: Dispatch<SetStateAction<boolean>>;
  setRetainers: Dispatch<SetStateAction<SheetRetainer[]>>;
  setTerritories: Dispatch<SetStateAction<SheetTerritory[]>>;
  setManagedTerritories: Dispatch<SetStateAction<SheetTerritory[]>>;
  setScoutingMissions: Dispatch<SetStateAction<SheetScoutingMission[]>>;
  setCustomMissions: Dispatch<SetStateAction<SheetCustomMission[]>>;
  setTerritoryHexes: Dispatch<SetStateAction<SheetTerritoryHex[]>>;
  syncJournalToCampaign: () => Promise<void>;
  clearSaveError: (name: ResourceName) => void;
  syncRetainersToCampaign: () => Promise<void>;
  syncTerritoryData: () => Promise<void>;
};
export function useBackgroundSync(
  getContext: () => Context,
  {
    characterId,
    authenticated,
    section,
    modal,
    retainerDirty,
    territoryDirty,
    journalDirty,
  }: {
    characterId: string;
    authenticated: boolean;
    section: Section;
    modal: AppModal;
    retainerDirty: boolean;
    territoryDirty: boolean;
    journalDirty: boolean;
  },
) {
  const contextRef = useRef(getContext);
  contextRef.current = getContext;
  const screen = useRef({ section, modal });
  screen.current = { section, modal };
  const [states, setStates] = useState<Record<string, Resources>>({});
  const stateRef = useRef(states);
  stateRef.current = states;
  const [online, setOnline] = useState(
    typeof navigator === "undefined" || navigator.onLine,
  );
  const [refreshing, setRefreshing] = useState(false);
  const [foregroundRefreshing, setForegroundRefreshing] = useState(false);
  const [phase, setPhase] = useState("");
  const [progress, setProgress] = useState<SyncProgress | null>(null);
  const [error, setError] = useState("");
  const lock = useRef<Promise<void> | null>(null);
  const switching = useSaveOnSwitch(
    () => contextRef.current().selectedCharacterIdRef.current,
    lock,
    authenticated,
  );
  const generation = useRef(0);
  const lastCheck = useRef(0);
  const lastRosterCheck = useRef(Date.now());
  const ready = useRef(false);
  // Other windows share local storage, but not this page's rendered snapshot.
  const seen = useRef(new Map<string, number>());
  const update = (
    id: string,
    name: ResourceName,
    patch: Partial<ResourceState>,
  ) =>
    setStates((previous) => {
      const current = previous[id] || {
        journal: blank(),
        retainers: blank(),
        territories: blank(),
      };
      const next = {
        ...previous,
        [id]: {
          ...current,
          [name]: { ...current[name], conflict: false, ...patch },
        },
      };
      stateRef.current = next;
      return next;
    });
  const run = useCallback(
    async ({
      force = false,
      interactive = false,
      flush = true,
      only,
    }: {
      force?: boolean;
      interactive?: boolean;
      flush?: boolean;
      only?: ResourceName;
    } = {}): Promise<void> => {
      const ctx = contextRef.current();
      const id = ctx.selectedCharacterIdRef.current;
      if (!authenticated || !id) return;
      const token = getSessionToken(),
        access = getAccessRevision();
      const requestGeneration = generation.current,
        selection = ctx.characterLoadRequestRef.current;
      const current = () =>
        generation.current === requestGeneration &&
        ctx.selectedCharacterIdRef.current === id &&
        ctx.characterLoadRequestRef.current === selection &&
        token === getSessionToken() &&
        access === getAccessRevision();
      if (lock.current) {
        await lock.current;
        if (!current()) return;
        return run({ force, interactive, flush, only });
      }
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setOnline(false);
        setError(
          "Offline. Showing saved data; pending changes will sync when connected.",
        );
        for (const name of names)
          if (!stateRef.current[id]?.[name]?.hasData)
            update(id, name, {
              status: "error",
              error:
                "This data is not available on this device yet. Reconnect to load it.",
            });
        return;
      }
      const work = async () => {
        if (current()) {
          setRefreshing(true);
          setForegroundRefreshing(
            interactive ||
              names.some((name) => !stateRef.current[id]?.[name]?.hasData),
          );
          setError("");
          setPhase("Checking campaign updates…");
        }
        try {
          const cachedAccount = loadSharedRosterCache();
          const fetchRoster =
            (force && !only) ||
            (!only &&
              Date.now() - lastRosterCheck.current >
                (apiBackend === "d1" && !isDemoMode ? 10_000 : 120_000)) ||
            (!ctx.currentPlayer && !cachedAccount);
          const targets = only ? [only] : names;
          let completed = 0;
          const total = targets.length + 1 + (fetchRoster ? 1 : 0);
          const advance = (steps = 1) => {
            completed += steps;
            if (current())
              setProgress({
                completed,
                total,
                label: `${completed} of ${total} data checks complete`,
              });
          };
          if (current())
            setProgress({
              completed: 0,
              total,
              label: "Checking campaign data",
            });
          if (fetchRoster) ctx.setRosterRefreshing(true);
          // Independent metadata reads share one round trip instead of blocking each other.
          const [accountResult, revisionResult] = await Promise.allSettled([
            fetchRoster ? loadAccountRoster() : Promise.resolve(cachedAccount),
            loadTabSyncRevisions(id),
          ]);
          if (!current()) return;
          if (fetchRoster) ctx.setRosterRefreshing(false);
          if (accountResult.status === "rejected") {
            ctx.setRosterRefreshError(errorMessage(accountResult.reason));
            throw accountResult.reason;
          }
          if (revisionResult.status === "rejected") throw revisionResult.reason;
          const account = accountResult.value;
          let player = ctx.currentPlayer;
          if (account) {
            if (!account.characters.some((row) => row.characterId === id))
              throw new AppError(
                "conflict",
                "This character is no longer in the campaign roster. The local working copy is kept; choose another character or contact the DM.",
              );
            if (!ctx.cacheBaseRef.current) {
              const base: SheetBootstrap = {
                ok: true,
                loadedTabs: [],
                campaignName: "Campaign",
                coinWeightPerPound: 10,
                discordWebhookConfigured: false,
                currentPlayer: account.currentPlayer,
                players: account.players,
                permissions: ctx.accountPermissions(account.currentPlayer),
                characters: account.characters,
                selectedCharacterId: id,
                balance: { pp: 0, gp: 0, sp: 0, cp: 0 },
                transactions: [],
                recurringExpenses: [],
                retainers: [],
                territories: [],
                territoryHexes: [],
                scoutingMissions: [],
                customMissions: [],
                journal: [],
              };
              ctx.cacheBaseRef.current = base;
              saveCachedSheetData(base);
            }
            player = account.currentPlayer;
            if (fetchRoster) {
              ctx.setCurrentPlayer(player);
              ctx.setPlayers(account.players);
              ctx.setCharacters(account.characters);
              ctx.setPermissions(ctx.accountPermissions(player));
              ctx.setRosterReady(true);
              ctx.setRosterRefreshError("");
              lastRosterCheck.current = Date.now();
            }
          }
          const revisions = revisionResult.value;
          const sheetRevision = revisions.sheet;
          if (
            !fetchRoster &&
            sheetRevision &&
            sheetRevision > (ctx.selectedCharacter?.sheetRevision ?? 0)
          ) {
            ctx.setCharacters((list) =>
              list.map((c) =>
                c.characterId === id && sheetRevision > (c.sheetRevision ?? 0)
                  ? { ...c, sheetRevision }
                  : c,
              ),
            );
          }
          advance(fetchRoster ? 2 : 1);
          const accepted = loadAcceptedTabSyncRevisions(id);
          const mayWrite =
            !!player &&
            ctx.selectedCharacter?.characterId === id &&
            (player.role === "dm" ||
              ctx.selectedCharacter.playerId === player.playerId);
          const failures: string[] = [];
          const syncResource = async (name: ResourceName) => {
            try {
              if (!current()) return;
              let dirty = hasPendingChanges(name, id);
              let sent = false;
              const key = id + ":" + name;
              const advanced =
                revisions[name] !== (seen.current.get(key) ?? accepted[name]);
              const priorError = stateRef.current[id]?.[name]?.error;
              const held = dirty && needsSaveApproval(name, id);
              if (
                dirty &&
                apiBackend === "d1" &&
                !isDemoMode &&
                (!flush ||
                  advanced ||
                  force ||
                  stateRef.current[id]?.[name]?.error)
              ) {
                try {
                  const { reconcileDraft } =
                    await import("./services/recovery");
                  if (!current()) return;
                  const recovered = await reconcileDraft(
                    name,
                    id,
                    advanced,
                    current,
                  );
                  if (!current() || !recovered) return;
                  const live = contextRef.current(),
                    patch = recovered.view;
                  dirty = recovered.pending;
                  if ("journal" in patch) {
                    live.setJournalEntries(patch.journal);
                    live.setJournalDraftDirty(dirty);
                  } else if ("retainers" in patch) {
                    live.setRetainers(patch.retainers);
                    live.setRetainerDraftDirty(dirty);
                  } else {
                    live.setTerritories(patch.territories);
                    live.setTerritoryHexes(patch.territoryHexes);
                    live.setScoutingMissions(patch.scoutingMissions);
                    live.setCustomMissions(patch.customMissions);
                    live.setTerritoryDraftDirty(dirty);
                  }
                  if (recovered.conflict)
                    throw new AppError(
                      "conflict",
                      "Your local edits are preserved. Compare the working copy with the campaign before continuing.",
                    );
                  if (!dirty) live.clearSaveError(name);
                  if (advanced)
                    saveAcceptedTabSyncRevisions(id, {
                      ...loadAcceptedTabSyncRevisions(id),
                      [name]: revisions[name],
                    });
                  if (dirty && priorError && !force && flush) return;
                  update(id, name, {
                    status: dirty ? "cached" : "ready",
                    hasData: true,
                    error: "",
                  });
                } catch (reason) {
                  if (!current()) return;
                  if (reason instanceof AppError && reason.code === "session")
                    throw reason;
                  const message = errorMessage(reason);
                  update(id, name, {
                    status: "error",
                    error: message,
                    conflict: true,
                  });
                  failures.push(message);
                  return;
                }
              } else if (dirty && advanced) {
                // Visibility can advance without discarding pending orders or field edits.
                if (name === "territories") {
                  try {
                    const remote = await campaignResources.territories.load(
                      id,
                      true,
                    );
                    if (!current()) return;
                    const latest = loadTerritoryDraft(id);
                    if (latest?.operations.length) {
                      const merged = mergePublishedTerritoryReveals(
                        latest,
                        remote.territoryHexes,
                        remote.territories,
                      );
                      if (JSON.stringify(merged) !== JSON.stringify(latest))
                        saveTerritoryDraft(merged);
                      contextRef
                        .current()
                        .setTerritoryHexes(merged.territoryHexes);
                      contextRef.current().setTerritories(merged.territories);
                    }
                  } catch (reason) {
                    if (reason instanceof AppError && reason.code === "session")
                      throw reason;
                    if (!current()) return;
                    const message = errorMessage(reason);
                    update(id, name, { status: "error", error: message });
                    failures.push(message);
                    return;
                  }
                }
                const message =
                  "Campaign data changed while this device had pending edits. Your local edits are preserved. Download your working copy before loading the campaign copy, which replaces those pending edits.";
                update(id, name, {
                  status: "error",
                  error: message,
                  conflict: true,
                });
                failures.push(message);
                return;
              }
              if (
                dirty &&
                flush &&
                mayWrite &&
                !held &&
                (name !== "territories" ||
                  ctx.accountPermissions(player).territories) &&
                !hasStorageFailure() &&
                (force || !priorError)
              ) {
                setPhase(`Sending pending ${name} changes…`);
                try {
                  await (name === "retainers"
                    ? ctx.syncRetainersToCampaign()
                    : name === "territories"
                      ? ctx.syncTerritoryData()
                      : ctx.syncJournalToCampaign());
                  sent = true;
                } catch (reason) {
                  if (reason instanceof AppError && reason.code === "session")
                    throw reason;
                  const message = errorMessage(reason);
                  update(id, name, { status: "error", error: message });
                  failures.push(message);
                  return;
                }
                if (!current()) return;
              }
              // Never refresh over a working draft, including edits made while a write was in flight.
              if (hasPendingChanges(name, id)) return;
              const state = stateRef.current[id]?.[name];
              // Reuse only snapshots this page actually verified. Keep checking
              // access and revisions even when a screen isn't being used.
              const inactive =
                apiBackend === "d1" &&
                !isDemoMode &&
                state?.status === "ready" &&
                seen.current.get(key) === revisions[name] &&
                !inUse(name, screen.current.section, screen.current.modal);
              const stale =
                !state?.updatedAt ||
                Date.now() - new Date(state.updatedAt).getTime() >
                  (inactive ? 600_000 : refreshAge);
              if (!sent && !force && !stale && state?.hasData && !advanced)
                return;
              const resource = campaignResources[name];
              const draftBefore = JSON.stringify(resource.draft(id));
              update(id, name, { status: "loading", error: "" });
              setPhase("Refreshing campaign data…");
              try {
                // A save can advance the version after the initial check.
                // Read it before the snapshot, never after. Territory saves
                // already did this as part of verifying published reveals.
                const snapshotRevision = !sent
                  ? revisions[name]
                  : name === "territories"
                    ? loadAcceptedTabSyncRevisions(id).territories
                    : (await loadTabSyncRevisions(id))[name];
                if (!current()) return;
                const patch = await resource.load(
                  id,
                  sent || force || advanced,
                );
                if (!current()) return;
                const draftAfter = JSON.stringify(resource.draft(id));
                if (draftBefore !== draftAfter) {
                  update(id, name, { status: "cached", hasData: true });
                  return;
                }
                const live = contextRef.current();
                if ("journal" in patch) {
                  live.setJournalEntries(patch.journal);
                  live.setJournalDraftDirty(false);
                } else if ("retainers" in patch) {
                  live.setRetainers(patch.retainers);
                  live.setRetainerDraftDirty(false);
                } else {
                  // This unchanged snapshot has no pending operations. It
                  // must not shadow the latest campaign state.
                  clearTerritoryDraft(id);
                  live.setTerritoryDraftDirty(false);
                  reconcileLocalScoutingTimersWithAuthoritative(
                    id,
                    patch.scoutingMissions,
                  );
                  live.setTerritories(patch.territories);
                  live.setScoutingMissions(patch.scoutingMissions);
                  live.setCustomMissions(patch.customMissions);
                  live.setTerritoryHexes(patch.territoryHexes);
                }
                const base =
                  live.cacheBaseRef.current || loadCachedSheetData(id);
                if (base?.selectedCharacterId === id) {
                  const next = {
                    ...base,
                    ...patch,
                    loadedTabs: [
                      ...new Set([
                        ...(base.loadedTabs ??
                          ([
                            "wallet",
                            "journal",
                            "retainers",
                            "territories",
                          ] as const)),
                        name,
                      ]),
                    ],
                  };
                  live.cacheBaseRef.current = next;
                  saveCachedSheetData(next);
                }
                seen.current.set(key, snapshotRevision);
                live.clearSaveError(name);
                const latestAccepted = loadAcceptedTabSyncRevisions(id);
                saveAcceptedTabSyncRevisions(id, {
                  ...latestAccepted,
                  [name]: Math.max(latestAccepted[name], snapshotRevision),
                });
                update(id, name, {
                  status: "ready",
                  hasData: true,
                  updatedAt: new Date().toISOString(),
                  error: "",
                });
              } catch (reason) {
                if (!current()) return;
                if (reason instanceof AppError && reason.code === "session")
                  throw reason;
                const message = errorMessage(reason);
                update(id, name, { status: "error", error: message });
                failures.push(message);
              }
            } finally {
              advance();
            }
          };
          const hasPending = targets.some((name) =>
            hasPendingChanges(name, id),
          );
          if (flush && hasPending) {
            // Related writes retain their ordering; only independent reads run together.
            for (const name of targets) await syncResource(name);
          } else {
            const results = await Promise.allSettled(targets.map(syncResource));
            const rejected = results.filter(
              (result): result is PromiseRejectedResult =>
                result.status === "rejected",
            );
            if (rejected.length)
              throw (
                rejected.find(
                  (result) =>
                    result.reason instanceof AppError &&
                    result.reason.code === "session",
                )?.reason || rejected[0].reason
              );
          }
          if (current()) {
            ready.current = true;
            lastCheck.current = Date.now();
            if (failures.length) setError(failures[0]);
          }
        } catch (reason) {
          if (!current()) return;
          if (reason instanceof AppError && reason.code === "cancelled") return;
          ready.current = false;
          const message = errorMessage(reason);
          setError(message);
          if (reason instanceof AppError && reason.code === "session") {
            clearSession();
            ctx.setAuthenticated(false);
          }
          for (const name of names)
            if (!stateRef.current[id]?.[name]?.hasData)
              update(id, name, { status: "error", error: message });
        } finally {
          if (current()) {
            setRefreshing(false);
            setForegroundRefreshing(false);
            setPhase("");
            setProgress(null);
            ctx.setRosterRefreshing(false);
          }
        }
      };
      const promise = work();
      lock.current = promise;
      try {
        await promise;
      } finally {
        if (lock.current === promise) lock.current = null;
      }
    },
    [authenticated],
  );

  useEffect(() => {
    generation.current++;
    if (!authenticated) seen.current.clear();
    ready.current = false;
    lock.current = null;
    setRefreshing(false);
    setForegroundRefreshing(false);
    setProgress(null);
    setError("");
    if (!characterId || !authenticated) return;
    const cache = loadCachedSheetData(characterId);
    const cached = (name: ResourceName) =>
      Boolean(
        cache &&
        (cache.loadedTabs === undefined || cache.loadedTabs.includes(name)),
      );
    const resources: Resources = {
      journal: blank(),
      retainers: blank(),
      territories: blank(),
    };
    for (const name of names) {
      const hasData =
        cached(name) || Boolean(campaignResources[name].draft(characterId));
      resources[name] = {
        ...blank(),
        hasData,
        status: hasData
          ? stateRef.current[characterId]?.[name]?.status === "ready"
            ? "ready"
            : "cached"
          : "loading",
        updatedAt: cached(name)
          ? stateRef.current[characterId]?.[name]?.updatedAt || ""
          : "",
      };
    }
    setStates((previous) => {
      const next = { ...previous, [characterId]: resources };
      stateRef.current = next;
      return next;
    });
    const changed = (event: Event) => {
      const { name, characterId: id } = (
        event as CustomEvent<{ name: ResourceName; characterId: string }>
      ).detail;
      if (
        id === characterId &&
        names.includes(name) &&
        hasPendingChanges(name, id)
      )
        update(id, name, { status: "cached", hasData: true, error: "" });
    };
    draftEvents.addEventListener("staged", changed);
    const refreshHirelings = (event: Event) => {
      if ((event as CustomEvent<string>).detail === characterId)
        void run({ force: true, only: "retainers", flush: false });
    };
    window.addEventListener("pcm-hirelings-changed", refreshHirelings);
    for (const name of names) contextRef.current().clearSaveError(name);
    const origin = captureSession();
    const prior = switching.enter(characterId);
    const check = () => {
      if (
        origin.current() &&
        contextRef.current().selectedCharacterIdRef.current === characterId
      )
        void run({ flush: false });
    };
    if (prior) void prior.then(check);
    else check();
    return () => {
      generation.current++;
      draftEvents.removeEventListener("staged", changed);
      window.removeEventListener("pcm-hirelings-changed", refreshHirelings);
      cancelCharacterReads(characterId);
      switching.leave(
        characterId,
        origin,
        names.filter((name) => !stateRef.current[characterId]?.[name]?.error),
      );
    };
  }, [characterId, authenticated, run]);
  useEffect(() => {
    if (apiBackend !== "d1" || isDemoMode || !authenticated || !characterId)
      return;
    // An inactive snapshot may have skipped the ordinary two-minute check.
    const stale = names.some((name) => {
      const state = stateRef.current[characterId]?.[name];
      return (
        inUse(name, section, modal) &&
        state?.status === "ready" &&
        Date.now() - Date.parse(state.updatedAt) > refreshAge
      );
    });
    if (stale) void run({ flush: false });
  }, [section, modal, characterId, authenticated, run]);
  useEffect(() => {
    if (
      !characterId ||
      !authenticated ||
      refreshing ||
      !online ||
      hasStorageFailure() ||
      (!retainerDirty && !territoryDirty && !journalDirty)
    )
      return;
    const eligible = names.some(
      (name) =>
        !states[characterId]?.[name]?.error &&
        hasPendingChanges(name, characterId) &&
        !needsSaveApproval(name, characterId),
    );
    if (!eligible || !ready.current) return;
    const timer = setTimeout(() => {
      if (ready.current) void run({ flush: true });
    }, 2500);
    return () => clearTimeout(timer);
  }, [
    characterId,
    authenticated,
    retainerDirty,
    territoryDirty,
    journalDirty,
    states,
    refreshing,
    online,
    run,
  ]);
  useEffect(() => {
    if (!authenticated) return;
    setOnline(navigator.onLine);
    // Keep the mailbox clock running across roster and character changes.
    // run() reads the latest selected ID and returns early at the roster.
    const account = (force: boolean) =>
      window.dispatchEvent(
        new CustomEvent("pcm-account-refresh", { detail: force }),
      );
    const onlineNow = () => {
      setOnline(true);
      account(true);
      void run({ force: true });
    };
    const offlineNow = () => {
      setOnline(false);
    };
    const focus = (event?: Event) => {
      if (document.visibilityState === "hidden") return;
      account(!!event);
      if (Date.now() - lastCheck.current > 10_000) void run();
    };
    window.addEventListener("online", onlineNow);
    window.addEventListener("offline", offlineNow);
    window.addEventListener("focus", focus);
    let timer: ReturnType<typeof setInterval> | undefined;
    const schedule = () => {
      clearInterval(timer);
      if (document.visibilityState !== "hidden")
        timer = setInterval(focus, 30_000);
    };
    const visibility = (event: Event) => {
      schedule();
      focus(event);
    };
    document.addEventListener("visibilitychange", visibility);
    schedule();
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", onlineNow);
      window.removeEventListener("offline", offlineNow);
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [run, authenticated]);
  const confirmResource = (name: ResourceName) => {
    if (!characterId) return;
    seen.current.set(
      characterId + ":" + name,
      loadAcceptedTabSyncRevisions(characterId)[name],
    );
    update(characterId, name, {
      status: "ready",
      hasData: true,
      error: "",
      updatedAt: new Date().toISOString(),
    });
    setError("");
  };
  const resources = states[characterId] || {
    journal: blank(),
    retainers: blank(),
    territories: blank(),
  };
  return {
    confirmResource,
    pendingCharacters: switching.attention,
    resources,
    online,
    refreshing,
    foregroundRefreshing,
    phase,
    progress,
    error:
      error || names.map((name) => resources[name].error).find(Boolean) || "",
    refreshNow: () => run({ force: true, interactive: true }),
    recheck: (only: ResourceName) =>
      run({ force: true, interactive: true, only, flush: false }),
    retryResource: (only: ResourceName) =>
      run({ force: true, interactive: true, only }),
  };
}
