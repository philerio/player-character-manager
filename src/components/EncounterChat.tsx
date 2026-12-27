import { openDiplomacy } from "./openDiplomacy";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  type EncounterPage,
  type EncounterRef,
  type EncounterTurn,
  type Disposition,
} from "../../shared/encounters";
import { postSheetAction } from "../google-sheets-api";
import { errorMessage } from "../app/errors";
import { captureSession } from "../app/services/campaign";

import { AdventureSheet } from "./AdventureSheet";
import { ChatDice } from "./AdventureDice";
const when = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
function refresh() {
  window.dispatchEvent(new Event("pcm-chat-refresh"));
  window.dispatchEvent(new Event("pcm-chat-changed"));
  window.dispatchEvent(new Event("pcm-travel-changed"));
}
type Props = EncounterRef & {
  dm: boolean;
  busy: boolean;
  lock: (value: boolean) => void;
};
export function EncounterChat({
  characterId,
  encounter,
  dm,
  busy,
  lock,
}: Props) {
  const [request, ask] = useState(false),
    [opening, requireAnswer] = useState(true);
  const [voice, speak] = useState(characterId);
  const [description, describe] = useState(""),
    [quantity, count] = useState("1"),
    [disposition, attitude] = useState<Disposition>("neutral");
  const [body, write] = useState("");
  const [covered, cover] = useState(false);
  const [page, set] = useState<EncounterPage>(),
    [error, fail] = useState(""),
    [warning, warn] = useState("");
  const [attempt, retry] = useState(0),
    [pages, turn] = useState<number[]>([]);
  const [confirm, finish] = useState<number>();
  const before = pages.at(-1);
  const stream = useRef<HTMLDivElement>(null),
    bottom = useRef(true),
    seen = useRef(0),
    sending = useRef(false);
  const state = page?.state;
  useEffect(() => {
    const session = captureSession();
    let live = true,
      timer: number;
    async function load() {
      try {
        if (covered || document.hidden || sending.current || !session.current())
          return;
        const data = await postSheetAction("encounter.read", {
          characterId,
          encounter,
          before,
        });
        if (!live || sending.current || !session.current()) return;
        set(data);
        fail("");
        if (!before && data.revision > seen.current) {
          await postSheetAction("encounter.seen", {
            characterId,
            encounter,
            revision: data.revision,
          });
          if (!live || !session.current()) return;
          seen.current = data.revision;
          window.dispatchEvent(new Event("pcm-chat-refresh"));
        }
      } catch (e) {
        if (live) {
          fail(errorMessage(e));
          set(undefined);
        }
      } finally {
        if (live && !before && session.current())
          timer = window.setTimeout(load, 3000);
      }
    }
    void load();
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [encounter, characterId, before, attempt, covered]);
  useEffect(() => {
    if (state === "closed" || state === "passed" || state === "expired")
      refresh();
  }, [state]);
  useLayoutEffect(() => {
    if (bottom.current && stream.current)
      stream.current.scrollTop = stream.current.scrollHeight;
  }, [page]);
  async function send(
    operation: EncounterTurn["operation"],
    hidden = false,
    dice?: string,
  ) {
    if (!page || sending.current || busy) return;
    if (confirm !== undefined && confirm !== page.revision) {
      finish(undefined);
      warn("A new message arrived. Review it before ending the encounter.");
      return;
    }
    const session = captureSession();
    lock(true);
    sending.current = true;
    warn("");
    try {
      await postSheetAction("encounter.turn", {
        characterId: voice,
        encounter,
        revision: page.revision,
        operation,
        ...(dm && operation === "contact"
          ? { needsReply: opening }
          : dm && operation === "message"
            ? { needsReply: request }
            : {}),
        ...(operation === "contact" ||
        (operation === "pass" && description.trim())
          ? {
              description: description.trim(),
              quantity: Number(quantity),
              disposition,
            }
          : {}),
        ...(operation === "roll"
          ? {
              dice,
              private: hidden,
            }
          : operation === "pass"
            ? {}
            : { body: body.trim() }),
      });
      if (!session.current()) return;
      if (operation !== "roll") write("");
      if (operation === "message") ask(false);
      finish(undefined);
      bottom.current = true;
      refresh();
      return true;
    } catch (e) {
      warn(errorMessage(e));
      finish(undefined);
    } finally {
      sending.current = false;
      lock(false);
      retry((x) => x + 1);
    }
  }
  if (!page)
    return error ? (
      <p role="alert">
        {error} <button onClick={() => retry((x) => x + 1)}>Retry</button>
      </p>
    ) : (
      <p className="chat-ended">Checking the journey…</p>
    );
  const info = page.referee,
    waiting = state === "waiting",
    active = state === "contact";
  return (
    <div className="chat-body encounter-chat">
      <div className="chat-intro">
        <div>
          <h2>Encounter · {page.place}</h2>
          {dm && !waiting && (
            <button
              type="button"
              className="secondary-action"
              onClick={() =>
                openDiplomacy({
                  source: { kind: "encounter", thread: encounter, characterId },
                })
              }
            >
              New agreement
            </button>
          )}
          <p>{page.travelers.join(", ")}</p>
          <small>{when.format(page.at)} ET</small>
        </div>
        <span>
          {waiting
            ? "DM only"
            : active
              ? "Travel continues"
              : state === "closed"
                ? "Chat ended"
                : "Passed unseen"}
        </span>
      </div>
      <div className="scene-links event-sheet">
        <AdventureSheet
          key={voice}
          characterId={voice}
          editable={!dm && active}
          cover={cover}
        />
      </div>
      {active && page.due && (
        <p className="encounter-deadline">
          <strong>
            {page.leader} must reply by {when.format(page.due)} ET.
          </strong>{" "}
          A message or shared roll from the leader counts. Otherwise the party
          is assumed to have fled.
        </p>
      )}
      {active && page.fled && (
        <p className="encounter-deadline">
          Assumed flight ·{" "}
          {dm
            ? "You decide the outcome. End the encounter with your ruling."
            : "Awaiting the DM’s ruling."}
        </p>
      )}
      {info && waiting && (
        <div className="chat-form">
          <strong>
            {info.terrain} · {info.strength} traveling · 1 in {info.odds} check
          </strong>
          <small>
            Passes unseen at {when.format(info.deadline)} ET if you take no
            action. Only the opening message is shared. Travel continues on
            schedule.
          </small>
          <label>
            Encountered group · private
            <input
              value={description}
              maxLength={240}
              onChange={(e) => describe(e.target.value)}
              placeholder="Outriders, a merchant caravan…"
            />
          </label>
          <div className="encounter-fields">
            <label>
              Number
              <input
                type="number"
                min="1"
                max="1000000"
                step="1"
                value={quantity}
                onChange={(e) => count(e.target.value)}
              />
            </label>
            <label>
              Disposition
              <select
                value={disposition}
                onChange={(e) => attitude(e.target.value as Disposition)}
              >
                <option value="friendly">Friendly</option>
                <option value="neutral">Neutral</option>
                <option value="hostile">Hostile</option>
              </select>
            </label>
          </div>
          <label>
            Opening message to the party
            <textarea
              rows={3}
              maxLength={2000}
              value={body}
              onChange={(e) => write(e.target.value)}
              placeholder="What do the travelers see or hear?"
            />
          </label>
          <label className="encounter-toggle">
            <input
              type="checkbox"
              checked={opening}
              onChange={(e) => requireAnswer(e.target.checked)}
            />
            Needs a reply from {page.leader} within 48 hours
          </label>
          <div className="chat-controls">
            <button disabled={busy} onClick={() => void send("pass")}>
              Pass unseen
            </button>
            <button
              className="chat-send"
              disabled={
                busy ||
                !description.trim() ||
                !body.trim() ||
                !Number.isInteger(Number(quantity)) ||
                Number(quantity) < 1
              }
              onClick={() => void send("contact")}
            >
              Make contact
            </button>
          </div>
        </div>
      )}
      {info && !waiting && info.description && (
        <details className="chat-bio">
          <summary>DM notes</summary>
          <div>
            {info.quantity} · {info.description} · {info.disposition} ·{" "}
            {info.terrain}
          </div>
        </details>
      )}
      {page.revision > 0 && (
        <>
          <div
            className="chat-stream"
            role="log"
            aria-label="Encounter messages"
            ref={stream}
            onScroll={(e) => {
              const el = e.currentTarget;
              bottom.current =
                el.scrollHeight - el.clientHeight - el.scrollTop < 48;
            }}
          >
            {page.more && page.before && (
              <button
                disabled={busy}
                onClick={() => {
                  bottom.current = false;
                  turn([...pages, page.before!]);
                  set(undefined);
                }}
              >
                Earlier messages
              </button>
            )}
            {page.lines.map((line, i) => (
              <article
                key={i}
                className={
                  (line.mine ? "chat-mine " : "chat-theirs ") +
                  (line.revision === null
                    ? "encounter-private"
                    : line.kind === "roll"
                      ? "encounter-dice"
                      : "")
                }
              >
                <strong>
                  {line.speaker}
                  {line.assistant ? " · AI Assistant" : ""}
                  {line.revision === null
                    ? " · Private roll"
                    : line.kind === "roll"
                      ? " · Roll"
                      : ""}
                </strong>
                <p>{line.body}</p>
                <time>{when.format(line.at)} ET</time>
              </article>
            ))}
          </div>
          {before ? (
            <div className="chat-ended">
              <button
                onClick={() => {
                  bottom.current = true;
                  turn(pages.slice(0, -1));
                  set(undefined);
                }}
              >
                Newer messages
              </button>
            </div>
          ) : (
            active &&
            (!page.fled || dm) && (
              <div className="chat-form">
                {confirm === undefined && (
                  <ChatDice
                    dm={dm}
                    disabled={busy}
                    send={async (dice) =>
                      dice.operation === "roll" &&
                      !!(await send(
                        "roll",
                        dice.visibility === "referee",
                        dice.expression,
                      ))
                    }
                  />
                )}
                {(page.voices?.length ?? 0) > 1 && (
                  <label>
                    Speaking as
                    <select
                      value={voice}
                      onChange={(e) => speak(e.target.value)}
                    >
                      {page.voices!.map((v) => (
                        <option key={v.characterId} value={v.characterId}>
                          {v.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <textarea
                  aria-label="Encounter message"
                  disabled={busy}
                  rows={2}
                  maxLength={2000}
                  value={body}
                  onChange={(e) => write(e.target.value)}
                  placeholder="Message the party…"
                />
                {confirm === undefined ? (
                  <>
                    {dm && !page.fled && (
                      <label className="encounter-toggle">
                        <input
                          type="checkbox"
                          checked={request}
                          onChange={(e) => ask(e.target.checked)}
                        />
                        Needs a reply · {page.leader} gets 48 hours
                      </label>
                    )}
                    <div className="chat-controls">
                      {dm ? (
                        <button
                          className="chat-end"
                          disabled={busy}
                          onClick={() => finish(page.revision)}
                        >
                          End encounter
                        </button>
                      ) : (
                        <small>
                          Reply as{" "}
                          {page.voices?.find((v) => v.characterId === voice)
                            ?.name ?? "your character"}
                        </small>
                      )}
                      <button
                        className="chat-send"
                        disabled={busy || !body.trim()}
                        onClick={() => void send("message")}
                      >
                        Send
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p>
                      {body.trim()
                        ? "Send this final message and close the encounter?"
                        : "Close this encounter for everyone?"}
                    </p>
                    <div className="chat-controls">
                      <button onClick={() => finish(undefined)}>Back</button>
                      <button
                        className="chat-send"
                        disabled={busy}
                        onClick={() => void send("end")}
                      >
                        Close encounter
                      </button>
                    </div>
                  </>
                )}
              </div>
            )
          )}
        </>
      )}
      {warning && <p role="alert">{warning}</p>}
    </div>
  );
}
