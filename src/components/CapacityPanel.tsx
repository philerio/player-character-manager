import { useRef, useState } from "react";
import {
  asFields,
  areaUnits,
  siteLabels,
  defaultMix,
  validMix,
  compatible,
  orchardPolicies,
  defaultOrchardPolicy,
  type OrchardPolicy,
  type Mix,
  type CapacityOrder,
  type CapacitySite,
} from "../../shared/capacity";
import { commodities, minerals, type Mineral } from "../../shared/commodities";
import type { HoldingRecord } from "../../shared/holding";
import { postSheetAction } from "../google-sheets-api";
import { timeLockMessage, type TimeLock } from "../../shared/availability";
import { orchardYield } from "../../shared/harvest";
import { OrchardChoice } from "./OrchardPlan";
import { describeDeposit } from "../../shared/mining";
import { MineStatus } from "./MineAccounts";

function OrchardForm({
  site,
  save,
}: {
  site: CapacitySite;
  save: (order: CapacityOrder) => void;
}) {
  const initial = site.orchardPolicy ?? defaultOrchardPolicy;
  const [policy, choose] = useState<OrchardPolicy>(initial);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (policy !== initial)
          save({ op: "orchardPolicy", id: site.id, policy });
      }}
    >
      <OrchardChoice
        policy={policy}
        choose={choose}
        label={"Use of fruit · " + site.cell}
      />
      <button type="submit" disabled={policy === initial}>
        Save fruit use
      </button>
    </form>
  );
}

const crops = ["cereal", "cotton", "pasture"] as const;
function CropForm({
  site,
  save,
}: {
  site: CapacitySite;
  save: (o: CapacityOrder) => void;
}) {
  const [values, set] = useState(() => crops.map((k) => String(site.mix![k])));
  const [cereal, cotton, pasture] = values.map(Number);
  const mix: Mix = { cereal, cotton, pasture };
  const valid = values.every((v) => v.trim()) && validMix(mix);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) save({ op: "plant", id: site.id, mix });
      }}
    >
      <div className="capacity-crops">
        {crops.map((k, i) => (
          <label key={k}>
            {k[0].toUpperCase() + k.slice(1)} %
            <input
              name={k}
              type="number"
              min={0}
              max={100}
              step={1}
              required
              value={values[i]}
              onChange={(e) =>
                set(values.map((v, j) => (i === j ? e.target.value : v)))
              }
            />
            <small>
              {valid
                ? asFields((areaUnits(site.area) * mix[k]) / 100) + " fields"
                : "—"}
            </small>
          </label>
        ))}
      </div>
      {!valid && (
        <p role="status">
          Total {cereal + cotton + pasture}%. Use whole percentages adding up to
          100.
        </p>
      )}
      <button type="submit" disabled={!valid}>
        Save crop mix
      </button>{" "}
      <button
        type="button"
        onClick={() => set(crops.map((k) => String(defaultMix[k])))}
      >
        Use 60 / 10 / 30
      </button>
    </form>
  );
}

type Props = { data: HoldingRecord; refresh: () => void; lock?: TimeLock };
export function ParcelPlans({
  data,
  cell,
  lock,
  refresh,
}: Props & { cell: string }) {
  const sites = data.capacity?.sites.filter((s) => s.cell === cell) ?? [];
  if (!sites.length || !data.capacity) return null;
  return (
    <CapacityPanel
      key={cell}
      data={{ ...data, capacity: { ...data.capacity, sites } }}
      lock={lock}
      refresh={refresh}
      parcel
    />
  );
}
export function CapacityPanel({
  data,
  refresh,
  lock,
  parcel: single,
}: Props & { parcel?: boolean }) {
  const [busy, setBusy] = useState(false),
    [message, tell] = useState(""),
    [error, warn] = useState("");
  const receipt = useRef<{ key: string; id: string } | undefined>(undefined),
    saving = useRef(false);
  const book = data.capacity;
  const [selected, selectCell] = useState("");
  if (!book) return null;
  const parcel = data.parcels?.find((p) => p.key === selected);
  const vein = parcel?.work.find((p) => p.discovered);
  const known =
    vein?.deposit ??
    book.sites.find((s) => s.kind === "mine" && s.cell === selected)?.deposit;
  const dm = !!data.review;
  const f = book.fields;
  const total = f.cereal + f.cotton + f.pasture + f.orchard + f.idle;
  const mines = book.sites.filter((s) => s.kind === "mine");
  const open = book.provisional.filter((s) => s.matched < s.quantity);
  const goods = book.goods.map((k) => commodities[k].name);
  const revision = book.revision;
  async function save(order: CapacityOrder) {
    if (saving.current) return;
    const payload = {
      territoryId: data.territoryId,
      characterId: data.characterId,
      hexId: data.hexId!,
      revision,
      order,
    };
    const key = JSON.stringify(payload);
    if (receipt.current?.key !== key)
      receipt.current = { key, id: crypto.randomUUID() };
    saving.current = true;
    setBusy(true);
    warn("");
    tell("");
    try {
      await postSheetAction("world.order", {
        ...payload,
        commandId: receipt.current.id,
      });
      receipt.current = undefined;
      tell(
        order.op === "plant"
          ? "Crop mix saved."
          : order.op === "orchardPolicy"
            ? "Fruit use saved."
            : order.op === "deposit" || order.op === "recordVein"
              ? "Mineral and grade saved."
              : order.source === null
                ? "Match removed."
                : "Older record matched.",
      );
      refresh();
    } catch (e) {
      warn(e instanceof Error ? e.message : "Refresh this record and retry.");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="capacity">
      {!single && (
        <>
          <h3>Land capacity</h3>
          <dl className="register-totals">
            <div>
              <dt>Farm fields</dt>
              <dd>{asFields(total)}</dd>
            </div>
            <div>
              <dt>Logging camps</dt>
              <dd>{book.sites.filter((s) => s.kind === "timber").length}</dd>
            </div>
            <div>
              <dt>Built mines</dt>
              <dd>{mines.length}</dd>
            </div>
            <div>
              <dt>Unfinished projects</dt>
              <dd>{book.inProgress}</dd>
            </div>
          </dl>
          {!!total && (
            <p>
              {[
                ["Cereal", f.cereal],
                ["Cotton", f.cotton],
                ["Pasture", f.pasture],
                ["Orchard", f.orchard],
                ["Unassigned", f.idle],
              ]
                .filter(([, n]) => n)
                .map(([label, n]) => label + " " + asFields(Number(n)))
                .join(" · ")}
            </p>
          )}
          <p>
            {goods.length
              ? "Potential goods · " + goods.join(", ")
              : "Confirmed improvements will show their potential goods here."}
          </p>
          {dm && !!data.parcels?.length && (
            <details className="capacity-old">
              <summary>Ore veins · Record or correct a discovery</summary>
              <p>
                Successful surveys roll mineral and quality once. Enter earlier
                findings here. Changes apply to future extraction.
              </p>
              <fieldset disabled={busy || !!lock}>
                <label>
                  Subhex
                  <select
                    value={selected}
                    onChange={(e) => selectCell(e.target.value)}
                  >
                    <option value="">Choose subhex</option>
                    {data.parcels.map((p) => {
                      const v = p.work.find((w) => w.discovered);
                      return (
                        <option key={p.key} value={p.key}>
                          {p.key}
                          {v
                            ? " · " +
                              (v.deposit
                                ? describeDeposit(v.deposit)
                                : "Known vein")
                            : ""}
                        </option>
                      );
                    })}
                  </select>
                </label>
                {parcel && (
                  <form
                    key={JSON.stringify([selected, known])}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const a = new FormData(e.currentTarget);
                      const deposit = {
                        mineral: String(a.get("mineral")) as Mineral,
                        grade: Number(a.get("grade")),
                      };
                      void save(
                        vein
                          ? { op: "deposit", id: vein.id, deposit }
                          : { op: "recordVein", cell: parcel.key, deposit },
                      );
                    }}
                  >
                    <label>
                      Mineral
                      <select
                        required
                        name="mineral"
                        defaultValue={known?.mineral ?? ""}
                      >
                        <option value="" disabled>
                          Choose mineral
                        </option>
                        {Object.entries(minerals).map(([k, n]) => (
                          <option key={k} value={k}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Ore grade (%)
                      <input
                        required
                        type="number"
                        min={1}
                        max={100}
                        name="grade"
                        defaultValue={known?.grade}
                      />
                    </label>
                    <button type="submit">
                      {vein ? "Save mineral and grade" : "Record vein"}
                    </button>
                  </form>
                )}
              </fieldset>
            </details>
          )}
          {open.length > 0 && (
            <details className="capacity-old capacity-provisional">
              <summary>
                Provisional capacity · {open.length}{" "}
                {open.length === 1 ? "record" : "records"}
              </summary>
              <p>
                These older records are separate from confirmed totals.{" "}
                {dm
                  ? "Match duplicates to completed work below."
                  : "The DM can match them to completed work."}
              </p>
              <ul>
                {open.map((s, i) => (
                  <li key={i}>
                    {s.label} ·{" "}
                    {Number(
                      (s.quantity - s.matched).toFixed(2),
                    ).toLocaleString()}{" "}
                    {s.unit}
                    {s.matched > 0 ? " remaining" : ""}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
      {book.sites.length > 0 && (
        <details className="capacity-sites">
          <summary>
            {single
              ? "Improvements and crops"
              : "Completed sites & crop plans · " + book.sites.length}
          </summary>
          <p>
            Eight fields fill one subhex. Crop percentages apply only to
            prepared fields. Dedicated pasture and orchards keep their use.
          </p>
          {lock && <p>{timeLockMessage(lock)}</p>}
          {book.sites.map((site) => {
            const choices = book.provisional.filter(
              (s) =>
                s.id &&
                compatible(site.kind, s.unit) &&
                (s.quantity > s.matched || s.id === site.match),
            );
            const farm =
              site.kind === "pasture" ||
              site.kind === "orchard" ||
              site.kind === "field";
            const matched = choices.find((s) => s.id === site.match);
            return (
              <div className="capacity-site" key={site.id}>
                <strong>
                  {site.cell} ·{" "}
                  {site.mapped ? "Established farmland" : siteLabels[site.kind]}
                </strong>{" "}
                {dm && !site.mapped && <>· {site.area}%</>}
                {farm ? " · " + asFields(areaUnits(site.area)) + " fields" : ""}
                {site.mix && (
                  <p>{crops.map((k) => site.mix![k] + "% " + k).join(" · ")}</p>
                )}
                {site.kind === "orchard" && (
                  <p>
                    {data.harvest?.cropYear != null && (
                      <>
                        Next yield ·{" "}
                        {orchardYield(
                          site.firstCropYear,
                          data.harvest.cropYear,
                        )}
                        % ·{" "}
                      </>
                    )}
                    {
                      orchardPolicies[
                        site.orchardPolicy ?? defaultOrchardPolicy
                      ]
                    }
                  </p>
                )}
                {site.kind === "mine" && (
                  <p>
                    <MineStatus
                      report={data.monthlyAccounts?.next.mines?.find(
                        (m) => m.id === site.id,
                      )}
                      held={data.heldAt != null || !!data.npc}
                    />{" "}
                    {site.deposit
                      ? describeDeposit(site.deposit)
                      : "Mineral and grade awaiting DM review"}
                  </p>
                )}
                {site.editable && (dm || data.heldAt == null) && (
                  <fieldset disabled={busy || !!lock}>
                    {site.kind === "orchard" && (
                      <OrchardForm
                        key={site.orchardPolicy}
                        site={site}
                        save={save}
                      />
                    )}
                    {site.mix && (
                      <details>
                        <summary>Change crop mix</summary>
                        <CropForm
                          key={JSON.stringify(site.mix)}
                          site={site}
                          save={save}
                        />
                      </details>
                    )}
                    {dm && (site.match || choices.length > 0) && (
                      <details>
                        <summary>
                          {site.match
                            ? "Matched record · " +
                              (matched?.label ?? "Check link")
                            : "Match older record"}
                        </summary>
                        {site.match ? (
                          <button
                            type="button"
                            onClick={() =>
                              void save({
                                op: "match",
                                id: site.id,
                                source: null,
                              })
                            }
                          >
                            Remove match
                          </button>
                        ) : (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              const a = new FormData(e.currentTarget);
                              void save({
                                op: "match",
                                id: site.id,
                                source: String(a.get("source")),
                              });
                            }}
                          >
                            <label>
                              Same improvement as
                              <select name="source" required defaultValue="">
                                <option value="" disabled>
                                  Choose older record
                                </option>
                                {choices.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.label} · {s.quantity} {s.unit}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <p>
                              One matching asset or the overlapping field area
                              will leave the provisional list. Confirmed land
                              stays the same.
                            </p>
                            <button type="submit">Confirm match</button>
                          </form>
                        )}
                      </details>
                    )}
                  </fieldset>
                )}
              </div>
            );
          })}
          {error && <p role="alert">{error}</p>}
          {message && <p role="status">{message}</p>}
        </details>
      )}
      {!single && (
        <details className="capacity-catalog">
          <summary>Commodities & units</summary>
          <p>
            One person-day feeds one resident for a day. Other goods use pounds.
            See Monthly accounts for mine crews, stock and income.
          </p>
          <table>
            <thead>
              <tr>
                <th>Good</th>
                <th>Source</th>
                <th>Unit</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(commodities).map(([id, g]) => (
                <tr key={id}>
                  <td>{g.name}</td>
                  <td>{g.source}</td>
                  <td>{g.unit}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </section>
  );
}
