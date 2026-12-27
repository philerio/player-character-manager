import type { OpenNote } from "./JournalViews";
import { needsSaveApproval } from "../app/services/resources";
import { campaignNow } from "../app/campaignClock";
import { timeLockMessage } from "../../shared/availability";
import { deferredViews } from "./deferredViews";
import { useState, useEffect, useMemo, useLayoutEffect, useRef } from "react";
import type { DmMailTarget } from "../../shared/mail";
import type { ResourceName } from "../app/services/campaign";
import { PendingSaves, ReviewDialog } from "./Recovery";
import { CampaignHeader } from "./CampaignHeader";
import {
  ResourceFeedback,
  CharacterLoadingIndicator,
  WorkflowStatus,
  StorageFeedback,
  ActionFailureFeedback,
} from "./DataFeedback";
import { useAccountCommands } from "../app/useAccountCommands";
import {
  apiBackend,
  demoRole,
  isDemoMode,
  databaseWallet,
} from "../app/runtime";
import { resetDemo } from "../app/storage";
import { CalendarButton } from "./CalendarButton";
import { CalendarContext } from "../app/deadlines";
import type { WorldCalendar } from "../../shared/worldClock";

import { getAccessRevision, hasSheetsConnection } from "../google-sheets-api";

import type { useAppController } from "../app/useAppController";

const account = deferredViews(
  "account screens",
  () => import("./AccountViews"),
);
const AccountEntry = deferredViews(
  "sign-in",
  () => import("./AccountEntry"),
).view((m) => m.AccountEntry);
const PortraitViewer = account.view(
  (m) => m.PortraitViewer,
  (p) => p.onClose(),
);

const wallet = deferredViews("wallet", () => import("./WalletViews"));
const WalletView = wallet.view((m) => m.WalletView);
const RecurringExpensesModal = wallet.view(
  (m) => m.RecurringExpensesModal,
  (p) => p.onClose(),
);
const FullLedgerModal = wallet.view(
  (m) => m.FullLedgerModal,
  (p) => p.onClose(),
);
const TransactionModal = wallet.view(
  (m) => m.TransactionModal,
  (p) => p.onClose(),
);
const PurchaseModal = deferredViews(
  "equipment catalog",
  () => import("./PurchaseModal"),
).view(
  (m) => m.PurchaseModal,
  (p) => p.onClose(),
);

const journal = deferredViews("journal", () => import("./JournalViews"));
const JournalView = journal.view((m) => m.JournalView);
const JournalEntryModal = journal.view(
  (m) => m.JournalEntryModal,
  (p) => p.onClose(),
);

const characterDialogs = deferredViews(
  "character details",
  () => import("./CharacterDialogs"),
);
const EditCharacterModal = characterDialogs.view(
  (m) => m.EditCharacterModal,
  (p) => p.onClose(),
);
const DeleteCharacterModal = characterDialogs.view(
  (m) => m.DeleteCharacterModal,
  (p) => p.onClose(),
);

const rosterViews = deferredViews(
  "character roster",
  () => import("./CharacterRoster"),
);
const CharacterRoster = rosterViews.view((m) => m.CharacterRoster);
const registrationViews = deferredViews(
  "character registration",
  () => import("./CharacterRegistration"),
);
const RegistrationNotice = registrationViews.view((m) => m.RegistrationNotice);
const CharacterModal = registrationViews.view(
  (m) => m.CharacterModal,
  (p) => {
    if (p.canClose) p.onClose();
  },
);
const map = deferredViews("territories", () => import("./TerritorySection"));
const TerritorySection = map.view((m) => m.TerritorySection);
const WorldView = deferredViews("world map", () => import("./WorldView")).view(
  (m) => m.WorldView,
);
const TerritoryModal = map.view(
  (m) => m.TerritoryModal,
  (p) => p.onClose(),
);
const hirelings = deferredViews("hirelings", () => import("./CampaignViews"));
const RetainersView = hirelings.view((m) => m.RetainersView);
const RetainerModal = hirelings.view(
  (m) => m.RetainerModal,
  (p) => p.onClose(),
);
const management = deferredViews(
  "player management",
  () => import("./PlayerManagement"),
);
const PlayerManagementView = management.view((m) => m.PlayerManagementView);
const DmWallets = management.view((m) => m.DmWallets);
const diagnostics = deferredViews(
  "campaign checks",
  () => import("./Diagnostics"),
);
const Diagnostics = diagnostics.view((m) => m.Diagnostics);
const InboxButton = deferredViews(
  "inbox button",
  () => import("./InboxButton"),
).view((m) => m.InboxButton);

const CommandCenter = deferredViews(
  "command center",
  () => import("./CommandCenter"),
).view((m) => m.CommandCenter);

export function AppShell({
  controller,
}: {
  controller: ReturnType<typeof useAppController>;
}) {
  const mapExit = useRef<((leave: () => void) => void) | null>(null);
  const [mapTarget, setMapTarget] = useState<{
    hexId: string;
    importSheet: boolean;
  }>();
  const [walletMap, keepMap] = useState("");
  const [rosterTarget, setRosterTarget] = useState<string>();
  useEffect(() => {
    const handle = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (
        !detail?.retainer ||
        detail.characterId !== controller.selectedCharacterId ||
        controller.permissions.isDm
      )
        return;
      setRosterTarget(detail.retainer);
      navigate("retainers");
    };
    window.addEventListener("pcm-show-retainer", handle);
    return () => window.removeEventListener("pcm-show-retainer", handle);
  });
  function navigate(section: typeof controller.section) {
    if (mapExit.current && section !== "world")
      return mapExit.current(() => go(section));
    go(section);
  }
  function go(section: typeof controller.section) {
    if (section !== "world") setMapTarget(undefined);
    browse(false);
    if (section !== "retainers") setRosterTarget(undefined);
    if (section !== "wallet") keepMap("");
    else if (!dm && controller.section === "world")
      keepMap(controller.selectedCharacterId);
    if (
      dm &&
      (section === "player-management" ||
        section === "command-center" ||
        section === "administration" ||
        section === "world") &&
      controller.selectedCharacterId
    )
      controller.leaveCharacter();
    if (section === "command-center" || section === "administration") {
      window.dispatchEvent(new Event("pcm-dm-home"));
      window.scrollTo(0, 0);
    }
    if (section !== controller.section && window.scrollY) window.scrollTo(0, 0);
    if (section === "journal") journal.preload();
    if (section === "territories") map.preload();
    if (section === "retainers") hirelings.preload();
    if (
      section === "player-management" &&
      controller.permissions.playerManagement
    )
      management.preload();
    controller.setSection(section);
  }
  const [review, setReview] = useState<ResourceName | null>(null);
  const [browsing, browse] = useState(false);
  const [calendar, setCalendar] = useState<WorldCalendar>();
  const [registeredId, setRegisteredId] = useState("");
  const [preview, setPreview] = useState({
    id: "",
    key: 0,
    edit: false,
    details: false,
  });
  const dmMail = useRef<((target: DmMailTarget) => void) | null>(null);
  const previousPage = useRef<{
    section: typeof controller.section;
    id: string;
    scroll: number;
  } | null>(null);
  const openRoster = () => {
    if (dm) {
      if (controller.selectedCharacterId) controller.leaveCharacter();
      controller.setSection("wallet");
      browse(false);
      window.scrollTo(0, 0);
      return;
    }
    if (!controller.selectedCharacter) {
      // Return from account administration without activating a character.
      controller.setSection("wallet");
      return;
    }
    if (browsing) {
      if (preview.id) {
        setPreview((p) => ({
          id: "",
          key: p.key + 1,
          edit: false,
          details: false,
        }));
        window.scrollTo(0, 0);
      }
      return;
    }
    previousPage.current = {
      section: controller.section,
      id: controller.selectedCharacterId,
      scroll: window.scrollY,
    };
    browse(true);
  };
  function previewSheet(id: string, edit = false, details = false) {
    controller.setModal(null);
    if (!controller.selectedCharacterId || browsing) window.scrollTo(0, 0);
    openRoster();
    setPreview((p) => ({ id, key: p.key + 1, edit, details }));
  }
  // The roster temporarily covers the current page. Preserve its scroll
  // position only when returning to the same tab for the same character.
  useLayoutEffect(() => {
    const previous = previousPage.current;
    if (!previous) return;
    if (browsing) {
      if (window.scrollY) window.scrollTo(0, 0);
      return;
    }
    previousPage.current = null;
    const y =
      previous.id === controller.selectedCharacterId &&
      previous.section === controller.section
        ? previous.scroll
        : 0;
    if (window.scrollY !== y) window.scrollTo(0, y);
  }, [browsing, controller.selectedCharacterId, controller.section]);
  useEffect(() => {
    setReview(null);
    browse(false);
  }, [controller.selectedCharacterId, controller.authenticated]);
  const { onSignOut, onSendJournal } = useAccountCommands(controller);
  const {
    background,
    retainerProgress,
    territoryProgress,
    journalProgress,
    journalSyncing,
    journalSyncError,
    journalDraftDirty,
    rosterReady,
    authenticated,
    currentPlayer,
    players,
    characters,
    setSection,
    permissions,
    selectedCharacter,
    setPortraitViewer,
    profileCharacter,
    setModal,
    profileHasUnsyncedChanges,
    profileSyncing,

    profileSyncError,

    syncWholeProfile,
    selectedCharacterId,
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
    walletRecovering,
    walletRecoveryError,
    walletBackupConflict,
    retryWalletRecovery,
    walletBackupBusy,
    walletBackupMessage,
    walletBackupError,
    walletReady,
    exportCurrentWallet,
    importWalletFile,
    backUpCurrentWallet,
    restoreCurrentWalletBackup,
    retainers,
    interfaceIsDm,
    territoryDraftDirty,
    territorySyncing,
    territorySyncError,
    refreshTerritoryDataFromCampaign: replaceTerritory,

    retainerDraftDirty,
    setEditingTerritory,
    journalEntries,
    setEditingJournalEntry,
    setEditingRetainer,
    setRetainerKind,
    removeRetainerRecord,
    retainerSyncing,
    retainerSyncError,
    retainerLastSyncedAt,
    refreshRetainersFromCampaign: replaceRetainers,
    discordWebhookConfigured,
    refreshPlayerRoster,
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
  } = controller;
  const recipients = useMemo(
    () => characters.filter((c) => c.characterId !== selectedCharacterId),
    [characters, selectedCharacterId],
  );
  const characterBusy =
    background.refreshing ||
    rosterRefreshing ||
    retainerSyncing ||
    territorySyncing ||
    journalSyncing ||
    profileSyncing;
  const characterVisiblyBusy =
    profileSyncing ||
    background.foregroundRefreshing ||
    (!background.refreshing &&
      (rosterRefreshing ||
        retainerSyncing ||
        territorySyncing ||
        journalSyncing));
  const d1 = apiBackend === "d1" && !isDemoMode;
  // Unsubmitted text lives only in this signed-in session, separately from the saved offline queue.
  const openNotes = useMemo(
    () => new Map<string, OpenNote>(),
    [currentPlayer?.playerId, authenticated],
  );
  const noteKey = (entryId?: string) =>
    JSON.stringify([selectedCharacterId, entryId]);
  const editingKey = noteKey(editingJournalEntry?.entryId);
  const needsSelection = (d1 || isDemoMode) && !selectedCharacter;
  const dm = d1 && permissions.isDm && currentPlayer?.role === "dm";
  const timeLock =
    d1 && !dm ? selectedCharacter?.availability?.timeLock : undefined;
  // Normal roster sync picks up DM corrections and resumed sessions. Also
  // ask the server at midnight if the character stays open through release.
  useEffect(() => {
    if (!timeLock) return;
    const delay = timeLock.until - campaignNow();
    if (delay < 0 || delay > 2_147_480_000) return;
    const timer = window.setTimeout(
      () => void refreshRoster().catch(() => {}),
      delay + 250,
    );
    return () => clearTimeout(timer);
  }, [timeLock, refreshRoster]);
  const home =
    dm &&
    needsSelection &&
    (controller.section === "command-center" ||
      controller.section === "administration");
  const accountPage =
    home ||
    controller.section === "world" ||
    (controller.section === "player-management" &&
      permissions.playerManagement);
  const rosterVisible = (needsSelection && !accountPage) || browsing;
  const section =
    needsSelection && !accountPage ? undefined : controller.section;
  const activePage =
    rosterVisible || (dm && selectedCharacter) ? "characters" : section;
  const openCharacters = () => {
    if (mapExit.current) mapExit.current(openRoster);
    else openRoster();
  };
  useEffect(() => {
    if (!rosterVisible && preview.id)
      setPreview({ id: "", key: 0, edit: false, details: false });
    if (
      registeredId &&
      (rosterVisible ||
        modal ||
        section !== "wallet" ||
        selectedCharacterId !== registeredId)
    )
      setRegisteredId("");
  }, [
    rosterVisible,
    preview.id,
    registeredId,
    section,
    modal,
    selectedCharacterId,
  ]);
  const refreshRetainersFromCampaign = async () =>
    retainerDraftDirty ? setReview("retainers") : replaceRetainers();
  const refreshTerritoryDataFromCampaign = async () =>
    territoryDraftDirty ? setReview("territories") : replaceTerritory();
  const pendingResource =
    section === "journal" && journalDraftDirty
      ? "journal"
      : section === "retainers" && retainerDraftDirty
        ? "retainers"
        : section === "territories" && territoryDraftDirty
          ? "territories"
          : null;
  const heldChanges =
    d1 &&
    permissions.isDm &&
    profileHasUnsyncedChanges &&
    (["journal", "retainers", "territories"] as const).some((name) =>
      needsSaveApproval(name, selectedCharacterId),
    );
  const characterError =
    background.error ||
    retainerSyncError ||
    territorySyncError ||
    journalSyncError ||
    profileSyncError;
  const characterProgress = retainerSyncing
    ? retainerProgress
    : territorySyncing
      ? territoryProgress
      : journalSyncing
        ? journalProgress
        : background.progress;
  const owner =
    dm && selectedCharacter
      ? controller.characterPlayers.find(
          (p) => p.playerId === selectedCharacter.playerId,
        )?.displayName || selectedCharacter.playerId
      : "";
  const characterStatus = selectedCharacterId ? (
    <WorkflowStatus
      compact
      confirmed={Object.values(background.resources).every(
        (state) =>
          state.status === "ready" ||
          (state.status === "loading" && state.hasData),
      )}
      online={background.online}
      busy={characterBusy}
      showProgress={characterVisiblyBusy}
      phase={characterProgress?.label || background.phase}
      error={characterError}
      pending={retainerDraftDirty || territoryDraftDirty || journalDraftDirty}
      held={heldChanges}
      progress={characterProgress}
      refresh={syncWholeProfile}
    />
  ) : null;
  if (hasSheetsConnection() && !authenticated) {
    return <AccountEntry controller={controller} />;
  }

  if (needsSelection && !rosterReady && !rosterRefreshError)
    return <main role="status">Loading character roster…</main>;
  const shell = (
    <main className="app-shell">
      {isDemoMode && (
        <aside className="demo-banner" aria-label="Demo mode">
          <span>
            Demo: {demoRole === "dm" ? "Dungeon Master" : "Player"}. Changes
            stay in this browser.
          </span>
          <a href="?demo=player">Player demo</a>
          <a href="?demo=dm">DM demo</a>
          <button type="button" onClick={resetDemo}>
            Reset demo
          </button>
        </aside>
      )}
      <div className="main-area">
        <CampaignHeader
          key={(currentPlayer?.playerId ?? "") + ":" + getAccessRevision()}
          controller={controller}
          dm={dm}
          d1={d1}
          active={activePage}
          navigate={(target) =>
            target === "characters" ? openCharacters() : navigate(target)
          }
          openSheet={() => {
            if (
              !selectedCharacterId ||
              (rosterVisible && preview.id === selectedCharacterId)
            )
              return;
            previewSheet(selectedCharacterId);
          }}
          progress={
            !needsSelection && characterVisiblyBusy ? (
              <CharacterLoadingIndicator
                name={selectedCharacter?.name || "selected character"}
                progress={characterProgress}
              />
            ) : null
          }
          status={
            !background.online
              ? "Offline · Local copy"
              : characterError
                ? "Action needed"
                : background.refreshing && characterVisiblyBusy
                  ? "Refreshing campaign…"
                  : databaseWallet &&
                      section === "wallet" &&
                      selectedCharacter &&
                      !rosterVisible
                    ? walletBackupBusy
                      ? "Saving wallet…"
                      : !walletReady
                        ? "Wallet unavailable"
                        : undefined
                    : undefined
          }
          calendar={
            d1 &&
            currentPlayer && (
              <CalendarButton
                key={currentPlayer.playerId + ":" + getAccessRevision()}
                online={background.online}
                onCalendar={setCalendar}
                availability={timeLock ? timeLockMessage(timeLock) : undefined}
              />
            )
          }
          inbox={
            d1 &&
            currentPlayer && (
              <InboxButton
                key={currentPlayer.playerId + ":" + getAccessRevision()}
                actor={currentPlayer.playerId}
                characters={characters}
                runningId={dm ? undefined : selectedCharacterId}
                dmPlayers={permissions.isDm ? players : undefined}
                launch={permissions.isDm ? dmMail : undefined}
              />
            )
          }
          signOut={
            hasSheetsConnection() && !isDemoMode
              ? (event) => {
                  if (
                    !mapExit.current ||
                    confirm(
                      "Map work is still pending. Sign out and risk losing unsaved changes?",
                    )
                  )
                    onSignOut(event);
                }
              : undefined
          }
        />
        <div className="page-content">
          <StorageFeedback />
          <ActionFailureFeedback />
          {timeLock && !rosterVisible && (
            <p role="status" className="time-lock-notice">
              <strong>{selectedCharacter?.name}</strong> ·{" "}
              {timeLockMessage(timeLock)}
            </p>
          )}
          {dm && selectedCharacter && (
            <section
              className="dm-record"
              aria-label={`Managing ${selectedCharacter.name}`}
            >
              <div>
                <strong>{selectedCharacter.name}</strong>
                <span>{owner} · DM tools</span>
              </div>
              <button
                className="secondary-action"
                onClick={() => previewSheet(selectedCharacterId, false, true)}
              >
                Back to details
              </button>
              {section !== "record-status" && (
                <button
                  className="secondary-action"
                  data-tool="record-status"
                  onClick={() => navigate("record-status")}
                >
                  Data and saves
                </button>
              )}
            </section>
          )}
          {background.pendingCharacters.map((id) => {
            const target = characters.find((c) => c.characterId === id);
            return target && id !== selectedCharacterId ? (
              <div role="status" className="save-recovery" key={id}>
                Pending edits for {target.name} are on this device. Open that
                character to review them.
              </div>
            ) : null;
          })}
          {d1 && currentPlayer && selectedCharacterId && (
            <PendingSaves
              key={currentPlayer.playerId + ":" + selectedCharacterId}
              actor={currentPlayer.playerId}
              id={selectedCharacterId}
            />
          )}
          {d1 && pendingResource && (
            <section className="save-recovery">
              <div>
                <span>
                  {heldChanges &&
                  needsSaveApproval(pendingResource, selectedCharacterId)
                    ? "Earlier DM edits are still on this device. Review them before sharing."
                    : characterError
                      ? "Pending changes are kept on this device."
                      : !background.online
                        ? "Offline. Changes will be checked when you reconnect."
                        : retainerSyncing || journalSyncing || territorySyncing
                          ? "Saving to the campaign…"
                          : "Waiting to save automatically…"}
                </span>
                {pendingResource === "journal" && (
                  <button
                    className="secondary-action"
                    disabled={characterVisiblyBusy}
                    onClick={() => setReview(pendingResource)}
                  >
                    Review changes
                  </button>
                )}
              </div>
            </section>
          )}
          {review && (
            <ReviewDialog
              key={selectedCharacterId}
              name={review}
              id={selectedCharacterId}
              apply={controller.applyRecovery}
              recheck={background.recheck}
              saveApproved={background.retryResource}
              close={() => setReview(null)}
            />
          )}
          {dm &&
            section === "record-status" &&
            selectedCharacter &&
            currentPlayer && (
              <section
                className="record-status"
                aria-label="Character data and saves"
              >
                <h1>Data and saves</h1>
                {characterStatus}
                <Diagnostics
                  key={currentPlayer.playerId + ":" + selectedCharacterId}
                  characterId={selectedCharacterId}
                  saves={{
                    actor: currentPlayer.playerId,
                    id: selectedCharacterId,
                    name: selectedCharacter.name,
                    busy: characterBusy,
                    states: background.resources,
                    recheck: background.recheck,
                    review: setReview,
                  }}
                />
              </section>
            )}
          {selectedCharacterId &&
            characterError &&
            !rosterVisible &&
            section !== "record-status" && (
              <div className="data-error-note" role="alert">
                <span>{characterError}</span>
                <button
                  className="secondary-action"
                  onClick={() =>
                    dm ? navigate("record-status") : openRoster()
                  }
                >
                  Open character status
                </button>
              </div>
            )}
          {home && currentPlayer && (
            <CommandCenter
              key={currentPlayer.playerId + ":" + section}
              wallets={
                databaseWallet &&
                permissions.isDm && (
                  <DmWallets
                    compact
                    key={currentPlayer?.playerId}
                    onChange={controller.treasury?.acceptAdjustment}
                  />
                )
              }
              administration={section === "administration"}
              openHex={(hexId, importSheet = false) => {
                setMapTarget({ hexId, importSheet });
                navigate("world");
              }}
              openMail={(target) => dmMail.current?.(target)}
              controller={controller}
              openSheet={previewSheet}
              openDetails={(id) => previewSheet(id, false, true)}
              manage={() => navigate("player-management")}
            />
          )}
          {rosterVisible &&
            !dm &&
            selectedCharacter &&
            (!preview.id ||
              !background.online ||
              characterError ||
              characterVisiblyBusy ||
              retainerDraftDirty ||
              territoryDraftDirty ||
              journalDraftDirty ||
              heldChanges) &&
            characterStatus}
          {rosterVisible && (
            <CharacterRoster
              key={preview.key}
              initialPreview={preview.id}
              initialEdit={preview.edit}
              initialDetails={preview.details}
              onReview={previewSheet}
              controller={controller}
              onDone={() => browse(false)}
              navigate={navigate}
            />
          )}
          {/* Keep the previous tab mounted during a roster preview, including
              expanded journal entries and the current territory view. */}
          <div hidden={rosterVisible}>
            {(section === "world" ||
              (!!walletMap &&
                walletMap === selectedCharacterId &&
                section === "wallet")) && (
              <div hidden={section !== "world"}>
                <WorldView
                  target={dm ? mapTarget : undefined}
                  clearTarget={() => setMapTarget(undefined)}
                  key={dm ? "dm" : selectedCharacterId}
                  controller={controller}
                  mapExit={mapExit}
                />
              </div>
            )}
            {section === "wallet" &&
              selectedCharacter &&
              registeredId === selectedCharacter.characterId && (
                <RegistrationNotice
                  key={registeredId}
                  character={selectedCharacter}
                  onContinue={() => previewSheet(registeredId, true)}
                  onDismiss={() => setRegisteredId("")}
                />
              )}
            {section === "wallet" && (
              <WalletView
                key={selectedCharacter?.characterId}
                timeLocked={!!timeLock}
                treasury={controller.treasury}
                purseName={selectedCharacter?.name}
                recipients={recipients}
                delegates={permissions.isDm ? recipients : undefined}
                platinum={platinum}
                gold={gold}
                silver={silver}
                copper={copper}
                coinWeight={coinWeight}
                transactions={transactions}
                onAction={setModal}
                onSeeFullLedger={() => setModal("ledger")}
                onManageRecurringExpenses={() => setModal("recurring-expenses")}
                backupEnabled={Boolean(
                  selectedCharacter && hasSheetsConnection() && walletReady,
                )}
                backupBusy={walletBackupBusy}
                backupMessage={walletBackupMessage}
                backupError={walletBackupError}
                onBackup={backUpCurrentWallet}
                onRestore={restoreCurrentWalletBackup}
                walletReady={walletReady}
                walletRecovering={walletRecovering}
                walletRecoveryError={walletRecoveryError}
                backupConflict={walletBackupConflict}
                onRetryWallet={retryWalletRecovery}
                restoreEnabled={Boolean(
                  selectedCharacter && hasSheetsConnection(),
                )}
                transferEnabled={Boolean(selectedCharacter)}
                onExport={exportCurrentWallet}
                onImport={importWalletFile}
              />
            )}
            {section === "territories" && (
              <ResourceFeedback
                name="territories"
                state={background.resources.territories}
                retry={() => background.retryResource("territories")}
                loadCampaignCopy={
                  d1 ? undefined : refreshTerritoryDataFromCampaign
                }
                busy={territorySyncing || background.refreshing}
              >
                <TerritorySection
                  controller={controller}
                  onRefresh={refreshTerritoryDataFromCampaign}
                />
              </ResourceFeedback>
            )}
            {section === "journal" && (
              <ResourceFeedback
                name="journal"
                state={background.resources.journal}
                retry={() => background.retryResource("journal")}
              >
                <JournalView
                  key={selectedCharacterId}
                  hasDraft={(id) => openNotes.has(noteKey(id))}
                  characterName={selectedCharacter?.name || ""}
                  discordEnabled={Boolean(selectedCharacter?.discordConfigured)}
                  entries={journalEntries}
                  onAdd={() => {
                    setEditingJournalEntry(null);
                    setModal("journal-entry");
                  }}
                  onEdit={(entry) => {
                    setEditingJournalEntry(entry);
                    setModal("journal-entry");
                  }}
                  onSend={onSendJournal}
                />
              </ResourceFeedback>
            )}
            {section === "retainers" && (
              <ResourceFeedback
                name="retainers"
                state={background.resources.retainers}
                retry={() => background.retryResource("retainers")}
              >
                <RetainersView
                  key={selectedCharacterId}
                  targetId={rosterTarget}
                  playerCharacterId={
                    d1 && !dm ? selectedCharacterId : undefined
                  }
                  dmCharacterId={dm ? selectedCharacterId : undefined}
                  dataFresh={background.resources.retainers.status === "ready"}
                  retainers={retainers}
                  onAdd={(kind) => {
                    setEditingRetainer(null);
                    setRetainerKind(kind);
                    setModal("retainer");
                  }}
                  onEdit={(retainer) => {
                    setEditingRetainer(retainer);
                    setRetainerKind(retainer.type);
                    setModal("retainer");
                  }}
                  onDelete={removeRetainerRecord}
                  hasUnsyncedChanges={retainerDraftDirty}
                  syncing={retainerSyncing}
                  syncError={retainerSyncError}
                  lastSyncedAt={retainerLastSyncedAt}
                  onRefresh={refreshRetainersFromCampaign}
                />
              </ResourceFeedback>
            )}
            {section === "player-management" &&
              permissions.playerManagement && (
                <PlayerManagementView
                  receipt={controller.rosterResult}
                  clearReceipt={controller.clearResult}
                  onReview={
                    permissions.isDm && !rosterVisible
                      ? previewSheet
                      : undefined
                  }
                  players={players}
                  characters={characters}
                  webhookConfigured={discordWebhookConfigured}
                  onRefresh={refreshPlayerRoster}
                  onChangeAccess={changePlayerAccess}
                  onSaveWebhook={saveDiscordWebhook}
                  onSaveThread={saveCharacterDiscordThread}
                />
              )}
          </div>
        </div>
      </div>

      {modal &&
        (["retainer", "recurring-expenses"].includes(modal) &&
        !background.resources.retainers.hasData ? (
          <div className="modal-backdrop">
            <div className="modal">
              <ResourceFeedback
                name="retainers"
                state={background.resources.retainers}
                retry={() => background.retryResource("retainers")}
              >
                {null}
              </ResourceFeedback>
              <button onClick={() => setModal(null)}>Close</button>
            </div>
          </div>
        ) : modal === "character" &&
          (permissions.isDm ||
            currentPlayer?.role !== "player") ? null : modal === "character" &&
          !rosterReady ? (
          <div className="modal-backdrop">
            <div className="modal">
              <h2>
                {rosterRefreshing
                  ? "Loading players…"
                  : "Player roster unavailable"}
              </h2>
              <p>
                {rosterRefreshError ||
                  "Load the campaign roster before choosing a player."}
              </p>
              <button onClick={() => void refreshRoster().catch(() => {})}>
                Retry loading players
              </button>
              <button onClick={() => setModal(null)}>Close</button>
            </div>
          </div>
        ) : modal === "character" ? (
          <CharacterModal
            canClose={rosterVisible || characters.length > 0}
            currentPlayer={currentPlayer}
            characters={characters}
            refreshRoster={refreshRoster}
            onPreview={previewSheet}
            onClose={() => setModal(null)}
            onSave={async (input) => {
              const created = await createCharacter(input);
              if (!created) return;
              setRegisteredId(created.characterId);
              navigate("wallet");
            }}
          />
        ) : modal === "edit-character" ? (
          profileCharacter ? (
            <EditCharacterModal
              key={profileCharacter.characterId}
              isDm={permissions.isDm}
              character={profileCharacter}
              onClose={() => setModal(null)}
              onSave={updateCharacter}
              onDelete={() => setModal("delete-character")}
              onPortraitUpload={saveCharacterPortrait}
              onPortraitDelete={removeCharacterPortrait}
            />
          ) : null
        ) : modal === "delete-character" ? (
          profileCharacter ? (
            <DeleteCharacterModal
              key={profileCharacter.characterId}
              character={profileCharacter}
              onClose={() => setModal(null)}
              onDelete={deleteCharacter}
            />
          ) : null
        ) : modal === "ledger" ? (
          <FullLedgerModal
            isDm={permissions.isDm}
            key={controller.treasury?.history.key}
            history={controller.treasury?.history}
            transactions={transactions}
            onDelete={deleteWalletTransaction}
            onClose={() => setModal(null)}
          />
        ) : modal === "recurring-expenses" ? (
          <RecurringExpensesModal
            schedules={recurringExpenses}
            retainers={retainers}
            onCancel={cancelSchedule}
            onUpdate={updateSchedule}
            onEditLinkedRetainer={(retainer) => {
              setRetainerKind(
                retainer.type === "force" ? "force" : "individual",
              );
              setEditingRetainer(retainer);
              setModal("retainer");
            }}
            onClose={() => setModal(null)}
          />
        ) : modal === "purchase" ? (
          <PurchaseModal
            databaseWallet={databaseWallet}
            busy={!!walletBackupBusy}
            failure={walletBackupError || undefined}
            balances={{ pp: platinum, gp: gold, sp: silver, cp: copper }}
            onClose={() => setModal(null)}
            onPurchase={recordPurchase}
          />
        ) : modal === "journal-entry" ? (
          <JournalEntryModal
            key={editingKey}
            draft={openNotes.get(editingKey)}
            remember={(note) => {
              if (note) openNotes.set(editingKey, note);
              else openNotes.delete(editingKey);
            }}
            entry={editingJournalEntry}
            onClose={() => {
              setEditingJournalEntry(null);
              setModal(null);
            }}
            onSave={saveCampaignJournalEntry}
            onDelete={
              editingJournalEntry ? removeCampaignJournalEntry : undefined
            }
          />
        ) : modal === "retainer" ? (
          <RetainerModal
            kind={retainerKind}
            retainer={editingRetainer}
            isDm={interfaceIsDm}
            onClose={() => {
              setEditingRetainer(null);
              setModal(null);
            }}
            onSave={saveRetainerRecord}
          />
        ) : modal === "territory" ? (
          <TerritoryModal
            territory={editingTerritory}
            isDm={interfaceIsDm}
            onClose={() => {
              setEditingTerritory(null);
              setModal(null);
            }}
            onSave={saveTerritoryRecord}
            onDelete={deleteTerritoryRecord}
          />
        ) : (
          <TransactionModal
            mode={modal}
            characterName={selectedCharacter?.name || "Selected character"}
            onClose={() => setModal(null)}
            onSave={recordTransaction}
          />
        ))}
      {portraitViewer?.portraitUrl && (
        <PortraitViewer
          character={portraitViewer}
          onClose={() => setPortraitViewer(null)}
        />
      )}
    </main>
  );
  return (
    <CalendarContext.Provider
      value={d1 && currentPlayer ? calendar : undefined}
    >
      {shell}
    </CalendarContext.Provider>
  );
}
