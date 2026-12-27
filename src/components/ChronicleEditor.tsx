import { useEffect, useRef, useState } from "react";
import {
  subjectKinds,
  type LogEntry,
  type LogState,
  type PrivateNote,
  type Subject,
  type SubjectKind,
  type RecordChange,
} from "../../shared/chronicle";
import { captureSession } from "../app/services/campaign";
import { postSheetAction } from "../google-sheets-api";
import { errorMessage } from "../app/errors";
import { localMinute } from "./MailSchedule";

const names = {
  character: "Character",
  npc: "NPC",
  territory: "Territory",
  event: "Event or log entry",
};
function LinkPicker({
  choose,
  cancel,
}: {
  choose: (s: Subject) => void;
  cancel: () => void;
}) {
  const [kind, type] = useState<SubjectKind>("character");
  const [term, query] = useState("");
  const [after, page] = useState<string>();
  const [result, set] = useState<{ items: Subject[]; more: boolean }>();
  const [error, warn] = useState("");
  const search = term.trim();
  useEffect(() => {
    set(undefined);
    warn("");
    if (!search) return;
    const session = captureSession();
    let live = true;
    const timeout = window.setTimeout(
      () =>
        void postSheetAction("chronicle.targets", { kind, search, after }).then(
          (data) => {
            if (live && session.current()) set(data);
          },
          (e) => {
            if (live && session.current()) warn(errorMessage(e));
          },
        ),
      200,
    );
    return () => {
      live = false;
      window.clearTimeout(timeout);
    };
  }, [kind, search, after]);
  return (
    <section className="chronicle-picker">
      <div className="chronicle-line">
        <label>
          Link to
          <select
            aria-label="Note subject type"
            value={kind}
            onChange={(e) => {
              type(e.target.value as SubjectKind);
              query("");
              page(undefined);
            }}
          >
            {subjectKinds.map((k) => (
              <option key={k} value={k}>
                {names[k]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Find {names[kind].toLowerCase()}
          <input
            aria-label="Find note subject"
            type="search"
            value={term}
            maxLength={100}
            onChange={(e) => {
              query(e.target.value);
              page(undefined);
            }}
          />
        </label>
      </div>
      {result?.items.map((s) => (
        <button
          type="button"
          key={s.id}
          className="chronicle-hit"
          onClick={() => choose(s)}
        >
          {s.name}
          {result.items.filter((i) => i.name === s.name).length > 1 && (
            <small> · {s.id}</small>
          )}
        </button>
      ))}
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        search && (
          <small role="status">
            {!result
              ? "Searching…"
              : result.items.length
                ? "Select a match to link the note."
                : "No matches."}
          </small>
        )
      )}
      <div className="chronicle-actions">
        {after && (
          <button type="button" onClick={() => page(undefined)}>
            First matches
          </button>
        )}
        {result?.more && (
          <button type="button" onClick={() => page(result.items.at(-1)?.id)}>
            More matches
          </button>
        )}
        <button type="button" onClick={cancel}>
          Cancel search
        </button>
      </div>
    </section>
  );
}

type Props = {
  note: boolean;
  item?: LogEntry | PrivateNote;
  subject?: Subject;
  saved: (message: string, destination: "notes" | "log" | "drafts") => void;
  cancel: () => void;
};
export function ChronicleEditor({ note, item, subject, saved, cancel }: Props) {
  const entry = item?.kind === "entry" ? item : undefined;
  const original = item?.kind === "note" ? item : undefined;
  const [id] = useState(
    () => item?.id ?? (note ? "note-" : "entry-") + crypto.randomUUID(),
  );
  const [title, name] = useState(item?.title ?? "");
  const [body, write] = useState(item?.body ?? "");
  const [day, date] = useState(
    entry?.day ?? localMinute(Date.now()).slice(0, 10),
  );
  const [worldDay, when] = useState(entry?.worldDay ?? "");
  const [people, change] = useState(entry?.people ?? []);
  const [link, attach] = useState(original?.subject ?? subject);
  const [picking, find] = useState(false);
  const [review, preview] = useState(false);
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const dirty = useRef(false),
    lock = useRef(false);
  const attempt = useRef<{ key: string; commandId: string }>(undefined);
  const heading = useRef<HTMLHeadingElement>(null);
  const focus = () => requestAnimationFrame(() => heading.current?.focus());
  function valid() {
    const problem = !title.trim()
      ? "Enter a title."
      : note && !body.trim()
        ? "Write a note."
        : !note && !day
          ? "Choose an event date."
          : "";
    warn(problem);
    return !problem;
  }
  async function send(state: LogState = "draft", archived = false) {
    if (lock.current || picking || !valid()) return;
    const fields = {
      id,
      expectedRevision: item?.revision ?? 0,
      title: title.trim(),
      body: body.trim(),
    };
    const key = JSON.stringify([
      fields,
      link,
      day,
      worldDay,
      people,
      state,
      archived,
    ]);
    if (attempt.current?.key !== key)
      attempt.current = { key, commandId: crypto.randomUUID() };
    const request: RecordChange = {
      ...fields,
      commandId: attempt.current.commandId,
      ...(note
        ? { kind: "note" as const, archived, subject: link }
        : {
            kind: "entry" as const,
            state,
            day,
            worldDay: worldDay.trim(),
            people,
          }),
    };
    const session = captureSession();
    lock.current = true;
    wait(true);
    warn("");
    try {
      await postSheetAction("chronicle.save", request);
      if (!session.current()) return;
      if (note)
        saved(archived ? "Note archived." : "Private note saved.", "notes");
      else if (state === "approved")
        saved("Entry approved for the DM campaign log.", "log");
      else
        saved(
          state === "dismissed"
            ? "Entry set aside. Find it in Set aside."
            : "Draft saved.",
          "drafts",
        );
    } catch (e) {
      if (session.current())
        warn(errorMessage(e, "Your changes haven’t been saved."));
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  function check() {
    if (!valid()) return;
    if (!body.trim() && !people.some((p) => p.outcome.trim())) {
      warn("Write a summary or at least one character outcome.");
      return;
    }
    preview(true);
    focus();
  }
  return (
    <div className="chronicle-editor">
      <h2 ref={heading} tabIndex={-1}>
        {note
          ? original
            ? "Edit private note"
            : "New private note"
          : review
            ? "Review log entry"
            : entry
              ? "Edit log entry"
              : "New log entry"}
      </h2>
      <p className="chronicle-hint">
        {note
          ? "Only you can read this note. It stays out of the campaign log and administrative history."
          : "All DMs can see this entry. Edits here leave player messages, bills and character sheets unchanged."}
      </p>
      {!note && (review || entry?.state === "approved") && (
        <p className="chronicle-hint">
          {review
            ? "Approval adds the title, dates, summary, names and outcomes to the Campaign Bot feed. Access is controlled in Administration."
            : "Moving this entry to drafts or setting it aside leaves the last approved version in the Campaign Bot feed."}
        </p>
      )}
      <fieldset
        disabled={busy}
        onChange={() => {
          dirty.current = true;
        }}
      >
        {review ? (
          <article className="chronicle-preview">
            <h3>{title}</h3>
            <small>
              {day}
              {worldDay && " · " + worldDay}
            </small>
            {body && <p>{body}</p>}
            {people.map((p) => (
              <div key={p.id}>
                <strong>{p.name}</strong>
                <p>{p.outcome.trim() || "No outcome recorded"}</p>
              </div>
            ))}
          </article>
        ) : (
          <>
            <label>
              Title
              <input
                name="logTitle"
                maxLength={240}
                value={title}
                onChange={(e) => name(e.target.value)}
              />
            </label>
            {!note && (
              <div className="chronicle-line">
                <label>
                  Event date
                  <input
                    type="date"
                    name="logDate"
                    value={day}
                    onChange={(e) => date(e.target.value)}
                  />
                </label>
                <label>
                  In-world date (optional)
                  <input
                    name="worldDay"
                    placeholder="14 Highsummer 576"
                    maxLength={120}
                    value={worldDay}
                    onChange={(e) => when(e.target.value)}
                  />
                </label>
              </div>
            )}
            <label>
              {note ? "Private note" : "Shared summary"}
              <textarea
                name="logBody"
                maxLength={12000}
                value={body}
                rows={note ? 7 : 4}
                onChange={(e) => write(e.target.value)}
              />
            </label>
            {!!people.length && (
              <>
                <h3>Character outcomes</h3>
                {people.map((p, i) => (
                  <label key={p.id}>
                    {p.name}
                    {people.some((u) => u.id !== p.id && u.name === p.name) &&
                      " · " + p.id}
                    <textarea
                      className="chronicle-outcome"
                      rows={3}
                      maxLength={4000}
                      value={p.outcome}
                      onChange={(e) =>
                        change(
                          people.map((q, j) =>
                            i === j ? { ...q, outcome: e.target.value } : q,
                          ),
                        )
                      }
                    />
                  </label>
                ))}
              </>
            )}
            {note &&
              (picking ? (
                <LinkPicker
                  choose={(s) => {
                    dirty.current = true;
                    attach(s);
                    find(false);
                  }}
                  cancel={() => find(false)}
                />
              ) : (
                <div className="chronicle-actions">
                  {link && (
                    <strong>
                      {names[link.kind]} · {link.name}
                    </strong>
                  )}
                  <button type="button" onClick={() => find(true)}>
                    {link ? "Change link" : "Link a record"}
                  </button>
                  {link && (
                    <button
                      type="button"
                      onClick={() => {
                        dirty.current = true;
                        attach(undefined);
                      }}
                    >
                      Remove link
                    </button>
                  )}
                </div>
              ))}
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="chronicle-actions">
          {note ? (
            <>
              <button
                disabled={picking}
                className="chronicle-primary"
                onClick={() => void send()}
              >
                {original?.archived ? "Restore note" : "Save note"}
              </button>
              {original && !original.archived && (
                <button
                  disabled={picking}
                  onClick={() => void send("draft", true)}
                >
                  Archive note
                </button>
              )}
            </>
          ) : review ? (
            <>
              <button
                className="chronicle-primary"
                onClick={() => void send("approved")}
              >
                Approve entry
              </button>
              <button
                onClick={() => {
                  preview(false);
                  focus();
                }}
              >
                Back to editing
              </button>
            </>
          ) : (
            <>
              <button className="chronicle-primary" onClick={check}>
                Review entry
              </button>
              <button onClick={() => void send()}>
                {entry?.state === "approved"
                  ? "Move to drafts"
                  : entry?.state === "dismissed"
                    ? "Restore draft"
                    : "Save draft"}
              </button>
              {entry && entry.state !== "dismissed" && (
                <button onClick={() => void send("dismissed")}>
                  Set aside
                </button>
              )}
            </>
          )}
          <button
            onClick={() => {
              if (
                !dirty.current ||
                window.confirm("Discard these unsaved changes?")
              )
                cancel();
            }}
          >
            Cancel
          </button>
        </div>
      </fieldset>
    </div>
  );
}
