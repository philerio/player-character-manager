import { useState, useRef } from "react";
import {
  sceneLimits,
  type AdventureRequest,
  type EventBoard,
} from "../../shared/adventure";
import type { ChatAddress } from "../../shared/dialogue";
import { postSheetAction } from "../google-sheets-api";
import { errorMessage } from "../app/errors";
import { captureSession } from "../app/services/campaign";
import { adventureChanged } from "./openAdventure";

export function EventRequest({
  request: r,
  board,
  dm,
  start,
  busy,
  lock,
  done,
}: {
  request?: AdventureRequest;
  board: EventBoard;
  dm: boolean;
  start?: string;
  busy: boolean;
  lock: (value: boolean) => void;
  done: (address?: ChatAddress) => void;
}) {
  const [pc, choose] = useState(
    board.characters.find((c) => c.id === start)?.id || board.characters[0]?.id,
  );
  const character = board.characters.find((p) => p.id === pc);
  const [group, party] = useState(false);
  const [title, name] = useState(r?.title ?? "");
  const [body, write] = useState("");
  const [prompt, ask] = useState("");
  const [location, place] = useState("");
  const [reason, explain] = useState("");
  const [step, show] = useState<"edit" | "review" | "decline">("edit");
  const [error, fail] = useState("");
  const [commandId] = useState(() => crypto.randomUUID());
  const sending = useRef(false);
  const pending = board.requests.some(
    (a) => a.characterId === pc && a.status === "pending",
  );
  const members =
    group && character?.party
      ? character.party.names.join(", ")
      : character?.name;
  async function submit() {
    if (sending.current || busy) return;
    const session = captureSession();
    fail("");
    lock(true);
    sending.current = true;
    try {
      let address: ChatAddress | undefined;
      if (dm && r && r.ownerId) {
        const { characterId, id, ownerId } = r;
        if (step === "decline")
          await postSheetAction("adventure.decline", {
            characterId,
            id,
            reason,
            commandId: "decline:" + id,
          });
        else if (step === "review") {
          const result = await postSheetAction("adventure.open", {
            characterId,
            ownerId,
            id,
            commandId: "adventure-open:" + id,
            expectedVersion: 0,
            scene: { title, body, prompt, location, cue: "", notes: "" },
          });
          address = { thread: result.thread, characterId };
        }
      } else if (!dm && character && !r) {
        await postSheetAction("adventure.request", {
          characterId: pc,
          title,
          proposal: body,
          commandId,
          partyStamp: group ? character.party!.stamp : "",
        });
      } else return;
      if (session.current()) {
        adventureChanged();
        done(address);
      }
    } catch (e) {
      if (session.current()) fail(errorMessage(e));
    } finally {
      lock(false);
      sending.current = false;
    }
  }
  const review = step === "review";
  return (
    <section className="event-request">
      <small>
        {r
          ? "Adventure request · " +
            (r.status === "declined" ? "Declined" : "Awaiting DM")
          : "New event"}
      </small>
      <h2>
        {review ? "Review opening" : (r?.title ?? "Request an adventure")}
      </h2>
      {r && (
        <>
          <strong>{r.participants.join(", ")}</strong>
          {r.group && <p>{r.name} · Party leader</p>}
          <blockquote>{r.proposal}</blockquote>
          {r.reason && <p>{r.reason}</p>}
        </>
      )}
      {!r && !board.characters.length ? (
        <p>Create a character to request an adventure.</p>
      ) : (
        (!r || dm) && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (dm && step === "edit") show("review");
              else void submit();
            }}
          >
            <fieldset disabled={busy}>
              {!r && (
                <>
                  <label>
                    Character
                    <select
                      value={pc}
                      onChange={(e) => {
                        choose(e.target.value);
                        party(false);
                      }}
                    >
                      {board.characters.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {character?.party && (
                    <label>
                      Travelers
                      <select
                        value={group ? "group" : "solo"}
                        onChange={(e) => party(e.target.value === "group")}
                      >
                        <option value="solo">Solo</option>
                        <option value="group">Whole party</option>
                      </select>
                    </label>
                  )}
                  {group && <strong>{members}</strong>}
                  {pending && (
                    <p role="status">
                      This character already has a request awaiting review.
                    </p>
                  )}
                </>
              )}
              {step === "decline" ? (
                <label>
                  Reason for declining
                  <textarea
                    value={reason}
                    maxLength={500}
                    onChange={(e) => explain(e.target.value)}
                  />
                </label>
              ) : review ? (
                <article>
                  <h3>{title}</h3>
                  {location && <strong>{location}</strong>}
                  <p>{body}</p>
                  {prompt && <p>{prompt}</p>}
                </article>
              ) : (
                <>
                  <label>
                    Adventure title
                    <input
                      value={title}
                      required
                      maxLength={sceneLimits.title}
                      onChange={(e) => name(e.target.value)}
                    />
                  </label>
                  {dm && (
                    <label>
                      Location (optional)
                      <input
                        value={location}
                        maxLength={sceneLimits.location}
                        onChange={(e) => place(e.target.value)}
                      />
                    </label>
                  )}
                  <label>
                    {dm ? "Opening scene" : "What would you like to do?"}
                    <textarea
                      rows={5}
                      required
                      value={body}
                      maxLength={sceneLimits.body}
                      onChange={(e) => write(e.target.value)}
                    />
                  </label>
                  {dm && (
                    <label>
                      Question for the leader (optional)
                      <textarea
                        rows={2}
                        value={prompt}
                        maxLength={sceneLimits.prompt}
                        onChange={(e) => ask(e.target.value)}
                      />
                    </label>
                  )}
                </>
              )}
              {dm && prompt && step !== "decline" && (
                <small>
                  A question starts the leader’s 24-hour response clock.
                </small>
              )}
              {error && <p role="alert">{error}</p>}
              <div>
                <button
                  className="event-primary"
                  disabled={
                    step !== "decline" &&
                    (!title.trim() ||
                      !body.trim() ||
                      (!dm &&
                        (pending || !character || (group && !character.party))))
                  }
                  type="submit"
                >
                  {busy
                    ? "Saving…"
                    : step === "decline"
                      ? "Confirm decline"
                      : review
                        ? "Open adventure"
                        : dm
                          ? "Review opening"
                          : "Send request"}
                </button>
                {dm && (
                  <button
                    type="button"
                    onClick={() => {
                      fail("");
                      show(step === "edit" ? "decline" : "edit");
                    }}
                  >
                    {step === "edit" ? "Decline" : "Edit"}
                  </button>
                )}
                <button type="button" onClick={() => done()}>
                  Cancel
                </button>
              </div>
            </fieldset>
          </form>
        )
      )}
    </section>
  );
}
