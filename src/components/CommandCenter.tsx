import { openDiplomacy } from "./openDiplomacy";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, RefreshCw, LockKeyhole, Plus } from "lucide-react";
import type { useAppController } from "../app/useAppController";
import {
  commandRoster,
  findCharacters,
  type CommandTarget,
} from "../app/services/commandCenter";
import { UpcomingDates } from "./UpcomingDates";
import { DecisionQueue } from "./DecisionQueue";
import type { DmMailTarget } from "../../shared/mail";
import { Advancement } from "./Advancement";
import { FinancialOversight } from "./FinancialOversight";
import { BackendStatus } from "./BackendStatus";
import { deferredViews } from "./deferredViews";
import { PlaceButton } from "./PlaceButton";
import { RouteButton } from "./RouteButton";
import { LoyaltyButton } from "./LoyaltyButton";
import type { ChronicleStart } from "./Chronicle";
import "./CommandCenter.css";
import "./DmLayout.css";
import { openEventWindow } from "./ChatButton";
import { HomeEvents, HomePlaces } from "./DmHomeLists";
const Chronicle = deferredViews(
  "campaign records",
  () => import("./Chronicle"),
).view(
  (m) => m.Chronicle,
  (props) => props.back(),
);
const Rulings = deferredViews("rulings queue", () => import("./Rulings")).view(
  (m) => m.Rulings,
);
const BotDrafts = deferredViews(
  "Campaign Bot drafts",
  () => import("./BotDrafts"),
).view(
  (m) => m.BotDrafts,
  (props) => props.back(),
);

const DeviceSaves = deferredViews(
  "device saves",
  () => import("./DeviceSaves"),
).view((m) => m.DeviceSaves);
type Props = {
  wallets?: React.ReactNode;
  administration?: boolean;
  openHex: (hexId: string, importSheet?: boolean) => void;
  controller: ReturnType<typeof useAppController>;
  openSheet: (id: string) => void;
  openDetails: (id: string) => void;
  openMail: (target: DmMailTarget) => void;
  manage: () => void;
};
const pageSize = 6;

function Targets({
  rows,
  open,
}: {
  rows: CommandTarget[];
  open: (id: string) => void;
}) {
  const [limit, show] = useState(pageSize);
  return (
    <>
      {rows.slice(0, limit).map((r) => {
        const detail = r.profession;
        return (
          <button
            type="button"
            key={r.characterId}
            className="dm-link"
            onClick={() => open(r.characterId)}
            aria-label={`Highlight ${r.name} · ${r.owner} · ${detail}`}
          >
            <span>
              <strong>{r.name}</strong>
              <small>
                {r.owner} · {detail}
              </small>
              {rows.some(
                (o) => o !== r && o.name === r.name && o.owner === r.owner,
              ) && <small>{r.characterId}</small>}
            </span>
            <ArrowRight size={17} aria-hidden="true" />
          </button>
        );
      })}
      {limit < rows.length && (
        <button
          type="button"
          className="dm-text"
          onClick={() => show(limit + pageSize)}
        >
          Show more ({rows.length - limit} remaining)
        </button>
      )}
    </>
  );
}

export function CommandCenter({
  administration = false,
  openHex,
  wallets,
  controller,
  openSheet,
  openDetails,
  openMail,
  manage,
}: Props) {
  const {
    currentPlayer,
    permissions,
    characters,
    players,
    campaignName,
    saveCampaignName,
    refreshRoster,
    rosterRefreshError,
    rosterRefreshing,
    background,
  } = controller;
  const recoveryRows = useMemo(
    () => commandRoster(currentPlayer, players, characters),
    [currentPlayer, players, characters],
  );
  const rows = useMemo(() => {
    const dms = new Set(
      players.filter((p) => p.role === "dm").map((p) => p.playerId),
    );
    return recoveryRows.filter(
      (r) => r.actorId !== r.ownerId && !dms.has(r.ownerId),
    );
  }, [players, recoveryRows]);
  const [query, search] = useState("");
  const [picked, highlight] = useState<CommandTarget>();
  const selected =
    picked &&
    rows.find(
      (r) =>
        r.characterId === picked.characterId && r.ownerId === picked.ownerId,
    );
  const matches = useMemo(
    () => (query.trim() && !selected ? findCharacters(rows, query) : []),
    [rows, query, selected],
  );
  const searchBox = useRef<HTMLInputElement>(null);
  const [editing, edit] = useState(false);
  const [saving, save] = useState(false);
  const [error, fail] = useState("");
  const [saves, check] = useState(false);
  const [queue, openQueue] = useState<"resolved" | null>(null);
  const [outcome, tell] = useState("");
  const [records, showRecords] = useState<ChronicleStart>();
  const [drafts, showDrafts] = useState(false);
  useEffect(() => {
    const home = () => {
      showRecords(undefined);
      showDrafts(false);
      openQueue(null);
      tell("");
    };
    window.addEventListener("pcm-dm-home", home);
    return () => window.removeEventListener("pcm-dm-home", home);
  }, []);
  const refresh = useRef(refreshRoster);
  refresh.current = refreshRoster;
  // Use the account clock. Login and session verification already brought the roster.
  useEffect(() => {
    const update = () => {
      if (!document.hidden && navigator.onLine)
        void refresh.current().catch(() => {});
    };
    window.addEventListener("pcm-account-refresh", update);
    window.addEventListener("pcm-decisions-changed", update);
    window.addEventListener("sheet-reviewed", update);
    return () => {
      window.removeEventListener("pcm-account-refresh", update);
      window.removeEventListener("pcm-decisions-changed", update);
      window.removeEventListener("sheet-reviewed", update);
    };
  }, []);
  if (
    !permissions.isDm ||
    currentPlayer?.role !== "dm" ||
    !currentPlayer.active
  )
    return null;
  if (drafts)
    return (
      <BotDrafts
        backLabel={records === "bot" ? "Campaign Bot" : "DM Home"}
        back={() => {
          showDrafts(false);
          window.scrollTo(0, 0);
        }}
      />
    );
  if (records)
    return (
      <Chronicle
        openMail={openMail}
        initial={records}
        backLabel={administration ? "Administration" : "DM Home"}
        openDrafts={() => {
          showDrafts(true);
          window.scrollTo(0, 0);
        }}
        back={() => {
          showRecords(undefined);
          window.scrollTo(0, 0);
        }}
      />
    );
  if (queue)
    return (
      <Rulings
        initial={queue}
        rows={rows}
        back={(message) => {
          openQueue(null);
          tell(message || "");
          window.scrollTo(0, 0);
        }}
      />
    );
  const stale = !background.online || !!rosterRefreshError;
  return (
    <section className="dm-home" aria-labelledby="dm-title">
      <header>
        <div>
          <h1 id="dm-title">{administration ? "Administration" : "DM Home"}</h1>
        </div>
        <div className="dm-home-actions">
          {!administration && (
            <>
              <button
                className="dm-text"
                onClick={() => showRecords({ section: "notes" })}
              >
                <LockKeyhole size={15} />
                Private notes
              </button>
              <button
                className="primary-action"
                aria-haspopup="dialog"
                onClick={() => openEventWindow({ matterId: "new" })}
              >
                <Plus size={17} />
                New event
              </button>
            </>
          )}
          <button
            type="button"
            className="dm-text dm-refresh"
            title="Refresh"
            aria-label="Refresh"
            disabled={rosterRefreshing}
            onClick={() =>
              window.dispatchEvent(new Event("pcm-decisions-changed"))
            }
          >
            <RefreshCw size={15} />
          </button>
        </div>
      </header>
      {stale && (
        <p role="alert">
          {rosterRefreshError || "Offline."} Showing the last known roster.
          Refresh to check current requests and dates.
        </p>
      )}
      {!administration ? (
        <div className="dm-columns dm-dashboard">
          <div className="dm-stack">
            <HomeEvents rows={rows} />
            <HomePlaces importSheet={(id) => openHex(id, true)} />
          </div>
          <div className="dm-stack">
            <article className="dm-decisions">
              {outcome && (
                <p role="status" className="decision-saved">
                  {outcome}
                </p>
              )}
              <DecisionQueue
                drafts={() => {
                  showDrafts(true);
                  window.scrollTo(0, 0);
                }}
                openHex={openHex}
                openSheet={openSheet}

                online={background.online}
              />
            </article>
            <UpcomingDates
              rows={rows}
              openSheet={openSheet}
              openDetails={openDetails}
              openMail={openMail}
              stale={stale}
            />
          </div>
        </div>
      ) : (
        <section className="dm-tools" aria-label="Campaign administration">
          <div className="dm-heading">
            <div className="admin-name">
              <small>Campaign name</small>
              {editing ? (
                <form
                  onSubmit={async (event) => {
                    event.preventDefault();
                    const name = String(
                      new FormData(event.currentTarget).get("name"),
                    ).trim();
                    if (!name || saving) return;
                    save(true);
                    fail("");
                    try {
                      await saveCampaignName(name);
                      edit(false);
                    } catch {
                      fail(
                        "Could not confirm the campaign name. Refresh the roster before trying again.",
                      );
                    } finally {
                      save(false);
                    }
                  }}
                >
                  <input
                    autoFocus
                    name="name"
                    aria-label="Campaign name"
                    defaultValue={campaignName}
                    maxLength={120}
                    required
                    pattern=".*\S.*"
                    disabled={saving}
                  />
                  <button className="secondary-action" disabled={saving}>
                    Save name
                  </button>
                  <button
                    type="button"
                    className="dm-text"
                    disabled={saving}
                    onClick={() => edit(false)}
                  >
                    Cancel
                  </button>
                  {error && <p role="alert">{error}</p>}
                </form>
              ) : (
                <button
                  type="button"
                  className="dm-text"
                  title="Change campaign name"
                  onClick={() => {
                    fail("");
                    edit(true);
                  }}
                >
                  {campaignName}
                </button>
              )}
            </div>
          </div>
          <div className="dm-admin-columns">
            <div>
              <h2>Campaign records</h2>
              <div
                className="decision-tools"
                role="group"
                aria-label="Campaign records"
              >
                <button
                  type="button"
                  className="secondary-action"
                  onClick={() => showRecords({ section: "log" })}
                >
                  Campaign log
                </button>
                <button
                  className="secondary-action"
                  onClick={() => showRecords({ section: "notes" })}
                >
                  Private notes
                </button>
                <button
                  className="secondary-action"
                  onClick={() => openQueue("resolved")}
                >
                  Published rulings
                </button>
                <button
                  className="secondary-action"
                  onClick={() => openDiplomacy()}
                >
                  Diplomacy
                </button>
              </div>
              <h2>Correspondence</h2>
              <div
                className="decision-tools"
                role="group"
                aria-label="Correspondence"
              >
                <button
                  type="button"
                  className="secondary-action"
                  onClick={() => openMail({ kind: "letter" })}
                >
                  Write letter
                </button>
                <button
                  type="button"
                  className="secondary-action"
                  onClick={() => openMail({ kind: "directory" })}
                >
                  NPC contacts
                </button>
                <button
                  type="button"
                  className="secondary-action"
                  onClick={() => openMail({ kind: "announcement" })}
                >
                  Announcement
                </button>
              </div>
            </div>
            <div>
              <h2>World</h2>
              <div className="decision-tools" role="group" aria-label="World">
                <PlaceButton importSheet={(id) => openHex(id, true)} />
                <RouteButton />
              </div>
              <h2>Accounts</h2>
              <div className="decision-tools">
                <button className="secondary-action" onClick={manage}>
                  Players <ArrowRight size={16} />
                </button>
                <FinancialOversight disabled={stale}>
                  {wallets}
                </FinancialOversight>
              </div>
              <details className="dm-character-tools">
                <summary>Character tools</summary>
                <article className="dm-directory">
                  <div className="dm-heading">
                    <h3>Character search</h3>
                    {query.trim() && !selected && (
                      <span className="dm-meta">
                        {matches.length} of {rows.length}
                      </span>
                    )}
                  </div>
                  <input
                    type="search"
                    aria-label="Search characters by name, player or class"
                    placeholder="Character, player or class"
                    ref={searchBox}
                    value={selected?.name ?? query}
                    onChange={(e) => {
                      highlight(undefined);
                      search(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        highlight(undefined);
                        search("");
                      }
                      if (e.key === "Enter" && matches.length === 1) {
                        highlight(matches[0]);
                        search("");
                      }
                    }}
                  />
                  {selected ? (
                    <div
                      className="dm-highlight"
                      role="region"
                      aria-label={"Selected result · " + selected.name}
                    >
                      <div className="dm-heading">
                        <strong>{selected.name}</strong>
                        <button
                          className="dm-text"
                          type="button"
                          onClick={() => {
                            highlight(undefined);
                            search("");
                            searchBox.current?.focus();
                          }}
                        >
                          Clear
                        </button>
                      </div>
                      <p>
                        {selected.owner} · {selected.profession}
                      </p>
                      {rows.some(
                        (r) =>
                          r.characterId !== selected.characterId &&
                          r.name === selected.name &&
                          r.owner === selected.owner,
                      ) && <small>{selected.characterId}</small>}
                      <div className="decision-tools">
                        <button
                          type="button"
                          className="secondary-action"
                          onClick={() => openDetails(selected.characterId)}
                        >
                          Details
                        </button>
                        <button
                          type="button"
                          className="secondary-action"
                          onClick={() => openSheet(selected.characterId)}
                        >
                          Character Sheet
                        </button>
                        <button
                          type="button"
                          className="secondary-action"
                          disabled={stale}
                          onClick={() =>
                            openMail({
                              kind: "letter",
                              to: {
                                characterId: selected.characterId,
                                playerId: selected.ownerId,
                              },
                            })
                          }
                        >
                          Write letter
                        </button>
                        <button
                          type="button"
                          className="secondary-action"
                          onClick={() =>
                            showRecords({
                              section: "notes",
                              subject: {
                                kind: "character",
                                id: selected.characterId,
                                name: selected.name,
                              },
                            })
                          }
                        >
                          Private notes
                        </button>
                        <LoyaltyButton
                          characterId={selected.characterId}
                          disabled={stale}
                        />
                      </div>
                      <Advancement
                        key={selected.characterId}
                        characterId={selected.characterId}
                        disabled={stale}
                      />
                      <FinancialOversight
                        key={"funds-" + selected.characterId}
                        characterId={selected.characterId}
                        disabled={stale}
                      />
                    </div>
                  ) : !query.trim() ? null : matches.length ? (
                    <Targets
                      key={query}
                      rows={matches}
                      open={(id) => {
                        highlight(matches.find((r) => r.characterId === id));
                        search("");
                      }}
                    />
                  ) : (
                    <p role="status">
                      {rows.length
                        ? "No matching characters."
                        : stale
                          ? "Roster unavailable."
                          : "No characters registered yet."}
                    </p>
                  )}
                </article>
              </details>
              <h2>System</h2>
              <div className="decision-tools">
                <button
                  className="secondary-action"
                  onClick={() => showRecords({ section: "history" })}
                >
                  Administrative history
                </button>
                <button
                  className="secondary-action"
                  onClick={() => showRecords("bot")}
                >
                  Campaign Bot
                </button>
              </div>
              <BackendStatus />
              <details
                className="data-diagnostics"
                onToggle={(e) => check(e.currentTarget.open)}
              >
                <summary>Device saves</summary>
                {saves && (
                  <DeviceSaves
                    actor={currentPlayer.playerId}
                    rows={recoveryRows}
                    resume={(id) =>
                      controller.manageRecord(id, "record-status")
                    }
                  />
                )}
              </details>
            </div>
          </div>
        </section>
      )}
    </section>
  );
}
