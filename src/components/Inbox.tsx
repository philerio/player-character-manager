import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  ArrowLeft,
  Archive,
  ArchiveRestore,
  Bell,
  ChevronLeft,
  ChevronRight,
  Mail,
  MailOpen,
  PenLine,
  Megaphone,
  Reply,
  RefreshCw,
  ScrollText,
} from "lucide-react";
import type {
  MailEntry,
  MailCounts,
  MailCursor,
  MailFolder,
  DmMailTarget,
  MailIdentity,
  ThreadPage,
} from "../../shared/mail";
import { postSheetAction } from "../google-sheets-api";
import { AppError, errorMessage } from "../app/errors";
import { captureSession } from "../app/services/campaign";
import { NpcDirectory, portrait } from "./NpcDirectory";
import { PlayerDecision } from "./PlayerDecision";
import { commandRoster } from "../app/services/commandCenter";
import { deliveryLabel } from "./MailSchedule";
import "./Inbox.css";
import "./Post.css";
import { NotificationPreferences } from "./NotificationPreferences";
import { deferredViews } from "./deferredViews";
import type { Launch, Source } from "../../shared/diplomacy";
const Diplomacy = deferredViews("diplomacy", () => import("./Diplomacy")).view(
  (m) => m.default,
);
const NoticeActions = deferredViews(
  "notice actions",
  () => import("./NoticeActions"),
).view((m) => m.NoticeActions);
const Rulings = deferredViews("ruling", () => import("./Rulings")).view(
  (m) => m.Rulings,
);
import {
  Correspondence,
  dmOptions,
  type ComposeContext,
  type ComposeTarget,
} from "./Correspondence";

type Character = { id: string; name: string };
type Props = ComposeContext & {
  launch?: Launch;
  initial?: DmMailTarget | { kind: "magic" | "npc"; characterId: string };
  actor?: string;
  counts?: MailCounts;
  countFailed: boolean;
  refresh: number;
  refreshAll: () => void;
};
type Message = ThreadPage["messages"][number];
type Picked = Pick<MailEntry, "messageId" | "threadId">;
type Snapshot<T> = { load: () => Promise<T>; data?: T; error?: string };

// Keep the last confirmed page during a background refresh of the same query.
// A different filter, cursor or conversation can never show the old result.
function usePage<T>(load: () => Promise<T>, refresh: number) {
  const [snapshot, set] = useState<Snapshot<T>>();
  useEffect(() => {
    let active = true;
    const session = captureSession();
    void load().then(
      (data) => {
        if (active && session.current()) set({ load, data });
      },
      (error) => {
        if (active && session.current())
          set({
            load,
            error: errorMessage(error, "Could not load the inbox."),
          });
      },
    );
    return () => {
      active = false;
    };
  }, [load, refresh]);
  return snapshot?.load === load ? snapshot : undefined;
}
const kindNames = {
  announcement: "Announcement",
  letter: "Letter",
  notice: "Campaign notice",
};
function address(item: Pick<MailEntry, "destination">) {
  const dest = item.destination;
  if (!dest) return undefined;
  return "name" in dest
    ? dest.name
    : dest.count + " " + (dest.count === 1 ? "player" : "players");
}
function owner(identity: MailIdentity, characters: Character[]) {
  switch (identity.voice) {
    case "character":
      return (
        characters.find((c) => c.id === identity.characterId)?.name ??
        "Your character"
      );
    case "npc":
      return "NPC correspondence";
    case "dm":
      return "DM";
    default:
      return "Your account";
  }
}
function Timestamp({ ms, short = false }: { ms: number; short?: boolean }) {
  const date = new Date(ms);
  const full = date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return (
    <time dateTime={date.toISOString()} title={full}>
      {!short
        ? full
        : date.toDateString() === new Date().toDateString()
          ? date.toLocaleTimeString(undefined, {
              hour: "numeric",
              minute: "2-digit",
            })
          : date.toLocaleDateString(undefined, {
              month: "short",
              day: "numeric",
              ...(date.getFullYear() === new Date().getFullYear()
                ? {}
                : { year: "numeric" }),
            })}
    </time>
  );
}
function Unavailable({ error, retry }: { error?: string; retry: () => void }) {
  return error ? (
    <div className="mail-status" role="alert">
      <p>{error}</p>
      <button onClick={retry}>Retry</button>
    </div>
  ) : (
    <p className="mail-status" role="status">
      Loading messages…
    </p>
  );
}
function Paging({
  older,
  newer,
  scheduled = false,
  page,
}: {
  older?: () => void;
  newer?: () => void;
  scheduled?: boolean;
  page: number;
}) {
  if (!older && !newer) return null;
  return (
    <div className="mail-paging">
      <button disabled={!newer} onClick={newer}>
        <ChevronLeft size={16} />
        {scheduled ? "Earlier" : "Newer"}
      </button>
      <span>Page {page}</span>
      <button disabled={!older} onClick={older}>
        {scheduled ? "Later" : "Older"}
        <ChevronRight size={16} />
      </button>
    </div>
  );
}

function Conversation({
  record,
  entry,
  dm,
  rule,
  characters,
  refresh,
  refreshAll,
  busy,
  change,
  back,
  compose,
}: {
  record: (source: Source) => void;
  entry: Picked;
  dm: boolean;
  rule: (id: string) => void;
  characters: Character[];
  refresh: number;
  refreshAll: () => void;
  busy: boolean;
  change: (
    row: Message,
    field: "read" | "archived" | "dismiss",
    quiet?: boolean,
  ) => void;
  back: () => void;
  compose: (target: ComposeTarget) => void;
}) {
  const [pages, setPages] = useState<number[]>([]);
  const [latest, showLatest] = useState(false);
  const beforeId = pages.at(-1);
  const load = useCallback(async () => {
    const session = captureSession();
    const current = await postSheetAction("mail.thread", {
      threadId: entry.threadId,
      beforeId,
    });
    // A deep inbox entry may predate the newest 20 messages. Fetch its page
    // directly instead of walking through every intervening page.
    if (
      !latest &&
      beforeId === undefined &&
      !current.messages.some((m) => m.messageId === entry.messageId)
    ) {
      if (!current.next)
        throw new Error("This message is no longer available.");
      session.check();
      const around = await postSheetAction("mail.thread", {
        threadId: entry.threadId,
        beforeId: entry.messageId + 1,
      });
      if (around.messages[0]?.messageId !== entry.messageId)
        throw new Error("This message is no longer available.");
      return { thread: around, anchored: true };
    }
    return { thread: current, anchored: false };
  }, [entry, beforeId, latest]);
  const state = usePage(load, refresh);
  const thread = state?.data?.thread;
  const scroll = useRef<HTMLDivElement>(null);
  const focused = useRef<number | undefined>(undefined);
  const selected =
    !latest && beforeId === undefined
      ? entry.messageId
      : thread?.messages[0]?.messageId;

  const seen = useRef<number | undefined>(undefined);
  useEffect(() => {
    const row = thread?.messages.find((m) => m.messageId === selected);
    if (
      !row?.delivery ||
      busy ||
      seen.current === selected ||
      !scroll.current ||
      scroll.current.closest("[hidden]")
    )
      return;
    function opened() {
      if (document.hidden || !row?.delivery || seen.current === selected)
        return;
      seen.current = selected;
      if (!row.delivery.read) change(row, "read", true);
    }
    opened();
    document.addEventListener("visibilitychange", opened);
    return () => document.removeEventListener("visibilitychange", opened);
  }, [thread, busy, selected, change]);
  useLayoutEffect(() => {
    if (!thread || !scroll.current || focused.current === selected) return;
    const article = scroll.current.querySelector<HTMLElement>(
      '[data-message="' + selected + '"]',
    );
    if (article) {
      article.focus({ preventScroll: true });
      scroll.current.scrollTop = Math.max(0, article.offsetTop - 14);
      focused.current = selected;
    }
  }, [thread, selected]);
  const next = thread?.next;
  const anchored = state?.data?.anchored;
  return (
    <section className="mail-reader" aria-label="Conversation">
      <div className="mail-subject">
        <button
          className="mail-back"
          aria-label="Back to messages"
          onClick={back}
        >
          <ArrowLeft size={19} />
        </button>
        {thread && (
          <div>
            <span>
              {kindNames[thread.kind]} ·{" "}
              {thread.npcName ?? owner(thread.identity, characters)}
            </span>
            <h3>{thread.subject}</h3>
            {dm && thread.kind === "letter" && (
              <button
                type="button"
                onClick={() =>
                  record({
                    kind: "letter",
                    thread: entry.threadId,
                    messageId: entry.messageId,
                  })
                }
              >
                New agreement
              </button>
            )}
          </div>
        )}
      </div>
      {!thread ? (
        <Unavailable error={state?.error} retry={refreshAll} />
      ) : (
        <>
          {dm && thread.decision?.ruling && (
            <div className="mail-ruling-status">
              {thread.decision.ruling === "needs" ? (
                <button
                  disabled={busy}
                  type="button"
                  onClick={() => rule("decision-" + thread.decision!.messageId)}
                >
                  Resolve ruling
                </button>
              ) : (
                <strong>Ruling published</strong>
              )}
            </div>
          )}
          <div className="mail-scroll" ref={scroll}>
            {thread.messages.map((row) => {
              const d = row.delivery;
              return (
                <article
                  key={row.messageId}
                  tabIndex={-1}
                  data-message={row.messageId}
                  className={
                    selected === row.messageId
                      ? "mail-letter mail-picked"
                      : "mail-letter"
                  }
                >
                  <div className="mail-byline">
                    <strong>
                      {portrait(row.sender.portraitRef)}
                      {row.sender.name}
                      {row.bot ? " (Campaign Bot)" : row.mine ? " (you)" : ""}
                    </strong>
                    {row.sender.title && <span>{row.sender.title}</span>}
                    {row.mine && address(row) && (
                      <span className="mail-to">to {address(row)}</span>
                    )}
                    <Timestamp ms={row.delivery?.deliveredMs ?? row.sentMs} />
                  </div>
                  <p className="mail-body" dir="auto">
                    {row.body}
                  </p>
                  {row.mine && row.schedule && (
                    <p>
                      {row.schedule.state === "scheduled"
                        ? "In transit · " + deliveryLabel(row.schedule.dueMs)
                        : row.schedule.state === "canceled"
                          ? "Canceled"
                          : "Dispatched"}
                    </p>
                  )}
                  {thread.decision?.messageId === row.messageId && (
                    <PlayerDecision
                      threadId={thread.threadId}
                      decision={thread.decision}
                      mine={row.mine}
                      refresh={refreshAll}
                    />
                  )}
                  {d && (
                    <div className="mail-actions">
                      <button
                        disabled={busy}
                        onClick={() => change(row, "read")}
                      >
                        {d.read ? <Mail size={16} /> : <MailOpen size={16} />}
                        {d.read ? "Mark unread" : "Mark read"}
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => change(row, "archived")}
                      >
                        {d.archived ? (
                          <ArchiveRestore size={16} />
                        ) : (
                          <Archive size={16} />
                        )}
                        {d.archived ? "Restore" : "Archive"}
                      </button>
                      {dm && row.botAnswered && (
                        <small>Answered by Campaign Bot</small>
                      )}
                      {thread.kind !== "notice" && !row.botAnswered && (
                        <button
                          className="mail-reply"
                          disabled={busy}
                          onClick={() =>
                            compose({
                              kind: "reply",
                              original: row.body,
                              npcId:
                                dm && thread.identity.voice === "npc"
                                  ? thread.identity.npcId
                                  : undefined,
                              npcMail: thread.npcMail,
                              characterId:
                                thread.identity.voice === "character"
                                  ? thread.identity.characterId
                                  : undefined,
                              threadId: thread.threadId,
                              replyTo: row.messageId,
                              subject: thread.subject,
                              announcement: thread.kind === "announcement",
                              from:
                                thread.npcName ??
                                owner(thread.identity, characters),
                              recipient: row.sender.name,
                            })
                          }
                        >
                          <Reply size={16} />
                          {thread.kind === "announcement"
                            ? "Reply privately"
                            : dm && thread.npcName
                              ? "Reply as " + thread.npcName
                              : "Reply"}
                        </button>
                      )}
                      {dm && thread.needsReply === row.messageId && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => change(row, "dismiss")}
                        >
                          No reply needed
                        </button>
                      )}
                    </div>
                  )}
                  {thread.kind === "notice" &&
                    d &&
                    selected === row.messageId && (
                      <NoticeActions
                        key={row.messageId}
                        messageId={row.messageId}
                        threadId={thread.threadId}
                        identity={thread.identity}
                        dm={dm}
                        refresh={refresh}
                        refreshAll={refreshAll}
                      />
                    )}
                </article>
              );
            })}
          </div>
          {anchored && (
            <button className="mail-latest" onClick={() => showLatest(true)}>
              Show latest messages
            </button>
          )}
          <Paging
            newer={
              pages.length ? () => setPages((p) => p.slice(0, -1)) : undefined
            }
            older={next ? () => setPages((p) => [...p, next]) : undefined}
            page={pages.length + 1}
          />
        </>
      )}
    </section>
  );
}
export function Inbox({
  actor,
  initial,
  characters,
  counts,
  countFailed,
  refresh,
  refreshAll,
  ...context
}: Props) {
  const [settings, configure] = useState(false);
  const bell = useRef<HTMLButtonElement>(null);
  function leaveSettings() {
    configure(false);
    previousFocus.current = bell.current;
  }
  const start =
    context.dm && initial?.kind !== "magic" && initial?.kind !== "npc"
      ? initial
      : undefined;
  const [directory, manage] = useState(start?.kind === "directory");
  const [dip, openDip] = useState<Launch | undefined>(
    context.launch?.letter ? undefined : context.launch,
  );
  const [dipRefresh, refreshDip] = useState(0);
  const historyOpen = dip?.action === "history";
  const [draft, setDraft] = useState<ComposeTarget | undefined>(() =>
    context.launch?.letter && !context.dm
      ? {
          kind: "letter",
          diplomat: context.launch.characterId,
          office: context.launch.letter.office,
          toNpc: !!context.launch.letter.office,
          authority: context.launch.letter.authority,
          intro: context.launch.letter.intro,
        }
      : !context.dm && (initial?.kind === "magic" || initial?.kind === "npc")
        ? { kind: "letter", magical: initial.kind === "magic", toNpc: true }
        : start?.kind === "letter"
          ? start
          : start?.kind === "announcement"
            ? { kind: "announcement" }
            : undefined,
  );
  const [matterId, rule] = useState("");
  const previousFocus = useRef<HTMLElement | null>(null);
  function compose(target: ComposeTarget) {
    previousFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setDraft(target);
    tell("");
    fail("");
  }
  useLayoutEffect(() => {
    if (!draft && !matterId && previousFocus.current) {
      previousFocus.current.focus({ preventScroll: true });
      previousFocus.current = null;
    }
  }, [draft, settings, matterId]);
  const [folder, setFolder] = useState<MailFolder>(
    start?.kind === "scheduled" || start?.kind === "replies"
      ? start.kind
      : "inbox",
  );

  const [category, choose] = useState<"letters" | "reports">("letters");
  const [search, searchFor] = useState("");
  const [unreadOnly, onlyNew] = useState(false);
  const outgoing = folder === "sent" || folder === "scheduled";
  function section(next: "letters" | "reports" | "sent") {
    openDip(undefined);
    choose(next === "reports" ? "reports" : "letters");
    setFolder(next === "sent" ? "sent" : "inbox");
    onlyNew(false);
    searchFor("");
    browse();
  }
  const [forCharacter, filter] = useState("");
  const [pages, setPages] = useState<MailCursor[]>([]);
  const [entry, pick] = useState<Picked | undefined>(
    start?.kind === "scheduled" || start?.kind === "thread"
      ? start.entry
      : undefined,
  );
  const [busy, saving] = useState(false);
  const [notice, tell] = useState("");
  const [error, fail] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const selectedButton = useRef<HTMLButtonElement | null>(null);
  const restore = useRef(false);
  const lock = useRef(false);
  const before = pages.at(-1);
  const load = useCallback(
    () =>
      postSheetAction("mail.inbox", {
        folder,
        before,
        search: search.trim() || undefined,
        category: outgoing || folder === "replies" ? undefined : category,
        unreadOnly: (!outgoing && unreadOnly) || undefined,
        forCharacter: forCharacter || undefined,
      }),
    [folder, before, forCharacter, search, category, outgoing, unreadOnly],
  );
  const state = usePage(load, refresh);
  const page = state?.data;
  const next = page?.next;
  // Scheduled sends do not change the author's unread count. Refresh the
  // queue while visible so a release on the server also updates this device.
  useEffect(() => {
    if (folder !== "scheduled" || draft || directory || settings) return;
    const id = window.setInterval(() => {
      if (!document.hidden) refreshAll();
    }, 15000);
    return () => window.clearInterval(id);
  }, [folder, draft, directory, settings, refreshAll]);
  const back = () => {
    restore.current = true;
    pick(undefined);
  };
  useLayoutEffect(() => {
    if (!entry && restore.current) {
      restore.current = false;
      const prior = selectedButton.current;
      (prior?.isConnected ? prior : list.current)?.focus({
        preventScroll: true,
      });
    }
  }, [entry]);
  useEffect(() => {
    if (!busy && page && !page.items.length && before)
      setPages((p) => p.slice(0, -1));
  }, [page, before, busy]);
  function browse(cursors: MailCursor[] = []) {
    setPages(cursors);
    pick(undefined);
    tell("");
    fail("");
  }
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  function refreshReplies() {
    if (context.dm) {
      window.dispatchEvent(new Event("pcm-replies-changed"));
      window.dispatchEvent(new Event("pcm-dates-changed"));
    }
    refreshAll();
  }
  async function change(
    row: Message,
    field: "read" | "archived" | "dismiss",
    quiet = false,
  ) {
    const d = row.delivery;
    if (!d || !entry || lock.current) return;
    const session = captureSession();
    lock.current = true;
    saving(true);
    tell("");
    fail("");
    try {
      if (field === "dismiss") {
        await postSheetAction("mail.dismiss", {
          threadId: entry.threadId,
          messageId: row.messageId,
        });
        if (!mounted.current || !session.current()) return;
        window.dispatchEvent(new Event("pcm-replies-changed"));
        tell("Cleared from Needs a reply.");
        if (folder === "replies") back();
        return;
      }
      await postSheetAction("mail.change", {
        messageId: row.messageId,
        expectedVersion: d.version,
        field,
        on: !d[field],
      });
      if (!mounted.current || !session.current()) return;
      if (!quiet)
        tell(
          field === "archived"
            ? d.archived
              ? "Restored to inbox."
              : "Message archived."
            : d.read
              ? "Marked unread."
              : "Marked read.",
        );
      if (field === "archived" && row.messageId === entry?.messageId) back();
    } catch (e) {
      if (!mounted.current || !session.current()) return;
      fail(
        e instanceof AppError && e.code === "conflict"
          ? field === "dismiss"
            ? "The conversation changed. Check the latest letter."
            : "This message changed on another device. Check its latest state."
          : errorMessage(e, "Could not update this message."),
      );
    } finally {
      lock.current = false;
      if (mounted.current && session.current()) {
        saving(false);
        refreshAll();
      } else if (session.current()) {
        // The user can dismiss the dialog before the write finishes.
        window.dispatchEvent(new CustomEvent("pcm-account-refresh"));
      }
    }
  }
  return (
    <>
      {matterId && context.dm && (
        <div className="mail-ruling">
          <Rulings
            matterId={matterId}
            initial="needs"
            closeInbox={context.draftClose}
            rows={commandRoster(
              context.dm.players.find(
                (p) => p.playerId === context.dm?.actor,
              ) ?? null,
              context.dm.players,
              context.dm.roster,
            )}
            back={(result) => {
              rule("");
              tell(result || "");
              refreshAll();
            }}
          />
        </div>
      )}
      {settings && actor && (
        <NotificationPreferences
          actor={actor}
          closeRef={context.draftClose}
          back={leaveSettings}
          saved={() => {
            leaveSettings();
            fail("");
            tell("Notification preferences saved.");
            refreshAll();
          }}
        />
      )}
      {directory && context.dm && (
        <NpcDirectory
          addresses={dmOptions(context.dm).addresses}
          back={() => manage(false)}
          write={(npc) => {
            manage(false);
            compose({ kind: "letter", npc });
          }}
        />
      )}
      {draft && (
        <Correspondence
          {...context}
          characters={characters}
          target={draft}
          cancel={() => setDraft(undefined)}
          sent={(receipt) => {
            previousFocus.current = null;
            setDraft(undefined);
            if (
              receipt.scheduled ||
              draft.kind !== "reply" ||
              draft.announcement
            ) {
              searchFor("");
              onlyNew(false);
              setFolder(receipt.scheduled ? "scheduled" : "sent");
              filter("");
              setPages([]);
            }
            pick({ messageId: receipt.messageId, threadId: receipt.threadId });
            tell(
              receipt.scheduled
                ? ""
                : draft.kind === "announcement"
                  ? "Announcement sent."
                  : draft.kind === "reply"
                    ? "Reply sent."
                    : "Letter sent.",
            );
            fail("");
            if (draft.kind === "reply" || receipt.scheduled) refreshReplies();
            else refreshAll();
          }}
        />
      )}
      <div
        hidden={!!draft || !!matterId || directory || settings}
        className={"mail-panel" + (entry && !dip ? " mail-reading" : "")}
      >
        <div className="mail-heading">
          <Mail size={25} aria-hidden="true" />
          <h2>Inbox</h2>
          <span aria-live="polite">
            {counts
              ? (counts.letters ?? counts.unread) + " unread letters"
              : countFailed
                ? "Count unavailable"
                : "Checking…"}
          </span>
          {actor && (
            <button
              ref={bell}
              title="Notification preferences"
              aria-label="Notification preferences"
              disabled={busy}
              onClick={() => configure(true)}
            >
              <Bell size={18} aria-hidden="true" />
            </button>
          )}
          <button
            aria-label="Refresh inbox"
            title="Refresh inbox"
            disabled={busy}
            onClick={() => {
              tell("");
              fail("");
              if (dip) refreshDip((v) => v + 1);
              else refreshAll();
            }}
          >
            <RefreshCw size={17} />
          </button>
        </div>

        <nav className="mail-writing" aria-label="Inbox sections">
          <button
            aria-pressed={!dip && !outgoing && category === "letters"}
            onClick={() => section("letters")}
          >
            Letters{counts?.letters ? <b>{counts.letters}</b> : null}
          </button>
          <button
            aria-pressed={!dip && !outgoing && category === "reports"}
            onClick={() => section("reports")}
          >
            Reports{counts?.reports ? <b>{counts.reports}</b> : null}
          </button>
          {(context.dm || characters.length > 0) && (
            <button
              type="button"
              aria-pressed={!!dip && !historyOpen}
              disabled={busy}
              onClick={() => {
                if (!dip || historyOpen)
                  openDip({ characterId: forCharacter || context.runningId });
              }}
            >
              Diplomacy
            </button>
          )}
          <button
            aria-pressed={historyOpen || (!dip && outgoing)}
            onClick={() => section("sent")}
          >
            Sent
          </button>
        </nav>
        {dip ? (
          <Diplomacy
            key={historyOpen ? "history" : "diplomacy"}
            initial={dip}
            reload={dipRefresh}
            characters={characters}
            runningId={context.runningId}
            dm={!!context.dm}
            closeInbox={context.closeInbox}
            readLetter={(threadId, messageId) => {
              section("letters");
              pick({ threadId, messageId });
            }}
            letter={(diplomat, office, intro, authority) => {
              section("letters");
              compose({
                kind: "letter",
                toNpc: !!office,
                diplomat,
                authority,
                office,
                intro,
              });
            }}
          />
        ) : (
          <>
            {(busy || error || notice) && (
              <div className="mail-notice" role={error ? "alert" : "status"}>
                {busy ? "Saving…" : error || notice}
              </div>
            )}
            <div className="mail-layout">
              <section className="mail-catalog" aria-label="Messages">
                <div className="mail-compose-actions">
                  {context.dm && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => manage(true)}
                    >
                      NPCs
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => compose({ kind: "letter" })}
                  >
                    <PenLine size={16} />
                    Write letter
                  </button>
                  {context.dm && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => compose({ kind: "announcement" })}
                    >
                      <Megaphone size={16} />
                      Announce
                    </button>
                  )}
                </div>
                <div className="mail-filters">
                  <input
                    type="search"
                    aria-label="Search messages"
                    placeholder="Search names or subjects"
                    value={search}
                    maxLength={100}
                    onChange={(e) => {
                      searchFor(e.target.value);
                      browse();
                    }}
                  />
                  <select
                    value={unreadOnly ? "unread" : folder}
                    aria-label="Mailbox folder"
                    disabled={busy}
                    onChange={(e) => {
                      if (e.target.value === "unread") {
                        setFolder("inbox");
                        onlyNew(true);
                        browse();
                        return;
                      }
                      onlyNew(false);
                      setFolder(e.target.value as MailFolder);
                      if (e.target.value === "replies") filter("");
                      browse();
                    }}
                  >
                    {!outgoing && (
                      <>
                        <option value="inbox">All {category}</option>
                        <option value="unread">Unread</option>
                        {context.dm && category === "letters" && (
                          <option value="replies">Needs a reply</option>
                        )}
                        {category === "letters" && (
                          <option value="decisions">Pending decisions</option>
                        )}
                        <option value="archived">Archived</option>
                      </>
                    )}
                    <option value="sent">Sent</option>
                    {outgoing && <option value="scheduled">In transit</option>}
                  </select>
                  {folder !== "replies" && (
                    <select
                      value={forCharacter}
                      aria-label="Filter by character"
                      disabled={busy}
                      onChange={(e) => {
                        filter(e.target.value);
                        browse();
                      }}
                    >
                      <option value="">All characters</option>
                      {characters.map((c) => (
                        <option value={c.id} key={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                {!page ? (
                  <Unavailable error={state?.error} retry={refreshAll} />
                ) : (
                  <>
                    <div
                      className="mail-list"
                      key={folder + ":" + forCharacter + ":" + pages.length}
                      ref={list}
                      tabIndex={-1}
                    >
                      {folder === "sent" &&
                        (context.dm || characters.length > 0) && (
                          <button
                            className="sent-diplomacy"
                            onClick={() =>
                              openDip({
                                action: "history",
                                characterId: forCharacter || context.runningId,
                              })
                            }
                          >
                            Diplomatic history
                          </button>
                        )}
                      {page.items.length === 0 && (
                        <div className="mail-empty">
                          <MailOpen size={30} aria-hidden="true" />
                          <h3>
                            {forCharacter || search || unreadOnly
                              ? "No matching messages"
                              : folder === "replies"
                                ? "No letters need a reply"
                                : folder === "scheduled"
                                  ? "No letters in transit"
                                  : folder === "sent"
                                    ? "No sent messages"
                                    : folder === "decisions"
                                      ? "No pending decisions"
                                      : folder === "archived"
                                        ? "No archived messages"
                                        : "No messages here"}
                          </h3>
                          {forCharacter ? (
                            <button
                              onClick={() => {
                                filter("");
                                browse();
                              }}
                            >
                              Show all characters
                            </button>
                          ) : (
                            folder === "inbox" && (
                              <p>
                                Letters, announcements and campaign notices will
                                appear here.
                              </p>
                            )
                          )}
                        </div>
                      )}
                      {page.items.map((row) => {
                        const unread = row.delivery && !row.delivery.read;
                        const chosen = entry?.messageId === row.messageId;
                        return (
                          <button
                            type="button"
                            key={row.messageId}
                            className={
                              "mail-row" + (unread ? " mail-unread" : "")
                            }
                            aria-current={chosen ? "true" : undefined}
                            disabled={busy}
                            onClick={(e) => {
                              selectedButton.current = e.currentTarget;
                              tell("");
                              fail("");
                              pick({
                                messageId: row.messageId,
                                threadId: row.threadId,
                              });
                            }}
                          >
                            <span className="mail-row-head">
                              {unread && (
                                <span
                                  className="mail-dot"
                                  role="img"
                                  aria-label="Unread"
                                />
                              )}
                              <strong>
                                {row.delivery
                                  ? row.sender.name
                                  : "To " +
                                    (address(row) ?? "unavailable recipient")}
                              </strong>
                              <Timestamp
                                short
                                ms={
                                  row.schedule?.state === "scheduled"
                                    ? row.schedule.dueMs
                                    : (row.delivery?.deliveredMs ?? row.sentMs)
                                }
                              />
                            </span>
                            <span className="mail-row-title">
                              {row.subject}
                            </span>
                            <span className="mail-meta">
                              {row.schedule?.state === "scheduled"
                                ? deliveryLabel(row.schedule.dueMs)
                                : row.schedule?.state === "canceled"
                                  ? "Canceled"
                                  : row.schedule?.state === "released" &&
                                      !row.schedule.deliveredCount
                                    ? "Undelivered"
                                    : row.pendingDecision
                                      ? "Decision pending"
                                      : kindNames[row.kind]}{" "}
                              · {row.npcName ?? owner(row.identity, characters)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <Paging
                      scheduled={folder === "scheduled"}
                      newer={
                        before ? () => browse(pages.slice(0, -1)) : undefined
                      }
                      older={next ? () => browse([...pages, next]) : undefined}
                      page={pages.length + 1}
                    />
                  </>
                )}
              </section>
              {entry ? (
                <Conversation
                  record={(source) => openDip({ source })}
                  key={entry.messageId}
                  dm={!!context.dm}
                  rule={(id) => {
                    previousFocus.current =
                      document.activeElement instanceof HTMLElement
                        ? document.activeElement
                        : null;
                    rule(id);
                    fail("");
                    tell("");
                  }}
                  entry={entry}
                  characters={characters}
                  refresh={refresh}
                  refreshAll={refreshReplies}
                  busy={busy}
                  change={change}
                  back={back}
                  compose={compose}
                />
              ) : (
                <div className="mail-placeholder mail-empty">
                  <ScrollText size={38} strokeWidth={1.3} aria-hidden="true" />
                  <h3>
                    {page?.items.length
                      ? "Choose a message"
                      : "Campaign correspondence"}
                  </h3>
                  <p>
                    Opening a message marks it read. Decisions stay open until
                    you answer.
                  </p>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}
