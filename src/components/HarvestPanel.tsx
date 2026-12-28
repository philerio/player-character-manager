import { localTextileTotal } from "../../shared/holdingAccounts";
import { useRef, useState } from "react";
import { commodities } from "../../shared/commodities";
import { marketPrices } from "../../shared/market";
import {
  harvestGoods,
  settlers,
  type AttractionOrder,
  maxReserve,
  type ForecastOrder,
  type HarvestForecast,
  type HarvestPlan,
} from "../../shared/harvest";
import type { HoldingRecord } from "../../shared/holding";
import {
  existingImprovements,
  improvementName,
  type LandCommand,
  type ProjectKind,
} from "../../shared/land";
import { postSheetAction } from "../google-sheets-api";
import { coinValueInCopper, purseValueInCopper } from "../../shared/coins";
import { silver } from "../app/territoryIncome";
import "./HarvestPanel.css";

const amount = (n?: number) =>
  n == null
    ? "Unknown"
    : n.toLocaleString(undefined, { maximumFractionDigits: 2 });
const assistance = {
  none: "No magical help",
  druidic: "Druidic help (+10%)",
  clerical: "Clerical help (+10%)",
};
type Props = {
  data: HoldingRecord;
  refresh: () => void;
  cell?: string;
  select?: (cell: string) => void;
};

export function useForecastCommand({ data, refresh }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, warn] = useState("");
  const receipt = useRef<{ key: string; id: string } | undefined>(undefined);
  const pending = useRef(false);

  async function save(order: LandCommand["order"]) {
    if (pending.current) return;
    const payload = {
      territoryId: data.territoryId,
      hexId: data.hexId!,
      characterId: data.characterId,
      revision: data.capacity!.revision,
      order,
    };
    const key = JSON.stringify(payload);
    if (receipt.current?.key !== key)
      receipt.current = { key, id: crypto.randomUUID() };
    pending.current = true;
    setBusy(true);
    warn("");
    try {
      await postSheetAction("world.order", {
        ...payload,
        commandId: receipt.current.id,
      });
      receipt.current = undefined;
      refresh();
    } catch (e) {
      warn(
        e instanceof Error ? e.message : "Refresh the holding before retrying.",
      );
    } finally {
      setBusy(false);
      pending.current = false;
    }
  }

  return { save, error, busy };
}

function Settings({ data, refresh, f }: { f: HarvestForecast } & Props) {
  const [soil, setSoil] = useState(f.plan.soil);
  const [help, setHelp] = useState(f.plan.help);
  const [source, setSource] = useState("keep");
  const [stock, setStock] = useState("");
  const { save, error, busy } = useForecastCommand({ data, refresh });
  const order: ForecastOrder = {
    op: "forecast",
    soil,
    help,
    today: f.today,
    harvest: f.next,
    ...(source === "keep"
      ? {}
      : { reserves: source === "estimate" ? null : Number(stock) }),
  };
  return (
    <details className="harvest-edit">
      <summary>Adjust forecast</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save(order);
        }}
      >
        <label>
          Soil
          <select
            value={soil}
            onChange={(e) => setSoil(e.target.value as HarvestPlan["soil"])}
          >
            <option value="common">Common</option>
            <option value="rich">Rich</option>
          </select>
        </label>
        <label>
          Harvest help
          <select
            value={help}
            onChange={(e) => setHelp(e.target.value as HarvestPlan["help"])}
          >
            {Object.entries(assistance).map(([id, label]) => (
              <option key={id} value={id}>
                {id === "none" ? "None" : label}
              </option>
            ))}
          </select>
        </label>
        <p>
          Soil and help apply to every harvest until changed. One form of help
          applies at a time.
        </p>
        <label>
          Opening reserves
          <select value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="keep">Keep current reserves</option>
            <option value="estimate">Reset to enough for All-Harvest</option>
            <option value="count">Enter today's count</option>
          </select>
        </label>
        {source === "count" && (
          <label>
            Food on hand (food units)
            <input
              type="number"
              inputMode="numeric"
              required
              min={0}
              max={maxReserve}
              step={1}
              value={stock}
              onChange={(e) => setStock(e.target.value)}
            />
          </label>
        )}
        <p>
          A count replaces estimated reserves before today’s meals. Unused food
          carries forward automatically.
        </p>
        {error && <p role="alert">{error}</p>}
        <button type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save forecast"}
        </button>
      </form>
    </details>
  );
}

const monthlyAverage = (n: number) =>
  n.toLocaleString(undefined, { maximumSignificantDigits: 5 });
export function settlerPreview(
  data: HoldingRecord,
  f: HarvestForecast,
  gp: number,
) {
  const population = f.residents ?? 0;
  const upcoming = data.monthlyAccounts?.next;
  const afterDues = upcoming
    ? upcoming.silverSp * coinValueInCopper.sp +
      (upcoming.mineSalesCp ?? 0) +
      localTextileTotal(upcoming) -
      upcoming.paidCp
    : 0;
  const available = data.treasury
    ? Math.floor(
        (purseValueInCopper(data.treasury.balance) + afterDues) /
          coinValueInCopper.gp,
      )
    : 0;
  const room =
    f.growthRoom ?? (f.supply?.shortfall ? 0 : f.supported - population);
  const growth = settlers(population, f.annualBasisPoints, room, gp, available);
  return { available, growth };
}
function Attraction({ data, f, refresh }: Props & { f: HarvestForecast }) {
  const plan = f.attraction;
  const [reviewing, review] = useState(false);
  const population = f.residents!;
  const [gold, setGold] = useState(String(plan?.gp ?? ""));
  const [term, setTerm] = useState(String(plan?.remaining ?? 1));
  const gp = Number(gold);
  const months = Number(term);
  const valid =
    gp > 0 &&
    Number.isSafeInteger(gp) &&
    months > 0 &&
    Number.isSafeInteger(months) &&
    Number.isSafeInteger(gp * months);
  const { available, growth } = settlerPreview(data, f, valid ? gp : 0);
  const { save, error, busy } = useForecastCommand({ data, refresh });
  const submit = (budget: AttractionOrder["budget"], authorize = false) =>
    save({
      op: "attract",
      budget,
      today: f.today,
      harvest: f.next,
      ...(authorize ? { authorize: true } : {}),
    });
  return (
    <details className="harvest-edit harvest-attraction">
      <summary>
        Attract settlers ·{" "}
        {reviewing
          ? "Review order"
          : plan
            ? (plan.authorized ? "Active · " : "Preview · ") +
              amount(plan.gp) +
              " gp/month · " +
              amount(plan.remaining) +
              (plan.authorized
                ? plan.remaining === 1
                  ? " payment left"
                  : " payments left"
                : plan.remaining === 1
                  ? " month left"
                  : " months left")
            : "Preview"}
      </summary>
      {!reviewing && (
        <>
          {plan?.authorized ? (
            <p>
              The holding treasury pays at month end while food and funds allow.
              Skipped months extend the order. Stop early to cancel future
              payments.
            </p>
          ) : (
            <p>
              Saving a preview costs nothing. Confirm an order to pay from the
              holding treasury each month.
            </p>
          )}
          <p>
            Each 1 gp per 50 residents adds 1% to normal growth. The 50% maximum
            costs {amount(population)} gp a month. Treasury ·{" "}
            {amount(available)} gp.
          </p>
        </>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid || growth.reason || data.review || plan?.authorized)
            return;
          if (reviewing && growth.funded) void submit({ gp, months }, true);
          else review(true);
        }}
      >
        {!data.review && !plan?.authorized && !reviewing && (
          <>
            <label>
              Monthly budget (gp)
              <input
                type="number"
                min={1}
                step={1}
                name="settler-gp"
                max={population}
                inputMode="numeric"
                required
                value={gold}
                onChange={(e) => setGold(e.target.value)}
              />
            </label>
            <label>
              Duration (months)
              <input
                type="number"
                min={1}
                step={1}
                inputMode="numeric"
                required
                name="settler-term"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
              />
            </label>
          </>
        )}
        {growth.reason ? (
          <p>
            {plan ? "Paused. " : ""}
            {growth.reason}
          </p>
        ) : (
          valid && (
            <div aria-live="polite">
              {!growth.funded ? (
                <p>
                  <b>Unfunded.</b> The treasury needs{" "}
                  {amount(Math.min(gp, population) - available)} gp more for one
                  month. These results assume funding.
                </p>
              ) : (
                available < gp * months && (
                  <p>
                    The estimated balance covers{" "}
                    {amount(Math.floor(available / gp))} of {amount(months)}{" "}
                    months before new income.
                  </p>
                )
              )}
              <dl className="harvest-lines">
                {reviewing && (
                  <div>
                    <dt>
                      {data.monthlyAccounts
                        ? "After dues and upkeep"
                        : "Treasury"}
                    </dt>
                    <dd>{amount(available)} gp</dd>
                  </div>
                )}
                <div>
                  <dt>Growth bonus</dt>
                  <dd>+{amount(growth.bonus)}%</dd>
                </div>
                <div>
                  <dt>Residents per month</dt>
                  <dd>
                    {monthlyAverage(growth.normal)} →{" "}
                    {monthlyAverage(growth.total)}
                  </dd>
                </div>
                <div>
                  <dt>
                    Up to {amount(months)}{" "}
                    {months === 1 ? "payment" : "payments"}
                  </dt>
                  <dd>{amount(gp * months)} gp</dd>
                </div>
              </dl>
              {(growth.total < 1 || growth.total % 1 !== 0) && (
                <small>Fractional growth carries over each month.</small>
              )}
            </div>
          )
        )}
        {error && <p role="alert">{error}</p>}
        {!data.review && (
          <>
            {!plan?.authorized &&
              (reviewing ? (
                <>
                  <p role="status">
                    Pay up to <b>{amount(gp)} gp per month</b> for{" "}
                    {amount(months)} {months === 1 ? "month" : "months"} from{" "}
                    {data.name || "this holding"}? If food or funds run short,
                    there’s no charge. A skipped month extends the order.
                  </p>
                  <button
                    className="settler-confirm"
                    disabled={
                      busy || !valid || !!growth.reason || !growth.funded
                    }
                    type="submit"
                  >
                    Confirm monthly spending
                  </button>
                  <button
                    className="harvest-secondary"
                    type="button"
                    disabled={busy}
                    onClick={() => review(false)}
                  >
                    Edit budget
                  </button>
                </>
              ) : (
                <>
                  <button
                    disabled={
                      busy || !valid || !!growth.reason || !growth.funded
                    }
                    type="submit"
                  >
                    Review paid order
                  </button>
                  <button
                    className="harvest-secondary"
                    disabled={busy || !valid || !!growth.reason}
                    type="button"
                    onClick={() => void submit({ gp, months })}
                  >
                    {plan ? "Update preview" : "Save preview"}
                  </button>
                </>
              ))}
            {plan && !reviewing && (
              <button
                disabled={busy}
                type="button"
                onClick={() => void submit(null)}
              >
                Stop early
              </button>
            )}
          </>
        )}
      </form>
    </details>
  );
}

export function HoldingSetup({ data, refresh, cell, select }: Props) {
  const held = data.heldAt != null;
  const [confirming, confirm] = useState(false);
  const [localCell, choose] = useState("4.4");
  const [kind, setKind] = useState<ProjectKind>("field");
  const [placed, setPlaced] = useState("");
  const { save, busy, error } = useForecastCommand({
    data,
    refresh: () => {
      if (confirming) confirm(false);
      else
        setPlaced(
          improvementName(kind) + " recorded at " + (cell ?? localCell) + ".",
        );
      refresh();
    },
  });
  const parcel = data.parcels?.find((p) => p.key === (cell ?? localCell));
  const existing = parcel?.work
    .filter((w) => w.status === "done")
    .map((w) => improvementName(w.kind));
  const dm = data.review && data.capacity;
  if (!held && !dm) return null;
  return (
    <div className="harvest-edit holding-setup">
      <div className="harvest-heading">
        <h3>Holding setup</h3>
        <strong>{held ? "On hold · Pending approval" : "Active"}</strong>
      </div>
      {held && (
        <p>
          Growth, orders and project timers start when the holding is active.
        </p>
      )}
      {dm && (
        <>
          {held && (
            <details>
              <summary>Existing improvements</summary>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (parcel && !confirming) {
                    setPlaced("");
                    void save({
                      op: "placeImprovement",
                      cell: parcel.key,
                      kind,
                    });
                  }
                }}
              >
                <label>
                  Subhex
                  <select
                    value={cell ?? localCell}
                    disabled={busy || confirming}
                    onChange={(e) => {
                      setPlaced("");
                      (select ?? choose)(e.target.value);
                    }}
                  >
                    {(data.parcels ?? []).map((p) => (
                      <option key={p.key} value={p.key}>
                        {[
                          p.key,
                          p.review?.sites[0]?.name || p.legacy?.settlement,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </option>
                    ))}
                  </select>
                </label>
                {!!existing?.length && (
                  <span>Completed here · {existing.join(", ")}</span>
                )}
                <label>
                  Completed improvement
                  <select
                    value={kind}
                    disabled={busy || confirming}
                    onChange={(e) => {
                      setPlaced("");
                      setKind(e.target.value as ProjectKind);
                    }}
                  >
                    {existingImprovements.map((k) => (
                      <option key={k} value={k}>
                        {improvementName(k)}
                      </option>
                    ))}
                  </select>
                </label>
                <span>
                  Records existing work immediately, with no cost, crew, timer
                  or completion message.
                </span>
                <button type="submit" disabled={!parcel || busy || confirming}>
                  Place improvement{parcel && " · " + parcel.key}
                </button>
                {placed && <span role="status">{placed}</span>}
              </form>
            </details>
          )}
          {confirming ? (
            <>
              <p>
                {held
                  ? "Start growth and resume timed work from today? Players will be able to issue orders."
                  : "Pause growth and timed work and suspend new land orders until you activate this holding?"}
              </p>
              <div className="holding-setup-actions">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void save({ op: "setup", pending: !held })}
                >
                  {held ? "Confirm activation" : "Confirm hold"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => confirm(false)}
                >
                  Cancel
                </button>
              </div>
            </>
          ) : (
            <button type="button" disabled={busy} onClick={() => confirm(true)}>
              {held ? "Activate holding" : "Put on hold"}
            </button>
          )}
          {error && <p role="alert">{error}</p>}
        </>
      )}
    </div>
  );
}

function FoodSources({ data }: { data: HoldingRecord }) {
  const f = data.harvest;
  const supply = f?.supply;
  if (!f || !supply || !supply.year.need) return null;
  const { year, before } = data.freight ?? {};
  const need = supply.year.need;
  const reserved = supply.before.closing;
  const imports = year?.fundedUnits ?? 0;
  const outgoing = year?.committedExports ?? 0;
  const remaining = year?.uncovered ?? supply.year.missing;
  const surplus = Math.max(0, f.food + reserved + imports - outgoing - need);
  const sources = [
    { name: "Local harvest after rent", n: f.food, color: "#326542" },
    { name: "Imports ordered", n: imports, color: "#375f89" },
    ...(reserved
      ? [{ name: "Reserves carried in", n: reserved, color: "#96702d" }]
      : []),
  ];
  const total = f.food + imports + reserved;
  return (
    <section className="food-sources" aria-label="Harvest year food supply">
      <small>
        {year?.start ?? f.harvestDate} – {year?.end ?? f.followingDate}
      </small>
      <div className="food-bar" aria-hidden="true">
        {sources.map(({ name, n, color }) => (
          <span
            key={name}
            style={{
              background: color,
              width: (100 * n) / Math.max(total, need) + "%",
            }}
          />
        ))}
      </div>
      <dl>
        {sources.map(({ name, n, color }) => (
          <div key={name}>
            <dt>
              <i style={{ background: color }} aria-hidden="true" />
              {name}
            </dt>
            <dd>
              {amount(n)}{" "}
              <small>{((100 * n) / Math.max(need, total)).toFixed(1)}%</small>
            </dd>
          </div>
        ))}
        {!!outgoing && (
          <div>
            <dt>Committed exports</dt>
            <dd>−{amount(outgoing)}</dd>
          </div>
        )}
        {(remaining > 0 || surplus > 0) && (
          <div className="food-result">
            <dt>{remaining ? "Shortfall" : "Expected surplus"}</dt>
            <dd>{amount(remaining || surplus)}</dd>
          </div>
        )}
      </dl>
      {before && !!before.gap && (
        <small>
          Before harvest · {amount(before.fundedUnits ?? 0)} imports funded ·{" "}
          {amount(before.uncovered ?? supply.before.missing)} still needed
        </small>
      )}
      {!!f.deliveredThisMonth && (
        <small>
          Imports received this month · {amount(f.deliveredThisMonth)} units
        </small>
      )}
      {!!f.reserveRemaining && (
        <small>
          Food reserve · {amount(f.reserveDue ?? 0)} units due at month end ·{" "}
          {amount(f.reserveRemaining)} still to arrive
        </small>
      )}
    </section>
  );
}

export function HarvestPanel({
  data,
  refresh,
  cell,
  select,
  hideSetup,
  children,
}: Props & { hideSetup?: boolean; children?: React.ReactNode }) {
  const f = data.harvest;
  const [saved, setSaved] = useState("");
  if (!data.controlled) return null;
  const setup = !hideSetup && (
    <HoldingSetup
      key={JSON.stringify([data.territoryId, data.heldAt])}
      data={data}
      refresh={refresh}
      cell={cell}
      select={select}
    />
  );
  if (!f)
    return (
      <section className="harvest-panel">
        {setup}
        <p role="status">
          The All-Harvest forecast is unavailable. Check the campaign calendar.
        </p>
      </section>
    );
  const { supply, goods, plan } = f;
  const key = JSON.stringify([data.territoryId, f.today, plan, f.recorded]);
  const dates = f.following - f.next;
  const periods = [data.freight?.before, data.freight?.year].filter(
    (p) => p !== undefined,
  );
  const shortage = periods
    .map((p) => (p.backup && !p.backup.accepted ? p.backup : p))
    .find((p) => p.missing);
  const short =
    data.supplyPlan && data.freight ? !!shortage : !!supply?.shortfall;
  const funded = !!data.freight && periods.every((p) => p.uncovered === 0);
  const population = f.residents ?? 0;
  const covered = Math.max(
    0,
    population -
      Math.max(
        Math.ceil(
          (data.freight?.year.uncovered ?? supply?.year.missing ?? 0) /
            Math.max(1, dates),
        ),
        Math.ceil(
          (data.freight?.before?.uncovered ?? supply?.before.missing ?? 0) /
            Math.max(1, f.next - f.today),
        ),
      ),
  );
  const status = !supply
    ? "Census needed"
    : !f.residents
      ? "No residents"
      : short
        ? "Imports needed"
        : supply.shortfall && data.supplyPlan
          ? funded
            ? null
            : "Awaiting payment"
          : f.supported < f.residents
            ? "Covered by reserves"
            : "Secure";
  return (
    <section
      className={"harvest-panel" + (short ? " is-short" : "")}
      aria-label="Food and harvest forecast"
    >
      {setup}
      <div className="harvest-heading">
        <h3>Food</h3>
        {status && <strong>{status}</strong>}
      </div>
      {f.lastMonth && (
        <div className="food-month">
          <b>Last month · {f.lastMonth.date}</b>
          <p>
            {amount(f.lastMonth.residents)} residents ·{" "}
            {f.lastMonth.departures ? (
              <strong>
                {amount(f.lastMonth.departures)} left for lack of food
              </strong>
            ) : f.lastMonth.missing ? (
              "Food ran short"
            ) : (
              "Everyone fed"
            )}
            {f.lastMonth.growth !== 0 && (
              <>
                {" "}
                · {f.lastMonth.growth > 0 ? "+" : ""}
                {amount(f.lastMonth.growth)} growth
              </>
            )}
          </p>
          <p>
            {amount(f.lastMonth.delivered)} food units delivered ·{" "}
            {amount(f.lastMonth.closing)} in reserve
            {f.lastMonth.missing > 0 && (
              <> · {amount(f.lastMonth.missing)} meals missed</>
            )}
          </p>
          {!!f.lastMonth.reserveAdded && (
            <p>
              Added to the hex food reserve · {amount(f.lastMonth.reserveAdded)}{" "}
              units
            </p>
          )}
          {!!f.lastMonth.paid && (
            <p>
              Attract settlers · {amount(f.lastMonth.paid)} gp paid · +
              {amount(f.lastMonth.bonus)}% growth bonus
            </p>
          )}
          {f.lastMonth.skipped && (
            <p>Attract settlers skipped · {f.lastMonth.skipped} No charge.</p>
          )}
        </div>
      )}
      {supply && f.residents != null ? (
        <>
          <p className="food-coverage">
            <b>
              {amount(covered)} of {amount(population)}{" "}
              {population === 1 ? "resident" : "residents"}
            </b>{" "}
            {covered === 1 ? "has" : "have"} food available.
          </p>
          {children}
          <FoodSources data={data} />
          {f.growthRoom != null && !!f.residents && !data.heldAt && (
            <p>
              {f.growthRoom ? (
                <>
                  Room to feed <b>{amount(f.growthRoom)}</b> more from local
                  food and delivered imports.
                </>
              ) : (
                "Growth waits for a reliable surplus. Stored food protects current residents."
              )}
            </p>
          )}
          {supply.bufferDays != null && supply.bufferDays > 0 && (
            <p>
              Extra reserves · <b>{amount(supply.bufferDays)} days</b> beyond
              the next harvest.
            </p>
          )}
          {short ? (
            <p>
              First shortage expected{" "}
              <b>{shortage?.firstShort ?? f.shortageDate}</b>.
            </p>
          ) : supply.shortfall && data.supplyPlan ? (
            !funded && (
              <p>
                The plan covers the gap once outstanding deliveries are funded.
              </p>
            )
          ) : f.residents > 0 && f.supported < f.residents ? (
            <p>Reserves cover the gap until {f.followingDate}.</p>
          ) : null}
        </>
      ) : (
        <p>Confirm the census to forecast food needs.</p>
      )}
      <details>
        <summary>Food details</summary>
        <p>
          All-Harvest · <strong>{f.harvestDate}</strong> ·{" "}
          {f.next === f.today
            ? "Today"
            : amount(f.next - f.today) + " days away"}
        </p>
        <p>Before trade · 1 food unit per person per day</p>
        {!!supply?.shortfall && (
          <p>
            <strong>
              Without imports · {amount(supply.shortfall)} units short
            </strong>
            {supply.before.missing
              ? " (" + amount(supply.before.missing) + " before harvest)"
              : ""}
            {supply.leaving > 0 && (
              <>
                {" "}
                · Without imports, up to {amount(supply.leaving)} could leave in
                the first month of shortage.
              </>
            )}
          </p>
        )}
        <dl className="harvest-lines">
          <div>
            <dt>Daily consumption</dt>
            <dd>{amount(f.residents)}</dd>
          </div>
          {f.recorded && (
            <div>
              <dt>Count on {f.recordedDate}</dt>
              <dd>{amount(f.recorded.amount)}</dd>
            </div>
          )}
          <div>
            <dt>
              {f.recorded
                ? "Reserves today"
                : f.carried
                  ? "Estimated reserves carried over"
                  : "Estimated reserves to harvest"}
            </dt>
            <dd>{amount(f.opening)}</dd>
          </div>
          <div>
            <dt>Needed before harvest</dt>
            <dd>{amount(supply?.before.need)}</dd>
          </div>
          <div>
            <dt>Left before harvest</dt>
            <dd>{amount(supply?.before.closing)}</dd>
          </div>
          {f.rent && f.rent.duesSp > 0 && (
            <>
              <div>
                <dt>Staples grown</dt>
                <dd>{amount(goods.grain + goods.pastureFood)}</dd>
              </div>
              <div>
                <dt>Farm rent · {f.rent.share}% share</dt>
                <dd>−{amount(f.rent.food)}</dd>
              </div>
            </>
          )}
          <div>
            <dt>Harvest left for residents</dt>
            <dd>{amount(f.food)}</dd>
          </div>
          {f.fruit && (
            <div>
              <dt>Included from fruit</dt>
              <dd>{amount(f.fruit.food)}</dd>
            </div>
          )}
          <div>
            <dt>Stores after harvest</dt>
            <dd>{amount(supply?.stored)}</dd>
          </div>
          <div>
            <dt>Days of food after harvest</dt>
            <dd>
              {supply && supply.coverage == null
                ? "No demand"
                : amount(supply?.coverage)}
            </dd>
          </div>
          <div>
            <dt>Needed over {dates} days</dt>
            <dd>{amount(supply?.year.need)}</dd>
          </div>
          <div>
            <dt>Gap before imports</dt>
            <dd>{amount(supply?.year.missing)}</dd>
          </div>
          <div>
            <dt>Left without imports at {f.followingDate}</dt>
            <dd>{amount(supply?.year.closing)}</dd>
          </div>
        </dl>
        <details>
          <summary>
            Annual production · {plan.soil} soil · {assistance[plan.help]}
          </summary>
          <dl className="harvest-lines">
            {harvestGoods.map((id) => (
              <div key={id}>
                <dt>{commodities[id].name}</dt>
                <dd>
                  {amount(goods[id])}{" "}
                  {commodities[id].unit === "lb" ? "lb" : "food units"}
                </dd>
              </div>
            ))}
          </dl>
          <p>
            One cereal field feeds {plan.soil === "rich" ? 61 : 50} people and
            pasture feeds {plan.soil === "rich" ? 32 : 25} in a 365-day year
            before magical help. Seed and normal losses are already allowed for.
            {f.fruit && (
              <>
                {" "}
                Of the fruit, {amount(f.fruit.eaten)} lb feed residents,{" "}
                {amount(f.fruit.sold)} lb could sell across reachable markets
                and {amount(f.fruit.leftover)} lb remain. Change fruit use under
                Completed sites &amp; crop plans.
              </>
            )}
          </p>
          <details>
            <summary>Compare trial crop values</summary>
            <dl className="harvest-lines">
              {harvestGoods.map((id) => (
                <div key={id}>
                  <dt>
                    {commodities[id].name} · {marketPrices[id]} cp/
                    {commodities[id].unit === "lb" ? "lb" : "food unit"}
                  </dt>
                  <dd>
                    {silver(
                      (goods[id] * marketPrices[id]) / coinValueInCopper.sp,
                    )}
                  </dd>
                </div>
              ))}
            </dl>
            <p>
              Annual estimates at base prices before transport. County prices
              can vary. These values are estimates of farm output.
            </p>
          </details>
        </details>
      </details>
      {data.heldAt == null &&
        data.capacity &&
        f.residents != null &&
        supply &&
        (!data.review || f.attraction) && (
          <Attraction
            key={JSON.stringify([key, f.attraction])}
            data={data}
            f={f}
            refresh={refresh}
          />
        )}
      {data.review && data.capacity && (
        <Settings
          key={key}
          f={f}
          data={data}
          refresh={() => {
            setSaved(data.territoryId);
            refresh();
          }}
        />
      )}
      {data.review && saved === data.territoryId && (
        <p role="status">Forecast saved.</p>
      )}
    </section>
  );
}
