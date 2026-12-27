import { adventureThread, npcNameLimit } from "../../shared/adventure";
import { AdventureNotes } from "./AdventureNotes";
import { AdventureAfter } from "./AdventureAfter";
import { AdventureAwards } from "./AdventureAwards";
import type { DiceCommand } from "../../shared/adventureDice";
import { ChatDice, DiceLine, PendingRolls } from "./AdventureDice";
import {
  ResponseLabel,
  SceneTracker,
  useResponseClock,
} from "./AdventureResponses";
import { openAdventure, adventureChanged } from "./openAdventure";
import { deferredViews } from "./deferredViews";
import { openDiplomacy } from "./openDiplomacy";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  X,
  ChevronRight,
  Send,
  MessageCircle,
  LockKeyhole,
  ArrowDown,
} from "lucide-react";
import {
  chatLabels,
  chatStatus,
  directEvent,
  ended,
  orderThread,
  researchTerms,
  type ResearchAction,
  type ServiceRequest,
  type ChatAddress,
  type ChatKind,
  type ChatLine,
  type ChatList,
  type ChatPage,
} from "../../shared/dialogue";
import { postSheetAction } from "../google-sheets-api";
import { captureSession } from "../app/services/campaign";
import { AppError, errorMessage } from "../app/errors";
import "./Dialogue.css";
import { EncounterChat } from "./EncounterChat";
import { BusinessRegister } from "./BusinessAccounts";
import { SpecialEvent } from "./SpecialEvent";
import { deadlineLabel } from "../../shared/worldClock";

const AdventureSheet = deferredViews(
  "character sheet",
  () => import("./AdventureSheet"),
).view((m) => m.AdventureSheet);
const adventureStatus = (kind: ChatKind | undefined, dm: boolean) =>
  kind === "end"
    ? "Concluded"
    : kind === "say"
      ? dm
        ? "Needs a reply"
        : "Awaiting DM"
      : dm
        ? "In play"
        : "DM narration";
const requestHints: Record<ServiceRequest, string> = {
  "Custom order":
    "Describe the item, workers or service you need. Include any materials, budget or deadline.",
  Research:
    "What do you want to investigate? The DM will offer a fee and duration here before you commit.",
  "Seek information": "What would you like to ask the librarian?",
  "Request audience":
    "Whom do you want to meet, and what is the purpose of your visit?",
};

function refreshBadge() {
  window.dispatchEvent(new Event("pcm-chat-refresh"));
}
import { EventNavigation } from "./EventNavigation";
import { NewEvent } from "./NewEvent";
import { EventRequest } from "./EventRequest";
import type { EventBoard, AdventureRequest } from "../../shared/adventure";
import "./Events.css";
import { commandRoster } from "../app/services/commandCenter";
import { rulingLimit, type QueuePage } from "../../shared/rulings";
const Rulings = deferredViews("event", () => import("./Rulings")).view(
  (m) => m.Rulings,
);
type Drafts = Record<string, { body: string; note: string }>;
type Props = {
  pageView: boolean;
  beforeLeave: React.RefObject<(() => boolean) | null>;
  navigation: (leave: () => boolean) => React.ReactNode;
  controller: ReturnType<
    typeof import("../app/useAppController").useAppController
  >;
  dm: boolean;
  initial?: ChatAddress;
  initialMatter?: string;
  latest?: number;
  requestCount?: number;
  close: () => void;
};
export function Chats({
  pageView,
  beforeLeave,
  navigation,
  controller,
  dm,
  requestCount,
  initial,
  initialMatter,
  latest,
  close,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const saved = useRef(new Map<string, Drafts>());
  const [target, select] = useState(initial);
  const [busy, lock] = useState(false);
  const [past, history] = useState(false);
  const [pages, turn] = useState<number[]>([]);
  const [page, set] = useState<ChatList>();
  const [problem, fail] = useState("");
  const [attempt, retry] = useState(0);
  const before = pages.at(-1);

  const [board, update] = useState<EventBoard>();
  const [editor, edit] = useState<AdventureRequest | "new">();
  const [search, find] = useState("");
  const [filter, limit] = useState("");
  const [boardError, warn] = useState("");
  const [matter, pickMatter] = useState(initialMatter);
  const [offset, skip] = useState(0);
  const [queue, fill] = useState<QueuePage>();
  const [issue, describe] = useState("");
  const [notice, tell] = useState("");
  const leave = useRef<(() => boolean) | null>(null);
  const canLeave = () => !busy && (!leave.current || leave.current());
  useLayoutEffect(() => {
    beforeLeave.current = canLeave;
    return () => {
      beforeLeave.current = null;
    };
  });
  const mobile = navigation(() => {
    if (!canLeave()) return false;
    close();
    return true;
  });
  const detail = !!(target || editor || matter);
  const rows = dm
    ? commandRoster(
        controller.currentPlayer,
        controller.players,
        controller.characters,
      )
    : [];
  const actor = (id: string) =>
    rows.find((r) => r.characterId === id)?.name ?? "";
  const active =
    queue?.items.filter((r) =>
      [r.title, actor(r.characterId)]
        .join(" ")
        .toLowerCase()
        .includes(search.toLowerCase()),
    ) ?? [];
  useEffect(() => {
    if (!dm || past) return;
    let live = true;
    void postSheetAction("rulings.list", { state: "active", offset }).then(
      (d) => {
        if (!live) return;
        if (offset && !d.items.length) skip(Math.max(0, offset - rulingLimit));
        fill(d);
        describe("");
      },
      (e) => {
        if (live) describe(errorMessage(e));
      },
    );
    return () => {
      live = false;
    };
  }, [dm, offset, attempt, past]);
  function chooseMatter(id: string) {
    if (canLeave()) {
      select(undefined);
      edit(undefined);
      pickMatter(id);
      tell("");
    }
  }
  function go(address?: ChatAddress) {
    if (!canLeave()) return;
    pickMatter(undefined);
    tell("");
    edit(undefined);
    select(address);
  }
  function changeEditor(value: AdventureRequest | "new") {
    if (!canLeave()) return;
    pickMatter(undefined);
    tell("");
    select(undefined);
    edit(value);
  }
  useEffect(() => {
    const refresh = () => retry((i) => i + 1);
    window.addEventListener("pcm-chat-refresh", refresh);
    return () => window.removeEventListener("pcm-chat-refresh", refresh);
  }, []);
  useEffect(() => {
    let live = true;
    void postSheetAction("adventure.requests", {}).then(
      (result) => {
        if (live) {
          update(result);
          warn("");
        }
      },
      (e) => {
        if (live) warn(errorMessage(e));
      },
    );
    return () => {
      live = false;
    };
  }, [attempt, requestCount, latest]);
  const proposals =
    board?.requests.filter(
      (r) =>
        (r.status === "pending" ? !past : past) &&
        (!filter || r.characterId === filter) &&
        [r.title, ...r.participants]
          .join(" ")
          .toLowerCase()
          .includes(search.toLowerCase()),
    ) ?? [];

  useLayoutEffect(() => {
    const dialog = ref.current!;
    if (!pageView) {
      dialog.showModal();
      return () => dialog.close();
    }
    // Events entered from navigation share the real campaign header and tab bars.
    dialog.show();
    window.scrollTo(0, 0);
    const fit = () =>
      dialog.style.setProperty(
        "--event-offset",
        Math.max(0, dialog.getBoundingClientRect().top + window.scrollY) + "px",
      );
    fit();
    const observer = new ResizeObserver(fit);
    const header = dialog.parentElement?.querySelector(".campaign-header");
    if (header) observer.observe(header);
    window.addEventListener("resize", fit);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", fit);
      dialog.close();
    };
  }, [pageView]);
  useEffect(() => {
    let live = true;
    void postSheetAction("chat.list", {
      view: past ? "past" : "active",
      before,
      search: search.trim() || undefined,
      forCharacter: filter || undefined,
    }).then(
      (result) => {
        if (live) {
          if (!result.items.length && before) turn((p) => p.slice(0, -1));
          set(result);
          fail("");
        }
      },
      (e) => {
        if (live) {
          set(undefined);
          fail(errorMessage(e));
        }
      },
    );
    return () => {
      live = false;
    };
  }, [past, before, search, filter, latest, attempt]);
  function dismiss() {
    if (canLeave()) close();
  }
  const screen = (
    <dialog
      className={pageView ? "chat-window events-page" : "chat-window"}
      onKeyDown={(event) => {
        if (
          pageView &&
          event.key === "Escape" &&
          !event.defaultPrevented &&
          !document.querySelector("dialog:modal")
        ) {
          event.preventDefault();
          dismiss();
        }
      }}
      aria-label="Conversations"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
      onClick={(e) => {
        if (e.target === ref.current) dismiss();
      }}
    >
      <EventNavigation.Provider value={mobile}>
        <div className="chat-panel">
          <header className="chat-top">
            {detail ? (
              <button
                className="chat-back"
                disabled={busy}
                onClick={() => go()}
              >
                ‹ Events
              </button>
            ) : (
              <strong>
                <MessageCircle size={19} />
                Events
              </strong>
            )}
            {dm ? (
              <button
                className="event-create"
                disabled={busy}
                onClick={() => chooseMatter("new")}
              >
                + New event
              </button>
            ) : (
              <button
                className="event-create"
                disabled={busy || !board}
                onClick={() => changeEditor("new")}
              >
                + New event
              </button>
            )}
            <button
              type="button"
              aria-label="Close chats"
              disabled={busy}
              onClick={dismiss}
            >
              <X size={20} />
            </button>
          </header>

          <div className="events-layout" data-detail={detail}>
            <aside className="chat-list" aria-label="Events list">
              <div className="event-filters">
                <div className="chat-controls">
                  <h3>
                    {past ? "History" : dm ? "Active events" : "Active chats"}
                  </h3>
                  <button
                    className="chat-switch"
                    onClick={() => {
                      history(!past);
                      turn([]);
                      set(undefined);
                    }}
                  >
                    {past ? "Active chats" : "History"}
                    {page &&
                    (past ? page.unread - page.pastUnread : page.pastUnread) > 0
                      ? " · " +
                        (past
                          ? page.unread - page.pastUnread
                          : page.pastUnread) +
                        " unread"
                      : ""}
                  </button>
                </div>

                <input
                  type="search"
                  placeholder="Search conversations"
                  aria-label="Search conversations"
                  value={search}
                  maxLength={120}
                  onChange={(e) => {
                    turn([]);
                    find(e.target.value);
                  }}
                />
                {board && board.characters.length > 1 && (
                  <select
                    aria-label="Filter events by character"
                    value={filter}
                    onChange={(e) => {
                      turn([]);
                      limit(e.target.value);
                    }}
                  >
                    <option value="">All characters</option>
                    {board.characters.map((c) => (
                      <option value={c.id} key={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              {dm && !past && (
                <>
                  <button
                    className="event-adventures"
                    disabled={busy}
                    onClick={() => openAdventure()}
                  >
                    Adventures in play <ChevronRight size={16} />
                  </button>
                  {issue && <p role="alert">{issue}</p>}
                  {!before &&
                    active.map((r) => (
                      <button
                        key={r.id}
                        className="chat-row"
                        aria-pressed={matter === r.id}
                        disabled={busy}
                        onClick={() => chooseMatter(r.id)}
                      >
                        <span>
                          <strong>{r.title}</strong>
                          <small>
                            {actor(r.characterId)}
                            {r.others?.length
                              ? " + " + r.others.length
                              : ""} ·{" "}
                            {r.state === "waiting"
                              ? "Waiting"
                              : r.revision
                                ? "Draft"
                                : "Event"}
                          </small>
                        </span>
                        <ChevronRight size={19} />
                      </button>
                    ))}
                  {!before && (!!offset || queue?.more) && (
                    <div className="chat-controls">
                      <button
                        disabled={!offset}
                        onClick={() => skip(offset - rulingLimit)}
                      >
                        Earlier events
                      </button>
                      <button
                        disabled={!queue?.more}
                        onClick={() => skip(offset + rulingLimit)}
                      >
                        More events
                      </button>
                    </div>
                  )}
                </>
              )}
              {boardError && (
                <p role="alert">
                  {boardError}{" "}
                  <button onClick={() => retry((i) => i + 1)}>Retry</button>
                </p>
              )}
              {!before &&
                proposals.map((r) => (
                  <button
                    key={r.id}
                    className="chat-row event-proposal"
                    aria-pressed={editor !== "new" && editor?.id === r.id}
                    disabled={busy}
                    onClick={() => changeEditor(r)}
                  >
                    <span>
                      <strong>{r.title}</strong>
                      <small>{r.participants.join(", ")}</small>
                      <small>
                        Adventure ·{" "}
                        {r.status === "declined"
                          ? "Declined"
                          : dm
                            ? "Review request"
                            : "Awaiting DM"}
                      </small>
                    </span>
                    <ChevronRight size={19} />
                  </button>
                ))}
              {problem ? (
                <p role="alert">
                  {problem}{" "}
                  <button onClick={() => retry((i) => i + 1)}>Retry</button>
                </p>
              ) : !page ? (
                <p role="status">Checking chats…</p>
              ) : (
                <>
                  {!page.items.length &&
                    !proposals.length &&
                    (!dm || past || !active.length) && (
                      <p>
                        {search || filter
                          ? "No matching events."
                          : past
                            ? "No ended conversations."
                            : dm
                              ? "No active conversations."
                              : "No active chats."}
                      </p>
                    )}
                  {page.items.map((item) => (
                    <button
                      type="button"
                      key={
                        (item.encounter ? "encounter:" : "chat:") + item.thread
                      }
                      className="chat-row"
                      disabled={busy}
                      aria-pressed={target?.thread === item.thread}
                      onClick={() =>
                        go({
                          thread: item.thread,
                          encounter: item.encounter,
                          characterId: item.characterId,
                        })
                      }
                    >
                      <span>
                        <strong>
                          {directEvent(item.thread)
                            ? item.place
                            : item.speaker + " · " + item.place}
                        </strong>
                        {item.due && (
                          <small>
                            {item.leader} must reply by{" "}
                            {new Date(item.due).toLocaleString("en-US", {
                              month: "short",
                              day: "numeric",
                              hour: "numeric",
                              minute: "2-digit",
                              timeZone: "America/New_York",
                            })}{" "}
                            ET
                          </small>
                        )}
                        {dm && item.routing && <small>{item.routing}</small>}
                        {!dm && item.npc && item.npc !== item.speaker && (
                          <small>{item.npc}</small>
                        )}
                        <small>
                          {item.name} ·{" "}
                          {item.responses ? (
                            <ResponseLabel summary={item.responses} dm={dm} />
                          ) : adventureThread(item.thread) ? (
                            adventureStatus(item.kind, dm)
                          ) : orderThread(item.thread) ? (
                            item.kind === "resolve" ? (
                              "Order ruled"
                            ) : past ? (
                              "Order discussion closed"
                            ) : (
                              "Custom order"
                            )
                          ) : item.encounter ? (
                            past || item.kind === "end" ? (
                              "Chat ended"
                            ) : item.fled ? (
                              "Assumed flight · DM ruling pending"
                            ) : (
                              "Active encounter"
                            )
                          ) : (
                            chatStatus(item.kind, dm, item.thread)
                          )}
                          {dm && item.bot ? " · AI Assistant" : ""}
                        </small>
                      </span>
                      {item.unread && <b>Unread</b>}
                      <ChevronRight size={19} />
                    </button>
                  ))}
                  {(before || page.more) && (
                    <div className="chat-controls">
                      <button
                        disabled={!before}
                        onClick={() => turn((p) => p.slice(0, -1))}
                      >
                        Previous
                      </button>
                      <button
                        disabled={!page.more}
                        onClick={() =>
                          turn((p) => [...p, page.items.at(-1)!.id])
                        }
                      >
                        Next
                      </button>
                    </div>
                  )}
                </>
              )}

              {dm && <BusinessRegister />}
            </aside>
            <main className="event-detail">
              {notice && (
                <p role="status" className="event-success">
                  {notice}
                </p>
              )}
              {dm && matter === "new" ? (
                <NewEvent
                  rows={rows}
                  beforeLeave={leave}
                  busy={busy}
                  lock={lock}
                  started={(address) => {
                    history(false);
                    turn([]);
                    find("");
                    limit("");
                    pickMatter(undefined);
                    select(address);
                    refreshBadge();
                  }}
                />
              ) : dm && matter ? (
                <Rulings
                  embedded
                  beforeLeave={leave}
                  key={matter}
                  rows={rows}
                  initial="needs"
                  matterId={matter}
                  back={(result) => {
                    pickMatter(undefined);
                    tell(result || "");
                    retry((n) => n + 1);
                  }}
                />
              ) : editor && board ? (
                <EventRequest
                  key={editor === "new" ? "new" : editor.id}
                  request={editor === "new" ? undefined : editor}
                  board={board}
                  dm={dm}
                  start={filter || controller.selectedCharacter?.characterId}
                  busy={busy}
                  lock={lock}
                  done={(address) => {
                    select(address);
                    edit(undefined);
                    turn([]);
                    history(false);
                    find("");
                    limit("");
                    refreshBadge();
                  }}
                />
              ) : target?.encounter && target.thread ? (
                <EncounterChat
                  key={target.thread}
                  characterId={target.characterId}
                  encounter={target.thread}
                  dm={dm}
                  busy={busy}
                  lock={lock}
                />
              ) : target ? (
                <Conversation
                  saved={saved.current}
                  key={target.thread ?? target.characterId}
                  dm={dm}
                  address={target}
                  lock={lock}
                  busy={busy}
                />
              ) : (
                <div className="event-placeholder">
                  <MessageCircle size={38} />
                  <h2>
                    {past
                      ? "Event history"
                      : dm
                        ? "Active events"
                        : "Conversations"}
                  </h2>
                  <p>
                    {past
                      ? "Select an event to read its history."
                      : dm
                        ? "Select a conversation or review an adventure request."
                        : "Choose a chat or request an adventure with New event."}
                  </p>
                </div>
              )}
            </main>
          </div>
          {!pageView && mobile}
        </div>
      </EventNavigation.Provider>
    </dialog>
  );
  return pageView ? screen : createPortal(screen, document.body);
}
function stamp(line: ChatLine) {
  const options: Intl.DateTimeFormatOptions = {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  };
  try {
    return new Date(line.at).toLocaleString(undefined, {
      ...options,
      timeZone: line.zone,
    });
  } catch {
    return new Date(line.at).toLocaleString(undefined, {
      ...options,
      timeZone: "UTC",
    });
  }
}
function ResearchDesk({
  data,
  dm,
  disabled,
  ready,
  send,
}: {
  data: ChatPage;
  dm: boolean;
  disabled: boolean;
  ready: boolean;
  send: (change: ResearchAction) => void;
}) {
  const offer = data.research;
  const [gp, fee] = useState(offer?.gp.toString() ?? "");
  const [days, duration] = useState(offer?.days.toString() ?? "");
  if (offer?.due)
    return (
      <div className="library-desk" role="status">
        <strong>{ready ? "Research complete" : "Research in progress"}</strong>
        <small>
          {ready
            ? dm
              ? "Enter your findings below and choose Send result."
              : "You can travel again. Your findings will appear here."
            : data.name +
              " must stay at the library until " +
              deadlineLabel(undefined, offer.due) +
              "."}
        </small>
      </div>
    );
  if (!dm)
    return offer ? (
      <div className="library-desk">
        <strong>Research · {researchTerms(offer)}</strong>
        <small>
          {offer.gp > 0 && "The fee comes from your available purse. "} You must
          stay at the library for the full duration.
        </small>
        <div className="chat-controls">
          <button
            type="button"
            disabled={disabled}
            onClick={() => send({ action: "decline", quote: offer.quote })}
          >
            Decline
          </button>
          <button
            type="button"
            className="chat-send"
            disabled={disabled}
            onClick={() => send({ action: "accept", quote: offer.quote })}
          >
            {offer.gp
              ? "Pay " + offer.gp.toLocaleString("en-US") + " gp & start"
              : "Start research"}
          </button>
        </div>
      </div>
    ) : null;
  return (
    <details className="library-desk">
      <summary>
        {offer
          ? "Revise research offer · " + researchTerms(offer)
          : "Quote research"}
      </summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!disabled)
            send({ action: "quote", gp: Number(gp), days: Number(days) });
        }}
      >
        <label>
          Fee (gp)
          <input
            name="fee"
            required
            type="number"
            inputMode="numeric"
            min="0"
            step="1"
            value={gp}
            onChange={(e) => fee(e.target.value)}
            disabled={disabled}
          />
        </label>
        <label>
          Days
          <input
            name="days"
            required
            type="number"
            inputMode="numeric"
            min="1"
            step="1"
            value={days}
            onChange={(e) => duration(e.target.value)}
            disabled={disabled}
          />
        </label>
        <small>
          Payment and the stay begin when {data.name} accepts. Send the result
          here when the study ends.
        </small>
        <button className="chat-send" disabled={disabled}>
          Send offer
        </button>
      </form>
    </details>
  );
}
function Conversation({
  saved,
  address,
  dm,
  busy,
  lock,
}: {
  saved: Map<string, Drafts>;
  address: ChatAddress & { prompt?: string; request?: ServiceRequest };
  dm: boolean;
  busy: boolean;
  lock: (flag: boolean) => void;
}) {
  const [data, set] = useState<ChatPage>();
  const [privateRoll, showRoll] =
    useState<import("../../shared/adventureDice").DiceResult>();
  const [sheetCoversChat, setSheetCoversChat] = useState(false);
  const [acting, actAs] = useState(address.characterId);
  const options =
    data?.participants?.filter((member) => dm || member.mine) ?? [];
  const selected = options.find((p) => p.id === acting) ?? options[0];
  const participantNames = data?.participants?.map((p) => p.name).join(", ");
  const [whisper, setWhisper] = useState(false);
  const [privateTarget, setPrivateTarget] = useState<string>();
  const [sceneMode, setSceneMode] = useState<"ask" | "rule">();
  const [asNpc, setAsNpc] = useState(false);
  const [npcName, setNpcName] = useState("");
  const [askNext, setAskNext] = useState(false);
  const clockInfo = data?.scene?.clock;
  const now = useResponseClock(clockInfo?.due);
  const waitingForLeader =
    sceneMode === "rule" &&
    clockInfo?.lastPostAt === null &&
    clockInfo.due > now;
  function chooseAudience(value: string) {
    const op =
      value === ":ask" ? "ask" : value === ":rule" ? "rule" : undefined;
    setSceneMode(op);
    setAsNpc(value === ":npc");
    setPrivateTarget(op || value === ":npc" ? "" : value);
    setAskNext(false);
    warn("");
  }
  const whisperTo = dm
    ? (privateTarget ?? data?.lines.at(-1)?.privateWith ?? "")
    : "";
  const privateMessage = !!data?.adventure && (dm ? !!whisperTo : whisper);
  // Keep the party draft separate from each private exchange. Changing
  // speakers or audiences must never carry a secret into a public send.
  const draftKey = data?.adventure
    ? JSON.stringify([
        dm ? whisperTo : selected?.id,
        privateMessage,
        sceneMode,
        asNpc,
      ])
    : "default";
  const [drafts, setDrafts] = useState<Drafts>(
    () =>
      (address.thread && saved.get(address.thread)) || {
        default: { body: address.prompt ?? "", note: "" },
      },
  );
  useLayoutEffect(() => {
    if (address.thread) saved.set(address.thread, drafts);
  }, [saved, address.thread, drafts]);
  const { body, note } = drafts[draftKey] ?? { body: "", note: "" };
  const editDraft = (next: { body?: string; note?: string }) => {
    if (dm && data?.adventure) setPrivateTarget(whisperTo);
    setDrafts((prev) => ({ ...prev, [draftKey]: { body, note, ...next } }));
  };
  const [request, chooseRequest] = useState(address.request);
  const [kind, mode] = useState<ChatKind>(
    dm ? "reply" : address.prompt || address.request ? "request" : "say",
  );
  const [review, preview] = useState<{ kind: ChatKind; revision: number }>();
  const [problem, fail] = useState("");
  const [warning, warn] = useState("");
  const [attempt, retry] = useState(0);
  const [loading, wait] = useState(false);
  const stream = useRef<HTMLDivElement>(null);
  const through = useRef(0),
    seen = useRef(0);
  const orderState = useRef<string | undefined>(undefined);
  const notesVersion = useRef<number | undefined>(undefined);
  const current = useRef<ChatAddress>({
    characterId: address.characterId,
    thread: address.thread,
    at: address.at,
    encounter: address.encounter,
  });
  const saving = useRef(false);
  const live = useRef(true);
  const serial = useRef(0);
  const bottom = useRef(true);
  const [readingBack, setReadingBack] = useState(false);
  useLayoutEffect(() => {
    if (bottom.current && stream.current)
      stream.current.scrollTop = stream.current.scrollHeight;
  }, [data?.revision, sceneMode]);
  useLayoutEffect(() => {
    const el = stream.current;
    if (!data?.adventure || !el || typeof ResizeObserver === "undefined")
      return;
    const resize = new ResizeObserver(() => {
      if (bottom.current) el.scrollTop = el.scrollHeight;
    });
    resize.observe(el);
    return () => resize.disconnect();
  }, [data?.adventure]);
  useEffect(() => {
    live.current = true;
    const session = captureSession();
    let timer: number,
      stopped = false;
    async function poll() {
      clearTimeout(timer);
      if (
        stopped ||
        sheetCoversChat ||
        document.hidden ||
        !session.current() ||
        saving.current
      )
        return;
      const id = ++serial.current;
      let interval = 1600;
      try {
        if (!navigator.onLine) throw Error("Offline. Reconnect to continue.");
        const result = await postSheetAction("chat.read", {
          ...current.current,
          since: through.current || undefined,
          orderState: orderState.current,
          notesVersion: notesVersion.current,
        });
        if (
          stopped ||
          id !== serial.current ||
          !session.current() ||
          document.hidden
        )
          return;
        fail("");
        if (!("unchanged" in result)) {
          notesVersion.current = result.refereeNotes?.version;
          if (result.order) {
            orderState.current =
              result.order.status + ":" + Number(result.order.held);
            if (result.order.status !== "requested")
              window.dispatchEvent(
                new CustomEvent("pcm-order-updated", {
                  detail: result.order.project,
                }),
              );
          }
          if (result.revision) {
            // Open a leader's question as the right PC on a shared login.
            // Subsequent polls must preserve the speaker and unsent draft.
            if (!dm && !through.current && result.scene?.clock)
              actAs(result.scene.leaderId);
            current.current = {
              characterId: result.characterId,
              thread: result.thread,
            };
            through.current = result.revision;
          }
          set((prev) => {
            if (
              !prev ||
              prev.thread !== result.thread ||
              !prev.lines.length ||
              !result.lines.length ||
              prev.revision < result.lines[0].revision - 1
            )
              return result;
            const older = prev.lines.filter(
              (l) => l.revision < result.lines[0].revision,
            );
            return older.length
              ? {
                  ...result,
                  lines: [...older, ...result.lines],
                  more: prev.more,
                }
              : result;
          });
          if (
            ended(result.kind) &&
            !result.conclusion &&
            result.order?.status !== "requested"
          )
            interval = 0;
          if (!result.revision) interval = 0;
        }
        if (through.current > seen.current && !document.hidden) {
          const revision = through.current;
          await postSheetAction("chat.seen", {
            characterId: address.characterId,
            thread: current.current.thread!,
            revision,
          });
          seen.current = revision;
          refreshBadge();
        }
      } catch (e) {
        if (stopped || id !== serial.current) return;
        fail(errorMessage(e, "Could not check this chat."));
        if (
          e instanceof AppError &&
          ["permission", "session"].includes(e.code)
        ) {
          set(undefined);
          interval = 0;
        } else interval = 6500;
      } finally {
        if (!stopped && id === serial.current && interval)
          timer = window.setTimeout(poll, interval);
      }
    }
    void poll();
    document.addEventListener("visibilitychange", poll);
    window.addEventListener("online", poll);
    window.addEventListener("offline", poll);
    return () => {
      stopped = true;
      live.current = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", poll);
      window.removeEventListener("online", poll);
      window.removeEventListener("offline", poll);
    };
  }, [address, attempt, sheetCoversChat]);
  async function earlier() {
    if (!data || loading) return;
    wait(true);
    const first = data.lines[0].revision;
    const height = stream.current?.scrollHeight ?? 0;
    try {
      const page = await postSheetAction("chat.read", {
        characterId: data.characterId,
        thread: data.thread,
        before: first,
      });
      if ("unchanged" in page || !live.current) return;
      set((prev) =>
        prev?.lines[0]?.revision === first
          ? { ...prev, more: page.more, lines: [...page.lines, ...prev.lines] }
          : prev,
      );
      requestAnimationFrame(() => {
        const el = stream.current;
        if (el) el.scrollTop += el.scrollHeight - height;
      });
    } catch (e) {
      warn(errorMessage(e));
    } finally {
      wait(false);
    }
  }
  const [clock, tick] = useState(Date.now);
  const due = data?.research?.due;
  useEffect(() => {
    if (!due || due <= clock) return;
    const timer = window.setTimeout(
      () => {
        const now = Date.now();
        tick(now);
        if (now >= due) {
          window.dispatchEvent(new Event("pcm-chat-changed"));
          window.dispatchEvent(new Event("pcm-travel-changed"));
        }
      },
      Math.min(2147483647, Math.max(0, due - Date.now())),
    );
    return () => window.clearTimeout(timer);
  }, [due, clock]);
  const resultDue = !!due && clock >= due;
  async function send(action: ChatKind, research?: ResearchAction) {
    if (!data || saving.current || problem) return;
    if (asNpc && !npcName.trim()) return;
    if (action !== "end" && waitingForLeader) return;
    if (review && review.revision !== data.revision) {
      preview(undefined);
      warn("A new message arrived. Review it before sending.");
      return;
    }
    const includeText = !research || research.action === "result";
    if (includeText && action !== "end" && action !== "reopen" && !body.trim())
      return;
    saving.current = true;
    lock(true);
    serial.current++;
    warn("");
    try {
      const receipt = await postSheetAction("chat.send", {
        characterId:
          !dm && selected
            ? selected.id
            : privateMessage && dm
              ? whisperTo
              : data.characterId,
        thread: data.thread,
        expectedRevision: data.revision,
        kind: privateMessage && action !== "end" ? "whisper" : action,
        ...(asNpc && action === "reply" ? { npcName: npcName.trim() } : {}),
        ...(action === "reply" && sceneMode
          ? {
              sceneTurn:
                sceneMode === "ask"
                  ? { operation: "ask" as const }
                  : { operation: "rule" as const, askNext },
            }
          : {}),
        body:
          action === "end" || action === "reopen" || !includeText
            ? ""
            : action === "request" && request
              ? request + "\n" + body.trim()
              : body,
        ...(research ? { research } : {}),
        ...(!data.revision || action === "request" ? { at: address.at } : {}),
        ...(includeText &&
        dm &&
        action !== "end" &&
        action !== "reopen" &&
        note.trim()
          ? { note }
          : {}),
      });
      if (!live.current) return;
      current.current = {
        characterId: data.adventure ? address.characterId : receipt.characterId,
        thread: receipt.thread,
      };
      bottom.current = true;
      if (research?.action === "accept") {
        window.dispatchEvent(
          new CustomEvent("pcm-wallet-changed", { detail: data.characterId }),
        );
        window.dispatchEvent(new Event("pcm-travel-changed"));
      }
      if (includeText) {
        editDraft({ body: "", note: "" });
        if (sceneMode) chooseAudience("");
      }
      chooseRequest(undefined);
      mode(dm ? "reply" : "say");
      if (data.adventure) adventureChanged();
      if (data.order) window.dispatchEvent(new Event("pcm-decisions-changed"));
      refreshBadge();
    } catch (e) {
      if (live.current)
        warn(
          errorMessage(
            e,
            "Couldn’t confirm delivery. Check the conversation before retrying.",
          ),
        );
    } finally {
      saving.current = false;
      lock(false);
      preview(undefined);
      retry((n) => n + 1);
    }
  }
  // Dice have their own audience. Never submit the message, private note or
  // scene instruction being drafted alongside a roll.
  async function sendDice(dice: DiceCommand, forPC?: string) {
    if (
      !data ||
      busy ||
      saving.current ||
      problem ||
      review ||
      ended(data.kind)
    )
      return false;
    saving.current = true;
    lock(true);
    serial.current++;
    warn("");
    try {
      const receipt = await postSheetAction("chat.send", {
        ...(!data.revision ? { at: address.at } : {}),
        characterId: dm
          ? data.characterId
          : (forPC ?? selected?.id ?? data.characterId),
        thread: data.thread,
        expectedRevision: data.revision,
        kind: dm ? "reply" : "say",
        body: "",
        dice,
      });
      if (!live.current) return false;
      if (receipt.privateRoll) {
        showRoll(receipt.privateRoll);
        return true;
      }
      current.current = {
        characterId: data.adventure ? address.characterId : receipt.characterId,
        thread: receipt.thread,
      };
      bottom.current = true;
      if (data.adventure) adventureChanged();
      refreshBadge();
      return true;
    } catch (e) {
      if (live.current)
        warn(
          errorMessage(
            e,
            "Couldn’t confirm the roll. Check the conversation before retrying.",
          ),
        );
      return false;
    } finally {
      saving.current = false;
      lock(false);
      retry((n) => n + 1);
    }
  }
  const closed = ended(data?.kind);
  const waiting = data?.answeredByOther;
  const change = (k: ChatKind) => {
    mode(k);
    preview(undefined);
    warn("");
  };
  const error = problem && (
    <p role="alert">
      {problem} <button onClick={() => retry((n) => n + 1)}>Retry</button>
    </p>
  );
  if (!data)
    return (
      <div className="chat-list">
        {error || <p role="status">Checking this conversation…</p>}
      </div>
    );
  const memberName = (id: string) =>
    data.participants?.find((p) => p.id === id)?.name ?? "Participant";
  const leaderName = data.scene ? memberName(data.scene.leaderId) : "Leader";
  const recipient = privateMessage
    ? dm
      ? memberName(whisperTo) + " only"
      : "DM and assistant only"
    : data.participants && data.participants.length > 1
      ? dm
        ? "all participants"
        : "the party and DM"
      : dm
        ? data.name
        : data.order || data.adventure
          ? "DM"
          : (data.npc ?? data.speaker);
  const sendingResult = dm && resultDue && kind === "reply" && !review;
  return (
    <div
      className={data.adventure ? "chat-body scene-conversation" : "chat-body"}
    >
      <div className="chat-intro">
        <div>
          <h2>{directEvent(data.thread) ? data.place : data.speaker}</h2>
          <p>
            {!dm && data.npc && data.npc !== data.speaker
              ? data.npc + " · "
              : ""}
            {directEvent(data.thread) ? data.speaker : data.place}
            {dm && data.location ? " · " + data.location : ""} ·{" "}
            {participantNames || data.name}
          </p>
          {data.meeting && (
            <p>
              {directEvent(data.thread) ? "Started" : "Met"} {data.meeting}
            </p>
          )}
        </div>
        <span role="status">
          {data.adventure && data.scene && !closed
            ? "Scene " + data.scene.number
            : data.adventure
              ? adventureStatus(data.kind, dm)
              : data.order
                ? data.order.status === "done"
                  ? "Ruled"
                  : data.order.status === "cancelled"
                    ? "Cancelled"
                    : data.order.held
                      ? "On hold"
                      : "Pending ruling"
                : due && data.revision === data.research?.started
                  ? resultDue
                    ? "Findings due"
                    : "Studying"
                  : chatStatus(data.kind, dm, data.thread)}
        </span>
      </div>
      {data.order && data.lines[0]?.revision !== 1 && (
        <details className="chat-bio">
          <summary>Original proposal</summary>
          <div>
            <p>{data.order.proposal}</p>
          </div>
        </details>
      )}
      {data.adventure && (
        <>
          <div className="scene-links">
            {!dm && options.length === 1 && <strong>{selected?.name}</strong>}
            {options.length > 1 && (
              <label>
                {dm ? "View sheet for" : "Speaking as"}
                <select
                  value={selected?.id}
                  disabled={busy}
                  onChange={(e) => actAs(e.target.value)}
                >
                  {options.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {selected && (
              <AdventureSheet
                key={selected.id}
                characterId={selected.id}
                editable={!!selected.mine && !dm && !closed}
                cover={setSheetCoversChat}
              />
            )}
          </div>
          {dm && data.refereeNotes && (
            <AdventureNotes
              key={data.thread}
              thread={data.thread}
              preparation={data.preparation}
              saved={data.refereeNotes}
              closed={closed}
            />
          )}
        </>
      )}

      {!data.adventure && data.characterId && (
        <div className="scene-links event-sheet">
          <AdventureSheet
            key={data.characterId}
            characterId={data.characterId}
            editable={!dm && !closed}
            cover={setSheetCoversChat}
          />
        </div>
      )}
      {dm && !data.adventure && !!data.revision && (
        <div className="scene-links">
          <button
            type="button"
            className="secondary-action"
            onClick={() =>
              openDiplomacy({
                source: {
                  kind: "chat",
                  thread: data.thread,
                  characterId: data.characterId,
                },
              })
            }
          >
            New agreement
          </button>
        </div>
      )}
      {dm &&
        !directEvent(data.thread) &&
        !data.adventure &&
        !data.order &&
        !data.audience && (
          <details className="chat-bio">
            <summary>
              <span>{data.npc || "Proprietor"}</span> <strong>View bio</strong>
            </summary>
            <div>
              {data.profile?.age && (
                <p>
                  <b>Age</b> {data.profile.age}
                </p>
              )}
              {data.profile?.tendencies && (
                <p>
                  <b>General tendencies</b> {data.profile.tendencies}
                </p>
              )}
              {data.profile?.description && (
                <p>
                  <b>Description</b> {data.profile.description}
                </p>
              )}
              {!data.profile && (
                <p>
                  No private details recorded when the conversation began. Set
                  up a bio in Settlements &amp; places under Panorama &amp;
                  services.
                </p>
              )}
              <small>
                Age, tendencies and description are hidden from players.
              </small>
            </div>
          </details>
        )}
      {dm &&
        !data.adventure &&
        !data.order &&
        !data.audience &&
        !closed &&
        !!data.revision && (
          <SpecialEvent
            key={data.thread + ":" + data.revision}
            data={data}
            busy={busy}
            lock={lock}
            done={() => {
              bottom.current = true;
              refreshBadge();
              retry((n) => n + 1);
            }}
          />
        )}
      {error}
      {data.scene && !closed && (
        <SceneTracker
          scene={data.scene}
          members={data.participants ?? []}
          dm={dm}
          now={now}
        />
      )}
      {data.adventure && !closed && !review && (
        <PendingRolls
          requests={data.rollRequests ?? []}
          members={options}
          dm={dm}
          disabled={busy || !!problem}
          send={sendDice}
        />
      )}
      <div
        className={
          "chat-stream" +
          (request && !data.lines.length ? " chat-new-request" : "")
        }
        aria-label="Dialogue"
        role="log"
        ref={stream}
        onScroll={(e) => {
          const el = e.currentTarget;
          bottom.current =
            el.scrollTop + el.clientHeight >= el.scrollHeight - 48;
          if (data.adventure) setReadingBack(!bottom.current);
        }}
      >
        {data.more && (
          <button type="button" disabled={loading} onClick={earlier}>
            Earlier messages
          </button>
        )}
        {!data.lines.length && (
          <p className="chat-invite">
            {request
              ? requestHints[request]
              : "What would you like to say or ask? The DM will see your exact words. Sending a request costs nothing."}
          </p>
        )}
        {data.lines.map((line) => (
          <article
            key={line.revision}
            data-mode={
              line.privateWith || line.dice?.private
                ? "private"
                : line.dice
                  ? "dice"
                  : line.declaration
                    ? "action"
                    : line.sceneTurn?.operation
            }
            className={
              (
                data.adventure && !dm
                  ? line.mine
                  : line.fromPlayer !== dm && !(dm && line.bot)
              )
                ? "chat-mine"
                : "chat-theirs"
            }
          >
            <strong>
              {line.fromPlayer
                ? (data.participants?.find((c) => c.id === line.characterId)
                    ?.name ?? data.name)
                : data.order || data.adventure
                  ? (line.npcName ?? "DM")
                  : (data.npc ?? data.speaker)}
            </strong>
            {dm && line.bot && <small> · Campaign Bot</small>}
            {line.declaration && <small className="scene-tag">Action</small>}
            {line.sceneTurn && (
              <small className="scene-tag">
                {line.sceneTurn.operation === "rule"
                  ? "Ruling · Next scene"
                  : "Question"}
                {line.sceneTurn.targets.length > 0 &&
                  " · " + line.sceneTurn.targets.map(memberName).join(", ")}
              </small>
            )}
            {line.privateWith && (
              <small className="scene-tag">
                <LockKeyhole aria-hidden size={13} />
                {line.fromPlayer
                  ? "Private to referee"
                  : "Private to " + memberName(line.privateWith)}
              </small>
            )}
            {line.kind !== "say" && line.kind !== "reply" && (
              <small>
                {" "}
                ·{" "}
                {data.order && line.kind === "request"
                  ? "Original proposal"
                  : data.order && line.kind === "resolve"
                    ? "Written ruling"
                    : line.kind === "request"
                      ? "Service request"
                      : chatStatus(line.kind, dm, data.thread)}
              </small>
            )}
            {line.dice ? (
              <DiceLine dice={line.dice} fromPlayer={line.fromPlayer} />
            ) : (
              <p dir="auto">{line.body}</p>
            )}
            {line.kind === "end" && data.conclusion && (
              <AdventureAwards summary={data.conclusion} />
            )}
            <time dateTime={new Date(line.at).toISOString()}>
              {data.adventure ? deadlineLabel(undefined, line.at) : stamp(line)}
            </time>
            {dm &&
              line.privateWith &&
              line.fromPlayer &&
              !closed &&
              !review && (
                <button
                  type="button"
                  className="scene-answer"
                  disabled={busy}
                  onClick={() => chooseAudience(line.privateWith!)}
                >
                  Reply privately
                </button>
              )}
            {dm && line.note && (
              <aside>
                <strong>Your private note</strong>
                <p>{line.note}</p>
              </aside>
            )}
          </article>
        ))}
      </div>
      {data.adventure && readingBack && (
        <button
          type="button"
          className="scene-latest"
          onClick={() => {
            bottom.current = true;
            if (stream.current)
              stream.current.scrollTop = stream.current.scrollHeight;
            setReadingBack(false);
          }}
        >
          <ArrowDown aria-hidden size={15} /> Latest message
        </button>
      )}
      {warning && <p role="alert">{warning}</p>}
      {!closed && !review && (data.library || data.research) && (
        <ResearchDesk
          key={data.research?.quote ?? 0}
          data={data}
          dm={dm}
          disabled={busy || !!problem}
          ready={resultDue}
          send={(change) => void send(dm ? "reply" : "say", change)}
        />
      )}
      {data.order && (closed || data.order.held) ? (
        <div className="chat-ended">
          {data.order.status === "done" ? (
            dm ? (
              "Ruling recorded. The player handles any costs and sheet changes."
            ) : (
              "Ruling recorded. Apply any costs or sheet changes manually."
            )
          ) : data.order.status === "cancelled" ? (
            "Order cancelled."
          ) : data.order.held ? (
            "This holding is on hold."
          ) : (
            <>
              <p>The order still awaits a ruling.</p>
              <button
                type="button"
                className="chat-send"
                disabled={busy || !!problem}
                onClick={() => void send("reopen")}
              >
                Reopen discussion
              </button>
            </>
          )}
        </div>
      ) : closed && data.conclusion ? (
        <AdventureAfter
          key={data.thread}
          data={data}
          pc={dm ? undefined : selected}
          refresh={() => {
            bottom.current = true;
            retry((n) => n + 1);
          }}
        />
      ) : closed ? (
        <p className="chat-ended">
          {data.adventure
            ? "This adventure has concluded."
            : dm
              ? "This conversation has ended."
              : "This conversation has ended. Visit in person to start another."}
        </p>
      ) : (
        <>
          {privateRoll && (
            <div className="chat-private-result" role="status">
              <DiceLine dice={privateRoll} fromPlayer={false} />
              <button type="button" onClick={() => showRoll(undefined)}>
                Dismiss
              </button>
            </div>
          )}
          {!review && (
            <ChatDice
              key={dm ? data.thread : selected?.id}
              disabled={busy || !!problem}
              dm={dm}
              send={sendDice}
            />
          )}
          <form
            className={
              "chat-form" + (privateMessage && !review ? " scene-private" : "")
            }
            onSubmit={(e) => {
              e.preventDefault();
              if (dm && !review && kind !== "reply")
                preview({ kind, revision: data.revision });
              else if (sendingResult)
                void send("reply", {
                  action: "result",
                  quote: data.research!.quote,
                });
              else void send(review?.kind ?? kind);
            }}
          >
            {review ? (
              <div className="chat-review">
                <strong>
                  {review.kind === "end"
                    ? "End this chat?"
                    : (data.order ? "Final ruling" : chatLabels[review.kind]) +
                      " · " +
                      recipient}
                </strong>
                {review.kind === "end" ? (
                  <p>
                    {data.order
                      ? "The order stays pending. You can reopen this discussion from the order or chat history."
                      : "You can still read the history. A new chat requires another in-person visit."}
                  </p>
                ) : (
                  <>
                    <p>{body}</p>
                    <small>
                      {data.order
                        ? "This finishes the order. The player handles costs and sheet changes manually."
                        : review.kind === "resolve" && data.research
                          ? "This closes the research and ends the conversation."
                          : "Only this message will be sent. Game records stay unchanged."}
                    </small>
                  </>
                )}
                <div className="chat-controls">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => preview(undefined)}
                  >
                    Back
                  </button>
                  <button className="chat-send" disabled={busy || !!problem}>
                    {review.kind === "end" ? "Confirm end" : "Confirm and send"}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="chat-controls">
                  {dm && data.adventure ? (
                    <>
                      <select
                        aria-label="Adventure audience"
                        className="scene-audience"
                        value={
                          asNpc
                            ? ":npc"
                            : sceneMode
                              ? ":" + sceneMode
                              : whisperTo
                        }
                        disabled={busy}
                        onChange={(e) => chooseAudience(e.target.value)}
                      >
                        <option value="">Narrate to everyone</option>
                        <option value=":npc">Speak as NPC</option>
                        <option value=":ask">Ask {leaderName}</option>
                        <option value=":rule">Rule and advance</option>
                        {options.map((p) => (
                          <option key={p.id} value={p.id}>
                            Private · {p.name}
                          </option>
                        ))}
                      </select>
                      {asNpc && (
                        <input
                          className="scene-speaker"
                          aria-label="NPC name"
                          placeholder="NPC name"
                          value={npcName}
                          maxLength={npcNameLimit}
                          disabled={busy}
                          onChange={(e) => setNpcName(e.target.value)}
                        />
                      )}
                    </>
                  ) : data.adventure ? null : waiting ? (
                    <small>Waiting for {data.name}</small>
                  ) : dm ? (
                    <select
                      aria-label="Response type"
                      value={kind}
                      disabled={busy}
                      onChange={(e) => change(e.target.value as ChatKind)}
                    >
                      {(data.order || data.audience
                        ? (["reply", "resolve"] as const)
                        : (["reply", "clarify", "defer", "resolve"] as const)
                      ).map((k) => (
                        <option
                          key={k}
                          value={k}
                          disabled={k === "resolve" && !!due && !resultDue}
                        >
                          {data.order && k === "resolve"
                            ? "Write final ruling"
                            : k === "reply" && resultDue
                              ? "Research result"
                              : chatLabels[k]}
                        </option>
                      ))}
                    </select>
                  ) : request ? (
                    <strong>{request}</strong>
                  ) : !address.at ? (
                    <strong>Speaking as {selected?.name ?? data.name}</strong>
                  ) : (
                    <select
                      aria-label="Message type"
                      disabled={busy}
                      value={kind}
                      onChange={(e) => change(e.target.value as ChatKind)}
                    >
                      <option value="say">Speak</option>
                      <option value="request">Request a service</option>
                    </select>
                  )}
                  {!!data.revision && !due && !data.adventure && (
                    <button
                      type="button"
                      disabled={busy}
                      className="chat-end"
                      onClick={() =>
                        preview({ kind: "end", revision: data.revision })
                      }
                    >
                      {data.order ? "Close discussion" : "End chat"}
                    </button>
                  )}
                </div>
                {!waiting && (
                  <>
                    {sceneMode === "ask" && (
                      <small className="scene-instruction">
                        Everyone can read this. {leaderName} gets{" "}
                        {clockInfo ? "a fresh " : ""}24 hours to reply.
                      </small>
                    )}
                    {sceneMode === "rule" &&
                      (waitingForLeader ? (
                        <small className="scene-instruction">
                          Wait for {leaderName} to speak or for the 24 hours to
                          pass.
                        </small>
                      ) : (
                        <label className="scene-instruction">
                          <input
                            type="checkbox"
                            checked={askNext}
                            disabled={busy}
                            onChange={(e) => setAskNext(e.target.checked)}
                          />
                          Ask {leaderName} a new question · 24 hours
                        </label>
                      ))}
                    <textarea
                      aria-label="Chat message"
                      placeholder={
                        sceneMode === "ask"
                          ? "Write your question for " + leaderName + "…"
                          : sceneMode === "rule"
                            ? "Describe the outcome and what happens next…"
                            : data.adventure
                              ? privateMessage
                                ? dm
                                  ? "Write privately to " +
                                    memberName(whisperTo) +
                                    "…"
                                  : "Tell the referee privately…"
                                : "Write a message…"
                              : data.order && kind === "resolve"
                                ? "Write the agreed terms and ruling…"
                                : request
                                  ? "Write your request…"
                                  : kind === "request"
                                    ? "Describe what you need…"
                                    : "Message " + recipient + "…"
                      }
                      rows={data.adventure ? 2 : 3}
                      disabled={busy}
                      maxLength={
                        request
                          ? 1999 - request.length
                          : sendingResult
                            ? 2000 - "Research result\n".length
                            : 2000
                      }
                      value={body}
                      onChange={(e) => editDraft({ body: e.target.value })}
                    />
                    {dm && (
                      <details className="chat-private">
                        <summary>
                          {data.adventure
                            ? "Attach a private note to this message"
                            : "Private note · only you"}
                        </summary>
                        <textarea
                          aria-label="Private chat note"
                          maxLength={2000}
                          rows={2}
                          value={note}
                          disabled={busy}
                          onChange={(e) => editDraft({ note: e.target.value })}
                        />
                      </details>
                    )}
                    <div className="chat-controls">
                      {data.adventure && !dm ? (
                        <label
                          className="scene-whisper"
                          title={"To " + recipient}
                        >
                          <input
                            type="checkbox"
                            checked={whisper}
                            disabled={busy}
                            onChange={(e) => setWhisper(e.target.checked)}
                          />
                          <LockKeyhole aria-hidden size={14} />{" "}
                          {whisper
                            ? "DM and assistant only"
                            : "Private message"}
                        </label>
                      ) : (
                        <small>To {recipient}</small>
                      )}
                      <button
                        className="chat-send"
                        type="submit"
                        disabled={
                          busy ||
                          !body.trim() ||
                          (asNpc && !npcName.trim()) ||
                          !!problem ||
                          waitingForLeader
                        }
                      >
                        <Send size={16} />
                        {busy
                          ? "Sending…"
                          : sceneMode === "ask"
                            ? "Ask " + leaderName
                            : sceneMode === "rule"
                              ? "Publish ruling"
                              : privateMessage
                                ? "Send privately"
                                : sendingResult
                                  ? "Send result"
                                  : dm && kind !== "reply"
                                    ? "Review"
                                    : kind === "request"
                                      ? "Send request"
                                      : "Send"}
                      </button>
                    </div>
                  </>
                )}
              </>
            )}
          </form>
        </>
      )}
    </div>
  );
}
