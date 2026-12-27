import "./DmLayout.css";
import { useCharacterGroups } from "../app/characterGroups";
import { ReviewInbox } from "./SheetReview";
import { apiBackend, isDemoMode } from "../app/runtime";
import { RosterAdministration } from "./RosterAdministration";
import { UsersRound, ChevronRight, ArrowLeft } from "lucide-react";
import { useEffect, useState } from "react";
import { type SheetCharacter, type SheetPlayer } from "../google-sheets-api";
export { DmWallets } from "./DmWallets";

export function PlayerManagementView({
  receipt,
  clearReceipt,
  onReview,

  players,
  characters,
  webhookConfigured,
  onRefresh,
  onChangeAccess,
  onSaveWebhook,
  onSaveThread,
}: {
  receipt?: string;
  clearReceipt?: (value: string) => void;
  onReview?: (id: string) => void;
  players: SheetPlayer[];
  characters: SheetCharacter[];
  webhookConfigured: boolean;
  onRefresh: (confirmation?: string) => Promise<void>;
  onChangeAccess: (playerId: string, enabled: boolean) => Promise<void>;
  onSaveWebhook: (playerId: string, webhookUrl: string) => Promise<void>;
  onSaveThread: (characterId: string, threadId: string) => Promise<void>;
}) {
  const managedAccounts = [...players].sort((left, right) => {
    if (left.role !== right.role) return left.role === "dm" ? 1 : -1;
    return (left.displayName || left.playerId).localeCompare(
      right.displayName || right.playerId,
    );
  });
  const [savingWebhook, setSavingWebhook] = useState(false);
  const [savingThreadId, setSavingThreadId] = useState("");
  const [discordMessage, setDiscordMessage] = useState("");
  const [discordError, setDiscordError] = useState("");
  const [refreshingPlayers, setRefreshingPlayers] = useState(false);
  const [refreshPlayersMessage, setRefreshPlayersMessage] = useState(
    receipt || "",
  );
  useEffect(() => {
    if (receipt) clearReceipt?.("");
  }, [receipt, clearReceipt]);
  const [refreshPlayersError, setRefreshPlayersError] = useState("");
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [archives, expand] = useState(false);
  const [revision, reload] = useState(0);
  const admin = apiBackend === "d1" && !isDemoMode;
  const saved = (message: string) => {
    setSelectedAccountId("");
    setRefreshPlayersMessage(message);
    reload((n) => n + 1);
  };
  const selectedAccount = managedAccounts.find(
    (player) => player.playerId === selectedAccountId,
  );
  const groups = useCharacterGroups(characters);
  const [query, search] = useState("");
  const matches = managedAccounts.filter((p) =>
    [p.displayName, p.email, p.playerId].some((n) =>
      n?.toLowerCase().includes(query.trim().toLowerCase()),
    ),
  );
  const selectedAccountCharacters =
    (selectedAccount && groups.get(selectedAccount.playerId)) ?? [];
  useEffect(() => {
    if (!selectedAccountId) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelectedAccountId("");
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [selectedAccountId]);

  return (
    <section className="management-page dm-players">
      <div className="dm-heading">
        <h1>Players</h1>
        <button
          className="secondary-action"
          type="button"
          disabled={refreshingPlayers}
          onClick={() => {
            setRefreshingPlayers(true);
            setRefreshPlayersMessage("");
            setRefreshPlayersError("");
            void onRefresh()
              .then(() =>
                setRefreshPlayersMessage("Players and characters refreshed."),
              )
              .catch((error) =>
                setRefreshPlayersError(
                  error instanceof Error
                    ? error.message
                    : "Could not refresh players.",
                ),
              )
              .finally(() => setRefreshingPlayers(false));
          }}
        >
          {refreshingPlayers ? "Refreshing…" : "Refresh"}
        </button>
      </div>
      {refreshPlayersMessage && (
        <p className="form-success" role="status">
          {refreshPlayersMessage}
        </p>
      )}
      {refreshPlayersError && (
        <p className="form-error" role="alert">
          {refreshPlayersError}
        </p>
      )}
      {onReview && <ReviewInbox open={onReview} />}

      <div className="player-split" data-open={!!selectedAccount}>
        <aside>
          <input
            type="search"
            placeholder="Find a player"
            aria-label="Find a player"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          {matches.map((player) => {
            const count = groups.get(player.playerId)?.length ?? 0;
            return (
              <button
                className="player-choice"
                key={player.playerId}
                aria-label={
                  "Manage characters for " +
                  (player.displayName || "this account")
                }
                aria-pressed={selectedAccount === player}
                onClick={() => {
                  setDiscordMessage("");
                  setDiscordError("");
                  setSelectedAccountId(player.playerId);
                }}
              >
                <UsersRound size={18} />
                <span>
                  <strong>{player.displayName || player.playerId}</strong>
                  <small>
                    {player.role === "dm" ? "Dungeon Master · " : ""}
                    {count} character{count === 1 ? "" : "s"}
                  </small>
                </span>
                <ChevronRight size={16} />
              </button>
            );
          })}
          {!matches.length && <p>No matching accounts.</p>}
          {admin && (
            <details
              className="roster-archive"
              onToggle={(e) => expand(e.currentTarget.open)}
            >
              <summary>Archived players and characters</summary>
              {archives && (
                <RosterAdministration
                  key={revision}
                  players={players}
                  refresh={onRefresh}
                  done={saved}
                />
              )}
            </details>
          )}
        </aside>
        <article>
          {selectedAccount ? (
            <>
              <button
                className="dm-text account-back"
                onClick={() => setSelectedAccountId("")}
              >
                <ArrowLeft size={16} />
                Players
              </button>
              <div className="dm-heading">
                <h2>{selectedAccount.displayName || "Unnamed player"}</h2>
                <strong>
                  {selectedAccount.active ? "Active" : "Inactive"}
                </strong>
              </div>
              <p>{selectedAccount.email || selectedAccount.playerId}</p>
              <p>
                {selectedAccount.role === "dm" ? "Dungeon Master" : "Player"}
              </p>
              {selectedAccount.role !== "dm" && (
                <label className="territory-access">
                  <input
                    type="checkbox"
                    checked={selectedAccount.territoriesEnabled}
                    onChange={(e) =>
                      void onChangeAccess(
                        selectedAccount.playerId,
                        e.currentTarget.checked,
                      )
                    }
                  />{" "}
                  Territory access
                </label>
              )}
              {admin && selectedAccount.role === "player" && (
                <RosterAdministration
                  key={selectedAccount.playerId}
                  playerId={selectedAccount.playerId}
                  players={players}
                  refresh={onRefresh}
                  done={saved}
                />
              )}
              <details key={selectedAccount.playerId}>
                <summary>Discord journal delivery</summary>
                <p className="account-characters-summary">
                  {selectedAccount.role === "dm"
                    ? "Dungeon Master characters"
                    : "Player characters"}{" "}
                  · Set the parent-channel webhook, then assign each character's
                  thread ID.
                </p>
                <div className="discord-thread-list">
                  <form
                    className="discord-webhook-form"
                    onSubmit={async (event) => {
                      event.preventDefault();
                      const form = event.currentTarget;
                      const webhookUrl = String(
                        new FormData(form).get("webhookUrl") || "",
                      ).trim();
                      setSavingWebhook(true);
                      setDiscordError("");
                      setDiscordMessage("");
                      try {
                        await onSaveWebhook(
                          selectedAccount.playerId,
                          webhookUrl,
                        );
                        form.reset();
                        setDiscordMessage(
                          `Webhook saved for ${selectedAccount.displayName || "this account"}.`,
                        );
                      } catch (caught) {
                        setDiscordError(
                          caught instanceof Error
                            ? caught.message
                            : "Could not save the webhook.",
                        );
                      } finally {
                        setSavingWebhook(false);
                      }
                    }}
                  >
                    <label>
                      Parent channel webhook URL
                      <input
                        name="webhookUrl"
                        type="url"
                        placeholder={
                          selectedAccount.discordWebhookConfigured
                            ? "Webhook configured — paste a new URL to replace it"
                            : "https://discord.com/api/webhooks/…"
                        }
                        required
                        autoComplete="off"
                      />
                    </label>
                    <button className="primary-action" disabled={savingWebhook}>
                      {savingWebhook
                        ? "Saving…"
                        : selectedAccount.discordWebhookConfigured
                          ? "Replace Webhook"
                          : "Save Webhook"}
                    </button>
                  </form>
                  {selectedAccountCharacters.length ? (
                    selectedAccountCharacters.map((character) => (
                      <form
                        className="discord-thread-row"
                        key={character.characterId}
                        onSubmit={async (event) => {
                          event.preventDefault();
                          const threadId = String(
                            new FormData(event.currentTarget).get("threadId") ||
                              "",
                          ).trim();
                          setSavingThreadId(character.characterId);
                          setDiscordError("");
                          setDiscordMessage("");
                          try {
                            await onSaveThread(character.characterId, threadId);
                            setDiscordMessage(
                              `Thread saved for ${character.name}.`,
                            );
                          } catch (caught) {
                            setDiscordError(
                              caught instanceof Error
                                ? caught.message
                                : "Could not save the thread ID.",
                            );
                          } finally {
                            setSavingThreadId("");
                          }
                        }}
                      >
                        <label>
                          <strong>{character.name}</strong>
                          <span>Discord thread ID</span>
                          <input
                            name="threadId"
                            defaultValue={character.discordThreadId || ""}
                            placeholder="123456789012345678"
                            inputMode="numeric"
                            pattern="[0-9]{17,20}"
                            required
                          />
                        </label>
                        <button
                          className="secondary-action"
                          disabled={savingThreadId === character.characterId}
                        >
                          {savingThreadId === character.characterId
                            ? "Saving…"
                            : "Save Thread"}
                        </button>
                      </form>
                    ))
                  ) : (
                    <p className="discord-no-characters">
                      No characters on this account yet.
                    </p>
                  )}
                </div>
                {discordMessage && (
                  <p className="form-success">{discordMessage}</p>
                )}
                {discordError && (
                  <p className="form-error" role="alert">
                    {discordError}
                  </p>
                )}
              </details>
            </>
          ) : (
            <p className="dm-empty">
              Choose a player to see their account and characters.
            </p>
          )}
        </article>
      </div>
    </section>
  );
}
