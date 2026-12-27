import { useState, useEffect, useRef, useLayoutEffect } from "react";
import { BookOpen, ChevronRight, LockKeyhole, X } from "lucide-react";
import {
  openingText,
  sceneLimits,
  type Scene,
  type AdventureDesk,
} from "../../shared/adventure";
import {
  checkCharacterAvailability,
  postSheetAction,
} from "../google-sheets-api";
import { captureSession } from "../app/services/campaign";
import { errorMessage } from "../app/errors";
import { adventureChanged, type AdventureLaunch } from "./openAdventure";
import { ResponseLabel } from "./AdventureResponses";
import { AdventureFinish } from "./AdventureFinish";
import "./AdventureSetup.css";

type Props = { from: AdventureLaunch; close: () => void };
type Draft = AdventureDesk["drafts"][number];
const blank = (location = ""): Draft => ({
  id: crypto.randomUUID(),
  version: 0,
  scene: { location, title: "", body: "", prompt: "", notes: "", cue: "" },
});
export function AdventureSetup({ from, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [session] = useState(captureSession);
  const [desk, setDesk] = useState<AdventureDesk>();
  const [draft, setDraft] = useState(() => blank(from.location));
  const [characterId, select] = useState(from.characterId ?? "");
  const [omitted, omit] = useState<string[]>([]);
  const [issues, explain] = useState<Record<string, string>>({});
  const [review, preview] = useState(false);
  const [ending, setEnding] = useState<AdventureDesk["active"][number]>();
  const [acting, setActing] = useState<string>();
  const [busy, lock] = useState(false);
  const [error, fail] = useState("");
  const [saved, status] = useState("");
  const [attempt, reload] = useState(0);
  const sending = useRef(false);
  function ended(a: AdventureDesk["active"][number]) {
    if (!session.current()) return;
    setDesk(
      (current) =>
        current && {
          ...current,
          active: current.active.filter((item) => item.thread !== a.thread),
        },
    );
    setEnding(undefined);
    status(a.title + " has ended.");
    adventureChanged();
  }
  const { scene, version, id } = draft;
  const base = desk?.drafts.find((d) => d.id === id);
  const changed = base
    ? JSON.stringify(base.scene) !== JSON.stringify(scene)
    : !!(
        scene.body ||
        scene.title ||
        scene.prompt ||
        scene.cue ||
        scene.notes ||
        scene.location !== (from.location ?? "")
      );
  const pc = desk?.characters.find((c) => c.id === characterId);
  const party = pc?.partyId
    ? desk!.characters.filter((c) => c.partyId === pc.partyId)
    : pc
      ? [pc]
      : [];
  const selected = party.filter((c) => !omitted.includes(c.id));
  const regularLeader = selected.find((c) => c.id === pc?.leader);
  const leader =
    regularLeader ??
    selected.find((c) => c.id === acting) ??
    selected.find((c) => c.id === characterId) ??
    selected[0];
  const group = party.length > 1;
  function choose(excluded: string[]) {
    omit(excluded);
    setActing(undefined);
    fail("");
    status("");
  }
  async function refreshRoster() {
    if (sending.current) return;
    sending.current = true;
    lock(true);
    fail("");
    try {
      const fresh = await postSheetAction("adventure.desk", {});
      if (!session.current()) return;
      setDesk(
        (current) =>
          current && {
            ...current,
            characters: fresh.characters,
            active: fresh.active,
          },
      );
      select("");
      choose([]);
      explain({});
      preview(false);
      status("Roster refreshed. Choose the participants again.");
    } catch (e) {
      fail(errorMessage(e, "Could not refresh the roster."));
    } finally {
      lock(false);
      sending.current = false;
    }
  }
  const label = (c: NonNullable<typeof pc>) => {
    const duplicate = desk?.characters.some(
      (other) =>
        other.id !== c.id && other.name === c.name && other.owner === c.owner,
    );
    return [c.name, c.owner, c.hex, duplicate ? c.id : null]
      .filter(Boolean)
      .join(" · ");
  };
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    let live = true;
    postSheetAction("adventure.desk", {}).then(
      (data) => {
        if (live && session.current()) setDesk(data);
      },
      (e) => {
        if (live && session.current())
          fail(errorMessage(e, "Could not load adventures."));
      },
    );
    return () => {
      live = false;
    };
  }, [session, attempt]);
  function leave() {
    return (
      !sending.current &&
      (!changed || window.confirm("Discard unsaved scene edits?"))
    );
  }
  function show(thread: string, characterId: string) {
    close();
    window.dispatchEvent(
      new CustomEvent("pcm-open-chat", { detail: { thread, characterId } }),
    );
  }
  function edit(key: keyof Scene, value: string) {
    setDraft({ ...draft, scene: { ...scene, [key]: value } });
    status("");
    fail("");
  }
  function reset(next = blank(from.location)) {
    setActing(undefined);
    setDraft(next);
    preview(false);
    status("");
    fail("");
  }
  async function reviewOpening() {
    if (!pc || !selected.length || sending.current || !session.current())
      return;
    sending.current = true;
    lock(true);
    fail("");
    status("Checking availability…");
    try {
      const conflicts: Record<string, string> = {};
      await Promise.all(
        selected.map(async (member) => {
          const { access, availability } = await checkCharacterAvailability(
            member.id,
          );
          if (!access.mapAdventure)
            conflicts[member.id] = availability.travelling
              ? member.name +
                " is still traveling. Save this scene and open it after arrival."
              : access.blockers.join(" ");
        }),
      );
      if (!session.current()) return;
      explain(conflicts);
      if (Object.keys(conflicts).length) {
        fail(
          group
            ? "Review the marked characters or leave them out."
            : conflicts[pc.id],
        );
        return;
      }
      preview(true);
    } catch (e) {
      if (session.current())
        fail(errorMessage(e, "Could not check this character."));
    } finally {
      status("");
      sending.current = false;
      lock(false);
    }
  }
  async function save(state: "draft" | "discard" | "open") {
    if (!desk || sending.current || !session.current()) return;
    if (
      state === "discard" &&
      !window.confirm("Discard this private draft and any unsaved edits?")
    )
      return;
    sending.current = true;
    lock(true);
    fail("");
    status("");
    try {
      const input = {
        id,
        expectedVersion: version,
        scene: state === "discard" && base ? base.scene : scene,
      };
      if (state === "open") {
        const first = selected[0];
        if (!pc || !review || !first) return;
        const receipt = await postSheetAction("adventure.open", {
          ...input,
          commandId: "adventure-open:" + id,
          characterId: first.id,
          ownerId: first.ownerId,
          leaderId: leader.id,
          ...(group && pc.partyId && pc.partyRevision
            ? {
                party: {
                  id: pc.partyId,
                  revision: pc.partyRevision,
                  members: selected.map(({ id, ownerId }) => ({ id, ownerId })),
                },
              }
            : {}),
        });
        if (!session.current()) return;
        adventureChanged();
        show(receipt.thread, first.id);
        return;
      }
      const result = await postSheetAction("adventure.prepare", {
        ...input,
        state,
      });
      if (!session.current()) return;
      const drafts = desk.drafts.filter((d) => d.id !== id);
      if (state === "draft") {
        const next = { ...draft, version: result.version };
        drafts.unshift(next);
        reset(next);
        status("Draft saved privately.");
      } else {
        reset();
        status("Draft discarded.");
      }
      setDesk({ ...desk, drafts });
    } catch (e) {
      if (session.current())
        fail(
          errorMessage(e, "Could not save the scene. Your text is still here."),
        );
    } finally {
      sending.current = false;
      lock(false);
    }
  }
  return (
    <dialog
      className="adventure-setup"
      ref={dialog}
      aria-labelledby="adventure-title"
      onCancel={(e) => {
        e.preventDefault();
        if (busy) return;
        if (ending) setEnding(undefined);
        else if (leave()) close();
      }}
    >
      <header>
        <BookOpen size={22} />
        <h2 id="adventure-title">
          {ending ? "End adventure" : review ? "Review opening" : "Adventures"}
        </h2>
        <button
          aria-label="Close adventures"
          disabled={busy}
          onClick={() => {
            if (leave()) close();
          }}
        >
          <X size={21} />
        </button>
      </header>
      {!desk ? (
        <p role="status">
          {error || "Loading adventures…"}
          {error && (
            <button
              onClick={() => {
                fail("");
                reload((n) => n + 1);
              }}
            >
              Retry
            </button>
          )}
        </p>
      ) : ending ? (
        <AdventureFinish
          adventure={ending}
          cancel={() => setEnding(undefined)}
          done={() => ended(ending)}
          lock={lock}
          busy={busy}
        />
      ) : (
        <div className="scene-layout" inert={busy}>
          <div className="scene-scroll" key={review ? "review" : "editor"}>
            {!review && (
              <>
                {desk.active.length > 0 && (
                  <details className="adventure-active" open>
                    <summary>In play · {desk.active.length}</summary>
                    {desk.active.map((a) => (
                      <article key={a.thread} className="adventure-card">
                        <button
                          className="adventure-resume"
                          onClick={() => {
                            if (leave()) show(a.thread, a.characterId);
                          }}
                        >
                          <span>
                            <strong>{a.title}</strong>
                            <small>{a.name}</small>
                            {a.responses && (
                              <small>
                                <ResponseLabel summary={a.responses} dm />
                              </small>
                            )}
                            {a.playerPosted &&
                              !a.responses?.lastPostAt &&
                              !a.reviewRoll && <small>Player replied</small>}
                            {a.reviewRoll && <small>Roll to review</small>}
                            {a.pendingRolls > 0 && (
                              <small>
                                {a.pendingRolls}{" "}
                                {a.pendingRolls === 1 ? "roll" : "rolls"}{" "}
                                pending
                              </small>
                            )}
                          </span>
                          <ChevronRight size={16} />
                        </button>
                        <button
                          className="adventure-end"
                          onClick={() => {
                            fail("");
                            status("");
                            setEnding(a);
                          }}
                        >
                          End adventure
                        </button>
                      </article>
                    ))}
                  </details>
                )}
                {!!desk.drafts.length && (
                  <>
                    <div className="scene-pick">
                      <label>
                        Private drafts
                        <select
                          value={version ? id : ""}
                          onChange={(e) => {
                            if (leave())
                              reset(
                                desk.drafts.find(
                                  (d) => d.id === e.target.value,
                                ),
                              );
                          }}
                        >
                          <option value="">Choose a draft</option>
                          {desk.drafts.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.scene.title}
                              {d.scene.location && " · " + d.scene.location}
                            </option>
                          ))}
                        </select>
                      </label>
                      {version > 0 && (
                        <button
                          className="scene-discard"
                          onClick={() => void save("discard")}
                        >
                          Discard draft
                        </button>
                      )}
                    </div>
                  </>
                )}
              </>
            )}
            {!version && !desk.active.length && !desk.drafts.length && (
              <p>No adventures in play.</p>
            )}
            {!!version && (
              <>
                {review && pc ? (
                  <div className="scene-preview">
                    <p className="eyebrow">
                      Opening for{" "}
                      {selected.length === 1
                        ? "one character"
                        : selected.length + " characters"}
                    </p>
                    <ul className="scene-cast">
                      {selected.map((c) => (
                        <li key={c.id}>{label(c)}</li>
                      ))}
                    </ul>
                    {group && selected.length < party.length && (
                      <small>
                        Staying behind ·{" "}
                        {party
                          .filter((c) => omitted.includes(c.id))
                          .map((c) => c.name)
                          .join(", ")}
                      </small>
                    )}
                    <h3>{scene.title.trim()}</h3>
                    <p>{openingText(scene)}</p>
                    {!regularLeader && selected.length > 1 && (
                      <label>
                        Acting leader for this adventure
                        <select
                          value={leader.id}
                          onChange={(e) => setActing(e.target.value)}
                        >
                          {selected.map((c) => (
                            <option key={c.id} value={c.id}>
                              {label(c)}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {leader && (
                      <small className="scene-leader">
                        {selected.length > 1
                          ? "Adventure leader · "
                          : "Solo · "}
                        <strong>{leader.name}</strong>
                        {scene.prompt.trim() &&
                          (selected.length > 1
                            ? " has 24 hours to respond. Everyone can speak."
                            : " has 24 hours to respond.")}
                      </small>
                    )}
                    <small>
                      The selected characters enter one shared chat. They cannot
                      travel or start another adventure until you conclude it.
                      Your private preparation stays hidden.
                    </small>
                  </div>
                ) : (
                  <div className="scene-columns">
                    <section>
                      <h3>Opening scene</h3>
                      <label>
                        Title
                        <input
                          value={scene.title}
                          maxLength={sceneLimits.title}
                          onChange={(e) => edit("title", e.target.value)}
                          placeholder="Dusk at the monastery"
                        />
                      </label>
                      <label>
                        Narration
                        <textarea
                          rows={6}
                          value={scene.body}
                          maxLength={sceneLimits.body}
                          onChange={(e) => edit("body", e.target.value)}
                          placeholder="A lantern flares in the bell tower…"
                        />
                      </label>
                      <label>
                        Opening question <small>(optional)</small>
                        <textarea
                          rows={2}
                          value={scene.prompt}
                          maxLength={sceneLimits.prompt}
                          onChange={(e) => edit("prompt", e.target.value)}
                          placeholder="What do you do?"
                        />
                      </label>
                    </section>
                    <section className="scene-private">
                      <h3>
                        <LockKeyhole size={16} /> Only you
                      </h3>
                      <label>
                        Location
                        <input
                          value={scene.location}
                          maxLength={sceneLimits.location}
                          onChange={(e) => edit("location", e.target.value)}
                          placeholder="M4 · Monastery"
                        />
                      </label>
                      <label>
                        When to begin
                        <textarea
                          rows={2}
                          maxLength={sceneLimits.cue}
                          value={scene.cue}
                          onChange={(e) => edit("cue", e.target.value)}
                          placeholder="When they slip through the gate"
                        />
                      </label>
                      <label>
                        Private notes
                        <textarea
                          rows={4}
                          value={scene.notes}
                          maxLength={sceneLimits.notes}
                          onChange={(e) => edit("notes", e.target.value)}
                        />
                      </label>
                      <small>
                        You decide when to start. Travel never opens a draft.
                      </small>
                    </section>
                  </div>
                )}
                {!review && (
                  <div className="scene-target">
                    <div className="scene-heading">
                      <label htmlFor="scene-pc">
                        Character or travel party
                      </label>
                      <button
                        className="scene-discard"
                        onClick={() => void refreshRoster()}
                      >
                        Refresh roster
                      </button>
                    </div>
                    <select
                      id="scene-pc"
                      value={pc?.id ?? ""}
                      onChange={(e) => {
                        select(e.target.value);
                        choose([]);
                        explain({});
                      }}
                    >
                      <option value="">Choose when ready to play</option>
                      {desk.characters.map((c) => (
                        <option key={c.id} value={c.id}>
                          {label(c)}
                          {c.partyId &&
                          desk.characters.some(
                            (peer) =>
                              peer.partyId === c.partyId && c.id !== peer.id,
                          )
                            ? " · Party"
                            : ""}
                        </option>
                      ))}
                    </select>
                    {group && pc && (
                      <section
                        className="scene-party"
                        aria-label="Travel party"
                      >
                        <div className="scene-heading">
                          <b>
                            Joining · {selected.length} of {party.length}
                          </b>
                          <div>
                            <button
                              className="scene-discard"
                              onClick={() =>
                                choose(
                                  party
                                    .filter((c) => c.id !== pc.id)
                                    .map((c) => c.id),
                                )
                              }
                            >
                              Only {pc.name}
                            </button>
                            <button
                              className="scene-discard"
                              onClick={() => choose([])}
                            >
                              Everyone
                            </button>
                          </div>
                        </div>
                        {party.map((c) => (
                          <label key={c.id}>
                            <input
                              type="checkbox"
                              checked={!omitted.includes(c.id)}
                              onChange={(e) =>
                                choose(
                                  e.target.checked
                                    ? omitted.filter((id) => id !== c.id)
                                    : [...omitted, c.id],
                                )
                              }
                            />
                            <span>
                              {c.name}
                              {c.leader === c.id && <small> · Leader</small>}
                              <small>
                                {c.owner} · {c.hex ?? "No location"}
                              </small>
                              {issues[c.id] && !omitted.includes(c.id) && (
                                <span role="alert">{issues[c.id]}</span>
                              )}
                            </span>
                          </label>
                        ))}
                        <small>
                          Only checked characters join. This leaves the travel
                          party unchanged.
                        </small>
                      </section>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
          {!version && (error || saved) && (
            <footer>
              <span role={error ? "alert" : "status"}>{error || saved}</span>
            </footer>
          )}
          {!!version && (
            <>
              <footer>
                {error ? (
                  <span role="alert">{error}</span>
                ) : (
                  <small role="status">
                    {saved ||
                      (busy
                        ? "Saving…"
                        : !review && !base && !scene.title.trim()
                          ? "A title is enough to save a draft."
                          : "")}
                  </small>
                )}
                {review ? (
                  <>
                    <button
                      className="secondary-action"
                      onClick={() => {
                        preview(false);
                        fail("");
                      }}
                    >
                      Edit
                    </button>
                    <button
                      className="scene-start"
                      onClick={() => void save("open")}
                    >
                      Open adventure
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      className="secondary-action"
                      disabled={!scene.title.trim() || (!changed && !!base)}
                      onClick={() => void save("draft")}
                    >
                      Save draft
                    </button>
                    <button
                      className="scene-start"
                      disabled={
                        !selected.length ||
                        !scene.title.trim() ||
                        !scene.body.trim()
                      }
                      onClick={() => void reviewOpening()}
                    >
                      Review opening{group && " · " + selected.length}
                    </button>
                  </>
                )}
              </footer>
            </>
          )}
        </div>
      )}
    </dialog>
  );
}
