import { useEffect, useState } from "react";
import { rateLabel } from "../../shared/hospitality";
import { PassageApproval } from "./PassageApproval";
import { purseValueInCopper } from "../../shared/coins";
import { groundRate, transportRows } from "../../shared/travelRates";
import {
  freightFor,
  lotWeight,
  lotStep,
  material,
  validAmount,
  type Parcel,
} from "../../shared/stores";

import type { CoinBalances } from "../../shared/coins";
import {
  coinCount,
  denominations,
  wagonLimit,
  type TransportChange,
  type Hold,
  type TransportBoard,
  type Wagon,
} from "../../shared/transport";
import { postSheetAction } from "../google-sheets-api";
import type { PresenceModel } from "./WorldPresence";
import "./Transport.css";

const fmt = (n: number) => n.toLocaleString("en-US") + " cn";
const money = (b: CoinBalances) =>
  denominations
    .filter((c) => b[c])
    .map((c) => b[c] + " " + c)
    .join(" · ") || "No coins";
type Save = (change: TransportChange) => void;
function Cargo({
  w,
  b,
  save,
}: {
  w: Wagon | Hold;
  b: TransportBoard;
  save: Save;
}) {
  const [loading, direction] = useState(true);
  const [id, pick] = useState("");
  const [qty, setQty] = useState("1");
  const [coins, enter] = useState<CoinBalances>({ pp: 0, gp: 0, sp: 0, cp: 0 });
  const from = loading ? b.balance : w.balance!;
  const list = loading ? b.gear : w.cargo!;
  const item = list.find((i) => i.id === id);
  const amount = Number(qty);
  const valid = item
    ? item.weight !== null &&
      Number.isSafeInteger(amount) &&
      amount > 0 &&
      amount <= item.quantity
    : b.opened &&
      coinCount(coins) > 0 &&
      denominations.every(
        (c) =>
          Number.isSafeInteger(coins[c]) &&
          coins[c] >= 0 &&
          coins[c] <= from[c],
      );
  const delta = item
    ? ((item.weight ?? 0) * amount) / item.quantity
    : coinCount(coins);
  const after = w.used! + (loading ? delta : -delta);
  const operation = loading ? "load" : "unload";
  const limit = "limit" in w ? w.limit : wagonLimit;
  const label = "limit" in w ? (w.ship ? "ship" : "saddlebags") : "wagon";
  return (
    <div className="cargo-transfer">
      <div className="cargo-tabs">
        {[true, false].map((v) => (
          <button
            key={String(v)}
            aria-pressed={loading === v}
            onClick={() => {
              direction(v);
              pick("");
              setQty("1");
              enter({ pp: 0, gp: 0, sp: 0, cp: 0 });
            }}
          >
            {v ? "Load" : "Unload"}
          </button>
        ))}
      </div>
      <label>
        {loading ? "Coins or gear from your PC" : "Coins or gear from " + label}
        <select
          value={id}
          onChange={(e) => {
            pick(e.target.value);
            setQty("1");
          }}
        >
          <option value="">Coins · {money(from)}</option>
          {list.map((i, index) => (
            <option value={i.id} key={i.id}>
              {index + 1}. {i.quantity} × {i.name}
              {i.contents ? " + " + i.contents + " inside" : ""} ·{" "}
              {i.weight === null ? "weight needed" : fmt(i.weight)}
            </option>
          ))}
        </select>
      </label>
      {item ? (
        <>
          {item.divisible && (
            <label>
              Quantity
              <input
                type="number"
                min={1}
                max={item.quantity}
                value={qty}
                onChange={(e) => setQty(e.target.value)}
              />
            </label>
          )}
          {item.weight === null ? (
            <small>Enter the missing weights in Gear first.</small>
          ) : (
            <small>
              {item.contents ? "Includes all contents. " : ""}Item notes travel
              with the item.
            </small>
          )}
        </>
      ) : (
        <>
          {b.opened ? (
            <div className="cargo-coins">
              {denominations.map((c) => (
                <label key={c}>
                  {c}
                  <input
                    type="number"
                    min={0}
                    max={from[c]}
                    inputMode="numeric"
                    placeholder="0"
                    value={coins[c] || ""}
                    onChange={(e) =>
                      enter({ ...coins, [c]: Number(e.target.value) })
                    }
                  />
                </label>
              ))}
            </div>
          ) : (
            <p>Open Wallet first to use the available purse.</p>
          )}
        </>
      )}
      {loading && <small>Move worn items from Equipment.</small>}
      {valid && (
        <p>
          After transfer · {fmt(after)} in {label}
          <br />
          {after > limit
            ? "Over capacity by " + fmt(after - limit)
            : fmt(limit - after) + " free"}
        </p>
      )}
      <button
        className="party-primary cargo-confirm"
        disabled={!valid || after > limit || after < 0}
        onClick={() => {
          const contents = item
            ? { item: item.id, quantity: amount }
            : { coins };
          save(
            "limit" in w
              ? {
                  operation: loading ? "pack" : "unpack",
                  hold: w.id,
                  ...contents,
                }
              : { operation, wagon: w.id, ...contents },
          );
        }}
      >
        {loading
          ? "Load " + label
          : item
            ? "Unload to Gear"
            : "Unload to purse"}
      </button>
    </div>
  );
}
function WagonTrip({
  w,
  b,
  save,
}: {
  w: Wagon;
  b: TransportBoard;
  save: Save;
}) {
  if (!w.owner || (!w.here && !w.nearby)) return null;
  const hitched = b.choice.mode === "Drive" && b.choice.wagon === w.id;
  const teams = b.animals.filter(
    (a) => a.breed === "Draft horse" && a.here && a.quantity === 1,
  );
  return (
    <div className="party-row">
      <span>{w.name}</span>
      {hitched ? (
        <button
          onClick={() =>
            save({ operation: "select", choice: { mode: "Foot" } })
          }
        >
          Park wagon &amp; horse
        </button>
      ) : teams.length ? (
        teams.map((a) => (
          <button
            key={a.id}
            onClick={() =>
              save({
                operation: "select",
                choice: { mode: "Drive", wagon: w.id, team: [a.id] },
              })
            }
          >
            Attach &amp; drive · {a.name}
          </button>
        ))
      ) : (
        <small>Needs a draft horse</small>
      )}
    </div>
  );
}
function WagonCard({
  b,
  w,
  save,
}: {
  b: TransportBoard;
  w: Wagon;
  save: Save;
}) {
  const [newName, edit] = useState(w.name),
    [pc, name] = useState("");
  const hitched = b.choice.mode === "Drive" && b.choice.wagon === w.id;
  const teams = b.animals.filter(
    (a) => a.breed === "Draft horse" && a.here !== false,
  );
  return (
    <section className="wagon-card">
      <strong>{w.name}</strong>
      <small>
        {w.owner
          ? "Your wagon · " + (hitched ? "Attached · Driving" : w.location)
          : "Shared by " + w.driver}{" "}
        {w.here ? " · Here" : ""}
      </small>
      {w.owner &&
        !b.travelling &&
        (w.here || w.nearby) &&
        (hitched ? (
          <button
            onClick={() =>
              save({ operation: "select", choice: { mode: "Foot" } })
            }
          >
            Park wagon and horse
          </button>
        ) : teams.length ? (
          teams.map((a, i) => (
            <button
              key={a.id}
              onClick={() =>
                save({
                  operation: "select",
                  choice: { mode: "Drive", wagon: w.id, team: [a.id] },
                })
              }
            >
              Attach &amp; drive · {a.name}
              {teams.length > 1 ? " " + (i + 1) : ""}
            </button>
          ))
        ) : (
          <small>A draft horse is required to drive.</small>
        ))}
      {w.used !== undefined && (
        <>
          <meter
            min="0"
            max={wagonLimit}
            value={w.used}
            aria-label="Wagon load"
          />
          <small>
            {fmt(w.used)} of 15,000 · {fmt(wagonLimit - w.used)} free
          </small>
          <p>{money(w.balance!)}</p>
          <strong>Inventory</strong>
          {!w.cargo?.length && <small>No gear stored.</small>}
          {w.cargo?.map((i) => (
            <small key={i.id}>
              {i.quantity} × {i.name}
              {i.contents ? " + contents" : ""} · {fmt(i.weight!)}
            </small>
          ))}
        </>
      )}
      {w.here ? (
        <details>
          <summary>Move coins &amp; gear</summary>
          <Cargo b={b} w={w} save={save} />
        </details>
      ) : w.nearby ? (
        <button onClick={() => save({ operation: "bringWagon", wagon: w.id })}>
          Bring wagon here for loading
        </button>
      ) : (
        <p>Meet the wagon to handle cargo.</p>
      )}
      {w.owner && (
        <>
          <details>
            <summary>Manage wagon access</summary>
            <p>
              Anyone you grant access can take any cargo when together. Only you
              can dispatch this wagon.
            </p>
            {w.grants.map((g) => (
              <div key={g.token} className="party-row">
                <span>{g.name}</span>
                <button
                  onClick={() =>
                    save({ operation: "revoke", wagon: w.id, token: g.token })
                  }
                >
                  Revoke
                </button>
              </div>
            ))}
            <label>
              Exact PC name
              <input
                value={pc}
                onChange={(e) => name(e.target.value)}
                maxLength={120}
              />
            </label>
            <button
              disabled={!pc.trim()}
              onClick={() =>
                save({ operation: "grant", name: pc, wagon: w.id })
              }
            >
              Grant cargo access
            </button>
            <label>
              Wagon name
              <input
                maxLength={64}
                value={newName}
                onChange={(e) => edit(e.target.value)}
              />
            </label>
            <button
              disabled={!newName.trim() || newName === w.name}
              onClick={() =>
                save({ operation: "rename", wagon: w.id, name: newName })
              }
            >
              Rename
            </button>
          </details>
          <details>
            <summary>Recent activity</summary>
            {w.history?.map((h, i) => (
              <p key={i}>
                {h.detail}
                <small>
                  {h.name} · {new Date(h.at).toLocaleString()}
                </small>
              </p>
            ))}
          </details>
        </>
      )}
    </section>
  );
}
function HoldCard({ b, w, save }: { b: TransportBoard; w: Hold; save: Save }) {
  return (
    <div className="pack-store">
      <strong>{w.name}</strong>
      <small>
        {w.ship && w.location + " · "}
        {money(w.balance!)} · {fmt(w.used!)} loaded
      </small>
      <strong>Inventory</strong>
      {!w.cargo?.length && <small>No gear stored.</small>}
      {w.cargo?.map((i) => (
        <small key={i.id}>
          {i.quantity} × {i.name}
          {i.contents ? " + contents" : ""}
        </small>
      ))}
      {w.here && !b.travelling ? (
        <details>
          <summary>Move coins &amp; gear</summary>
          <Cargo b={b} w={w} save={save} />
        </details>
      ) : (
        <small>
          {b.travelling
            ? "Unload at your next stop."
            : w.ship
              ? "Meet your ship to handle cargo."
              : "Collect this mount to handle cargo."}
        </small>
      )}
    </div>
  );
}
function Tack({
  t,
  mount,
  save,
}: {
  t: NonNullable<TransportBoard["tack"]>[number];
  mount: string;
  save: Save;
}) {
  return (
    <button onClick={() => save({ operation: "fit", mount, item: t.id })}>
      {t.mount ? "Remove " : "Equip "}
      {t.name}
    </button>
  );
}
function Modes({
  b,
  save,
  planning,
}: {
  b: TransportBoard;
  save: Save;
  planning: boolean;
}) {
  const { choice, request } = b;
  const [pounds, weigh] = useState("");
  const weightLb = b.weightLb ?? Number(pounds);
  const canRide =
    Number.isSafeInteger(weightLb) && weightLb > 0 && weightLb <= 9999;
  const riderDetails = b.weightLb ? {} : { weightLb };
  const animals = planning
    ? b.animals.filter((a) => a.here || a.boarding?.nearby)
    : b.animals;
  const draft = choice;
  const animal =
    draft.mode === "Foot"
      ? undefined
      : animals.find(
          (a) =>
            a.id === (draft.mode === "Drive" ? draft.team[0] : draft.mount),
        );
  const rider = draft.mode === "Ride";
  const total =
    (animal?.pack ?? 0) + (rider ? (b.weightLb ?? 0) * 10 + b.personal : 0);
  const missing = animal?.missing || (rider && (b.missing || !b.weightLb));
  const over = !!animal && total > animal.maximum;
  const pace =
    animal && groundRate({ mode: animal.breed, load: total }, "Normal");
  const wagon = b.wagons.find(
    (w) => choice.mode === "Drive" && w.id === choice.wagon,
  );
  return (
    <>
      {planning && choice.mode === "Foot" && animals.length > 0 && (
        <strong>On foot</strong>
      )}
      {!b.weightLb &&
        !b.travelling &&
        animals.some((a) => a.here || a.boarding?.nearby) && (
          <label className="rider-weight">
            Rider weight (lb)
            <input
              type="number"
              min="1"
              max="9999"
              step="1"
              inputMode="numeric"
              placeholder="Required to ride"
              value={pounds}
              onChange={(e) => weigh(e.target.value)}
            />
            <small>Saved to your sheet when you ride.</small>
          </label>
        )}
      {request?.passage && <PassageApproval board={b} save={save} />}
      {request && !request.passage && wagon && (
        <div className="party-invite">
          <strong>
            {request.leader} · {request.label}
          </strong>
          <p>{request.path.join(" → ")}</p>
          <p>
            {wagon.name} ·{" "}
            {request.approved
              ? "Approved for this leg only."
              : "Your approval is needed for this leg."}
          </p>
          <button
            className="party-primary"
            onClick={() =>
              save({
                operation: request.approved ? "decline" : "approve",
                signature: request.signature,
              })
            }
          >
            {request.approved ? "Withdraw approval" : "Approve wagon trip"}
          </button>
        </div>
      )}
      {animals.map((a, i) => {
        const riding = choice.mode === "Ride" && choice.mount === a.id;
        const hitched = choice.mode === "Drive" && choice.team.includes(a.id);
        const led = choice.mode === "Lead" && choice.mount === a.id;
        const packs = b.holds?.filter((w) => w.mount === a.id) ?? [];
        const tack = b.tack?.filter((t) => !t.mount || t.mount === a.id) ?? [];
        const canEquip = !b.travelling && a.here !== false && a.quantity === 1;
        return (
          <section className="wagon-card" key={a.id}>
            <strong>
              {animals.length > 1 && i + 1 + ". "}
              {a.name}
            </strong>
            <small>
              {riding
                ? "Attached · Riding"
                : hitched
                  ? "Hitched"
                  : led
                    ? "Leading"
                    : a.boarding
                      ? "Boarded · " + a.boarding.label
                      : a.location
                        ? "Parked · " + a.location
                        : "Available"}{" "}
              {riding && pace && "milesPerDay" in pace
                ? " · " + pace.milesPerDay + " mi/day on normal ground"
                : !planning
                  ? " · " + fmt(a.maximum - a.pack) + " free before rider"
                  : ""}
            </small>
            {riding && !missing && total > a.normal && (
              <small>
                {over ? "Overloaded" : "Half speed"} · Unload{" "}
                {fmt(total - a.normal)} for full speed
              </small>
            )}
            {a.boarding && (
              <>
                <small>
                  Paid through {a.boarding.through} ·{" "}
                  {a.boarding.due
                    ? rateLabel(a.boarding.due) + " due at pickup"
                    : "No fees due"}
                </small>
                {a.boarding.nearby && !b.travelling ? (
                  <>
                    {" "}
                    <div className="mount-actions">
                      <button
                        className="party-primary"
                        disabled={
                          a.boarding.due >
                            purseValueInCopper(b.available ?? b.balance) ||
                          !canRide
                        }
                        onClick={() =>
                          save({
                            operation: "pickup",
                            mount: a.id,
                            ride: true,
                            ...riderDetails,
                          })
                        }
                      >
                        {a.boarding.due
                          ? "Pay " + rateLabel(a.boarding.due) + " & ride"
                          : "Collect, attach & ride"}
                      </button>
                      <button
                        disabled={
                          a.boarding.due >
                          purseValueInCopper(b.available ?? b.balance)
                        }
                        onClick={() =>
                          save({ operation: "pickup", mount: a.id })
                        }
                      >
                        {a.boarding.due
                          ? "Pay " + rateLabel(a.boarding.due) + " & collect"
                          : "Collect mount"}
                      </button>
                    </div>
                    {a.boarding.due >
                      purseValueInCopper(b.available ?? b.balance) && (
                      <small>Insufficient purse funds.</small>
                    )}
                  </>
                ) : (
                  <small>Return to this regional hex to collect.</small>
                )}
              </>
            )}
            {canEquip && !hitched && (
              <div className="mount-actions">
                {!riding && (
                  <button
                    disabled={!canRide}
                    className="party-primary"
                    onClick={() =>
                      save({
                        operation: "select",
                        choice: { mode: "Ride", mount: a.id },
                        ...riderDetails,
                      })
                    }
                  >
                    Attach &amp; ride
                  </button>
                )}
                {!led && (
                  <button
                    onClick={() =>
                      save({
                        operation: "select",
                        choice: { mode: "Lead", mount: a.id },
                      })
                    }
                  >
                    Lead
                  </button>
                )}
                {!a.location && (
                  <button
                    onClick={() => save({ operation: "park", mount: a.id })}
                  >
                    {riding ? "Detach & park" : "Park here"}
                  </button>
                )}
              </div>
            )}
            {!planning &&
              packs.map((w) => <HoldCard key={w.id} b={b} w={w} save={save} />)}
            {!planning && canEquip && tack.length > 0 && (
              <div className="mount-tack">
                {tack.map((t) => (
                  <Tack key={t.id} t={t} mount={a.id} save={save} />
                ))}
              </div>
            )}
            {!planning &&
              !packs.length &&
              !tack.some((t) => /saddle bags/i.test(t.name)) && (
                <small>Saddlebags available at stables.</small>
              )}
          </section>
        );
      })}
      {animal && !planning && (
        <>
          <small>
            {animal.breed} · Packs {fmt(animal.pack)}
            {rider &&
              " · Rider " +
                (b.weightLb ? b.weightLb + " lb" : "weight needed") +
                " · Gear and purse " +
                fmt(b.personal)}
          </small>
          {missing ? (
            <p>
              {rider && !b.weightLb
                ? "Edit your sheet to enter body weight in pounds."
                : "Check missing gear weights and open Wallet."}
            </p>
          ) : (
            <p>
              {fmt(total)} ·{" "}
              {over
                ? "Overloaded"
                : total > animal.normal
                  ? "Half speed"
                  : "Full speed"}
            </p>
          )}
          <small>
            Full through {fmt(animal.normal)} · Limit {fmt(animal.maximum)}
          </small>
          {!missing &&
            pace &&
            "milesPerDay" in pace &&
            draft.mode !== "Lead" && (
              <small>
                {draft.mode === "Drive"
                  ? Math.min(pace.milesPerDay, transportRows.Wagon[0])
                  : pace.milesPerDay}{" "}
                mi/day on normal ground before party limits
              </small>
            )}
        </>
      )}
      {b.travelling && <small>Change transport at the next stop.</small>}
    </>
  );
}
function ParcelCard({
  p,
  b,
  save,
}: {
  p: Parcel;
  b: TransportBoard;
  save: Save;
}) {
  const [qty, set] = useState(String(p.amount)),
    [dest, to] = useState("carried"),
    [hub, pick] = useState(""),
    [location, name] = useState("");
  const n = Number(qty),
    route = p.routes.find((r) => r.hub === hub);
  const weight = n * lotWeight(p.good) * 20;
  const wagon = b.wagons.find((w) => w.id === dest);
  const ok =
    n > 0 &&
    n <= p.amount &&
    validAmount(p.good, n) &&
    (!wagon || weight + (wagon.used ?? 0) <= wagonLimit);
  return (
    <section className="wagon-card">
      <strong>{material(p, p.amount)}</strong>
      <small>
        From {p.from} · {p.hub} · {p.location}
      </small>
      {p.note && <p>{p.note}</p>}
      {p.arrival ? (
        <p>In transit · Arrives {p.arrival}</p>
      ) : (
        <>
          {p.here ? (
            <>
              <label>
                Collect
                <input
                  type="number"
                  step={lotStep(p.good)}
                  min={lotStep(p.good)}
                  max={p.amount}
                  value={qty}
                  onChange={(e) => set(e.target.value)}
                />
              </label>
              <label>
                Carry in
                <select value={dest} onChange={(e) => to(e.target.value)}>
                  <option value="carried">Personal gear</option>
                  {b.wagons
                    .filter((w) => w.here)
                    .map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name} · {fmt(wagonLimit - w.used!)} free
                      </option>
                    ))}
                  {b.saddlebags?.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="party-primary"
                disabled={!ok}
                onClick={() =>
                  save({
                    operation: "collect",
                    parcel: p.id,
                    amount: n,
                    destination: dest,
                  })
                }
              >
                Collect · {fmt(weight)}
              </button>
            </>
          ) : (
            <p>Pick up in {p.hub}.</p>
          )}
          {p.routes.length > 0 && (
            <>
              <label>
                Arrange delivery
                <select value={hub} onChange={(e) => pick(e.target.value)}>
                  <option value="">Choose a town, city or keep</option>
                  {p.routes.map((r) => (
                    <option key={r.hub} value={r.hub}>
                      {r.name} · {r.hub}
                    </option>
                  ))}
                </select>
              </label>
              {route && (
                <>
                  <label>
                    Delivery location
                    <input
                      value={location}
                      maxLength={100}
                      placeholder="Warehouse, stable or address"
                      onChange={(e) => name(e.target.value)}
                    />
                  </label>
                  <small>
                    {route.via} ·{" "}
                    {Math.max(
                      0,
                      Math.ceil(route.days - 1e-9) +
                        Math.ceil((p.amount * lotWeight(p.good)) / route.room) -
                        1,
                    )}{" "}
                    travel days · {freightFor(route, p.good, p.amount)} cp
                    freight. Arrange payment between yourselves.
                  </small>
                  <button
                    disabled={!location.trim()}
                    onClick={() =>
                      save({
                        operation: "deliver",
                        parcel: p.id,
                        hub,
                        location,
                        days: route.days,
                        freight: freightFor(route, p.good, p.amount),
                      })
                    }
                  >
                    Send remaining goods
                  </button>
                </>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
export default function Transport({
  model: m,
  characterId,
  onChanged,
  planning = false,
  onTripBlocked,
}: {
  model?: PresenceModel;
  characterId?: string;
  onChanged?: () => void;
  planning?: boolean;
  onTripBlocked?: (blocked: boolean) => void;
}) {
  const [b, show] = useState<TransportBoard>(),
    [pending, set] = useState(false),
    [error, fail] = useState(""),
    [status, notify] = useState(""),
    [rev, refresh] = useState(0);
  const id = characterId ?? m!.record!.characterId;
  const tripBlocked = pending || !!error || !b;
  useEffect(() => {
    onTripBlocked?.(tripBlocked);
    return () => onTripBlocked?.(false);
  }, [onTripBlocked, tripBlocked]);
  useEffect(() => {
    const reload = (e: Event) => {
      if ((e as CustomEvent).detail === id) refresh((v) => v + 1);
    };
    window.addEventListener("pcm-wallet-changed", reload);
    return () => window.removeEventListener("pcm-wallet-changed", reload);
  }, [id]);
  useEffect(() => {
    let active = true;
    show((v) => (v?.characterId === id ? v : undefined));
    postSheetAction("world.transport", { characterId: id })
      .then((v) => {
        if (active && v.characterId === id) show(v);
      })
      .catch((e) => {
        if (active) fail(e instanceof Error ? e.message : "Refresh transport.");
      });
    return () => {
      active = false;
    };
  }, [id, rev, m?.record?.version, m?.record?.party?.stamp]);
  async function save(action: TransportChange) {
    if (!b || pending) return;
    set(true);
    fail("");
    notify("");
    try {
      await postSheetAction("world.transport.change", {
        ...action,
        characterId: id,
        stamp: b.stamp,
      });
      if (planning)
        show(await postSheetAction("world.transport", { characterId: id }));
      window.dispatchEvent(new Event("pcm-travel-changed"));
      if (
        [
          "load",
          "unload",
          "pack",
          "unpack",
          "fit",
          "pickup",
          "select",
        ].includes(action.operation)
      )
        onChanged?.();
      if (
        [
          "select",
          "park",
          "fit",
          "pickup",
          "pack",
          "unpack",
          "load",
          "unload",
        ].includes(action.operation)
      )
        window.dispatchEvent(
          new CustomEvent("pcm-wallet-changed", { detail: id }),
        );
      notify(
        (action.operation === "approve" || action.operation === "decline") &&
          b.request?.passage
          ? "Passage response saved."
          : action.operation === "pickup"
            ? action.ride
              ? "Collected and riding."
              : "Mount collected."
            : action.operation === "collect"
              ? "Goods collected."
              : action.operation === "deliver"
                ? "Delivery arranged."
                : action.operation === "park"
                  ? "Parked here."
                  : action.operation === "select"
                    ? action.choice.mode === "Ride"
                      ? "Riding."
                      : action.choice.mode === "Drive"
                        ? "Wagon hitched."
                        : action.choice.mode === "Lead"
                          ? "Leading mount."
                          : "On foot."
                    : action.operation === "fit"
                      ? "Tack updated."
                      : action.operation === "pack" ||
                          action.operation === "unpack" ||
                          action.operation === "load" ||
                          action.operation === "unload"
                        ? "Cargo transferred."
                        : "Wagon updated.",
      );
    } catch (e) {
      fail(e instanceof Error ? e.message : "Refresh transport.");
    } finally {
      refresh((v) => v + 1);
      set(false);
    }
  }
  const blocked = !!m?.record?.blockers.length;
  if (
    planning &&
    b &&
    !error &&
    !b.animals.some((a) => a.here || a.boarding?.nearby) &&
    !b.wagons.some((w) => w.here || w.nearby) &&
    !b.request
  )
    return <small>On foot</small>;
  return (
    <div className="party-panel transport-panel">
      {error && (
        <button
          className="party-refresh"
          disabled={pending}
          onClick={() => {
            fail("");
            notify("");
            refresh((v) => v + 1);
          }}
        >
          Refresh transport
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      {!planning && !error && status && <p role="status">{status}</p>}
      {!b && !error && <small>Checking equipment…</small>}
      {b && (
        <fieldset key={b.stamp} disabled={pending || blocked || m?.dm}>
          {blocked && <p>{m?.record?.blockers.join(" ")}</p>}
          {!planning &&
            !b.animals.length &&
            !b.wagons.length &&
            !b.holds?.length && (
              <p>
                No mounts or vehicles. Visit a stable to buy a horse or wagon.
              </p>
            )}
          {!planning && !!b.parcels?.length && (
            <>
              <h4>Goods for you</h4>
              {b.parcels.map((p) => (
                <ParcelCard key={p.id} b={b} p={p} save={save} />
              ))}
            </>
          )}
          <Modes b={b} save={save} planning={planning} />
          {b.wagons.map((w) =>
            planning ? (
              <WagonTrip key={w.id} b={b} w={w} save={save} />
            ) : (
              <WagonCard key={w.id} b={b} w={w} save={save} />
            ),
          )}
          {!planning &&
            b.holds
              ?.filter((w) => w.ship)
              .map((w) => <HoldCard key={w.id} w={w} b={b} save={save} />)}
        </fieldset>
      )}
    </div>
  );
}
