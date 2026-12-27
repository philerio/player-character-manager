import { useEffect, useRef, useState } from "react";
import type { WalkStatus } from "../../shared/journey";
import { enteredMinute, zonedMinute } from "../../shared/eventTiming";
import { campaignZone } from "../../shared/worldClock";
import type {
  DateItem,
  TravelRequest,
  TravelPreview,
} from "../../shared/upcomingDates";
import { useDeadline } from "../app/deadlines";
import { campaignNow } from "../app/campaignClock";
import { errorMessage } from "../app/errors";
import { captureSession } from "../app/services/campaign";
import type { CommandTarget } from "../app/services/commandCenter";
import { postSheetAction, loadWorldAtlas } from "../google-sheets-api";
import { savedHexes, type AtlasHex } from "../app/worldAtlas";
import { TabletopSession } from "./TabletopSession";

type Props = {
  item: Extract<DateItem, { kind: "travel" }>;
  rows: CommandTarget[];
  stale: boolean;
  close: (message?: string) => void;
};
type Review = {
  request: TravelRequest;
  preview: TravelPreview;
  commandId: string;
};

export function TravelDesk({ item, rows, stale, close }: Props) {
  const { trip: t } = item;
  const date = useDeadline();
  const paused = t.state === "paused";
  const [time, setTime] = useState(() =>
    paused ? "" : zonedMinute(item.at, campaignZone),
  );
  const [destination, setDestination] = useState(t.path.at(-1) ?? "");
  const [via, setVia] = useState("");
  const [prefer, setPrefer] = useState(false);
  const [editing, edit] = useState(false);
  const [review, show] = useState<Review>();
  const [correction, correct] = useState<{ id: string; hexes: AtlasHex[] }>();
  const [busy, wait] = useState(false);
  const lock = useRef(false);
  const [problem, warn] = useState("");
  const pcs = rows.map((r) => ({
    characterId: r.characterId,
    name: r.name,
    playerId: r.ownerId,
  }));
  const owners = new Map(rows.map((r) => [r.ownerId, r.owner]));
  const available = t.state === "release";
  const active = t.state === "walking";
  const local = t.mode === "local";
  const sea = t.mode === "water";
  const [progress, setProgress] = useState<WalkStatus>();
  const [places, setPlaces] = useState<AtlasHex[]>([]);
  useEffect(() => {
    if (!active && !paused) return;
    let live = true;
    const session = captureSession();
    void postSheetAction("world.location", {
      characterId: item.characterId,
    }).then(
      (r) => {
        if (!live || !session.current()) return;
        const member = t.crew.find((p) => p.characterId === item.characterId);
        if (
          r.state === "travelling" &&
          r.walk &&
          r.version === member?.departure &&
          r.walk.revision === member.revision
        )
          setProgress(r.walk);
        else warn("The trip changed. Reopen it in Upcoming dates.");
      },
      () => {
        if (live && session.current())
          warn(
            "Couldn’t refresh travel progress. Reopen the trip to try again.",
          );
      },
    );
    return () => {
      live = false;
    };
  }, [item, active, paused]);
  useEffect(() => {
    if (!editing || local || places.length) return;
    let live = true;
    // Suggestions are optional. Direct entry still works if the atlas is offline.
    void loadWorldAtlas()
      .then(savedHexes)
      .then((hexes) => {
        if (live) setPlaces(hexes.filter((h) => h.name && h.siteId));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [editing, local, places.length]);
  const arrival = enteredMinute(time, campaignZone, item.at);
  const entered = destination.trim().toUpperCase();
  const next =
    places.find((h) => h.name?.toUpperCase() === entered)?.id ?? entered;
  const reroute = !!via.trim() || prefer || next !== t.path.at(-1);
  const changed = reroute || arrival !== item.at;
  const future = active && item.at > campaignNow();
  const crew = available
    ? [{ characterId: item.characterId, name: item.name }]
    : t.crew;
  function done(message: string) {
    close(message);
    window.dispatchEvent(new Event("pcm-account-refresh"));
    window.dispatchEvent(new Event("pcm-dates-changed"));
  }
  async function act(action: "preview" | "save" | "place", id?: string) {
    if (lock.current || stale) return;
    lock.current = true;
    wait(true);
    warn("");
    const session = captureSession();
    try {
      if (action === "place" && id) {
        const hexes = savedHexes(await loadWorldAtlas());
        if (session.current()) correct({ id, hexes });
      } else if (action === "save" && review) {
        const { request, preview, commandId } = review;
        await postSheetAction("dates.travel", {
          ...request,
          signature: preview.signature,
          commandId,
        });
        if (session.current())
          done(
            "Journey updated. Arrival at " +
              preview.destination +
              " · " +
              date(preview.arrival),
          );
      } else if (action === "preview") {
        if (!arrival || arrival <= campaignNow())
          throw Error("Choose a future date and a valid Eastern time.");
        const request: TravelRequest = {
          characterId: item.characterId,
          crew: t.crew,
          arrival,
          ...(paused ? { resume: true } : {}),
          ...(reroute
            ? {
                route: {
                  destination: next,
                  via: via
                    .trim()
                    .toUpperCase()
                    .split(/[\s,]+/)
                    .filter(Boolean),
                  prefer,
                },
              }
            : {}),
        };
        const preview = await postSheetAction("dates.travel.preview", request);
        if (session.current())
          show({ request, preview, commandId: crypto.randomUUID() });
      }
    } catch (e) {
      if (session.current()) warn(errorMessage(e));
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  return (
    <div className="date-focus date-controls">
      <button className="dm-text" disabled={busy} onClick={() => close()}>
        ‹ Upcoming dates
      </button>
      <h3>{available ? item.name : t.origin + " → " + t.destination}</h3>
      {available ? (
        <p>
          {t.destination} · Available again {date(item.at)}
        </p>
      ) : (
        <>
          <p>{crew.map((p) => p.name).join(" · ")}</p>
          {progress && (
            <p>
              {progress.started > progress.asOf && !paused
                ? "Departs · " + date(progress.started)
                : progress.covered.toFixed(1) +
                  " of " +
                  progress.miles.toLocaleString() +
                  " miles" +
                  (progress.next ? " · Next " + progress.next : "")}
            </p>
          )}
          {t.path.length > 0 && (
            <p className="route-path">{t.path.join(" → ")}</p>
          )}
          <p>
            {sea ? "Voyage" : local ? "Local journey" : "Overland journey"} ·{" "}
            Ordered {date(t.started)}
            {t.weather ? " · " + t.weather : ""}
          </p>
          {active ? (
            <p>
              <strong>
                {t.waiting ? "Stop and wait" : "Arrival"} · {date(item.at)}
              </strong>
              {t.edited ? " · Edited" : ""}
            </p>
          ) : (
            <p>
              {t.state === "paused"
                ? "Paused. The party can resume from World."
                : t.state === "legacy"
                  ? "This trip predates timed travel. Record the destination to finish it."
                  : "The party’s travel records disagree. Check individual locations."}
            </p>
          )}
          {active && !future && (
            <p>
              Arrival is due. Reopen Upcoming dates to see the latest result.
            </p>
          )}
          {active && t.issue && future && (
            <p role="status">
              A travel check is pending. Let it finish before saving changes.
            </p>
          )}
        </>
      )}
      {problem && <p role="alert">{problem}</p>}
      {review ? (
        <fieldset disabled={busy || stale}>
          <legend>Review journey</legend>
          <p>
            {crew.map((p) => p.name).join(", ")} will reach{" "}
            <strong>{review.preview.destination}</strong> at{" "}
            {date(review.preview.arrival)}.
          </p>
          <p className="route-path">{review.preview.path.join(" → ")}</p>
          {t.waiting && (
            <p>
              {review.preview.waiting
                ? "The stop and onward plan remain."
                : "This replaces the stop and clears the onward plan."}
            </p>
          )}
          <div className="decision-tools">
            <button
              className="dm-text"
              onClick={() => {
                show(undefined);
                warn("");
              }}
            >
              Back to edit
            </button>
            <button
              className="secondary-action"
              onClick={() => void act("save")}
            >
              {busy ? "Saving…" : paused ? "Resume journey" : "Save journey"}
            </button>
          </div>
        </fieldset>
      ) : editing ? (
        <fieldset disabled={busy || stale}>
          <legend>
            {paused
              ? "Set a new arrival to resume the journey"
              : "Edit journey"}
          </legend>
          <label>
            {local
              ? "Destination subhex"
              : sea
                ? "Destination port hex"
                : "Destination hex"}
            <input
              list={local ? undefined : "dm-destination-codes"}
              maxLength={48}
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
            />
            {!local && (
              <datalist id="dm-destination-codes">
                {places.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </datalist>
            )}
          </label>
          <label>
            {sea ? "Via ports" : "Via hexes"} (optional)
            <input
              value={via}
              placeholder={
                local ? "4.5, 5.5" : sea ? "Port hex codes" : "N5, I5"
              }
              maxLength={150}
              onChange={(e) => setVia(e.target.value)}
            />
          </label>
          <small>
            {local
              ? "Use known subhexes on this map."
              : sea
                ? "Use connected ports open to this vessel. The booking and weather stay the same."
                : "Use regional codes in travel order. Waypoints are pass-throughs."}
          </small>
          {!local && !sea && (
            <label className="route-choice">
              <input
                type="checkbox"
                checked={prefer}
                onChange={(e) => setPrefer(e.target.checked)}
              />
              Prefer the Kingsroad
            </label>
          )}
          <label>
            Arrival (Eastern time)
            <input
              type="datetime-local"
              value={time}
              onChange={(e) => setTime(e.target.value)}
            />
          </label>
          <p>
            {arrival ? date(arrival) : "Enter a valid Eastern date and time."}
          </p>
          <small>
            The arrival time you set applies to the entire group, even if the
            route changes.
          </small>
          <div className="decision-tools">
            <button
              className="dm-text"
              onClick={() => {
                edit(false);
                setTime(paused ? "" : zonedMinute(item.at, campaignZone));
                setDestination(t.path.at(-1) ?? "");
                setVia("");
                setPrefer(false);
                warn("");
              }}
            >
              Discard edits
            </button>
            <button
              className="secondary-action"
              disabled={!arrival || !next || !changed}
              onClick={() => void act("preview")}
            >
              Review changes
            </button>
          </div>
        </fieldset>
      ) : (
        <>
          {(future || paused) && (
            <button
              className="secondary-action"
              disabled={busy || stale}
              onClick={() => edit(true)}
            >
              {paused ? "Edit and resume" : "Edit journey"}
            </button>
          )}
          <div className="decision-tools">
            {crew.map((p) => (
              <button
                className="dm-text"
                disabled={busy || stale}
                key={p.characterId}
                onClick={() => void act("place", p.characterId)}
              >
                {available
                  ? "Correct tabletop dates or location"
                  : "Correct location · " + p.name}
              </button>
            ))}
          </div>
          {!available && (
            <small>
              A location correction ends the selected PC’s trip immediately.
            </small>
          )}
        </>
      )}
      {correction && (
        <TabletopSession
          model={{
            pcs,
            pc: pcs.find((p) => p.characterId === correction.id),
            hexes: correction.hexes,
            owners,
          }}
          close={() => correct(undefined)}
          saved={() => done("Tabletop placement saved.")}
        />
      )}
    </div>
  );
}
