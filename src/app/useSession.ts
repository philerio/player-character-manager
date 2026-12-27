import { campaignPermissions } from "../../shared/permissions";
import { AppError } from "./errors";
import { captureSession } from "./services/campaign";
import { apiBackend, isDemoMode } from "./runtime";
import { loadJournalDraft } from "./journalStorage";
import type { AppModal, DataStatus } from "./core";

import { useRef, useState } from "react";
import {
  deleteSheetCharacter,
  loadCachedSheetData,
  saveCachedSheetData,
  loadSharedRosterCache,
  saveSharedRosterCache,
  getSessionToken,
  hasSheetsConnection,
  loadAccountRoster,
  loadPlayerRoster,
  rememberCharacter,
  saveSheetCharacter,
  uploadCharacterPortrait,
  deleteCharacterPortrait,
  updateSheetCharacter,
  updateCampaignName,
  updatePlayerAccess,
  updateDiscordWebhook,
  updateCharacterDiscordThread,
  type SheetCharacter,
  type SheetBootstrap,
  type SheetPlayer,
  type SheetJournalEntry,
  type SheetRecurringExpense,
  type SheetRetainer,
  type SheetTerritory,
  type SheetScoutingMission,
  type SheetCustomMission,
  type SheetTerritoryHex,
  type LoginOption,
} from "../google-sheets-api";
import { fileToDataUrl } from "./workbook";
import { loadTerritoryDraft } from "./territoryStorage";
import { loadRetainerDraft } from "./retainerStorage";
import {
  type Transaction,
  type LocalWalletState,
  loadLocalWalletState,
  saveLocalWalletState,
  deleteLocalWalletState,
} from "./wallet";

import type { Dispatch, SetStateAction, RefObject } from "react";

type SessionContext = {
  setEditingCampaignName: Dispatch<SetStateAction<boolean>>;
  selectedCharacter: SheetCharacter | undefined;
  profileCharacter: SheetCharacter | undefined;
  walletLoadedCharacterIdRef: RefObject<string>;
  setPlatinum: Dispatch<SetStateAction<number>>;
  setGold: Dispatch<SetStateAction<number>>;
  setSilver: Dispatch<SetStateAction<number>>;
  setCopper: Dispatch<SetStateAction<number>>;
  setTransactions: Dispatch<SetStateAction<Transaction[]>>;
  setJournalDraftDirty: Dispatch<SetStateAction<boolean>>;
  setJournalEntries: Dispatch<SetStateAction<SheetJournalEntry[]>>;
  setRecurringExpenses: Dispatch<SetStateAction<SheetRecurringExpense[]>>;
  setRetainers: Dispatch<SetStateAction<SheetRetainer[]>>;
  setRetainerDraftDirty: Dispatch<SetStateAction<boolean>>;
  setTerritories: Dispatch<SetStateAction<SheetTerritory[]>>;
  setScoutingMissions: Dispatch<SetStateAction<SheetScoutingMission[]>>;
  setCustomMissions: Dispatch<SetStateAction<SheetCustomMission[]>>;
  setTerritoryHexes: Dispatch<SetStateAction<SheetTerritoryHex[]>>;
  setTerritoryDraftDirty: Dispatch<SetStateAction<boolean>>;
  setModal: Dispatch<SetStateAction<AppModal>>;
  setDataStatus: Dispatch<SetStateAction<DataStatus>>;
  setPortraitViewer: Dispatch<SetStateAction<SheetCharacter | null>>;
  applySheetData: (
    data: SheetBootstrap,
    openEmptyCharacterModal?: boolean,
  ) => void;
};

export function useSession(getContext: () => SessionContext) {
  const [authenticated, setAuthenticated] = useState(() =>
    Boolean(getSessionToken()),
  );
  const [loginOptions, setLoginOptions] = useState<LoginOption[]>([]);
  const [passwordChangeToken, setPasswordChangeToken] = useState("");
  // Parse the account roster once, even for a DM with many characters.
  const [initialRoster] = useState(loadSharedRosterCache);
  const [characters, setCharacters] = useState<SheetCharacter[]>(
    initialRoster?.characters ?? [],
  );
  const [campaignName, setCampaignName] = useState("Evermoor Campaign");
  const [discordWebhookConfigured, setDiscordWebhookConfigured] =
    useState(false);
  const [players, setPlayers] = useState<SheetPlayer[]>(
    initialRoster?.players ?? [],
  );
  const [currentPlayer, setCurrentPlayer] = useState<SheetPlayer | null>(
    initialRoster?.currentPlayer ?? null,
  );
  const [permissions, setPermissions] = useState({
    isDm: false,
    territories: false,
    retainers: true,
    playerManagement: false,
  });
  const [selectedCharacterId, setSelectedCharacterId] = useState("");
  const cacheBaseRef = useRef<SheetBootstrap | null>(null);
  const selectedCharacterIdRef = useRef("");
  const characterLoadRequestRef = useRef(0);
  const [profileSyncing, setProfileSyncing] = useState(false);
  const [profileSyncError, setProfileSyncError] = useState("");
  const [profileLastSyncedAt, setProfileLastSyncedAt] = useState("");
  const [rosterReady, setRosterReady] = useState(false);
  const [rosterRefreshing, setRosterRefreshing] = useState(false);
  const [rosterRefreshError, setRosterRefreshError] = useState("");

  const accountPermissions = campaignPermissions;

  async function refreshPlayerRoster(confirmation?: string) {
    const roster = await loadPlayerRoster(confirmation);
    setCurrentPlayer(roster.currentPlayer);
    setPlayers(roster.players || []);
    setCharacters(roster.characters || []);
    setPermissions(accountPermissions(roster.currentPlayer));
    saveSharedRosterCache({
      currentPlayer: roster.currentPlayer,
      players: roster.players || [],
      characters: roster.characters || [],
    });

    // Refresh only account/character membership. Do not replace the currently
    // open character's wallet, retainers, territories, journal, or local drafts.
    const base = cacheBaseRef.current;
    if (base) {
      const selectedStillExists = roster.characters.some(
        (character) => character.characterId === selectedCharacterIdRef.current,
      );
      if (
        !selectedStillExists ||
        base.selectedCharacterId !== selectedCharacterIdRef.current ||
        base.currentPlayer.role !== roster.currentPlayer.role ||
        base.currentPlayer.playerId !== roster.currentPlayer.playerId
      ) {
        cacheBaseRef.current = null;
        return;
      }
      const updatedBase: SheetBootstrap = {
        ...base,
        players: roster.players || [],
        characters: roster.characters || [],
      };
      cacheBaseRef.current = updatedBase;
      saveCachedSheetData(updatedBase);
    }
  }

  async function saveCampaignName(nextName: string) {
    const { setEditingCampaignName } = getContext();

    const trimmedName = nextName.trim();
    setEditingCampaignName(false);
    if (!trimmedName || trimmedName === campaignName) return;
    const result = await updateCampaignName(trimmedName);
    setCampaignName(result.campaignName);
  }

  async function changePlayerAccess(targetPlayerId: string, enabled: boolean) {
    const current = players.find(
      (player) => player.playerId === targetPlayerId,
    );
    if (!current) return;
    const result = await updatePlayerAccess({
      targetPlayerId,
      territoriesEnabled: enabled,
    });
    setPlayers((items) =>
      items.map((player) =>
        player.playerId === result.player.playerId ? result.player : player,
      ),
    );
  }

  async function saveDiscordWebhook(
    targetPlayerId: string,
    webhookUrl: string,
  ) {
    const { selectedCharacter } = getContext();

    const result = await updateDiscordWebhook(targetPlayerId, webhookUrl);
    setPlayers((items) =>
      items.map((player) =>
        player.playerId === targetPlayerId
          ? { ...player, discordWebhookConfigured: result.configured }
          : player,
      ),
    );
    setCharacters((items) =>
      items.map((character) =>
        character.playerId === targetPlayerId
          ? {
              ...character,
              discordConfigured: Boolean(
                result.configured && character.discordThreadId,
              ),
            }
          : character,
      ),
    );
    if (selectedCharacter?.playerId === targetPlayerId) {
      setDiscordWebhookConfigured(result.configured);
    }
  }

  async function saveCharacterDiscordThread(
    characterId: string,
    threadId: string,
  ) {
    const result = await updateCharacterDiscordThread({
      characterId,
      threadId,
    });
    setCharacters((items) =>
      items.map((character) =>
        character.characterId === result.character.characterId
          ? result.character
          : character,
      ),
    );
  }

  async function createCharacter(
    input: import("../google-sheets-api").CharacterCreation,
  ) {
    const originalSelection = selectedCharacterIdRef.current;
    const {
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
    } = getContext();

    const session = captureSession();
    const owner = currentPlayer?.playerId;
    if (
      !owner ||
      currentPlayer?.role !== "player" ||
      permissions.isDm ||
      (input.targetPlayerId && input.targetPlayerId !== owner)
    )
      throw new AppError(
        "validation",
        "Players can register only their own characters.",
      );
    const character = await saveSheetCharacter(input);
    session.check();
    if (character.playerId !== owner)
      throw new AppError(
        "validation",
        "The character belongs to another player. Refresh the roster.",
      );
    if (originalSelection !== selectedCharacterIdRef.current) {
      setCharacters((list) => [
        ...list.filter((c) => c.characterId !== character.characterId),
        character,
      ]);
      return;
    }

    // Character creation is itself the explicit Sheet write. Do NOT follow it
    // with a full bootstrap request: that second request is expensive and can
    // time out even though the character row was created successfully.
    const nextCharacters = [
      ...characters.filter(
        (item) => item.characterId !== character.characterId,
      ),
      character,
    ];

    characterLoadRequestRef.current += 1;
    selectedCharacterIdRef.current = character.characterId;
    rememberCharacter(character.characterId);
    setCharacters(nextCharacters);
    setSelectedCharacterId(character.characterId);
    const accountPlayer =
      currentPlayer || loadSharedRosterCache()?.currentPlayer || null;
    if (accountPlayer) {
      saveSharedRosterCache({
        currentPlayer: accountPlayer,
        players,
        characters: nextCharacters,
      });
    }

    // A retry can return a character whose wallet already exists on another device.
    const emptyWallet: LocalWalletState = {
      version: 1,
      characterId: character.characterId,
      balance: { pp: 0, gp: 0, sp: 0, cp: 0 },
      transactions: [],
      recurringExpenses: [],
      savedAt: new Date().toISOString(),
    };
    const wallet =
      apiBackend === "d1" && !isDemoMode
        ? loadLocalWalletState(character.characterId)
        : emptyWallet;
    walletLoadedCharacterIdRef.current = wallet ? character.characterId : "";
    if (wallet) saveLocalWalletState(wallet);
    setPlatinum(wallet?.balance.pp || 0);
    setGold(wallet?.balance.gp || 0);
    setSilver(wallet?.balance.sp || 0);
    setCopper(wallet?.balance.cp || 0);
    setTransactions(wallet?.transactions || []);
    setJournalEntries([]);
    setJournalDraftDirty(false);
    setRecurringExpenses(wallet?.recurringExpenses || []);
    setRetainers([]);
    setRetainerDraftDirty(false);
    setTerritories([]);
    setScoutingMissions([]);
    setCustomMissions([]);
    setTerritoryHexes([]);
    setTerritoryDraftDirty(false);
    setProfileSyncError("");

    // Update the existing cached bootstrap locally so the newly-created
    // character remains visible after switching characters or syncing later.
    const base = cacheBaseRef.current;
    if (base) {
      const updatedBase: SheetBootstrap = {
        ...base,
        characters: nextCharacters,
        selectedCharacterId: character.characterId,
        balance: { pp: 0, gp: 0, sp: 0, cp: 0 },
        transactions: [],
        journal: [],
        recurringExpenses: [],
        retainers: [],
        territories: [],
        scoutingMissions: [],
        customMissions: [],
        territoryHexes: [],
      };
      cacheBaseRef.current = updatedBase;
      saveCachedSheetData(updatedBase);
    }

    setModal(null);
    setDataStatus("connected");
    return character;
  }

  async function saveCharacterPortrait(
    file: File,
    characterId = getContext().profileCharacter?.characterId,
  ) {
    if (!characterId) throw new Error("Select a character first.");
    if (!file.type.startsWith("image/"))
      throw new Error("Choose an image file.");
    if (file.size > 5 * 1024 * 1024)
      throw new Error("Portraits must be 5 MB or smaller.");
    const result = await uploadCharacterPortrait({
      characterId,
      fileName: file.name,
      mimeType: file.type,
      base64: await fileToDataUrl(file),
    });
    setCharacters((items) =>
      items.map((character) =>
        character.characterId === result.character.characterId
          ? result.character
          : character,
      ),
    );
  }

  async function removeCharacterPortrait() {
    const { profileCharacter: selectedCharacter, setPortraitViewer } =
      getContext();

    if (!selectedCharacter?.portraitUrl) return;
    const result = await deleteCharacterPortrait(selectedCharacter.characterId);
    setPortraitViewer(null);
    setCharacters((items) =>
      items.map((character) =>
        character.characterId === result.character.characterId
          ? result.character
          : character,
      ),
    );
  }

  // Only players can choose a running PC. DM tools share the record loaders
  // without persisting a selection or changing the account used by the inbox.
  async function selectCharacter(characterId: string) {
    if (!isDemoMode && currentPlayer?.role === "dm") return;
    loadRecord(characterId);
  }

  function openDmRecord(characterId: string) {
    if (currentPlayer?.role !== "dm" || !permissions.isDm || !rosterReady)
      return false;
    return loadRecord(characterId, true);
  }

  function loadRecord(characterId: string, administrative = false) {
    if (
      !characterId ||
      !characters.some(
        (c) =>
          c.characterId === characterId &&
          (administrative ||
            (permissions.isDm && isDemoMode) ||
            c.playerId === currentPlayer?.playerId),
      )
    )
      return false;
    const {
      applySheetData,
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
      setDataStatus,
    } = getContext();

    if (characterId === selectedCharacterIdRef.current) return true;

    // Show the saved working copy immediately; the coordinator refreshes this selection in the background.
    characterLoadRequestRef.current += 1;
    if (!administrative) rememberCharacter(characterId);
    selectedCharacterIdRef.current = characterId;
    setSelectedCharacterId(characterId);
    getContext().setModal(null);
    setProfileSyncError("");

    const cached = loadCachedSheetData(characterId);
    cacheBaseRef.current = cached;

    if (cached) {
      // Remember the selection immediately even when fresh data needs no network refresh.
      saveCachedSheetData(cached, !administrative);
      applySheetData(cached, false);

      // applySheetData uses the snapshot's selectedCharacterId. Reassert the
      // character the user actually selected in case an older cache envelope
      // contains stale selection metadata.
      selectedCharacterIdRef.current = characterId;
      setSelectedCharacterId(characterId);
    } else {
      // No server request is made when this device has never cached the
      // character. Preserve any local working drafts that do exist.
      const localWallet = loadLocalWalletState(characterId);
      walletLoadedCharacterIdRef.current =
        apiBackend === "d1" && !isDemoMode && !localWallet ? "" : characterId;
      setPlatinum(localWallet?.balance.pp || 0);
      setGold(localWallet?.balance.gp || 0);
      setSilver(localWallet?.balance.sp || 0);
      setCopper(localWallet?.balance.cp || 0);
      setTransactions(localWallet?.transactions || []);
      const journal = loadJournalDraft(characterId);
      setJournalEntries(journal?.entries || []);
      setJournalDraftDirty(Boolean(journal?.operations.length));
      setRecurringExpenses(localWallet?.recurringExpenses || []);

      const localRetainers = loadRetainerDraft(characterId);
      if (localRetainers) {
        setRetainers(localRetainers.retainers);
        setRetainerDraftDirty(true);
      } else {
        setRetainers([]);
        setRetainerDraftDirty(false);
      }

      const localTerritory = loadTerritoryDraft(characterId);
      if (localTerritory) {
        setTerritories(localTerritory.territories);
        setScoutingMissions(localTerritory.scoutingMissions);
        setCustomMissions(localTerritory.customMissions);
        setTerritoryHexes(localTerritory.territoryHexes);
        setTerritoryDraftDirty(localTerritory.operations.length > 0);
      } else {
        setTerritories([]);
        setScoutingMissions([]);
        setCustomMissions([]);
        setTerritoryHexes([]);
        setTerritoryDraftDirty(false);
      }
    }

    // Do not leave the UI saying "Updating…" after a cache-only switch.
    setDataStatus(hasSheetsConnection() ? "cached" : "demo");
    return true;
  }

  async function deleteCharacter(input?: {
    characterId: string;
    expectedVersion?: number;
  }) {
    const { profileCharacter: selectedCharacter } = getContext();
    if (!selectedCharacter) return;
    const deletedCharacterId = selectedCharacter.characterId;
    if (input && input.characterId !== deletedCharacterId)
      throw new AppError(
        "cancelled",
        "The selected character changed. Reopen the character dialog before deleting.",
      );
    const session = captureSession();
    await deleteSheetCharacter(
      deletedCharacterId,
      input ? input.expectedVersion : selectedCharacter.version,
    );
    session.check();
    deleteLocalWalletState(deletedCharacterId);

    const remainingCharacters = characters.filter(
      (character) => character.characterId !== deletedCharacterId,
    );
    setCharacters(remainingCharacters);
    const accountPlayer =
      currentPlayer || loadSharedRosterCache()?.currentPlayer || null;
    if (accountPlayer) {
      saveSharedRosterCache({
        currentPlayer: accountPlayer,
        players,
        characters: remainingCharacters,
      });
    }
    if (selectedCharacterIdRef.current !== deletedCharacterId) return;
    leaveCharacter();
  }

  // Drop only the active view. Keep this actor's saved work for explicit recovery.
  function leaveCharacter() {
    const {
      setModal,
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
      setTerritories,
      setScoutingMissions,
      setCustomMissions,
      setTerritoryHexes,
      setRetainerDraftDirty,
      setTerritoryDraftDirty,
    } = getContext();

    setProfileSyncError("");
    setModal(null);
    rememberCharacter("");
    cacheBaseRef.current = null;
    characterLoadRequestRef.current += 1;
    selectedCharacterIdRef.current = "";
    walletLoadedCharacterIdRef.current = "";
    setSelectedCharacterId("");
    setPlatinum(0);
    setGold(0);
    setSilver(0);
    setCopper(0);
    setTransactions([]);
    setJournalEntries([]);
    setJournalDraftDirty(false);
    setRecurringExpenses([]);
    setRetainers([]);
    setTerritories([]);
    setScoutingMissions([]);
    setCustomMissions([]);
    setTerritoryHexes([]);
    setRetainerDraftDirty(false);
    setTerritoryDraftDirty(false);
  }

  async function refreshRoster() {
    const { setDataStatus } = getContext();

    if (rosterRefreshing || !hasSheetsConnection()) return;

    const session = captureSession();
    setRosterRefreshing(true);
    setRosterRefreshError("");
    try {
      const accountState = await loadAccountRoster();
      if (!session.current()) return;

      setRosterReady(true);
      setCurrentPlayer(accountState.currentPlayer);
      setPlayers(accountState.players || []);
      setCharacters(accountState.characters || []);
      setPermissions(accountPermissions(accountState.currentPlayer));
      saveSharedRosterCache({
        currentPlayer: accountState.currentPlayer,
        players: accountState.players || [],
        characters: accountState.characters || [],
      });

      const currentCharacterStillExists = accountState.characters.some(
        (character) => character.characterId === selectedCharacterIdRef.current,
      );
      if (!currentCharacterStillExists && selectedCharacterIdRef.current) {
        characterLoadRequestRef.current++;
        selectedCharacterIdRef.current = "";
        cacheBaseRef.current = null;
        rememberCharacter("");
        setSelectedCharacterId("");
        getContext().setModal(null);
      }
      setDataStatus("connected");
    } catch (error) {
      if (!session.current()) return;
      setRosterRefreshError(
        error instanceof Error
          ? error.message
          : "Could not refresh the character roster.",
      );
      throw error;
    } finally {
      if (session.current()) setRosterRefreshing(false);
    }
  }

  async function updateCharacter(input: {
    characterId?: string;
    expectedVersion?: number;
    name: string;
    className: string;
    level: number;
  }) {
    const { profileCharacter: selectedCharacter, setModal } = getContext();

    if (!selectedCharacter) return;
    if (
      input.characterId &&
      input.characterId !== selectedCharacter.characterId
    )
      throw new AppError(
        "cancelled",
        "The selected character changed. Reopen the character dialog before saving.",
      );
    const character = await updateSheetCharacter({
      characterId: selectedCharacter.characterId,
      ...input,
      expectedVersion: Object.hasOwn(input, "expectedVersion")
        ? input.expectedVersion
        : selectedCharacter.version,
    });
    setCharacters((current) => {
      const nextCharacters = current.map((item) =>
        item.characterId === character.characterId
          ? { ...item, ...character }
          : item,
      );
      const accountPlayer =
        currentPlayer || loadSharedRosterCache()?.currentPlayer || null;
      if (accountPlayer) {
        saveSharedRosterCache({
          currentPlayer: accountPlayer,
          players,
          characters: nextCharacters,
        });
      }
      return nextCharacters;
    });
    if (
      getContext().profileCharacter?.characterId ===
      selectedCharacter.characterId
    )
      setModal(null);
  }
  return {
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
    leaveCharacter,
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
  };
}
