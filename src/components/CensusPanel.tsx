import { useEffect, useRef, useState } from "react";
import type { CensusOrder } from "../../shared/census";
import type { HoldingRecord } from "../../shared/holding";
import type { LegacyTerritory } from "../../shared/legacyScouting";
import { postSheetAction } from "../google-sheets-api";
import { PopulationGroups } from "./PopulationGroups";

export function PopulationSummary({ data }: { data: HoldingRecord }) {
  const w = data.workforce;
  if (!w) return null;
  return (
    <section className="register-work">
      <h3>Population & workforce</h3>
      <dl className="register-totals">
        <div>
          <dt>Taxable residents</dt>
          <dd>{w.taxable?.toLocaleString() ?? "Unknown"}</dd>
        </div>
        <div>
          <dt>Labor force</dt>
          <dd>{w.labor.toLocaleString()}</dd>
        </div>
        <div>
          <dt>Assigned</dt>
          <dd>
            {(w.farmland + w.projects + (w.miners ?? 0)).toLocaleString()}
          </dd>
        </div>
        <div>
          <dt>Available</dt>
          <dd>{w.available.toLocaleString()}</dd>
        </div>
      </dl>
      <p>
        One worker per two taxable residents.{" "}
        {w.residents !== undefined &&
          w.controlled < w.residents &&
          "Control limited to " +
            w.controlled.toLocaleString() +
            " residents. "}
        {w.farmland > 0 && w.farmland + " assigned to farmland. "}
        {!!w.miners && w.miners + " assigned to mines. "}
        {w.projects > 0 && w.projects + " assigned to projects."}
      </p>
      {(w.pending || w.taxable === undefined) && (
        <p>
          Only confirmed taxable counts contribute. The DM can review missing
          figures.
        </p>
      )}
      {w.shortfall > 0 && (
        <p role="status">
          Crews exceed the workforce by {w.shortfall}. Existing assignments
          continue. New labor is unavailable until the shortfall clears.
        </p>
      )}
    </section>
  );
}
type Props = {
  data: HoldingRecord;
  holdings: LegacyTerritory[];
  cell: string;
  select: (key: string) => void;
  refresh: () => void;
};
const display = (n?: number) => n?.toLocaleString() ?? "Unknown";
export function CensusPanel({ data, holdings, cell, select, refresh }: Props) {
  const p = data.parcels.find((p) => p.key === cell)!;
  const review = data.review!,
    v = p.count,
    detail = p.review!.census!;
  const [mode, choose] = useState("count");
  const [target, changeTarget] = useState(data.territoryId);
  const [other, load] = useState<HoldingRecord>();
  const [busy, lock] = useState(false);
  const [message, tell] = useState("");
  const [error, warn] = useState("");
  const [source, pick] = useState("current");
  const submitted = useRef<{ key: string; id: string } | undefined>(undefined);
  const pending = useRef(false);
  const here = data.territoryId === target;
  const dest = here ? data : other?.territoryId === target ? other : undefined;
  // The economy overview brings up a single register without loading the
  // World inventory. Fetch destinations only if the DM chooses to move people.
  const [destinations, setDestinations] = useState<LegacyTerritory[]>([]);
  const choices = (holdings.length ? holdings : destinations).filter(
    (h) => h.controlled && h.hexId,
  );
  useEffect(() => {
    if (mode !== "move" || holdings.length) return;
    let live = true;
    postSheetAction("world.legacy", {})
      .then((result) => {
        if (live) setDestinations(result.territories);
      })
      .catch(() => {
        if (live) warn("Couldn’t load receiving holdings. Choose Move again.");
      });
    return () => {
      live = false;
    };
  }, [mode, holdings.length]);
  useEffect(() => {
    if (here || mode !== "move") return;
    let live = true;
    load(undefined);
    postSheetAction("world.holdingReview", { territoryId: target })
      .then((r) => {
        if (live && r.controlled && r.review) load(r);
      })
      .catch(() => {
        if (live) warn("Unable to check the destination. Choose it again.");
      });
    return () => {
      live = false;
    };
  }, [here, target, mode]);
  async function submit(order: CensusOrder) {
    if (pending.current) return;
    pending.current = true;
    lock(true);
    warn("");
    tell("");
    const payload = {
      territoryId: data.territoryId,
      characterId: data.characterId,
      hexId: data.hexId!,
      revision: review.revision!,
      order,
    };
    const key = JSON.stringify(payload);
    if (submitted.current?.key !== key)
      submitted.current = { key, id: crypto.randomUUID() };
    try {
      await postSheetAction("world.order", {
        ...payload,
        commandId: submitted.current.id,
      });
      submitted.current = undefined;
      pick("current");
      choose("count");
      changeTarget(data.territoryId);
      tell(order.op === "growth" ? "Growth rate saved." : "Census saved.");
      refresh();
    } catch (e) {
      warn(
        e instanceof Error
          ? e.message
          : "Refresh and check the census before retrying.",
      );
    } finally {
      pending.current = false;
      lock(false);
    }
  }
  const uploaded = detail.incoming ?? p.review?.residents;
  const start =
    source === "incoming"
      ? uploaded
      : source === "legacy"
        ? p.legacy?.residents
        : v?.residents;
  const startTax =
    source === "incoming"
      ? detail.incomingTaxable
      : source === "legacy"
        ? p.review?.legacyTaxable
        : v?.taxable;
  const rows =
    dest?.parcels.filter(
      (i) => i.count?.residents !== undefined && (!here || i.key !== cell),
    ) ?? [];
  return (
    <details className="census-panel">
      <summary>
        Manage census · {review.basisPoints! / 100}% annual growth
      </summary>
      <p>
        Private counts cover all recorded subhexes, including hidden
        settlements. Only known or confirmed residents can supply workers.
      </p>
      <fieldset disabled={busy}>
        <label>
          Action
          <select
            value={mode}
            onChange={(e) => {
              choose(e.target.value);
              pick("current");
              warn("");
              tell("");
            }}
          >
            <option value="count">Review or correct counts</option>
            <option value="change">Record a gain or loss</option>
            <option value="move">Move residents</option>
            <option value="growth">Set annual growth</option>
          </select>
        </label>
        {mode === "growth" ? (
          <form
            key={review.basisPoints}
            onSubmit={(e) => {
              e.preventDefault();
              void submit({
                op: "growth",
                basisPoints: Math.round(
                  Number(new FormData(e.currentTarget).get("rate")) * 100,
                ),
              });
            }}
          >
            <label>
              Annual rate (%)
              <input
                type="number"
                required
                name="rate"
                min="-100"
                max="100"
                step="0.01"
                defaultValue={review.basisPoints! / 100}
              />
            </label>
            <p>
              Applied in twelfths at month end. Fractions carry forward. Set
              zero to pause growth.
            </p>
            <button type="submit">Save growth rate</button>
          </form>
        ) : (
          <>
            <label>
              Subhex
              <select
                value={cell}
                onChange={(e) => {
                  select(e.target.value);
                  pick("current");
                  warn("");
                  tell("");
                }}
              >
                {data.parcels.map((r) => (
                  <option value={r.key} key={r.key}>
                    {r.key} ·{" "}
                    {r.review?.sites[0]?.name ||
                      r.legacy?.settlement ||
                      display(r.count?.residents)}
                    {r.review?.census?.conflict ? " · Check" : ""}
                  </option>
                ))}
              </select>
            </label>
            <p>
              Current {display(v?.residents)} · Taxable {display(v?.taxable)} ·{" "}
              {detail.visible ? "Known or confirmed" : "Hidden from owner"}
            </p>
            <p>
              Legacy {display(p.legacy?.residents)} · Legacy taxable{" "}
              {display(p.review?.legacyTaxable)} · Uploaded {display(uploaded)}{" "}
              · Uploaded taxable {display(detail.incomingTaxable)}
            </p>
            {p.review?.populationGroups && (
              <details>
                <summary>Published groups · original map counts</summary>
                <PopulationGroups groups={p.review.populationGroups} />
              </details>
            )}
            {p.review?.legacyGroups && (
              <details>
                <summary>Groups from territory workbook</summary>
                <PopulationGroups groups={p.review.legacyGroups} />
              </details>
            )}
            {v && (
              <p>
                Opened {v.opened} · {display(v.opening)} residents ·{" "}
                {detail.source}
              </p>
            )}
            {detail.conflict && (
              <p role="status">
                The figures differ. Confirm the count to use for play.
              </p>
            )}
            {mode !== "count" && !v ? (
              <p>Confirm a starting count for this subhex first.</p>
            ) : (
              <form
                key={[mode, cell, review.revision, source].join("/")}
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  const reason = String(f.get("reason") ?? "").trim();
                  if (mode === "count")
                    void submit({
                      op: "count",
                      cell,
                      residents: Number(f.get("residents")),
                      taxable: Number(f.get("taxable")),
                      confirmed: f.has("confirmed"),
                      reason,
                    });
                  else if (mode === "change")
                    void submit({
                      op: "change",
                      cell,
                      delta: Number(f.get("delta")),
                      taxable:
                        f.get("taxable") === ""
                          ? undefined
                          : Number(f.get("taxable")),
                      reason,
                    });
                  else if (dest)
                    void submit({
                      op: "move",
                      cell,
                      destination: String(f.get("destination")),
                      people: Number(f.get("people")),
                      reason,
                      toHolding: here
                        ? undefined
                        : {
                            territoryId: dest.territoryId,
                            hexId: dest.hexId!,
                            characterId: dest.characterId,
                            revision: dest.review!.revision!,
                          },
                    });
                }}
              >
                {mode === "count" ? (
                  <>
                    {(uploaded !== undefined ||
                      p.legacy?.residents !== undefined) && (
                      <label>
                        Fill from
                        <select
                          value={source}
                          onChange={(e) => pick(e.target.value)}
                        >
                          <option value="current">Current or manual</option>
                          {uploaded !== undefined && (
                            <option value="incoming">
                              Uploaded · {uploaded}
                            </option>
                          )}
                          {p.legacy?.residents !== undefined && (
                            <option value="legacy">
                              Legacy · {p.legacy.residents}
                            </option>
                          )}
                        </select>
                      </label>
                    )}
                    <div className="census-numbers">
                      <label>
                        Residents
                        <input
                          type="number"
                          name="residents"
                          required
                          min="0"
                          max="100000000"
                          defaultValue={start}
                        />
                      </label>
                      <label>
                        Taxable
                        <input
                          type="number"
                          name="taxable"
                          required
                          min="0"
                          max="100000000"
                          defaultValue={startTax}
                        />
                      </label>
                    </div>
                    <label className="census-grant">
                      <input
                        type="checkbox"
                        name="confirmed"
                        defaultChecked={detail.confirmed}
                      />
                      Confirm control for {data.character} even without
                      discovery
                    </label>
                  </>
                ) : mode === "change" ? (
                  <>
                    <label>
                      Residents gained (+) or lost (−)
                      <input
                        type="number"
                        name="delta"
                        required
                        min={-v!.residents!}
                        max="100000000"
                      />
                    </label>
                    <label>
                      New taxable count (optional)
                      <input
                        type="number"
                        name="taxable"
                        min="0"
                        max="100000000"
                        placeholder="Keep the existing share"
                      />
                    </label>
                  </>
                ) : (
                  <>
                    <label>
                      Receiving holding
                      <select
                        value={target}
                        disabled={!choices.length}
                        onChange={(e) => {
                          changeTarget(e.target.value);
                          warn("");
                        }}
                      >
                        {!choices.length && (
                          <option value={data.territoryId}>{data.name}</option>
                        )}
                        {choices.map((h) => (
                          <option key={h.territoryId} value={h.territoryId}>
                            {h.name} · {h.character}
                          </option>
                        ))}
                      </select>
                    </label>
                    {dest && !rows.length && (
                      <p>
                        Confirm the receiving subhex’s census first, including
                        zero for uninhabited land.
                      </p>
                    )}
                    <label>
                      Receiving subhex
                      <select name="destination" required key={target}>
                        {rows.map((r) => (
                          <option key={r.key} value={r.key}>
                            {r.key} · {display(r.count?.residents)} residents
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      People to move
                      <input
                        type="number"
                        name="people"
                        min="1"
                        max={v!.residents}
                        required
                      />
                    </label>
                  </>
                )}
                <label>
                  Reason (DM only)
                  <input type="text" name="reason" required maxLength={240} />
                </label>
                <button
                  type="submit"
                  disabled={mode === "move" && !rows.length}
                >
                  {mode === "move"
                    ? "Move residents"
                    : mode === "change"
                      ? "Record change"
                      : "Confirm census"}
                </button>
              </form>
            )}
          </>
        )}
      </fieldset>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
