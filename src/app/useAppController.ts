import { apiBackend, isDemoMode, databaseWallet } from "./runtime";
import { loadJournalDraft } from "./journalStorage";
import { useBackgroundSync } from "./useBackgroundSync";
import { errorMessage } from "./errors";
import type { AppModal, DataStatus } from "./core";
import { useSession } from "./useSession";
import { useWallet } from "./useWallet";
import { useRetainers } from "./useRetainers";
import { useTerritories } from "./useTerritories";
import { useJournal } from "./useJournal";
import type { DraftReview } from "./services/review";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  clearSession,
  rememberedCharacter,
  loadCachedSheetData,
  saveCachedSheetData,
  loadSharedRosterCache,
  saveSharedRosterCache,
  hasSheetsConnection,
  loadLoginOptions,
  loadAccountRoster,
  rosterConfirmation,
  dismissRosterConfirmation,
  type SheetCharacter,
  type SheetBootstrap,
} from "../google-sheets-api";
import type { CharacterSection, Section } from "./core";
import { loadTerritoryDraft } from "./territoryStorage";
import { loadRetainerDraft } from "./retainerStorage";
import { loadLocalWalletState, migrateLegacyWalletToLocal } from "./wallet";
import { coinsPerPound } from "../../shared/coins";

export function useAppController() {
  const {
    accountPermissions,
    refreshPlayerRoster,
    saveCampaignName,
    changePlayerAccess,
    saveDiscordWebhook,
    saveCharacterDiscordThread,
    createCharacter,
    saveCharacterPortrait,
    removeCharacterPortrait,
    selectCharacter,
    openDmRecord,
    leaveCharacter: clearSelection,
    deleteCharacter,
    refreshRoster,
    updateCharacter,
    authenticated,
    setAuthenticated,
    loginOptions,
    setLoginOptions,
    passwordChangeToken,
    setPasswordChangeToken,
    characters,
    setCharacters,
    campaignName,
    setCampaignName,
    discordWebhookConfigured,
    setDiscordWebhookConfigured,
    players,
    setPlayers,
    currentPlayer,
    setCurrentPlayer,
    permissions,
    setPermissions,
    selectedCharacterId,
    setSelectedCharacterId,
    cacheBaseRef,
    selectedCharacterIdRef,
    characterLoadRequestRef,
    profileSyncing,
    setProfileSyncing,
    profileSyncError,
    setProfileSyncError,
    profileLastSyncedAt,
    setProfileLastSyncedAt,
    rosterReady,
    setRosterReady,
    rosterRefreshing,
    setRosterRefreshing,
    rosterRefreshError,
    setRosterRefreshError,
  } = useSession(() => ({
    setEditingCampaignName,
    selectedCharacter,
    profileCharacter,
    walletLoadedCharacterIdRef,
    setPlatinum,
    setGold,
    setSilver,
    setCopper,
    setTransactions,
    setJournalEntries,
    setJournalDraftDirty,
    setRecurringExpenses,
    setRetainers,
    setRetainerDraftDirty,
    setTerritories,
    setScoutingMissions,
    setCustomMissions,
    setTerritoryHexes,
    setTerritoryDraftDirty,
    setModal,
    setDataStatus,
    setPortraitViewer,
    applySheetData,
  }));
  const [section, setSection] = useState<Section>("wallet");
  const [rosterResult, clearResult] = useState(rosterConfirmation);
  useEffect(() => {
    dismissRosterConfirmation();
  }, []);
  const dmTools =
    apiBackend === "d1" && !isDemoMode && currentPlayer?.role === "dm";
  const {
    treasury,
    applySystemWalletTransactionLocally,
    recordTransaction,
    deleteWalletTransaction,
    recordPurchase,
    exportCurrentWallet,
    importWalletFile,
    backUpCurrentWallet,
    restoreCurrentWalletBackup,
    cancelSchedule,
    updateSchedule,
    platinum,
    setPlatinum,
    gold,
    setGold,
    silver,
    setSilver,
    copper,
    setCopper,
    transactions,
    setTransactions,
    recurringExpenses,
    setRecurringExpenses,
    walletLoadedCharacterIdRef,
    walletRecovering,
    walletRecoveryError,
    walletBackupConflict,
    retryWalletRecovery,
    walletBackupBusy,
    setWalletBackupBusy,
    walletBackupMessage,
    setWalletBackupMessage,
    walletBackupError,
    setWalletBackupError,
  } = useWallet(
    () => ({
      characterLoadRequestRef,
      selectedCharacterIdRef,
      selectedCharacter,
      setModal,
      setSection,
    }),
    dmTools && section !== "wallet" && section !== "territories"
      ? ""
      : selectedCharacterId,
    !dmTools,
  );
  const {
    persistLocalRetainers,
    saveRetainerRecord,
    removeRetainerRecord,
    syncRetainersToCampaign,
    refreshRetainersFromCampaign: replaceRetainersFromCampaign,
    retainers,
    setRetainers,
    retainerDraftDirty,
    setRetainerDraftDirty,
    retainerProgress,
    retainerSyncing,
    setRetainerSyncing,
    retainerSyncError,
    setRetainerSyncError,
    retainerLastSyncedAt,
    setRetainerLastSyncedAt,
    editingRetainer,
    setEditingRetainer,
    retainerKind,
    setRetainerKind,
  } = useRetainers(() => ({
    characterLoadRequestRef,
    selectedCharacter,
    setModal,
    setRecurringExpenses,
    selectedCharacterIdRef,
  }));
  const {
    persistLocalTerritoryState,
    queueTerritoryOperation,
    syncTerritoryData,
    refreshTerritoryDataFromCampaign: replaceTerritoryDataFromCampaign,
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
    territoryProgress,
    territorySyncing,
    setTerritorySyncing,
    territorySyncError,
    setTerritorySyncError,
    territoryLastSyncedAt,
    setTerritoryLastSyncedAt,
    editingTerritory,
    setEditingTerritory,
  } = useTerritories(() => ({
    characterLoadRequestRef,
    selectedCharacter,
    selectedCharacterIdRef,
    setRetainers,
    retainerDraftDirty,
    setModal,
    permissions,
    selectedCharacterId,
    cacheBaseRef,
  }));
  const {
    persistJournalCache,
    saveCampaignJournalEntry,
    removeCampaignJournalEntry,
    journalDraftDirty,
    setJournalDraftDirty,
    journalSyncing,
    journalSyncError,
    setJournalSyncError,
    journalProgress,
    syncJournalToCampaign,
    journalEntries,
    setJournalEntries,
    editingJournalEntry,
    setEditingJournalEntry,
  } = useJournal(() => ({
    characterLoadRequestRef,
    cacheBaseRef,
    selectedCharacter,
    selectedCharacterIdRef,
    setModal,
  }));

  const [modal, setModal] = useState<AppModal>(null);
  const [editingCampaignName, setEditingCampaignName] = useState(false);
  const [portraitViewer, setPortraitViewer] = useState<SheetCharacter | null>(
    null,
  );
  const [dataStatus, setDataStatus] = useState<DataStatus>(
    hasSheetsConnection() ? "loading" : "demo",
  );

  const selectedCharacter: SheetCharacter | undefined = characters.find(
    (character) => character.characterId === selectedCharacterId,
  );

  const [editId, setEditId] = useState("");
  const profileCharacter =
    dmTools && editId
      ? characters.find((c) => c.characterId === editId)
      : selectedCharacter;
  useEffect(() => {
    if (modal !== "edit-character" && modal !== "delete-character")
      setEditId("");
    else if (!profileCharacter) setModal(null);
  }, [modal, profileCharacter]);
  const dmOwnsSelectedCharacter = Boolean(
    permissions.isDm &&
    currentPlayer &&
    selectedCharacter &&
    selectedCharacter.playerId === currentPlayer.playerId,
  );

  const interfaceIsDm = permissions.isDm;
  useEffect(() => {
    if (currentPlayer?.role === "dm" && currentPlayer.campaignName)
      setCampaignName(currentPlayer.campaignName);
  }, [currentPlayer?.campaignName, currentPlayer?.role]);

  const characterPlayers = useMemo(() => {
    const knownPlayers = [...players].sort((left, right) =>
      (left.displayName || left.playerId).localeCompare(
        right.displayName || right.playerId,
      ),
    );
    const knownIds = new Set(knownPlayers.map((player) => player.playerId));
    const missingPlayers = characters
      .filter(
        (character, index, items) =>
          !knownIds.has(character.playerId) &&
          items.findIndex((item) => item.playerId === character.playerId) ===
            index,
      )
      .map((character) => ({
        playerId: character.playerId,
        displayName: character.playerId,
        role: "player" as const,
        active: true,
        territoriesEnabled: true,
        retainersEnabled: true,
      }));
    return [...knownPlayers, ...missingPlayers];
  }, [players, characters]);

  const applySheetData = useCallback(
    (data: SheetBootstrap, openEmptyCharacterModal = true) => {
      cacheBaseRef.current = data;
      setRosterReady(true);
      setCharacters(data.characters);
      if (
        data.currentPlayer?.role !== "dm" ||
        isDemoMode ||
        apiBackend !== "d1"
      )
        setCampaignName(data.campaignName || "Evermoor Campaign");
      setDiscordWebhookConfigured(Boolean(data.discordWebhookConfigured));
      setPlayers(data.players || []);
      setCurrentPlayer(data.currentPlayer || null);
      setManagedTerritories(data.managedTerritories || []);
      setPermissions(
        data.permissions || {
          isDm: false,
          territories: false,
          retainers: true,
          playerManagement: false,
        },
      );
      if (data.characters.length) {
        selectedCharacterIdRef.current = data.selectedCharacterId;
        setSelectedCharacterId(data.selectedCharacterId);
        const localWallet =
          apiBackend === "d1" && !isDemoMode
            ? loadLocalWalletState(data.selectedCharacterId)
            : migrateLegacyWalletToLocal(
                data.selectedCharacterId,
                {
                  pp: Number(data.balance.pp) || 0,
                  gp: Number(data.balance.gp) || 0,
                  sp: Number(data.balance.sp) || 0,
                  cp: Number(data.balance.cp) || 0,
                },
                data.transactions || [],
                data.recurringExpenses || [],
              );
        walletLoadedCharacterIdRef.current = localWallet
          ? data.selectedCharacterId
          : "";
        setPlatinum(localWallet?.balance.pp || 0);
        setGold(localWallet?.balance.gp || 0);
        setSilver(localWallet?.balance.sp || 0);
        setCopper(localWallet?.balance.cp || 0);
        setTransactions(localWallet?.transactions || []);
        const journal = loadJournalDraft(data.selectedCharacterId);
        setJournalEntries(journal?.entries || data.journal || []);
        setJournalDraftDirty(Boolean(journal?.operations.length));
        setRecurringExpenses(localWallet?.recurringExpenses || []);
        const savedRetainerDraft = loadRetainerDraft(data.selectedCharacterId);
        if (savedRetainerDraft) {
          setRetainers(savedRetainerDraft.retainers);
          setRetainerDraftDirty(true);
        } else {
          setRetainers(data.retainers || []);
          setRetainerDraftDirty(false);
        }
        const savedTerritoryDraft = loadTerritoryDraft(
          data.selectedCharacterId,
        );
        if (savedTerritoryDraft) {
          setTerritories(savedTerritoryDraft.territories);
          setScoutingMissions(savedTerritoryDraft.scoutingMissions);
          setCustomMissions(savedTerritoryDraft.customMissions);
          setTerritoryHexes(savedTerritoryDraft.territoryHexes);
          setTerritoryDraftDirty(savedTerritoryDraft.operations.length > 0);
        } else {
          setTerritories(data.territories || []);
          setScoutingMissions(data.scoutingMissions || []);
          setCustomMissions(data.customMissions || []);
          setTerritoryHexes(data.territoryHexes || []);
          setTerritoryDraftDirty(false);
        }
      } else {
        selectedCharacterIdRef.current = "";
        walletLoadedCharacterIdRef.current = "";
        setSelectedCharacterId("");
        setPlatinum(0);
        setGold(0);
        setSilver(0);
        setCopper(0);
        setTransactions([]);
        setJournalEntries([]);
        setRecurringExpenses([]);
        setRetainers([]);
        setRetainerDraftDirty(false);
        setTerritories([]);
        setScoutingMissions([]);
        setCustomMissions([]);
        setTerritoryHexes([]);
        setTerritoryDraftDirty(false);
        if (openEmptyCharacterModal && data.currentPlayer?.role === "player")
          setModal("character");
      }
    },
    [],
  );

  useEffect(() => {
    if (!authenticated) {
      // Don't enable the next account's cards until its initial page is set.
      setRosterReady(false);
      setRosterRefreshError("");
      setRosterRefreshing(false);
      return;
    }
    // Hydrate the saved working copy immediately; background reads preserve it while refreshing.
    const accountState = loadSharedRosterCache();
    const localCampaign = apiBackend === "d1" && !isDemoMode;
    const dmHome = localCampaign && accountState?.currentPlayer.role === "dm";
    setSection(
      dmHome
        ? rosterResult
          ? "player-management"
          : "command-center"
        : "wallet",
    );
    // Only a specific record tool may hydrate a DM's earlier working copy.
    const cached =
      dmHome || (localCampaign && !accountState) ? null : loadCachedSheetData();

    if (cached) {
      applySheetData(cached, false);
      setDataStatus(hasSheetsConnection() ? "cached" : "demo");
      return;
    }

    // Character-specific data may be absent, but account identity and the
    // character roster are cached independently. Never erase a valid roster
    // merely because this account has not cached a character bootstrap yet.
    cacheBaseRef.current = null;
    const accountCharacters = accountState?.characters || [];
    const initialCharacterId = dmHome
      ? ""
      : rememberedCharacter(accountCharacters);
    selectedCharacterIdRef.current = initialCharacterId;
    setRosterReady(Boolean(accountState));
    setCharacters(accountCharacters);
    setPlayers(accountState?.players || []);
    setCurrentPlayer(accountState?.currentPlayer || null);
    setPermissions(accountPermissions(accountState?.currentPlayer || null));
    setSelectedCharacterId(initialCharacterId);
    const initialLocalWallet = initialCharacterId
      ? loadLocalWalletState(initialCharacterId)
      : null;
    walletLoadedCharacterIdRef.current =
      apiBackend === "d1" && !isDemoMode && !initialLocalWallet
        ? ""
        : initialCharacterId;
    setPlatinum(initialLocalWallet?.balance.pp || 0);
    setGold(initialLocalWallet?.balance.gp || 0);
    setSilver(initialLocalWallet?.balance.sp || 0);
    setCopper(initialLocalWallet?.balance.cp || 0);
    setTransactions(initialLocalWallet?.transactions || []);
    if (initialCharacterId) restoreDrafts(initialCharacterId);
    setRecurringExpenses(initialLocalWallet?.recurringExpenses || []);
    setManagedTerritories([]);
    setDataStatus(hasSheetsConnection() ? "cached" : "demo");

    if (!accountState && hasSheetsConnection()) {
      // Migration/recovery path for a session created before account-level
      // roster caching existed (or after local storage was cleared). This is a
      // small roster-only read, not a character bootstrap, and runs only until
      // the account cache has been established.
      void loadAccountRoster()
        .then((roster) => {
          setRosterReady(true);
          setCurrentPlayer(roster.currentPlayer);
          setPlayers(roster.players || []);
          setCharacters(roster.characters || []);
          setPermissions(accountPermissions(roster.currentPlayer));
          const dm = localCampaign && roster.currentPlayer.role === "dm";
          if (dm) setSection("command-center");
          const restoredId = dm ? "" : rememberedCharacter(roster.characters);
          selectedCharacterIdRef.current = restoredId;
          setSelectedCharacterId(restoredId);
          const recoveredWallet = restoredId
            ? loadLocalWalletState(restoredId)
            : null;
          walletLoadedCharacterIdRef.current =
            apiBackend === "d1" && !isDemoMode && !recoveredWallet
              ? ""
              : restoredId;
          setPlatinum(recoveredWallet?.balance.pp || 0);
          setGold(recoveredWallet?.balance.gp || 0);
          setSilver(recoveredWallet?.balance.sp || 0);
          setCopper(recoveredWallet?.balance.cp || 0);
          setTransactions(recoveredWallet?.transactions || []);
          if (restoredId) restoreDrafts(restoredId);
          setRecurringExpenses(recoveredWallet?.recurringExpenses || []);
          setDataStatus("connected");
        })
        .catch((error) => {
          setRosterRefreshError(errorMessage(error));
          if (String(error).toLowerCase().includes("session")) {
            clearSession();
            setAuthenticated(false);
          }
        });
    }
    // A confirmed roster can outlive the disposable bootstrap cache.
    function restoreDrafts(id: string) {
      const journal = loadJournalDraft(id),
        roster = loadRetainerDraft(id),
        map = loadTerritoryDraft(id);
      setJournalEntries(journal?.entries ?? []);
      setJournalDraftDirty(!!journal?.operations.length);
      setRetainers(roster?.retainers ?? []);
      setRetainerDraftDirty(!!roster);
      setTerritories(map?.territories ?? []);
      setScoutingMissions(map?.scoutingMissions ?? []);
      setCustomMissions(map?.customMissions ?? []);
      setTerritoryHexes(map?.territoryHexes ?? []);
      setTerritoryDraftDirty(!!map?.operations.length);
    }
  }, [authenticated, applySheetData]);

  useEffect(() => {
    if (
      (dataStatus !== "connected" && dataStatus !== "cached") ||
      !cacheBaseRef.current
    )
      return;
    // A tab refresh can replace the snapshot between this render and the
    // delayed write. Never merge earlier screen values into that newer copy.
    const base = cacheBaseRef.current;
    const timeout = window.setTimeout(() => {
      if (
        base !== cacheBaseRef.current ||
        !selectedCharacterId ||
        base.selectedCharacterId !== selectedCharacterId ||
        selectedCharacterIdRef.current !== selectedCharacterId
      )
        return;
      saveCachedSheetData({
        ...base,
        campaignName,
        discordWebhookConfigured,
        players,
        managedTerritories,
        permissions,
        characters,
        selectedCharacterId,
        balance: { pp: platinum, gp: gold, sp: silver, cp: copper },
        transactions: base.transactions,
        journal: journalEntries,
        recurringExpenses,
        retainers,
        territories,
        scoutingMissions,
        customMissions,
        territoryHexes,
      });
    }, 200);
    return () => window.clearTimeout(timeout);
  }, [
    dataStatus,
    campaignName,
    discordWebhookConfigured,
    players,
    permissions,
    characters,
    selectedCharacterId,
    platinum,
    gold,
    silver,
    copper,
    journalEntries,
    recurringExpenses,
    retainers,
    territories,
    managedTerritories,
    scoutingMissions,
    customMissions,
    territoryHexes,
  ]);

  const [loginOptionsStatus, setLoginOptionsStatus] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [loginOptionsError, setLoginOptionsError] = useState("");
  const [loginRetry, setLoginRetry] = useState(0);
  useEffect(() => {
    // Only the legacy Sheets service requires a public player-name lookup.
    if (apiBackend === "d1" || !hasSheetsConnection() || authenticated) return;
    let cancelled = false;
    setLoginOptionsStatus("loading");
    setLoginOptionsError("");
    void loadLoginOptions()
      .then((options) => {
        if (!cancelled) {
          setLoginOptions(options);
          setLoginOptionsStatus("ready");
        }
      })
      .catch((reason) => {
        if (!cancelled) {
          setLoginOptionsStatus("error");
          setLoginOptionsError(errorMessage(reason));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [authenticated, loginRetry]);
  const retryLoginOptions = () => setLoginRetry((value) => value + 1);

  const coinWeight = useMemo(
    () => ((platinum + gold + silver + copper) / coinsPerPound).toFixed(1),
    [platinum, gold, silver, copper],
  );
  const profileHasUnsyncedChanges =
    retainerDraftDirty || territoryDraftDirty || journalDraftDirty;

  const background = useBackgroundSync(
    () => ({
      selectedCharacterIdRef,
      characterLoadRequestRef,
      cacheBaseRef,
      selectedCharacter,
      currentPlayer,
      permissions,
      setAuthenticated,
      setCurrentPlayer,
      setPlayers,
      setCharacters,
      setPermissions,
      accountPermissions,
      setJournalEntries,
      setJournalDraftDirty,
      setRetainerDraftDirty,
      setTerritoryDraftDirty,
      setRetainers,
      setTerritories,
      setManagedTerritories,
      setScoutingMissions,
      setCustomMissions,
      setTerritoryHexes,
      clearSaveError(name) {
        if (name === "journal") setJournalSyncError("");
        else if (name === "retainers") setRetainerSyncError("");
        else setTerritorySyncError("");
      },
      syncRetainersToCampaign,
      syncTerritoryData,
      syncJournalToCampaign,
      setRosterReady,
      setRosterRefreshing,
      setRosterRefreshError,
    }),
    {
      characterId: selectedCharacterId,
      authenticated,
      section,
      modal,
      retainerDirty: retainerDraftDirty,
      territoryDirty: territoryDraftDirty,
      journalDirty: journalDraftDirty,
    },
  );
  async function refreshRetainersFromCampaign() {
    const id = selectedCharacterIdRef.current,
      generation = characterLoadRequestRef.current;
    await replaceRetainersFromCampaign();
    if (
      selectedCharacterIdRef.current === id &&
      characterLoadRequestRef.current === generation &&
      !loadRetainerDraft(id)
    )
      background.confirmResource("retainers");
  }
  async function refreshTerritoryDataFromCampaign() {
    const id = selectedCharacterIdRef.current,
      generation = characterLoadRequestRef.current;
    await replaceTerritoryDataFromCampaign();
    if (
      selectedCharacterIdRef.current === id &&
      characterLoadRequestRef.current === generation &&
      !loadTerritoryDraft(id)?.operations.length
    )
      background.confirmResource("territories");
  }
  function applyRecovery(data: Awaited<ReturnType<DraftReview["accept"]>>) {
    if (selectedCharacterIdRef.current !== selectedCharacterId) return;
    if ("journal" in data) {
      setJournalEntries(data.journal);
      setJournalDraftDirty(false);
      setJournalSyncError("");
      background.confirmResource("journal");
    } else if ("retainers" in data) {
      setRetainers(data.retainers);
      setRetainerDraftDirty(false);
      setRetainerSyncError("");
      background.confirmResource("retainers");
    } else {
      setTerritories(data.territories);
      setTerritoryHexes(data.territoryHexes);
      setScoutingMissions(data.scoutingMissions);
      setCustomMissions(data.customMissions);
      setTerritoryDraftDirty(false);
      setTerritorySyncError("");
      background.confirmResource("territories");
    }
    const base = cacheBaseRef.current;
    if (base?.selectedCharacterId === selectedCharacterId)
      cacheBaseRef.current = { ...base, ...data };
  }
  async function syncWholeProfile() {
    setProfileSyncing(true);
    setProfileSyncError("");
    try {
      await background.refreshNow();
    } finally {
      setProfileSyncing(false);
    }
  }

  return {
    background,
    applyRecovery,
    retainerProgress,
    territoryProgress,
    journalProgress,
    journalSyncing,
    journalSyncError,
    journalDraftDirty,
    rosterReady,
    loginOptionsStatus,
    loginOptionsError,
    retryLoginOptions,
    authenticated,
    passwordChangeToken,
    setCurrentPlayer,
    currentPlayer,
    setPlayers,
    players,
    setCharacters,
    characters,
    selectedCharacterIdRef,
    setSelectedCharacterId,
    setPasswordChangeToken,
    setAuthenticated,
    loginOptions,
    setPermissions,
    accountPermissions,
    section,
    setSection,
    permissions,
    editingCampaignName,
    campaignName,
    saveCampaignName,
    setEditingCampaignName,
    selectedCharacter,
    setPortraitViewer,
    setModal,
    profileHasUnsyncedChanges,
    profileSyncing,
    dmOwnsSelectedCharacter,
    profileCharacter,
    editProfile(id: string) {
      if (!dmTools && id !== selectedCharacterId) return;
      setEditId(id);
      setModal("edit-character");
    },
    profileSyncError,
    syncWholeProfile,
    characterPlayers,
    selectedCharacterId,
    selectCharacter,
    manageRecord(id: string, target: CharacterSection) {
      if (!openDmRecord(id)) return;
      setSection(target);
      if (window.scrollY) window.scrollTo(0, 0);
    },
    leaveCharacter() {
      clearSelection();
      setManagedTerritories([]);
      setJournalSyncError("");
      setRetainerSyncError("");
      setTerritorySyncError("");
    },
    rosterRefreshing,
    rosterRefreshError,
    refreshRoster,
    dataStatus,
    platinum,
    gold,
    silver,
    copper,
    coinWeight,
    transactions,
    treasury,
    walletReady: databaseWallet
      ? !!treasury
      : Boolean(
          selectedCharacterId &&
          walletLoadedCharacterIdRef.current === selectedCharacterId,
        ),
    walletRecovering,
    walletRecoveryError,
    walletBackupConflict,
    retryWalletRecovery,
    walletBackupBusy,
    walletBackupMessage,
    walletBackupError,
    exportCurrentWallet,
    importWalletFile,
    backUpCurrentWallet,
    restoreCurrentWalletBackup,
    territories,
    retainers,
    scoutingMissions,
    customMissions,
    territoryHexes,
    interfaceIsDm,
    territoryDraftDirty,
    territorySyncing,
    territorySyncError,
    territoryLastSyncedAt,
    refreshTerritoryDataFromCampaign,
    applySystemWalletTransactionLocally,
    setRecurringExpenses,
    retainerDraftDirty,
    setRetainers,
    setRetainerDraftDirty,
    setTerritories,
    queueTerritoryOperation,
    persistLocalTerritoryState,
    setEditingTerritory,
    setScoutingMissions,
    setTerritoryHexes,
    journalEntries,
    setEditingJournalEntry,
    setEditingRetainer,
    setRetainerKind,
    removeRetainerRecord,
    retainerSyncing,
    retainerSyncError,
    retainerLastSyncedAt,
    refreshRetainersFromCampaign,
    discordWebhookConfigured,
    refreshPlayerRoster,
    rosterResult,
    clearResult,
    changePlayerAccess,
    saveDiscordWebhook,
    saveCharacterDiscordThread,
    modal,
    createCharacter,
    updateCharacter,
    saveCharacterPortrait,
    removeCharacterPortrait,
    deleteCharacter,
    deleteWalletTransaction,
    recurringExpenses,
    cancelSchedule,
    updateSchedule,
    recordPurchase,
    editingJournalEntry,
    saveCampaignJournalEntry,
    removeCampaignJournalEntry,
    retainerKind,
    editingRetainer,
    saveRetainerRecord,
    editingTerritory,
    saveTerritoryRecord,
    deleteTerritoryRecord,
    recordTransaction,
    portraitViewer,
  };
}
