import { partyFacing, type Facing } from "./PartySprite";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { X, MapPin, Moon, Footprints } from "lucide-react";
import type { Place } from "../../shared/presence";
import {
  maxWaypoints,
  type RoutePreview,
  type Walk,
} from "../../shared/routePlan";
import { postSheetAction } from "../google-sheets-api";
import { findPlaces, type AtlasHex, type Point } from "../app/worldAtlas";
import type { PresenceModel } from "./WorldPresence";
import { rateLabel } from "../../shared/hospitality";
import "./WalkingRoute.css";

type Plan = {
  scope: string;
  target: Place;
  knownSite?: string;
  via: string[];
  wait: string[];
};
const clock = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const days = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
export type WalkLine = {
  facing?: Facing;
  portsOnly?: boolean;
  walk: Pick<Walk, "path" | "roads" | "stays">;
  progress?: number;
  points: Point[];
  fit: string;
  via: string[];
};
type Planner = ReturnType<typeof useWalkingRoute>;

// Selection, waypoints and estimates live only for this PC, map and visit.
export function useWalkingRoute(
  m: PresenceModel,
  places: AtlasHex[],
  mode?: "local" | "region",
) {
  const r = m.record;
  const scope =
    mode &&
    r?.current &&
    !r.blockers.length &&
    !m.error &&
    !m.saving &&
    (!r.party?.size || r.party.leading)
      ? JSON.stringify([mode, m.scope, r.version])
      : undefined;
  const [draft, edit] = useState<Plan>();
  const [road, prefer] = useState(false);
  const [zoom, fit] = useState(0);
  const [answer, setAnswer] = useState<{
    draft: Plan;
    result?: RoutePreview;
    error?: string;
  }>();
  const plan = scope && scope === draft?.scope ? draft : undefined;
  const characterId = r?.characterId,
    expectedVersion = r?.version;
  const local = mode === "local";
  const id = (place: Place) =>
    local ? place.cellKey! : place.hexId.split("/").at(-1)!;
  const origin = r?.current && id(r.current);
  const destination = plan && id(plan.target);
  useEffect(() => {
    if (!plan) edit(undefined);
  }, [scope, plan]);
  useEffect(() => {
    if (!plan || !characterId || !expectedVersion) return;
    let seq = 0;
    const read = async () => {
      const token = ++seq;
      if (document.hidden) return;
      try {
        const result = await postSheetAction("world.route", {
          characterId,
          expectedVersion,
          target: plan.target,
          knownSite: plan.knownSite,
          via: plan.via,
          wait: plan.wait,
        });
        if (
          result.characterId !== characterId ||
          result.version !== expectedVersion ||
          result.scale !== mode ||
          (!result.issue && (!result.fastest || !result.departure))
        )
          throw Error("Unverified route");
        if (token === seq) setAnswer({ draft: plan, result });
      } catch (e) {
        if (token === seq)
          setAnswer({
            draft: plan,
            error:
              e instanceof Error && e.message
                ? e.message
                : "Couldn’t verify this walk. Refresh the character’s location or try again.",
          });
      }
    };
    void read();
    const replan = () => {
      setAnswer(undefined);
      void read();
    };
    window.addEventListener("pcm-travel-changed", replan);
    const timer = window.setInterval(read, 60000);
    document.addEventListener("visibilitychange", read);
    return () => {
      seq++;
      window.removeEventListener("pcm-travel-changed", replan);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", read);
    };
  }, [plan, mode, characterId, expectedVersion, r?.party?.stamp]);
  const verified = answer?.draft === plan ? answer : undefined;
  const result = verified?.result;
  const walk = road && result?.kingsroad ? result.kingsroad : result?.fastest;
  function open(target: Place, knownSite?: string) {
    if (!scope) return;
    prefer(false);
    edit({ scope, target, knownSite, via: [], wait: [] });
  }
  function stop(key: string) {
    if (!plan || key === origin || key === destination) return;
    edit((p) =>
      p?.scope === scope && p
        ? p.via.includes(key)
          ? {
              ...p,
              via: p.via.filter((v) => v !== key),
              wait: p.wait.filter((v) => v !== key),
            }
          : p.via.length < maxWaypoints
            ? { ...p, via: [...p.via, key] }
            : p
        : p,
    );
  }
  const remaining = r?.walk?.state === "arrived" ? r.walk.remaining : undefined;
  const onward =
    remaining &&
    scope &&
    (remaining.target.hexId === r?.current?.hexId) === local
      ? () => {
          prefer(remaining.prefer);
          edit({
            scope,
            target: remaining.target,
            knownSite: remaining.knownSite,
            via: remaining.via,
            wait: remaining.wait ?? [],
          });
        }
      : undefined;
  function start(propose = false) {
    if (!r || !walk?.signature || !plan || !scope) return;
    const order = {
      operation: propose ? "propose" : "start",
      characterId: r.characterId,
      expectedVersion: r.version,
      target: plan.target,
      knownSite: plan.knownSite,
      via: plan.via,
      wait: plan.wait,
      prefer: !!(road && result?.kingsroad),
      signature: walk.signature,
    } as const;
    if (!propose) void m.save(order);
    else
      void postSheetAction("world.walk", order)
        .then(() =>
          edit((current) => (current === plan ? { ...current } : current)),
        )
        .catch((e) =>
          setAnswer({
            draft: plan,
            error: e instanceof Error ? e.message : "Refresh the route.",
          }),
        );
  }
  const positions = new Map(places.map((h) => [h.id, h]));
  const trip =
    mode === "region" && r?.state === "travelling" ? r.walk : undefined;
  const line: WalkLine | undefined =
    trip && trip.path.every((v) => positions.has(v))
      ? {
          walk: { path: trip.path, roads: trip.roads, stays: [] },
          portsOnly: !!trip.voyage,
          facing: partyFacing(
            trip,
            trip.path.map((key) => positions.get(key)!.x),
            trip.path.map((key) => positions.get(key)!.y),
          ),
          points: trip.path.map((v) => positions.get(v)!),
          progress:
            trip.voyage || trip.path.length < 2
              ? undefined
              : trip.miles
                ? Math.min(1, Math.max(0, trip.covered / trip.miles))
                : 0,
          fit: JSON.stringify([m.scope, r?.version]),
          via: [],
        }
      : walk && plan && walk.path.every((v) => positions.has(v))
        ? {
            walk,
            points: walk.path.map((v) => positions.get(v)!),
            via: plan.via,
            fit: JSON.stringify([scope, zoom, walk.path]),
          }
        : undefined;
  return {
    plan,
    start,
    onward,
    toggleWait: (key: string) =>
      edit(
        (p) =>
          p && {
            ...p,
            wait: p.wait.includes(key)
              ? p.wait.filter((v) => v !== key)
              : [...p.wait, key],
          },
      ),
    open,
    stop,
    local,
    places,
    origin,
    destination,
    line,
    road,
    prefer,
    result,
    walk,
    error: verified?.error,
    model: m,
    canOpen: !!scope,
    name: m.pc?.name,
    close: () => edit(undefined),
    retry: () => plan && edit({ ...plan }),
    fit: () => fit((n) => n + 1),
  };
}

function Stops({ walk }: { walk: Walk }) {
  const counts = { inn: 0, possible: 0, camp: 0 };
  for (const stay of walk.stays) counts[stay.lodging] += stay.count;
  const total = counts.inn + counts.possible + counts.camp;
  if (!total) return <p className="route-sleep">No overnight stop needed.</p>;
  let night = 0;
  const range = (base: number) =>
    counts.possible ? base + "–" + (base + counts.possible) : String(base);
  return (
    <>
      <div className="route-sleep">
        <strong>
          <Moon size={15} /> {total} {total === 1 ? "night" : "nights"} on the
          way
        </strong>
        <p>
          Paid inn nights · {range(counts.inn)}
          <br />
          Nights using provisions · {range(counts.camp)}
          {walk.overnightCp !== undefined && (
            <>
              <br />
              Room with poor meal · {rateLabel(walk.overnightCp)} per PC
              <br />
              With good meal · {rateLabel(walk.goodMealCp ?? walk.overnightCp)}
              <br />
              You carry {walk.rationDays ?? 0} ration days
              {walk.stableCp !== undefined && (
                <>
                  <br />
                  Each mount or draft horse · {rateLabel(walk.stableCp)} at
                  inns. Pack one day of grain per camp or unpaid night.
                  {walk.grainDays !== undefined && (
                    <>
                      <br />
                      Your grain supply · {walk.grainDays}{" "}
                      {walk.grainDays === 1 ? "day" : "days"}
                    </>
                  )}
                </>
              )}
            </>
          )}
        </p>
        {counts.possible > 0 && (
          <small>
            80% inn chance per night near a settlement. Pack for every uncertain
            night.
          </small>
        )}
      </div>
      <details>
        <summary>Overnight stops</summary>
        <ol>
          {walk.stays.map((s, i) => {
            const start = night + 1;
            night += s.count;
            return (
              <li key={i}>
                <b>
                  {start === night
                    ? "Night " + start
                    : "Nights " + start + "–" + night}{" "}
                  · {s.hex}
                </b>
                <br />
                {s.lodging === "inn"
                  ? "Kingsroad inn"
                  : s.lodging === "possible"
                    ? "80% inn chance"
                    : "Camp · use provisions"}
              </li>
            );
          })}
        </ol>
      </details>
    </>
  );
}

export function WalkingRoute({
  route: p,
  controls,
}: {
  route: Planner;
  controls?: React.ReactNode;
}) {
  const { plan, origin, destination, result, walk, places } = p;
  const [query, search] = useState("");
  const [review, confirm] = useState<string>();
  useLayoutEffect(() => {
    confirm(undefined);
  }, [p.model.record?.party?.stamp, p.walk?.signature]);
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = box.current;
    if (!panel) return;
    const parent = panel.closest(".atlas-index");
    if (parent) parent.scrollTop = 0;
    const frame = panel.closest(".atlas-layout")?.querySelector(".atlas-frame");
    if (frame) frame.scrollIntoView({ block: "start" });
    panel.querySelector("button")?.focus({ preventScroll: true });
  }, []);
  if (!plan || !origin || !destination) return null;
  const caption =
    plan.knownSite ?? places.find((h) => h.id === destination)?.name;
  const matches = findPlaces(query, places).filter(
    (h) => h.id !== origin && h.id !== destination && !plan.via.includes(h.id),
  );
  function choose(key: string) {
    p.stop(key);
    search("");
  }
  return (
    <div
      className="walking-route"
      ref={box}
      onKeyDown={(e) => {
        if (e.key === "Escape") p.close();
      }}
    >
      <div className="route-head">
        <strong>
          <Footprints size={18} />{" "}
          {result?.march?.modes ? "Travel route" : "Walking route"}
        </strong>
        <button aria-label="Close route preview" onClick={p.close}>
          <X size={19} />
        </button>
      </div>
      <h2>
        {origin} → {destination}
      </h2>
      <p>
        {p.name}
        {caption ? " · " + caption : ""}
        {!result?.march?.modes && result?.movement
          ? " · " + result.movement
          : ""}
      </p>
      {controls}
      {result?.march && (
        <div className="march-preview">
          <strong>{result.march.names.join(", ")}</strong>
          {result.march.modes?.map((mode, i) => (
            <small key={i}>{mode}</small>
          ))}
          <p>
            {result.march.soldiers > 0
              ? result.march.soldiers + " soldiers · "
              : ""}
            {result.march.normal} mi/day on normal ground
          </p>
          {result.march.reduction > 0 && (
            <small>
              Large force · {result.march.reduction} fewer miles per normal day
            </small>
          )}
        </div>
      )}
      {!p.local &&
        result?.fastest &&
        (result.kingsroad ? (
          <div
            className="route-options"
            role="group"
            aria-label="Route preference"
          >
            {[false, true].map((option) => {
              const path = (option ? result.kingsroad : result.fastest)!;
              return (
                <button
                  key={String(option)}
                  aria-pressed={option === p.road}
                  onClick={() => p.prefer(option)}
                >
                  {option ? "Prefer Kingsroad" : "Fastest"}
                  <small>
                    {path.miles} mi · {days.format(path.days)} d
                  </small>
                </button>
              );
            })}
          </div>
        ) : (
          <small>Both preferences give the same path.</small>
        ))}
      <div role="status">
        {p.error ? (
          <>
            <p>{p.error}</p>
            <button onClick={p.retry}>Try again</button>
          </>
        ) : !result ? (
          <p>Checking the route…</p>
        ) : result.issue ? (
          <p className="route-issue">{result.issue}</p>
        ) : (
          walk && (
            <>
              <div className="route-numbers">
                <b>{walk.miles} mi</b>
                <span>
                  {days.format(walk.days)}{" "}
                  {walk.days === 1 ? "travel day" : "travel days"}
                </span>
              </div>
              <div className="route-clock">
                <span>Start</span>
                <time>{clock.format(result.departure)}</time>
                <strong>
                  {walk.endpoint?.waiting ? "Earliest finish" : "Arrive"}
                </strong>
                <strong>{clock.format(walk.arrival)}</strong>
              </div>
              <small>Eastern time · Travel 8 a.m.–5 p.m.</small>
              {result.notice && <p className="route-issue">{result.notice}</p>}
              {walk.endpoint && (
                <div className="walk-confirm">
                  <strong>
                    {walk.endpoint.waiting ? "Stop and wait at " : "Arrive at "}
                    {walk.endpoint.label}
                  </strong>
                  {walk.endpoint.waiting && (
                    <p>
                      {walk.endpoint.miles} mi ·{" "}
                      {clock.format(walk.endpoint.arrival)} ET. Full route
                      estimates exclude time at stops.
                    </p>
                  )}
                  {walk.drivers?.map((d, i) => (
                    <p key={i}>
                      {d.name} ·{" "}
                      {d.state === "approved"
                        ? "Wagon approved"
                        : d.state === "requested"
                          ? "Awaiting wagon approval"
                          : "Wagon approval needed"}
                    </p>
                  ))}
                  {walk.drivers?.some((d) => d.state !== "approved") ? (
                    <>
                      {walk.drivers.some((d) => d.state === "needed") ? (
                        <button onClick={() => p.start(true)}>
                          Request wagon approval
                        </button>
                      ) : (
                        <button onClick={p.retry}>Check approvals</button>
                      )}
                      <small>
                        Only the owner can send a wagon. They can switch to
                        walking to leave it here.
                      </small>
                    </>
                  ) : review === walk.signature && walk.signature ? (
                    <>
                      <p>
                        Start this {result.march?.modes ? "trip" : "walk"} for{" "}
                        {result.march ? "everyone listed above" : p.name}? They
                        will be in transit immediately and arrive automatically.
                      </p>
                      <button
                        className="route-trigger"
                        onClick={() => p.start()}
                      >
                        Confirm departure
                      </button>
                      <button onClick={() => confirm(undefined)}>Cancel</button>
                    </>
                  ) : (
                    <button
                      className="route-trigger"
                      disabled={!walk.signature}
                      onClick={() => confirm(walk.signature)}
                    >
                      {result.march?.modes ? "Start trip" : "Start walk"}
                    </button>
                  )}
                </div>
              )}
            </>
          )
        )}
      </div>
      <div className="route-via">
        <div className="route-head">
          <strong>Optional stops</strong>
          {walk && <button onClick={p.fit}>Fit route</button>}
        </div>
        <p>
          Tap the map to add or remove a stop. Choose Stop and wait to visit
          before continuing.
        </p>
        {plan.via.map((v, i) => (
          <div className="walk-stop" key={v}>
            <button aria-label={"Remove stop " + v} onClick={() => p.stop(v)}>
              {i + 1} · {v} <X size={14} />
            </button>
            <select
              aria-label={"Action at " + v}
              value={plan.wait.includes(v) ? "wait" : "pass"}
              onChange={() => {
                confirm(undefined);
                p.toggleWait(v);
              }}
            >
              <option value="pass">Pass through</option>
              <option value="wait">Stop and wait</option>
            </select>
          </div>
        ))}
        {plan.via.length < maxWaypoints ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (matches.length === 1) choose(matches[0].id);
            }}
          >
            <input
              id="route-search"
              aria-label="Add a route stop"
              value={query}
              placeholder={p.local ? "Subhex, e.g. 4.4" : "Hex or settlement"}
              onChange={(e) => search(e.target.value)}
              maxLength={80}
            />
            {query.trim() &&
              (matches.length ? (
                matches.map((h) => (
                  <button key={h.id} type="button" onClick={() => choose(h.id)}>
                    <MapPin size={15} /> {h.id} {h.name}
                  </button>
                ))
              ) : (
                <p>No new stop matches.</p>
              ))}
          </form>
        ) : (
          <p id="route-search" tabIndex={-1}>
            Remove a stop to add another.
          </p>
        )}
      </div>
      {walk && (
        <>
          <div className="route-key">
            {walk.roads.length > 0 && <span> Kingsroad </span>}
            {walk.stays.length > 0 && (
              <span className="night"> Overnight </span>
            )}
          </div>
          <Stops walk={walk} />
          <details>
            <summary>Path and crossings</summary>
            {walk.roads.length > 0 && (
              <p>{walk.roads.length * 27} mi on the Kingsroad.</p>
            )}
            <p>{walk.path.join(" → ")}</p>
            {walk.crossings.map((c) => (
              <p key={c.edge}>
                {walk.path[c.edge]} → {walk.path[c.edge + 1]} · {c.label}
              </p>
            ))}
          </details>
        </>
      )}
      <p className="route-note">
        Each traveler pays at the inn or uses a carried ration. Hunger adds 10%
        the first night, then 20% per marching day or 10% at rest. Parties have
        48 hours to help.
      </p>
      <button className="route-return" onClick={p.close}>
        Back to map details
      </button>
    </div>
  );
}
