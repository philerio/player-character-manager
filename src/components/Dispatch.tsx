import { useRef, useState } from "react";
import { ArrowLeft, MapPin, Send, LockKeyhole } from "lucide-react";
import {
  mandates,
  type Leg,
  type Registry,
  type Request,
} from "../../shared/diplomacy";
import { postSheetAction } from "../google-sheets-api";
import { errorMessage } from "../app/errors";
import { DiplomaticMap } from "./DiplomaticMap";
import { mandateHints } from "./useRepresentatives";

export function Dispatch({
  book,
  pc,
  capacity,
  selected,
  faction,
  visit,
  cancel,
  onSend,
}: {
  book: Registry;
  pc: string;
  capacity: string;
  selected?: string;
  faction?: string;
  visit: boolean;
  cancel: () => void;
  onSend: (task: () => Promise<{ id: string }>) => void;
}) {
  const [req, set] = useState<Request>({
    faction: faction || "",
    capacity,
    retainer: selected || "",
    authority: "Messenger",
    body: "",
    instructions: "",
  });
  const [query, search] = useState("");
  const [map, showMap] = useState(false);
  const [leg, preview] = useState<Leg>();
  const [error, fail] = useState("");
  const [pending, wait] = useState(false);
  const key = useRef(crypto.randomUUID());
  const envoy = book.envoys.find((e) => e.id === req.retainer);
  const groups = book.factions.filter(
    (g) => g.hex && (!visit || book.present.includes(g.hex)),
  );
  const dest = groups.find((f) => f.id === req.faction);
  const people = book.envoys.filter((e) =>
    [e.name, e.role, e.origin, e.home]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const canSend =
    dest &&
    (visit || (envoy && !envoy.busy)) &&
    book.capacities.some((c) => c.id === req.capacity);
  function change(part: Partial<Request>) {
    set((prev) => ({ ...prev, ...part }));
    preview(undefined);
    fail("");
    key.current = crypto.randomUUID();
  }
  async function review() {
    if (!canSend || pending || !req.body.trim()) return;
    const payload = {
      characterId: pc,
      request: visit
        ? { body: req.body, capacity: req.capacity, faction: req.faction }
        : req,
    };
    if (leg) {
      onSend(() =>
        postSheetAction("diplomacy.send", {
          ...payload,
          origin: leg.origin,
          destination: leg.destination,
          commandId: key.current,
        }),
      );
      return;
    }
    wait(true);
    fail("");
    try {
      preview(await postSheetAction("diplomacy.quote", payload));
    } catch (err) {
      fail(errorMessage(err));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="envoy-page">
      <button className="dip-link" onClick={cancel} disabled={pending}>
        <ArrowLeft size={16} />
        Cancel
      </button>
      <h3>{visit ? "Request audience" : "Dispatch an envoy"}</h3>
      {map && (
        <>
          <button
            type="button"
            className="dip-link"
            disabled={pending}
            onClick={() => showMap(false)}
          >
            Back to draft
          </button>
          <DiplomaticMap
            code={dest?.hex || envoy?.origin}
            book={book}
            choose={(id) => {
              change({ faction: id });
              showMap(false);
            }}
          />
        </>
      )}
      <form
        hidden={map}
        onSubmit={(e) => {
          e.preventDefault();
          void review();
        }}
      >
        <fieldset className="dip-content" disabled={pending}>
          <div className={visit ? "" : "envoy-columns"}>
            {!visit && (
              <section>
                <h4>Choose a retainer</h4>
                <input
                  type="search"
                  aria-label="Search retainers"
                  placeholder="Search retainers…"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
                <div className="envoy-choices">
                  {people.map((e) => (
                    <label className="envoy-option" key={e.id}>
                      <input
                        type="radio"
                        name="envoy"
                        checked={e.id === req.retainer}
                        disabled={!!e.busy}
                        onChange={() => change({ retainer: e.id })}
                      />
                      <span>
                        <b>{e.name}</b>
                        {e.role && " · " + e.role}
                        <small>
                          {[e.home, e.origin].filter(Boolean).join(" · ")}
                        </small>
                      </span>
                      <small>{e.busy || "Available"}</small>
                    </label>
                  ))}
                  {!people.length && (
                    <p>
                      {book.envoys.length
                        ? "No matching retainers."
                        : "No active retainers. Add one in Hirelings."}
                    </p>
                  )}
                </div>
                <h4>Authority</h4>
                {mandates.map((a) => (
                  <label key={a} className="envoy-option">
                    <input
                      type="radio"
                      name="authority"
                      checked={a === req.authority}
                      onChange={() => change({ authority: a })}
                    />
                    <span>
                      <b>{a}</b>
                      <small>{mandateHints[a]}</small>
                    </span>
                  </label>
                ))}
              </section>
            )}
            <section>
              <div className="envoy-heading">
                <h4>{visit ? "Audience" : "Mission details"}</h4>
                {!visit && (
                  <button
                    type="button"
                    className="dip-link"
                    onClick={() => showMap(true)}
                  >
                    <MapPin size={16} />
                    Choose on map
                  </button>
                )}
              </div>
              <label>
                To
                <select
                  aria-label="Mission recipient"
                  value={req.faction}
                  required
                  onChange={(e) => change({ faction: e.target.value })}
                >
                  <option value="">Choose a known faction</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ·{" "}
                      {g.headquarters ||
                        book.places.find((h) => h.id === g.hex)?.name ||
                        g.hex}
                    </option>
                  ))}
                </select>
              </label>
              {!groups.length && (
                <p>
                  {visit
                    ? "No known authority is available here."
                    : "No known factions have a destination yet."}
                </p>
              )}
              <label>
                Acting as
                <select
                  value={req.capacity}
                  required
                  onChange={(e) => change({ capacity: e.target.value })}
                >
                  {book.capacities.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {visit ? "Your request" : "Message to deliver"}
                <textarea
                  value={req.body}
                  required
                  rows={3}
                  maxLength={1800}
                  onChange={(e) => change({ body: e.target.value })}
                />
              </label>
              {!visit && (
                <label>
                  <span>
                    <LockKeyhole size={14} /> Private instructions
                  </span>
                  <textarea
                    value={req.instructions}
                    rows={3}
                    maxLength={2000}
                    onChange={(e) => change({ instructions: e.target.value })}
                  />
                  <small>
                    Visible to you and the DM. Excluded from the delivered
                    message.
                  </small>
                </label>
              )}
            </section>
          </div>
          {error && <p role="alert">{error}</p>}
          <div className="dispatch-review" aria-live="polite">
            <div>
              {!visit && envoy && (
                <b>
                  {envoy.name} · {envoy.origin || "No departure point"} →{" "}
                  {dest?.hex || "Choose a destination"}
                </b>
              )}
              {leg && (
                <p>
                  {visit
                    ? "In person · " + leg.destination
                    : leg.miles +
                      " miles · " +
                      (leg.miles
                        ? "Expected arrival " +
                          new Date(leg.arrival).toLocaleString("en-US", {
                            timeZone: "America/New_York",
                            month: "short",
                            day: "numeric",
                            hour: "numeric",
                            minute: "2-digit",
                          }) +
                          " ET"
                        : "Already in this hex")}
                </p>
              )}
              {!visit && envoy && (
                <small>
                  {envoy.busy ||
                    "Unavailable for other assignments until return or release."}
                </small>
              )}
            </div>
            <button
              className="dip-main"
              disabled={!canSend || !req.body.trim()}
            >
              <Send size={16} />
              {pending
                ? "Checking…"
                : !leg
                  ? "Review request"
                  : visit
                    ? "Send request"
                    : "Dispatch envoy"}
            </button>
          </div>
        </fieldset>
      </form>
    </div>
  );
}
