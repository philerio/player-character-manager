import { useEffect, useState, useContext } from "react";
import { PortContext } from "./WorldPresence";
import {
  smallCraft,
  berthRates,
  passagePrice,
  type PassageFare,
  type Berth,
  type Passenger,
} from "../../shared/water";
import { PassageApproval } from "./PassageApproval";
import type { TransportBoard } from "../../shared/transport";
import type {
  WaterBoard,
  WaterEdit,
  OwnedBoat,
  Passage,
  Craft,
  Boarding,
} from "../../shared/water";
import type { RoutePreview, RouteRequest } from "../../shared/routePlan";
import {
  vessels,
  channels,
  waterRate,
  type Vessel,
} from "../../shared/travelRates";
import { postSheetAction } from "../google-sheets-api";
import type { PresenceModel } from "./WorldPresence";
import "./WaterTravel.css";
import type { WalkLine } from "./WalkingRoute";
type PreviewMap = {
  showPassage: (line?: WalkLine) => void;
  embedded?: { close: () => void; lock: (value: boolean) => void };
};

type Props = { model: PresenceModel };
type Panel = Props & { board: WaterBoard };
const when = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const time = (ms: number) => when.format(ms) + " ET";
const label = (m: PresenceModel, id: string) => {
  const hex = m.hexes?.find((h) => h.hexId === id);
  return hex?.name ? hex.name + " (" + hex.id + ")" : "Unknown port";
};
const message = (error: unknown) =>
  error instanceof Error ? error.message : "Refresh water travel.";
const startBoat: Craft = {
  vessel: "Small boat",
  propulsion: "Oars",
  capacity: 6,
  mounts: false,
  wagons: false,
};
function portList(m: PresenceModel) {
  return (
    <>
      <option value="">Select port</option>
      {m.hexes
        ?.filter((h) => h.siteId)
        .sort((a, b) => a.name!.localeCompare(b.name!))
        .map((h) => (
          <option key={h.id} value={h.hexId}>
            {h.name} ({h.id})
          </option>
        ))}
    </>
  );
}
function CraftForm({
  value: v,
  patch,
  options = vessels,
  scheduled = false,
}: {
  value: Craft;
  patch: (c: Partial<Craft>) => void;
  options?: readonly Vessel[];
  scheduled?: boolean;
}) {
  const limited = scheduled && smallCraft(v.vessel);
  return (
    <>
      <label>
        Vessel
        <select
          name="vessel"
          required
          value={options.includes(v.vessel) ? v.vessel : ""}
          onChange={(e) => {
            const vessel = e.target.value as Vessel;
            patch({
              vessel,
              ...(scheduled && smallCraft(vessel)
                ? { mounts: false, wagons: false }
                : {}),
            });
          }}
        >
          {!options.includes(v.vessel) && (
            <option value="">Choose a suitable vessel</option>
          )}
          {options.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </label>
      <label>
        Propulsion
        <select
          value={v.propulsion}
          onChange={(e) =>
            patch({ propulsion: e.target.value as Craft["propulsion"] })
          }
        >
          <option>Oars</option>
          <option>Sail</option>
        </select>
      </label>
      <label>
        Passenger limit
        <input
          name="capacity"
          type="number"
          min={1}
          max={10000}
          required
          value={v.capacity || ""}
          onChange={(e) => patch({ capacity: Number(e.target.value) })}
        />
      </label>
      <label>
        <input
          type="checkbox"
          checked={!limited && v.mounts}
          disabled={limited}
          onChange={(e) =>
            patch({
              mounts: e.target.checked,
              wagons: e.target.checked && v.wagons,
            })
          }
        />{" "}
        Allow mounts
      </label>
      <label>
        <input
          type="checkbox"
          checked={!limited && v.wagons}
          disabled={limited}
          onChange={(e) =>
            patch({
              wagons: e.target.checked,
              mounts: e.target.checked || v.mounts,
            })
          }
        />{" "}
        Allow wagons and draft horses
      </label>
    </>
  );
}
function Fleet({
  model: m,
  value: b,
  change,
}: {
  model: PresenceModel;
  value: OwnedBoat;
  change: (b: OwnedBoat) => void;
}) {
  return (
    <>
      <label>
        Owner
        <select
          name="owner"
          required
          value={b.owner}
          onChange={(e) => change({ ...b, owner: e.target.value })}
        >
          <option value="">Choose a PC</option>
          {m.pcs.map((pc) => (
            <option key={pc.characterId} value={pc.characterId}>
              {pc.name} · {m.owners.get(pc.playerId)}
            </option>
          ))}
        </select>
      </label>
      <label>
        Moored at
        <select
          required
          name="port"
          value={b.port}
          onChange={(e) => change({ ...b, port: e.target.value })}
        >
          {portList(m)}
        </select>
      </label>
      <CraftForm value={b} patch={(update) => change({ ...b, ...update })} />
    </>
  );
}
function VesselList({
  options,
  value,
  change,
}: {
  options: readonly Vessel[];
  value: Vessel[];
  change: (list: Vessel[]) => void;
}) {
  return (
    <div className="vessel-list">
      {options.map((v) => (
        <label key={v}>
          <input
            type="checkbox"
            value={v}
            checked={value.includes(v)}
            onChange={(e) =>
              change(
                e.target.checked
                  ? [...value, v]
                  : value.filter((item) => item !== v),
              )
            }
          />{" "}
          {v}
        </label>
      ))}
    </div>
  );
}
function RouteForm({
  model: m,
  value: r,
  change,
}: {
  model: PresenceModel;
  value: Passage;
  change: (r: Passage) => void;
}) {
  const flow = r.channel === "Stream" || r.channel === "River",
    service = r.service;
  const classes = vessels.filter(
    (vessel) =>
      !(
        "reason" in
        waterRate({
          vessel,
          channel: r.channel,
          propulsion: "Oars",
          navigable: true,
        })
      ),
  );
  const patch = (update: Partial<Passage>) => change({ ...r, ...update });
  const restrictions = r.restrictions ?? [];
  return (
    <>
      <label>
        From
        <select
          required
          name="from"
          value={r.from}
          onChange={(e) => patch({ from: e.target.value })}
        >
          {portList(m)}
        </select>
      </label>
      <label>
        To
        <select
          required
          name="to"
          value={r.to}
          onChange={(e) => patch({ to: e.target.value })}
        >
          {portList(m)}
        </select>
      </label>
      <label>
        Waterway
        <select
          name="channel"
          value={r.channel}
          onChange={(e) =>
            patch({
              channel: e.target.value as Passage["channel"],
              openSea: e.target.value === "Sea",
              currentMph: 0,
              cleared: [],
            })
          }
        >
          {channels.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <label>
        Distance in miles
        <input
          required
          name="miles"
          type="number"
          min={1}
          max={5000}
          step="any"
          value={r.miles || ""}
          onChange={(e) => patch({ miles: Number(e.target.value) })}
        />
      </label>
      {flow && (
        <label>
          Downstream current (mph)
          <input
            type="number"
            step="any"
            min={0}
            max={10}
            required
            value={r.currentMph}
            onChange={(e) => patch({ currentMph: Number(e.target.value) })}
          />
          <small>
            Flows from the first port to the second. Return trips go upstream.
          </small>
        </label>
      )}
      <fieldset>
        <legend>Channel clearance</legend>
        <small>
          Select only vessels that can navigate this passage. Check the bridges
          and crossings along the way.
        </small>
        <VesselList
          options={classes}
          value={r.cleared}
          change={(cleared) => patch({ cleared })}
        />
      </fieldset>
      {restrictions.map((c, i) => (
        <fieldset key={i}>
          <legend>Restricted crossing {i + 1}</legend>
          <label>
            Private crossing name
            <input
              required
              maxLength={80}
              value={c.name}
              onChange={(e) =>
                patch({
                  restrictions: restrictions.map((item, j) =>
                    j === i ? { ...c, name: e.target.value } : item,
                  ),
                })
              }
            />
          </label>
          <strong>Blocked vessels</strong>
          <VesselList
            options={vessels}
            value={c.blocked}
            change={(blocked) =>
              patch({
                restrictions: restrictions.map((item, j) =>
                  j === i ? { ...c, blocked } : item,
                ),
              })
            }
          />
          <button
            type="button"
            onClick={() =>
              patch({ restrictions: restrictions.filter((_, j) => i !== j) })
            }
          >
            Remove restriction
          </button>
        </fieldset>
      ))}
      <button
        type="button"
        onClick={() =>
          patch({ restrictions: [...restrictions, { name: "", blocked: [] }] })
        }
      >
        + Restrict a crossing
      </button>
      <label>
        <input
          type="checkbox"
          name="service"
          checked={!!service}
          onChange={(e) =>
            patch({
              service: e.target.checked
                ? { ...startBoat, vessel: r.cleared[0] ?? classes[0], hour: 9 }
                : undefined,
            })
          }
        />{" "}
        Daily service in both directions
      </label>
      {service && (
        <fieldset>
          <legend>Scheduled vessel</legend>
          {r.channel === "Sea" && (
            <label>
              <input
                type="checkbox"
                name="openSea"
                checked={r.openSea !== false}
                onChange={(e) => patch({ openSea: e.target.checked })}
              />{" "}
              Open sea ×1.5 (off for coastal service)
            </label>
          )}
          <label>
            <input
              type="checkbox"
              name="dangerous"
              checked={!!r.dangerous}
              onChange={(e) => patch({ dangerous: e.target.checked })}
            />{" "}
            Dangerous waters ×2
          </label>
          <small>
            Daily fares include meals. Deck 4 sp · Shared berth 10 sp · Private
            cabin 3 gp · Animal or wagon 10 sp each. Both modifiers apply
            together.
          </small>
          <label>
            Departure (Eastern)
            <select
              value={service.hour}
              onChange={(e) =>
                patch({ service: { ...service, hour: Number(e.target.value) } })
              }
            >
              {Array.from({ length: 9 }, (_, i) => i + 8).map((h) => (
                <option key={h} value={h}>
                  {h}:00
                </option>
              ))}
            </select>
          </label>
          <CraftForm
            value={service}
            scheduled
            options={classes}
            patch={(update) => patch({ service: { ...service, ...update } })}
          />
          {smallCraft(service.vessel) && (
            <small>Rafts and small boats cannot take animals or wagons.</small>
          )}
        </fieldset>
      )}
      <label>
        <input
          type="checkbox"
          name="open"
          checked={r.open}
          onChange={(e) => patch({ open: e.target.checked })}
        />{" "}
        Open route to players
      </label>
      <small>
        The route name, ports and schedule become public. PC vessels can use the
        route without a daily service.
      </small>
    </>
  );
}

function Manage({ model: m, board, refresh }: { refresh: () => void } & Panel) {
  const [edit, set] = useState<WaterEdit>();
  const [error, fail] = useState("");
  const [busy, lock] = useState(false);
  const [status, show] = useState("");
  function begin(e: WaterEdit | undefined) {
    set(e);
    fail("");
    show("");
  }
  async function save() {
    if (!edit || busy) return;
    lock(true);
    fail("");
    try {
      await postSheetAction("world.water.save", edit);
      set(undefined);
      show(edit.kind === "route" ? "Water route saved." : "Vessel saved.");
      refresh();
    } catch (e) {
      fail(message(e));
    } finally {
      lock(false);
    }
  }
  if (edit)
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <fieldset disabled={busy}>
          <legend>{edit.kind === "route" ? "Water route" : "PC vessel"}</legend>
          <label>
            {edit.kind === "route" ? "Route name" : "Vessel name"}
            <input
              name="name"
              required
              maxLength={80}
              value={edit.details.name}
              onChange={(e) =>
                set({
                  ...edit,
                  details: { ...edit.details, name: e.target.value },
                } as WaterEdit)
              }
            />
          </label>
          {edit.kind === "boat" ? (
            <Fleet
              model={m}
              value={edit.details}
              change={(details) => set({ ...edit, details })}
            />
          ) : (
            <RouteForm
              model={m}
              value={edit.details}
              change={(details) => set({ ...edit, details })}
            />
          )}
          {error && <p role="alert">{error}</p>}
          <button className="party-primary" type="submit">
            {edit.kind === "route" ? "Save route" : "Save vessel"}
          </button>
          <button type="button" onClick={() => begin(undefined)}>
            Cancel
          </button>
        </fieldset>
      </form>
    );
  return (
    <>
      {status && <p role="status">{status}</p>}
      <p>Connect two ports or assign a vessel to a PC.</p>
      <button
        className="party-primary"
        onClick={() =>
          begin({
            kind: "route",
            id: crypto.randomUUID(),
            expectedVersion: 0,
            details: {
              name: "",
              from: "",
              to: "",
              miles: 0,
              currentMph: 0,
              channel: "Sea",
              cleared: [],
              open: false,
            },
          })
        }
      >
        New water route
      </button>
      <button
        onClick={() =>
          begin({
            kind: "boat",
            id: crypto.randomUUID(),
            expectedVersion: 0,
            details: {
              ...startBoat,
              name: "",
              owner: m.pc?.characterId ?? "",
              port: "",
            },
          })
        }
      >
        Assign vessel
      </button>
      {board.routes.map(({ id, revision, ...r }) => (
        <div key={id} className="party-row">
          <span>
            <strong>{r.name}</strong>
            <small>
              {label(m, r.from)} ↔ {label(m, r.to)} ·{" "}
              {r.open ? "Open" : "Closed"}
              {r.service ? " · Daily " + r.service.hour + ":00 ET" : ""}
            </small>
          </span>
          <button
            onClick={() =>
              begin({
                kind: "route",
                details: r,
                id,
                expectedVersion: revision,
              })
            }
          >
            Edit
          </button>
        </div>
      ))}
      {board.boats.map(({ id, revision, underway, ...b }) => (
        <div key={id} className="party-row">
          <span>
            <strong>{b.name}</strong>
            <small>
              {m.pcs.find((pc) => pc.characterId === b.owner)?.name ??
                "Inactive PC"}{" "}
              · {underway ? "Underway" : label(m, b.port)}
            </small>
          </span>
          <button
            disabled={underway}
            onClick={() =>
              begin({ kind: "boat", details: b, id, expectedVersion: revision })
            }
          >
            Edit
          </button>
        </div>
      ))}
    </>
  );
}

function FareEditor({
  fare,
  passengers,
  update,
}: {
  fare: PassageFare;
  passengers: Passenger[];
  update: (rows: Passenger[]) => void;
}) {
  const total = passagePrice(fare, passengers);
  function edit(token: string, patch: Partial<Passenger>) {
    update(passengers.map((p) => (p.token === token ? { ...p, ...patch } : p)));
  }
  return (
    <fieldset className="ticket-fare">
      <legend>Passage · {total} sp</legend>
      <small>
        {fare.days} {fare.days === 1 ? "calendar day" : "calendar days"} · Meals
        included
        {fare.openSea ? " · Open sea ×1.5" : ""}
        {fare.dangerous ? " · Dangerous waters ×2" : ""}
      </small>
      {fare.passengers.map(({ token, name, leader }, i) => (
        <div key={token} className="ticket-passenger">
          <label>
            {name}
            {leader && passengers.length > 1 ? " · Leader" : ""}
            <select
              aria-label={"Accommodation for " + name}
              value={passengers[i].berth}
              onChange={(e) => edit(token, { berth: e.target.value as Berth })}
            >
              {(Object.keys(berthRates) as Berth[]).map((b) => (
                <option key={b} value={b}>
                  {b} · {b === "Private cabin" ? "3 gp" : berthRates[b] + " sp"}
                  /day
                </option>
              ))}
            </select>
          </label>
          {passengers.length > 1 && (
            <label>
              Share (sp)
              {leader ? (
                <output>{passengers[i].shareSp}</output>
              ) : (
                <input
                  type="number"
                  aria-label={name + " share in silver"}
                  step="1"
                  min="0"
                  max={total}
                  value={passengers[i].shareSp || ""}
                  placeholder="0"
                  inputMode="numeric"
                  onChange={(e) =>
                    edit(token, { shareSp: Number(e.target.value) })
                  }
                />
              )}
            </label>
          )}
        </div>
      ))}
      {fare.soldiers > 0 && (
        <small>Soldiers on deck · {fare.soldiers} × 4 sp/day</small>
      )}
      {fare.animals > 0 && <small>Animals · {fare.animals} × 10 sp/day</small>}
      {fare.wagons > 0 && <small>Wagons · {fare.wagons} × 10 sp/day</small>}
      {passengers.length > 1 && (
        <small>
          The leader covers the remainder. Paying companions approve their
          shares before boarding.
        </small>
      )}
      <small>
        Weather delays cost nothing extra. Fares come from available purses at
        boarding.
      </small>
    </fieldset>
  );
}

function CompanionPassage({
  characterId,
  blocked,
}: {
  characterId: string;
  blocked: boolean;
}) {
  const [board, set] = useState<TransportBoard>();
  const [error, fail] = useState("");
  const [pending, lock] = useState(false);
  const [rev, reload] = useState(0);
  useEffect(() => {
    let live = true;
    void postSheetAction("world.transport", { characterId }).then(
      (b) => {
        if (live) set(b);
      },
      (e) => {
        if (live) fail(message(e));
      },
    );
    return () => {
      live = false;
    };
  }, [characterId, rev]);
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {board?.request?.passage && (
        <fieldset disabled={pending || blocked}>
          <PassageApproval
            board={board}
            save={async (action) => {
              lock(true);
              fail("");
              try {
                await postSheetAction("world.transport.change", {
                  ...action,
                  characterId,
                  stamp: board.stamp,
                });
                window.dispatchEvent(new Event("pcm-travel-changed"));
              } catch (e) {
                fail(message(e));
              } finally {
                lock(false);
                set(undefined);
                reload((x) => x + 1);
              }
            }}
          />
        </fieldset>
      )}
    </>
  );
}

function Sail({ model: m, board, showPassage, embedded }: Panel & PreviewMap) {
  const [draft, edit] = useState<Passenger[]>([]);
  const [proposal, remember] = useState(board.proposal);
  const [result, set] = useState<{ q: RouteRequest; preview: RoutePreview }>();
  useEffect(() => {
    const walk = result?.preview.fastest;
    if (!walk || !m.hexes) return;
    const points = walk.path.map((id) => m.hexes!.find((h) => h.id === id)!);
    if (points.every(Boolean))
      showPassage({
        walk,
        points,
        portsOnly: true,
        via: [],
        fit: JSON.stringify(walk.path),
      });
    return () => showPassage(undefined);
  }, [result, m.hexes, showPassage]);
  const [checking, lock] = useState(false);
  const [error, fail] = useState("");
  const record = m.record!,
    here = record.current!;
  const routes = board.routes.filter(
    (r) => r.from === here.hexId || r.to === here.hexId,
  );
  const boats = board.boats.filter((b) => b.port === here.hexId && !b.underway);
  const available = here.siteId
    ? routes.filter((r) => !embedded || r.service)
    : [];
  const blocked =
    record.blockers.length > 0 ||
    (!!record.party?.size && !record.party.leading);
  async function preview(hexId: string, boarding: Boarding) {
    const siteId = m.hexes?.find((h) => h.hexId === hexId)?.siteId;
    if (!siteId || checking) return;
    lock(true);
    fail("");
    const q = {
      characterId: record.characterId,
      expectedVersion: record.version,
      target: { hexId, siteId },
      via: [],
      boarding,
    };
    try {
      const data = await postSheetAction("world.route", q);
      if (
        data.issue ||
        !data.water ||
        !data.fastest?.signature ||
        data.version !== record.version ||
        data.characterId !== record.characterId
      )
        throw Error(data.issue || "Refresh this passage.");
      edit(
        data.water.fare?.passengers.map(({ token, berth, shareSp }) => ({
          token,
          berth,
          shareSp,
        })) ?? [],
      );
      set({ q, preview: data });
    } catch (e) {
      fail(message(e));
    } finally {
      lock(false);
    }
  }
  if (result) {
    const { q, preview: p } = result,
      w = p.water!,
      walk = p.fastest!,
      drivers = walk.drivers ?? [];
    const propose = drivers.some((d) => d.state !== "approved");
    const fare = w.fare;
    const total = fare ? passagePrice(fare, draft) : 0;
    const rest =
      total -
      draft.reduce(
        (n, p, i) => n + (fare?.passengers[i].leader ? 0 : p.shareSp),
        0,
      );
    const passengers = draft.map((p, i) =>
      fare!.passengers[i].leader ? { ...p, shareSp: rest } : p,
    );
    const invalid = passengers.some(
      (p) => !Number.isSafeInteger(p.shareSp) || p.shareSp < 0,
    );
    const changed = passengers.some(
      (p, i) =>
        p.berth !== fare!.passengers[i].berth ||
        p.shareSp !== fare!.passengers[i].shareSp,
    );
    const pending = propose && drivers.every((d) => d.state !== "needed");
    const refresh = () =>
      preview(q.target.hexId, {
        ...q.boarding!,
        ...(fare ? { passengers } : {}),
      });
    const route = routes.find((r) => r.id === w.route);
    return (
      <div className="party-confirm voyage-preview">
        <strong>
          {w.name} → {label(m, q.target.hexId)}
        </strong>
        <p>
          {w.vessel} · {w.propulsion} · {walk.miles} mi
        </p>
        {!fare && (
          <p>
            {w.channel}
            {!!w.currentMph &&
              " · " +
                Math.abs(w.currentMph) +
                " mph " +
                (w.currentMph > 0 ? "downstream" : "upstream")}{" "}
            · {w.speed} mi/day in steady wind
          </p>
        )}
        {!fare && (
          <p>
            {p.march?.names.join(", ") ?? m.pc?.name}
            {p.march?.soldiers ? " + " + p.march.soldiers + " soldiers" : ""}
          </p>
        )}
        {p.march?.modes?.map((mode) => (
          <small key={mode}>{mode}</small>
        ))}
        <p>
          {w.aboard} {w.aboard === 1 ? "passenger" : "passengers"} ·{" "}
          {w.capacity - w.booked}{" "}
          {w.capacity - w.booked === 1 ? "place" : "places"} available
        </p>
        <p>
          {w.scheduled ? "Scheduled" : "Private"} departure
          <br />
          <strong>{time(p.departure!)}</strong>
        </p>
        <p>
          Estimated arrival
          <br />
          <strong>{time(walk.arrival)}</strong>
        </p>
        <details open={!fare}>
          <summary>Weather &amp; sailing conditions</summary>
          {fare && (
            <p>
              {w.channel} · {w.speed} mi/day in steady wind
              {!!w.currentMph &&
                " · " +
                  Math.abs(w.currentMph) +
                  " mph " +
                  (w.currentMph > 0 ? "downstream" : "upstream")}
            </p>
          )}
          <small>
            Weather can shift arrival from {time(w.earliest)} to{" "}
            {time(w.latest)}. A storm delays departure by one day.
          </small>
        </details>
        {fare && (
          <FareEditor fare={fare} passengers={passengers} update={edit} />
        )}
        {invalid && (
          <p role="alert">Enter whole silver amounts that fit the total.</p>
        )}
        {!changed &&
          drivers.map((d, i) => (
            <p key={i}>
              {d.name} ·{" "}
              {d.shareSp
                ? d.shareSp + " sp" + (d.wagon ? " and wagon" : "")
                : "Wagon"}{" "}
              · {d.state}
            </p>
          ))}
        {error && <p role="alert">{error}</p>}
        {m.error && <p role="alert">{m.error}</p>}
        {pending && !changed && (
          <p role="status">
            Waiting for approval. No seats or coins are reserved yet.
          </p>
        )}
        {!propose && !changed && (
          <p>
            Boarding commits the group until arrival, including the wait to
            sail.{fare ? "" : " No fare or supplies deducted."}
          </p>
        )}
        <button
          className="party-primary"
          disabled={blocked || checking || m.saving || !route || invalid}
          onClick={async () => {
            if (changed || pending) {
              await refresh();
              return;
            }
            lock(true);
            embedded?.lock(true);
            try {
              const order = { ...q, signature: walk.signature!, prefer: false };
              if (propose) {
                await postSheetAction("world.walk", {
                  ...order,
                  operation: "propose",
                });
                if (fare) remember({ ...q.boarding!, passengers });
                await refresh();
              } else if (await m.save({ ...order, operation: "start" })) {
                set(undefined);
                embedded?.close();
              }
            } catch (e) {
              fail(message(e));
            } finally {
              lock(false);
              embedded?.lock(false);
            }
          }}
        >
          {changed
            ? "Review updated fare"
            : pending
              ? "Check approvals"
              : propose
                ? drivers.some((d) => d.shareSp)
                  ? "Request fare approval"
                  : "Request wagon approval"
                : "Confirm boarding" +
                  (fare && rest ? " · Pay " + rest + " sp" : "")}
        </button>
        <button disabled={checking || m.saving} onClick={() => set(undefined)}>
          Back
        </button>
      </div>
    );
  }
  return (
    <>
      {record.party?.size && !record.party.leading ? (
        <CompanionPassage
          characterId={record.characterId}
          blocked={!!record.blockers.length}
        />
      ) : null}
      {!embedded &&
        board.boats.map((b) => (
          <p key={b.id}>
            <strong>{b.name}</strong> · {b.vessel}
            <br />
            {b.underway ? "Underway" : "Moored at " + label(m, b.port)}
          </p>
        ))}
      {blocked && (
        <p>
          {record.blockers.join(" ") ||
            "Your party leader can book the passage."}
        </p>
      )}
      {!available.length && (
        <p>
          {embedded
            ? "There are no scheduled departures from these docks."
            : board.routes.length
              ? "Travel to a listed port to board."
              : "No public water routes yet."}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {available.map((r) => {
        const end = r.from === here.hexId ? r.to : r.from;
        const suitable = embedded
          ? []
          : boats.filter((b) => r.cleared.includes(b.vessel));
        return (
          <div className="water-option" key={r.id}>
            <strong>To {label(m, end)}</strong>
            <p>
              {r.name} · {r.channel} · {r.miles} mi
            </p>
            {r.service && (
              <>
                <small>
                  {r.service.vessel} · Daily at {r.service.hour}:00 ET ·{" "}
                  {r.service.capacity}{" "}
                  {r.service.capacity === 1 ? "passenger" : "passengers"}
                  {r.service.mounts ? " · Mounts" : ""}
                  {r.service.wagons ? " · Wagons" : ""}
                  {r.channel === "Sea" && r.openSea !== false
                    ? " · Open sea ×1.5"
                    : ""}
                  {r.dangerous ? " · Dangerous waters ×2" : ""}
                </small>
                {proposal?.route === r.id && (
                  <button
                    disabled={blocked || checking || m.saving}
                    onClick={() => preview(end, proposal)}
                  >
                    Review proposed shares
                  </button>
                )}
                <button
                  disabled={blocked || checking || m.saving}
                  className="party-primary"
                  onClick={() => preview(end, { route: r.id })}
                >
                  Preview passage
                </button>
              </>
            )}
            {suitable.map((b) => (
              <button
                key={b.id}
                disabled={blocked || checking || m.saving}
                onClick={() => preview(end, { route: r.id, boat: b.id })}
              >
                Preview with {b.name}
              </button>
            ))}
            {!suitable.length && !r.service && (
              <small>Bring a cleared vessel to this port.</small>
            )}
            <small>Cleared vessels · {r.cleared.join(", ")}</small>
          </div>
        );
      })}
      {!embedded && !!board.routes.length && (
        <details open={!available.length}>
          <summary>All public passages</summary>
          {board.routes.map((r) => (
            <p className="water-option" key={r.id}>
              <strong>{r.name}</strong>
              <br />
              {label(m, r.from)} ↔ {label(m, r.to)}
              <br />
              {r.service
                ? "Daily at " + r.service.hour + ":00 ET"
                : "Private vessels only"}
            </p>
          ))}
        </details>
      )}
    </>
  );
}

const noOverlay = () => {};
export function Docks({
  characterId,
  visit,
  label,
  lock,
  close,
}: {
  characterId: string;
  visit: number;
  label: string;
  lock: (v: boolean) => void;
  close: () => void;
}) {
  const model = useContext(PortContext);
  if (
    !model?.record ||
    model.record.characterId !== characterId ||
    model.record.version !== visit ||
    !model.record.current?.siteId
  )
    return <p role="alert">Check your current port in World.</p>;
  return (
    <section className="dock-menu">
      <h3>{label} · Arrange passage</h3>
      <WaterTravel
        model={model}
        showPassage={noOverlay}
        embedded={{ lock, close }}
      />
    </section>
  );
}
export default function WaterTravel({
  model: m,
  showPassage,
  embedded,
}: Props & PreviewMap) {
  const [board, show] = useState<WaterBoard>();
  const [error, fail] = useState("");
  const [version, reload] = useState(0);
  const id = m.dm ? undefined : m.record?.characterId;
  useEffect(() => {
    let current = true;
    fail("");
    void postSheetAction("world.water", id ? { characterId: id } : {}).then(
      (data) => {
        if (current) show(data);
      },
      (e) => {
        if (current) fail(message(e));
      },
    );
    return () => {
      current = false;
    };
  }, [id, version]);
  const refresh = () => reload((n) => n + 1);
  return (
    <div className="party-panel water-panel">
      {error && <p role="alert">{error}</p>}
      {board ? (
        m.dm ? (
          <Manage model={m} board={board} refresh={refresh} />
        ) : (
          m.record?.current && (
            <Sail
              key={version}
              model={m}
              board={board}
              showPassage={showPassage}
              embedded={embedded}
            />
          )
        )
      ) : (
        !error && <p>Checking passages…</p>
      )}
      <button className="party-refresh" disabled={m.saving} onClick={refresh}>
        Refresh water travel
      </button>
    </div>
  );
}
