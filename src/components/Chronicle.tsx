import { useEffect, useRef, useState } from "react";
import {
  historyAreas,
  logSections,
  type ChronicleItem,
  type LogCursor,
  type LogEntry,
  type HistoryArea,
  type LogPage,
  type LogSection,
  type PrivateNote,
  type Subject,
} from "../../shared/chronicle";
import { captureSession } from "../app/services/campaign";
import { postSheetAction } from "../google-sheets-api";
import { errorMessage } from "../app/errors";
import { ChronicleEditor } from "./ChronicleEditor";
import { CampaignBotAccess } from "./CampaignBotAccess";
import "./Chronicle.css";

type RecordStart = { section: LogSection; subject?: Subject };
export type ChronicleStart = RecordStart | "bot";
const labels = {
  log: "Campaign log",
  drafts: "Drafts",
  dismissed: "Set aside",
  notes: "Private notes",
  history: "Administrative history",
};
const areas = {
  characters: "Character sheets",
  advancement: "XP and training",
  finance: "Finances",
  roster: "Player management",
  travel: "Travel",
  events: "Rulings and deliveries",
  campaign: "Campaign administration",
  log: "Campaign log",
};
const status = { draft: "Draft", approved: "Approved", dismissed: "Set aside" };
const moment = (ms: number) =>
  new Date(ms).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
const date = (day: string) =>
  new Date(day + "T12:00:00Z").toLocaleDateString(undefined, {
    dateStyle: "medium",
    timeZone: "UTC",
  });

function RecordText({ record: r }: { record: ChronicleItem }) {
  return (
    <div className="chronicle-copy">
      {r.kind === "history" ? (
        <>
          <strong>{r.target}</strong>
          {r.detail && <p>{r.detail}</p>}
          {r.reason && (
            <p>
              <b>Reason</b> · {r.reason}
            </p>
          )}
          <small>Source · {r.reference}</small>
        </>
      ) : (
        <>
          {r.kind === "note" && r.subject && <p>Linked to {r.subject.name}</p>}
          {r.body && <p>{r.body}</p>}
          {r.kind === "entry" &&
            r.people.map((person) => (
              <div key={person.id}>
                <strong>{person.name}</strong>
                <p>{person.outcome || "No outcome recorded"}</p>
              </div>
            ))}
          <small>
            {r.kind === "entry"
              ? status[r.state]
              : r.archived
                ? "Archived"
                : "Private"}{" "}
            · Revision {r.revision} · {r.actor} · {moment(r.savedMs)}
          </small>
        </>
      )}
    </div>
  );
}
function subtitle(r: ChronicleItem) {
  if (r.kind === "history")
    return [moment(r.at), r.actor, areas[r.area], r.target].join(" · ");
  if (r.kind === "note")
    return [moment(r.savedMs), r.subject?.name].filter(Boolean).join(" · ");
  return [date(r.day), r.worldDay, r.people.map((p) => p.name).join(", ")]
    .filter(Boolean)
    .join(" · ");
}

type MailOpener = (target: import("../../shared/mail").DmMailTarget) => void;
export function Chronicle({
  openMail,
  initial,
  backLabel,
  back,
  openDrafts,
}: {
  openMail?: MailOpener;
  initial: ChronicleStart;
  backLabel: string;
  back: () => void;
  openDrafts: () => void;
}) {
  return initial === "bot" ? (
    <CampaignBotAccess back={back} openDrafts={openDrafts} />
  ) : (
    <Records
      openMail={openMail}
      initial={initial}
      back={back}
      backLabel={backLabel}
    />
  );
}
function Records({
  openMail,
  initial,
  back,
  backLabel,
}: {
  openMail?: MailOpener;
  initial: RecordStart;
  backLabel: string;
  back: () => void;
}) {
  const [section, choose] = useState(initial.section);
  const [subject, link] = useState(initial.subject);
  const [term, query] = useState("");
  const [area, filter] = useState<HistoryArea>();
  const [archived, archive] = useState(false);
  const [versions, history] = useState<LogEntry | PrivateNote>();
  const [editing, edit] = useState<LogEntry | PrivateNote | "new">();
  const [data, set] = useState<LogPage>();
  const [pages, paginate] = useState<LogCursor[]>([]);
  const [error, fail] = useState("");
  const [notice, tell] = useState("");
  const [retry, reload] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const after = pages.at(-1);
  const notes = section === "notes";
  const focus = () =>
    requestAnimationFrame(() => {
      window.scrollTo(0, 0);
      heading.current?.focus({ preventScroll: true });
    });
  useEffect(() => {
    focus();
  }, [editing, section, versions]);
  useEffect(() => {
    if (editing) return;
    const run = () => {
      if (!document.hidden && navigator.onLine) reload((n) => n + 1);
    };
    window.addEventListener("pcm-account-refresh", run);
    return () => window.removeEventListener("pcm-account-refresh", run);
  }, [editing]);
  useEffect(() => {
    if (editing) return;
    const session = captureSession();
    let live = true;
    const timer = window.setTimeout(
      () => {
        void postSheetAction("chronicle.list", {
          includeResolved: section === "log" ? true : undefined,
          section,
          after,
          ...(versions
            ? { versions: versions.id }
            : {
                search: term.trim(),
                area,
                ...(notes
                  ? {
                      archived,
                      subject: subject
                        ? { kind: subject.kind, id: subject.id }
                        : undefined,
                    }
                  : {}),
              }),
        }).then(
          (page) => {
            if (!live || !session.current()) return;
            if (!page.items.length && after) {
              paginate((p) => p.slice(0, -1));
              return;
            }
            set(page);
            fail("");
          },
          (e) => {
            if (live && session.current()) fail(errorMessage(e));
          },
        );
      },
      term && !versions ? 230 : 0,
    );
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [
    editing,
    section,
    after,
    term,
    area,
    subject,
    archived,
    versions,
    retry,
    notes,
  ]);
  function reset(cursors: LogCursor[] = []) {
    set(undefined);
    fail("");
    tell("");
    paginate(cursors);
    reload((n) => n + 1);
  }
  function start(next: LogSection, target?: Subject) {
    reset();
    query("");
    filter(undefined);
    link(target);
    archive(false);
    choose(next);
    history(undefined);
    edit(undefined);
    focus();
  }
  function saved(message: string, destination: "notes" | "log" | "drafts") {
    start(destination);
    tell(message);
  }
  const last = data?.items.at(-1);
  const title = versions ? "Revision history" : labels[section];
  return (
    <section className="dm-home chronicle" aria-label="Campaign records">
      {!editing && (
        <div className="chronicle-actions">
          <button
            onClick={
              versions
                ? () => {
                    history(undefined);
                    reset();
                  }
                : back
            }
          >
            ‹ {versions ? labels[section] : backLabel}
          </button>
          {!versions && (
            <select
              aria-label="Campaign records view"
              value={section}
              onChange={(e) => start(e.target.value as LogSection)}
            >
              {logSections.map((k) => (
                <option key={k} value={k}>
                  {labels[k]}
                </option>
              ))}
            </select>
          )}
        </div>
      )}
      {editing ? (
        <ChronicleEditor
          item={editing === "new" ? undefined : editing}
          note={notes}
          subject={subject}
          cancel={() => edit(undefined)}
          saved={saved}
        />
      ) : (
        <>
          <div className="chronicle-header">
            <h1 tabIndex={-1} ref={heading}>
              {title}
            </h1>
            {!versions && section !== "history" && (
              <div className="chronicle-actions">
                {section === "log" && !!data?.drafts && (
                  <button onClick={() => start("drafts")}>
                    Review drafts ({data.drafts})
                  </button>
                )}
                <button
                  className="chronicle-primary"
                  onClick={() => edit("new")}
                >
                  {notes ? "New note" : "New entry"}
                </button>
              </div>
            )}
          </div>
          {versions ? (
            <p>{versions.title} · Earlier revisions are read-only.</p>
          ) : (
            <>
              <p className="chronicle-hint">
                {notes
                  ? "Only you can see your notes. Link one to a character, NPC, territory or event."
                  : section === "history"
                    ? "Recorded DM actions and their sources. Times are shown in your local time zone."
                    : section === "drafts"
                      ? "Review each draft before adding it to the campaign log. Changes here won’t send messages or reapply consequences."
                      : section === "dismissed"
                        ? "These entries are outside the current log. Open one to restore its draft."
                        : "DM only · Resolved events, finished chats and your correspondence. Open a conversation to read the original exchange."}
              </p>
              <div className="chronicle-line">
                <input
                  aria-label="Search records"
                  type="search"
                  value={term}
                  maxLength={120}
                  placeholder={
                    section === "history"
                      ? "Search by action, DM or target"
                      : "Search records"
                  }
                  onChange={(e) => {
                    query(e.target.value);
                    reset();
                  }}
                />
                {section === "history" && (
                  <select
                    aria-label="History category"
                    value={area ?? ""}
                    onChange={(e) => {
                      filter(
                        (e.target.value || undefined) as
                          HistoryArea | undefined,
                      );
                      reset();
                    }}
                  >
                    <option value="">All actions</option>
                    {historyAreas.map((k) => (
                      <option key={k} value={k}>
                        {areas[k]}
                      </option>
                    ))}
                  </select>
                )}
                {notes && (
                  <button
                    onClick={() => {
                      archive(!archived);
                      reset();
                    }}
                  >
                    {archived ? "Active notes" : "Archived notes"}
                  </button>
                )}
              </div>
              {notes && subject && (
                <div className="chronicle-actions">
                  <strong>{subject.name}</strong>
                  <button onClick={() => start("notes")}>All notes</button>
                </div>
              )}
            </>
          )}
          {notice && <p role="status">{notice}</p>}
          {error ? (
            <p role="alert">
              {error}{" "}
              <button onClick={() => reload((n) => n + 1)}>Retry</button>
            </p>
          ) : !data ? (
            <p role="status">Loading records…</p>
          ) : !data.items.length ? (
            <p className="chronicle-empty">
              {term
                ? "No matching records."
                : versions
                  ? "No earlier revisions."
                  : notes
                    ? archived
                      ? "No archived notes."
                      : "No private notes here yet."
                    : section === "drafts"
                      ? "No drafts awaiting review."
                      : section === "log"
                        ? "No campaign records yet."
                        : "No records here yet."}
            </p>
          ) : null}
          {data?.items.map((r) =>
            r.kind === "thread" ? (
              <button
                key={r.key}
                className="dm-link log-conversation"
                onClick={() => {
                  const l = r.link;
                  if (l.kind === "letter")
                    openMail?.({
                      kind: "thread",
                      entry: { messageId: l.messageId, threadId: l.threadId },
                    });
                  else
                    window.dispatchEvent(
                      new CustomEvent("pcm-open-chat", {
                        detail: {
                          thread: l.thread,
                          characterId: l.characterId,
                          encounter: l.encounter,
                        },
                      }),
                    );
                }}
              >
                <span>
                  <strong>{r.title}</strong>
                  <small>
                    {r.link.kind === "letter"
                      ? r.link.count === 1
                        ? "1 letter"
                        : r.link.count + " letters"
                      : "Finished chat"}{" "}
                    · {r.people}
                  </small>
                </span>
                <time>
                  {new Date(r.at).toLocaleDateString(undefined, {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                    timeZone: "America/New_York",
                  })}{" "}
                  ›
                </time>
              </button>
            ) : (
              <details className="chronicle-row" key={r.key}>
                <summary>
                  <span>
                    <strong>{r.title}</strong>
                    <small>
                      {subtitle(r)}
                      {versions &&
                        r.kind !== "history" &&
                        " · Revision " + r.revision}
                    </small>
                  </span>
                </summary>
                <RecordText record={r} />
                {!versions && r.kind !== "history" && (
                  <div className="chronicle-actions">
                    <button onClick={() => edit(r)}>
                      {r.kind === "note"
                        ? "Edit note"
                        : r.state === "draft"
                          ? "Review draft"
                          : "Edit entry"}
                    </button>
                    {r.kind === "entry" && (
                      <button
                        onClick={() =>
                          start("notes", {
                            kind: "event",
                            id: r.id,
                            name: r.title + " · " + r.day,
                          })
                        }
                      >
                        Private notes
                      </button>
                    )}
                    {r.revision > 1 && (
                      <button
                        onClick={() => {
                          reset();
                          history(r);
                        }}
                      >
                        Revision history
                      </button>
                    )}
                  </div>
                )}
              </details>
            ),
          )}
          <div className="chronicle-actions">
            {after && (
              <button
                onClick={() => {
                  reset(pages.slice(0, -1));
                  focus();
                }}
              >
                Previous page
              </button>
            )}
            {data?.more && last && (
              <button
                onClick={() => {
                  reset([...pages, { key: last.key, at: last.at }]);
                  focus();
                }}
              >
                Next page
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
