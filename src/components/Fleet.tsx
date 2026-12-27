import { useState, useEffect } from "react";
import { Anchor, Ship } from "lucide-react";
import { shipCrew, type WaterBoard, type ShipOrder } from "../../shared/water";
import { waterRate } from "../../shared/travelRates";
import {
  chart,
  berthName,
  ports,
  waterCode,
  sailing,
} from "../../shared/waterChart";
import { postSheetAction } from "../google-sheets-api";
import type { ShopVisit } from "../../shared/provisioner";
import type { PresenceModel } from "./WorldPresence";
import type { AtlasHex } from "../app/worldAtlas";
import type { RouteRequest, RoutePreview } from "../../shared/routePlan";
import "./Fleet.css";
import { PartySprite, legFacing, type Facing } from "./PartySprite";

type Boat = WaterBoard["boats"][number];
// Course progress selects a water hex and its heading. The marker stays at
// the last confirmed port if a scheduled route has no charted connection.
export function waterMarker(
  path: string[],
  fraction: number,
  id: string,
  moving: boolean,
) {
  const progress = Math.min(1, Math.max(0, fraction)) * (path.length - 1);
  const point = waterPoint("waters/" + id + "/" + path[Math.round(progress)]);
  const step = Math.min(path.length - 2, Math.floor(progress));
  const a = chart.get(path[step]),
    b = chart.get(path[step + 1]);
  const facing: Facing =
    moving && a && b && fraction < 1
      ? legFacing(b.column - a.column, b.halfRow - a.halfRow)
      : "idle";
  return { point, facing };
}
function courseMarker(boat: Boat) {
  const course = boat.course;
  if (!boat.underway || !course) return;
  const fraction =
    (Date.now() - course.start) / Math.max(1, course.arrival - course.start);
  return waterMarker(course.path, fraction, boat.id, fraction >= 0);
}
export function passageMarker(
  record: import("../../shared/presence").LocationRecord | undefined,
  boats: Boat[],
  hexes: AtlasHex[],
) {
  if (record?.state !== "travelling" || !record.walk?.voyage || !record.journey)
    return;
  const { walk, journey, destination } = record;
  const owned = boats.find(
    (b) => b.underway && b.course?.walk === journey.departure,
  );
  if (owned) return courseMarker(owned);
  const from = journey.origin.hexId;
  const path = sailing(from, destination.hexId)?.path;
  const fraction = walk.miles ? walk.covered / walk.miles : 0;
  if (path?.length && fraction > 0)
    return waterMarker(path, fraction, "passage", walk.state === "walking");
  return {
    point: waterPoint(from) ?? hexes.find((h) => h.hexId === from),
    facing: "idle" as const,
  };
}
export function waterPoint(hexId: string): AtlasHex | undefined {
  if (!hexId.startsWith("waters/")) return;
  const h = chart.get(waterCode(hexId));
  if (h)
    return {
      hexId,
      id: h.id,
      x: ((10 + h.column * 1.5) * 3000) / 53,
      y: (h.halfRow * 3579) / 73,
    };
}
export const waterPoints = Array.from(chart.keys(), (id) =>
  waterPoint("waters/map/" + id)!,
);
export function useFleet(characterId?: string, dm = false, version?: number) {
  const [state, set] = useState<{ key: string; boats: Boat[] }>();
  const key = dm ? "dm" : (characterId ?? "");
  useEffect(() => {
    if (!key) return;
    let active = true,
      seq = 0;
    async function load() {
      const n = ++seq;
      try {
        const r = await postSheetAction(
          "world.water",
          dm ? {} : { characterId },
        );
        if (active && seq === n) set({ key, boats: r.boats });
      } catch {
        if (active && seq === n) set(undefined);
      }
    }
    void load();
    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, 60000);
    window.addEventListener("pcm-fleet", load);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("pcm-fleet", load);
    };
  }, [key, version]);
  return state?.key === key ? state.boats : [];
}
function reload() {
  window.dispatchEvent(new Event("pcm-fleet"));
}
const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "Refresh the ship and try again.";
export function spritePosition(boat: Boat, hexes: AtlasHex[]) {
  const marker = courseMarker(boat);
  if (marker) return marker.point;
  return waterPoint(boat.port) ?? hexes.find((h) => h.hexId === boat.port);
}
export function Ships({ boats, hexes }: { boats: Boat[]; hexes: AtlasHex[] }) {
  return (
    <>
      {boats.map((b, i) => {
        const p = spritePosition(b, hexes);
        return (
          p && (
            <span
              key={b.id}
              className="ship-marker"
              aria-label={b.name + (b.underway ? " underway" : " at anchor")}
              role="img"
              style={{
                left: p.x / 30 + "%",
                top: p.y / 35.79 + "%",
                marginLeft:
                  boats
                    .slice(0, i)
                    .filter(
                      (other) => spritePosition(other, hexes)?.id === p.id,
                    ).length * 9,
              }}
            >
              <svg viewBox="-24 -46 48 52" aria-hidden="true">
                <PartySprite
                  figure={{ mode: "Sail", rider: "fighter" }}
                  facing={courseMarker(b)?.facing}
                />
              </svg>
            </span>
          )
        );
      })}
    </>
  );
}
function helm(id: string, mode: "board" | "send") {
  window.dispatchEvent(new CustomEvent("pcm-helm", { detail: { id, mode } }));
}
function Commands({ boat, here }: { boat: Boat; here?: string }) {
  const aboard = here === boat.port && here?.startsWith("waters/");
  const board =
    here === boat.port ||
    !!(
      here &&
      boat.port.startsWith("waters/") &&
      chart.get(waterCode(boat.port))?.shores.includes(here)
    );
  return (
    <div className="ship-actions">
      {board && (
        <button className="atlas-open" onClick={() => helm(boat.id, "board")}>
          {aboard ? "Continue sailing" : "Board " + boat.name}
        </button>
      )}
      {!aboard && (
        <button onClick={() => helm(boat.id, "send")}>Send to port</button>
      )}
    </div>
  );
}
export function DockFleet({ visit }: { visit: ShopVisit }) {
  const boats = useFleet(visit.characterId);
  const { characterId, ...place } = visit;
  return (
    <>
      {boats
        .filter((b) => b.port === visit.hexId && !b.underway)
        .map((b) => (
          <section className="dock-ship" key={b.id}>
            <h3>
              <Ship size={20} /> {b.name}
            </h3>
            <p>
              {b.vessel} ·{" "}
              {b.crew
                ? b.crew.count + " crew"
                : shipCrew[b.vessel] + " crew required"}
            </p>
            {b.crew ? (
              <Commands here={visit.hexId} boat={b} />
            ) : (
              <>
                <button
                  className="talk-link"
                  onClick={() =>
                    window.dispatchEvent(
                      new CustomEvent("pcm-open-chat", {
                        detail: {
                          characterId,
                          at: place,
                          prompt:
                            "I need a crew of " +
                            shipCrew[b.vessel] +
                            " for " +
                            b.name +
                            ". What monthly wage would they accept?",
                        },
                      }),
                    )
                  }
                >
                  Negotiate crew
                </button>
                <CrewForm boat={b} visit={visit} />
              </>
            )}
          </section>
        ))}
    </>
  );
}
function CrewForm({ boat, visit }: { boat: Boat; visit: ShopVisit }) {
  const n = shipCrew[boat.vessel];
  const [error, fail] = useState(""),
    [busy, lock] = useState(false);
  return (
    <details>
      <summary>Record agreed crew</summary>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          lock(true);
          fail("");
          const data = new FormData(e.currentTarget);
          try {
            await postSheetAction("world.ship", {
              ...visit,
              id: boat.id,
              expectedVersion: boat.revision,
              operation: "hire",
              count: Number(data.get("count")),
              wage: Number(data.get("wage")),
            });
            window.dispatchEvent(
              new CustomEvent("pcm-hirelings-changed", {
                detail: visit.characterId,
              }),
            );
            reload();
          } catch (e) {
            fail(errorText(e));
          } finally {
            lock(false);
          }
        }}
      >
        <label>
          Crew size
          <input
            type="number"
            required
            min={n}
            max={1000}
            name="count"
            defaultValue={n}
          />
        </label>
        <label>
          Total monthly wage (gp)
          <input type="number" required min={0} max={1000000} name="wage" />
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="shop-link" disabled={busy}>
          Hire crew
        </button>
      </form>
    </details>
  );
}
export type Helm = { id: string; mode: "board" | "send" };
export function ShipPanel({
  boats,
  model: m,
  selected,
  helm: order,
  close,
}: {
  boats: Boat[];
  model: PresenceModel;
  selected: AtlasHex;
  helm?: Helm;
  close: () => void;
}) {
  const [preview, set] = useState<{ q: RouteRequest; view: RoutePreview }>();
  const [busy, lock] = useState(false),
    [error, fail] = useState("");
  const record = m.record;
  if (!record) return null;
  const here = record.current?.hexId,
    characterId = record.characterId;
  const boat = boats.find((b) => b.id === order?.id);
  const anchor =
    here?.startsWith("waters/") && here === selected.hexId ? here : undefined;
  async function run(action: () => Promise<void>) {
    if (busy) return;
    lock(true);
    fail("");
    try {
      await action();
    } catch (e) {
      fail(errorText(e));
    } finally {
      lock(false);
    }
  }
  async function give(cmd: ShipOrder) {
    await postSheetAction("world.ship", cmd);
    if (cmd.operation === "land") await m.refresh();
    reload();
    close();
  }
  const target = selected.siteId
    ? selected.hexId
    : "waters/" + order?.id + "/" + selected.id;
  const route = boat && target && sailing(boat.port, target);
  const valid =
    route &&
    boat &&
    !(
      "reason" in
      waterRate({ ...boat, channel: route.channel, navigable: true })
    );
  const walk = preview?.view.fastest;
  return (
    <div className="ship-controls">
      {anchor && !order && (
        <>
          <h3>Disembark</h3>
          {chart.get(waterCode(anchor))?.shores.map((to) => (
            <button
              key={to}
              disabled={busy}
              onClick={() =>
                run(() =>
                  give({
                    characterId,
                    id: anchor.split("/")[1],
                    expectedVersion: record.version,
                    visit: record.version,
                    to,
                    operation: "land",
                  }),
                )
              }
            >
              {berthName(to)}
            </button>
          ))}
          {!chart.get(waterCode(anchor))?.shores.length && (
            <p>No adjacent shore. Sail closer to land.</p>
          )}
        </>
      )}
      {!order &&
        boats
          .filter((b) => spritePosition(b, m.hexes ?? [])?.id === selected.id)
          .map((b) => (
            <section key={b.id}>
              <h3>
                <Anchor size={17} /> {b.name}
              </h3>
              {b.underway ? (
                <p>Underway {b.course && "to " + berthName(b.course.to)}</p>
              ) : !b.crew ? (
                <p>Hire a crew at the docks.</p>
              ) : (
                <>
                  <p>
                    {b.vessel} · {b.crew.count} crew
                  </p>
                  <Commands boat={b} here={here} />
                </>
              )}
            </section>
          ))}
      {order && boat && (
        <>
          <h3>{boat.name}</h3>
          {!valid ||
          !route ||
          !target ||
          (order.mode === "send" && !ports.includes(target)) ? (
            <p>
              Choose a connected{" "}
              {order.mode === "send" ? "port" : "water hex or port"}.
            </p>
          ) : (
            <>
              <p>
                {route.miles} mi ·{" "}
                {route.channel === "Sea" ? "Coastal" : route.channel} ·{" "}
                {boat.crew?.count} crew
              </p>
              {order.mode === "send" ? (
                <button
                  className="atlas-open"
                  disabled={busy}
                  onClick={() =>
                    run(() =>
                      give({
                        characterId,
                        id: boat.id,
                        expectedVersion: boat.revision,
                        to: target,
                        operation: "send",
                      }),
                    )
                  }
                >
                  Send {boat.name} to {berthName(target)}
                </button>
              ) : preview && walk ? (
                <>
                  <p>
                    Estimated arrival ·{" "}
                    {new Date(walk.arrival).toLocaleString()}
                  </p>
                  <button
                    className="atlas-open"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const input = {
                          ...preview.q,
                          signature: walk.signature!,
                          prefer: false,
                        };
                        if (walk.drivers?.some((d) => d.state !== "approved")) {
                          await postSheetAction("world.walk", {
                            ...input,
                            operation: "propose",
                          });
                          set(undefined);
                          fail(
                            "Approval requested. Check again after your companions reply.",
                          );
                          return;
                        }
                        if (await m.save({ ...input, operation: "start" })) {
                          reload();
                          close();
                        }
                      })
                    }
                  >
                    {walk.drivers?.some((d) => d.state !== "approved")
                      ? "Request wagon approval"
                      : "Set sail"}
                  </button>
                </>
              ) : (
                <button
                  className="atlas-open"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const q = {
                        characterId,
                        expectedVersion: record.version,
                        target: selected.siteId
                          ? { hexId: target, siteId: selected.siteId }
                          : { hexId: target },
                        via: [],
                        boarding: { route: "chart", boat: boat.id },
                      };
                      const view = await postSheetAction("world.route", q);
                      if (!view.fastest?.signature || !view.water)
                        throw Error(view.issue || "Check your route.");
                      set({ q, view });
                    })
                  }
                >
                  Preview voyage
                </button>
              )}
            </>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
