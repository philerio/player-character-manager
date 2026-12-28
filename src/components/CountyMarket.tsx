import { useState } from "react";
import { Store } from "lucide-react";
import { OrchardReview } from "./OrchardPlan";
import { SupplyPanel, BackupOffer, FoodShortfall } from "./SupplyPanel";
import { coinValueInCopper, purseValueInCopper } from "../../shared/coins";
import { regionMiles } from "../../shared/travelMap";
import { capitalKind, capitalMarket } from "../../shared/capitals";
import { commodities } from "../../shared/commodities";
import { mintOnly } from "../../shared/mining";
import type { HoldingRecord } from "../../shared/holding";
import type { FreightForecast, ImportEstimate } from "../../shared/freight";
import {
  marketQuote,
  capitalSurplus,
  marketGoods,
  marketConditions,
  marketPrices,
  harvestTrade,
  type MarketGood,
  type MarketForecast,
} from "../../shared/market";
import { silver } from "../app/territoryIncome";
import { textileShareCp, lotCost } from "../../shared/supply";
import { useForecastCommand } from "./HarvestPanel";
import "./CountyMarket.css";

const number = (n: number) =>
  n.toLocaleString(undefined, { maximumFractionDigits: 3 });
const unit = (id: MarketGood) =>
  commodities[id].unit === "lb" ? "lb" : "food units";
const value = (cp: number) => silver(cp / coinValueInCopper.sp);
const gold = (cp: number) => number(cp / coinValueInCopper.gp) + " gp";
type Props = { data: HoldingRecord; refresh: () => void };

function Conditions({
  data,
  refresh,
  market,
}: Props & { market: MarketForecast }) {
  const [edit, setEdit] = useState({
    hub: market.hub,
    choice: market.override!.condition,
  });
  const other = market.otherMarkets?.find((m) => m.hub === edit.hub);
  const override = other ?? market.override!;
  const choice = edit.choice;
  const spare = capitalSurplus(edit.hub, choice);
  const profile = capitalMarket(edit.hub);
  const { save, error, busy } = useForecastCommand({ data, refresh });
  return (
    <details className="county-settings">
      <summary>
        DM · County markets · {market.name} ·{" "}
        {marketConditions[market.override!.condition]}
      </summary>
      {!!market.otherMarkets?.length && (
        <label>
          County capital
          <select
            disabled={busy}
            value={edit.hub}
            onChange={(e) => {
              const hub = e.target.value;
              const rule =
                market.otherMarkets?.find((m) => m.hub === hub) ??
                market.override!;
              setEdit({ hub, choice: rule.condition });
            }}
          >
            <option value={market.hub}>
              {market.name} · {market.hub} (nearest)
            </option>
            {market.otherMarkets.map((m) => (
              <option key={m.hub} value={m.hub}>
                {m.name} · {m.hub}
                {m.condition !== "normal" &&
                  " · " + marketConditions[m.condition]}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        County conditions
        <select
          disabled={busy}
          value={choice}
          onChange={(e) =>
            setEdit({ ...edit, choice: e.target.value as typeof choice })
          }
        >
          {Object.entries(marketConditions).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <p>
        <b>{capitalKind(edit.hub)}</b> · Standard demand for{" "}
        {number(profile.demand)} people.{" "}
        {capitalKind(edit.hub) === "Keep" && "Garrison needs come first. "}
        {choice === "closed"
          ? "All trade would stop."
          : spare
            ? "Annual food surplus for " +
              number(spare) +
              " people. Up to " +
              profile.loads +
              (profile.loads === 1 ? " load" : " loads") +
              " per day."
            : "Other goods remain available."}{" "}
        This changes estimates for everyone trading through{" "}
        {other?.name ?? market.name} until you select Automatic again.
      </p>
      <button
        type="button"
        className="primary-action"
        disabled={busy || choice === override.condition}
        onClick={() =>
          void save({
            op: "market",
            hub: market.hub,
            ...(other && { targetHub: other.hub }),
            version: override.version,
            condition: choice,
          })
        }
      >
        {busy ? "Saving…" : "Apply to county"}
      </button>
      {error && <p role="alert">{error}</p>}
    </details>
  );
}

function Prices({ market }: { market: MarketForecast }) {
  return (
    <details>
      <summary>Prices and available quantities</summary>
      <p>
        Demand is what residents use in a year. If they use 100 lb of fruit and
        grow 70 lb, all outside merchants share the remaining 30 lb of demand.
        More routes reach the same buyers.
      </p>
      <p>
        Annual estimates after local needs and standing agreements. A food unit
        feeds one person for one day.
      </p>
      <ul className="county-goods">
        {marketGoods.map((id) => {
          const pool = market.quotes[id];
          if (!pool) return null;
          const base = pool.baseCp ?? marketPrices[id];
          if (mintOnly(id))
            return (
              <li key={id}>
                <div>
                  <strong>{commodities[id].name}</strong>
                  <strong>{number(base)} cp / lb</strong>
                </div>
                <span>
                  Royal mint rate at full quality · Subject to an open route and
                  freight capacity
                </span>
              </li>
            );
          const { buying, selling, priceCp, band, percent } = marketQuote(
            id,
            pool,
          );
          return (
            <li key={id}>
              <div>
                <strong>{commodities[id].name}</strong>
                <strong>
                  {percent
                    ? number(priceCp) +
                      " cp / " +
                      (unit(id) === "lb" ? "lb" : "unit")
                    : "No quote"}
                </strong>
              </div>
              <div>
                <span>
                  {band}
                  {percent ? " · " + percent + "%" : ""}
                </span>
                <span>Base {number(base)} cp</span>
              </div>
              {id === "copper" && (
                <span>
                  Royal mints also buy copper at {number(base)} cp / lb at full
                  quality, subject to freight and open routes.
                </span>
              )}
              <div>
                <span>
                  Supply {number(pool.supply)} · Demand {number(pool.demand)}
                </span>
                <b>
                  {buying
                    ? "Buys up to " + number(buying)
                    : selling
                      ? "Offers " + number(selling)
                      : "No opening"}{" "}
                  {buying || selling ? unit(id) : ""}
                </b>
              </div>
            </li>
          );
        })}
      </ul>
      <p>
        County prices range from half the base in a saturated market to 1½ times
        the base in a severe shortage. Ore quotes are for 100% quality. The
        royal mints in Damocles and Beryll buy copper, silver, gold and
        platinum. Towns, keeps and cities buy cold iron, adamantite and mithral.
        Larger markets place larger orders.
      </p>
    </details>
  );
}

function DeliveryPeriod({
  plan,
  early = false,
  data,
  refresh,
}: {
  plan: ImportEstimate;
  early?: boolean;
} & Props) {
  const quantity = plan.deliveries.reduce((sum, d) => sum + d.amount, 0);
  const undecided =
    plan.backup && plan.backup.accepted !== true ? plan.backup : undefined;
  const needed = undecided?.missing ?? plan.missing;
  const closing = undecided?.closing ?? plan.closing;
  const firstShort = undecided ? undecided.firstShort : plan.firstShort;
  const show = data.supplyPlan != null;
  const planned = plan.deliveries.filter((d) => !undecided || d.agreement);
  // A county can ship both staples. Describe its combined contribution.
  const loads = new Map<string, number>();
  for (const d of plan.deliveries)
    loads.set(d.hub, (loads.get(d.hub) ?? 0) + d.amount);
  const suppliers = loads.size;
  const largest = Math.max(0, ...loads.values());
  const main = plan.deliveries.find((d) => loads.get(d.hub) === largest);
  return (
    <section className={"freight-period" + (needed ? " freight-short" : "")}>
      <h4>{early ? "Before the next harvest" : "Food imports"}</h4>
      <small>
        {plan.start} – {plan.end}
      </small>
      <div className="county-outlook">
        <strong>
          {show
            ? needed
              ? number(needed) + " food units still needed"
              : "Food covered in the plan"
            : !plan.gap
              ? "Local supplies cover the year"
              : plan.missing
                ? number(plan.missing) + " food units still needed"
                : "A treasury subsidy could cover the gap"}
        </strong>
        {show && (
          <span>
            {number(
              quantity - (undecided?.units ?? 0) + (plan.fundedUnits ?? 0),
            )}{" "}
            units planned for delivery · {number(closing ?? 0)} left at close
            {plan.target ? " / " + number(plan.target) + " target" : ""}
          </span>
        )}
        {!show && !!plan.gap && (
          <span>
            {number(quantity)} of {number(plan.gap)} units could arrive in time
            with funding.
          </span>
        )}
        {!show && main && main.miles > 0 && (
          <span>
            {main.supplier} would supply {number(largest)} units over{" "}
            {number(main.miles)} miles. Freight depends on each supplier’s route
            and travel time.
          </span>
        )}
        {show && plan.uncovered != null && (
          <span>
            {number(plan.fundedUnits ?? 0)} units funded and due ·{" "}
            {number(plan.uncovered)} still uncovered without further funding
          </span>
        )}
        {firstShort && <b>First shortage · {firstShort}</b>}
        {show && !!plan.target && (closing ?? 0) < plan.target && (
          <span>
            Reserve target short by {number(plan.target - (closing ?? 0))}{" "}
            units.
          </span>
        )}
        {quantity > (undecided?.units ?? 0) && (
          <dl>
            <div>
              <dt>Food</dt>
              <dd>{gold(planned.reduce((n, d) => n + d.foodCp, 0))}</dd>
            </div>
            <div>
              <dt>Freight</dt>
              <dd>{gold(planned.reduce((n, d) => n + d.freightCp, 0))}</dd>
            </div>
            <div>
              <dt>Subsidy for deliveries</dt>
              <dd>
                {gold(plan.foodCp + plan.freightCp - (undecided?.costCp ?? 0))}
              </dd>
            </div>
          </dl>
        )}
      </div>
      {show && !plan.backup?.missing && (
        <BackupOffer plan={plan} early={early} data={data} refresh={refresh} />
      )}
      {quantity > 0 && (
        <details>
          <summary>
            Deliveries from {suppliers} {suppliers === 1 ? "market" : "markets"}
            {undecided ? " · includes offer" : ""}
          </summary>
          <ul className="county-goods">
            {plan.deliveries.map((d) => (
              <li key={d.agreement ?? d.hub + d.good}>
                <div>
                  <strong>
                    {d.supplier} · {d.hub}
                    {d.agreement
                      ? " · Agreed"
                      : show
                        ? " · Merchant offer"
                        : ""}
                  </strong>
                  <b>
                    {value(d.foodCp + d.freightCp)}{" "}
                    {d.householdPurchase ? "transport" : "delivered"}
                  </b>
                </div>
                <div>
                  <span>
                    {number(d.amount)} units of{" "}
                    {commodities[d.good].name.toLowerCase()} at{" "}
                    {number(d.unitCp)} cp each
                  </span>
                </div>
                <div>
                  <span>
                    {d.householdPurchase ? (
                      "Residents pay for food"
                    ) : (
                      <>
                        {value(d.foodCp)} food + {value(d.freightCp)} freight
                      </>
                    )}
                  </span>
                </div>
                <div>
                  <span>
                    {d.via}
                    {d.daily != null &&
                      " · " +
                        number(d.miles) +
                        " mi · " +
                        number(d.days) +
                        " travel days"}
                  </span>
                </div>
                {d.daily != null && (
                  <div>
                    Up to {number(d.daily)} units per day from this market
                  </div>
                )}
                <div>
                  Arrival{d.first === d.last ? "" : "s"} · {d.first}
                  {d.first !== d.last && " – " + d.last}
                </div>
              </li>
            ))}
          </ul>
          <p>
            Merchants share loads. The estimate uses open routes, steady weather
            and current prices. One food unit feeds one person for one day.
          </p>
        </details>
      )}
    </section>
  );
}

function FoodImports({
  plan,
  data,
  market,
  refresh,
}: {
  plan: FreightForecast;
  market: MarketForecast;
} & Props) {
  const { year, orchard } = plan;
  const gap = year.gap + (plan.before?.gap ?? 0);
  const cost = [year, plan.before].reduce(
    (sum, p) =>
      !p
        ? sum
        : sum +
          p.foodCp +
          p.freightCp -
          (p.backup?.accepted === false ? p.backup.costCp : 0),
    0,
  );
  const treasury = data.treasury && purseValueInCopper(data.treasury.balance);
  const leaving = data.harvest?.supply?.leaving;
  const noSurplus = (["grain", "pastureFood"] as const).every(
    (id) => market.quotes[id].supply <= market.quotes[id].demand,
  );
  return (
    <div className="food-imports">
      {!!gap && !market.closed && noSurplus && (
        <p>
          The {market.name} county estimate leaves no spare grain or pasture
          food after local needs. Imports would come from other markets.
        </p>
      )}
      {plan.before && (
        <DeliveryPeriod
          data={data}
          refresh={refresh}
          plan={plan.before}
          early
        />
      )}
      <DeliveryPeriod data={data} refresh={refresh} plan={year} />
      {(!!gap || !!cost) && (
        <div className="county-outlook subsidy-outlook">
          {cost > 0 && (
            <span>
              {plan.before && <>Both periods together · {gold(cost)}. </>}
              {treasury == null ? (
                "No holding treasury is linked."
              ) : (
                <>
                  Treasury today · {gold(treasury)}.{" "}
                  {treasury < cost
                    ? gold(cost - treasury) +
                      " short of the quoted deliveries before future income."
                    : "Enough for the quoted deliveries at today’s prices."}
                </>
              )}
            </span>
          )}
          <span>
            Only confirmed orders draw from the treasury.{" "}
            {leaving != null && leaving > 0 && (
              <>
                Without a subsidy, up to <b>{number(leaving)} residents</b>{" "}
                could leave in the first hungry month after reserves run out.
              </>
            )}
          </span>
        </div>
      )}
      {orchard && <OrchardReview plan={orchard} />}
      <p>
        Forecasts include proposed deliveries. Only funded shipments can arrive.
        Month-end population changes use food that actually arrived.
      </p>
    </div>
  );
}

function Outlook({
  data,
  market,
}: {
  data: HoldingRecord;
  market: MarketForecast;
}) {
  const f = data.harvest!;
  const trade = harvestTrade(market, f);
  // Fruit is quoted once across reachable markets with a delivery deadline.
  if (trade && data.freight?.orchard)
    trade.exports = trade.exports.filter((row) => row.good !== "fruit");
  const supply = data.supplyPlan;
  if (trade && supply) {
    trade.exports = supply.policy.sellSurplus
      ? trade.exports.flatMap((row) => {
          const amount =
            supply.available[row.good as keyof typeof supply.available];
          if (!amount) return [];
          const quote = marketQuote(
            row.good,
            market.quotes[row.good],
            [],
            amount,
          );
          const matched = Math.min(amount, quote.buying);
          return [
            {
              ...row,
              amount,
              matched,
              priceCp: quote.priceCp,
              valueCp: matched * quote.priceCp,
            },
          ];
        })
      : [];
  }
  if (!trade)
    return (
      <p>
        Confirm the census and rent to compare this holding’s harvest with the
        county market.
      </p>
    );
  const cost = trade.imports.reduce((n, r) => n + r.valueCp, 0);
  const food = trade.gap - trade.need;
  return (
    <>
      {!data.freight && (
        <div className="county-outlook">
          <strong>
            {trade.gap
              ? number(food) +
                " of " +
                number(trade.gap) +
                " food units available"
              : "No staple imports needed"}
          </strong>
          {food > 0 && (
            <span>Treasury subsidy · {value(cost)} before freight</span>
          )}
          {trade.need > 0 && (
            <span>
              The remaining gap is about a year’s food for{" "}
              {number(Math.ceil(trade.need / (f.following - f.next)))}{" "}
              {trade.need <= f.following - f.next ? "person" : "people"}.
            </span>
          )}
          <small>
            For the year starting {f.harvestDate}, after rent and reserves.
          </small>
        </div>
      )}
      {!!trade.exports.length && (
        <>
          <h4>Potential sales</h4>
          <ul className="county-goods">
            {trade.exports.map((row) => (
              <li key={row.good}>
                <div>
                  <strong>{commodities[row.good].name}</strong>
                  <b>{row.matched ? value(row.valueCp) : "No buyers"}</b>
                </div>
                <div>
                  <span>
                    {number(row.matched)} of {number(row.amount)}{" "}
                    {unit(row.good)} in demand
                  </span>
                  {row.matched > 0 && (
                    <span>at {number(row.priceCp)} cp each</span>
                  )}
                </div>
                {row.matched > 0 &&
                  (row.good === "cotton" || row.good === "wool") && (
                    <small>
                      Potential treasury share ·{" "}
                      {value(textileShareCp(lotCost(row.matched, row.priceCp)))}{" "}
                      before freight
                    </small>
                  )}
              </li>
            ))}
          </ul>
        </>
      )}
      {!!trade.exports.length && (
        <p>
          Prices reflect your proposed trade. Sales show gross value before
          freight. No goods or silver move.
        </p>
      )}
    </>
  );
}

export function CountyMarket({
  data,
  refresh,
  initialAgreement,
}: Props & { initialAgreement?: string }) {
  const m = data.market;
  if (m === undefined || !data.harvest) return null;
  return (
    <section
      className="territory-development-card county-market"
      aria-label="County market"
    >
      <div className="territory-card-heading">
        <span className="territory-section-icon">
          <Store size={19} />
        </span>
        <div>
          <h3>{m ? m.name + " market" : "County market"}</h3>
          <p>
            {m
              ? capitalKind(m.hub) +
                " · " +
                m.hub +
                " · " +
                (m.miles
                  ? number(m.miles / regionMiles) +
                    (m.miles === regionMiles
                      ? " regional hex"
                      : " regional hexes") +
                    " · " +
                    number(m.miles) +
                    " miles by land"
                  : "Local market") +
                " · "
              : ""}
            {data.supplyPlan ? "Trade and forecasts" : "Forecast only"}
          </p>
          {m && (
            <small>
              The capital sources food across the county. Its trading surplus is
              independent of farms on the local map.
            </small>
          )}
        </div>
      </div>
      <FoodShortfall key={data.territoryId} data={data} refresh={refresh} />
      {!m ? (
        <>
          <p>No land route to a county capital is known.</p>
          {data.freight?.orchard && (
            <OrchardReview plan={data.freight.orchard} />
          )}
        </>
      ) : (
        <>
          {m.closed && (
            <p>
              This market is closed. No purchases or sales are available here.
            </p>
          )}
          {data.supplyPlan && (
            <SupplyPanel
              initialAgreement={initialAgreement}
              key={data.territoryId + "-" + data.supplyPlan.version}
              data={data}
              refresh={refresh}
            />
          )}
          {data.freight && (
            <details>
              <summary>Food forecast and delivery details</summary>
              <FoodImports
                plan={data.freight}
                data={data}
                market={m}
                refresh={refresh}
              />
            </details>
          )}
          {!m.closed && (
            <>
              <Outlook market={m} data={data} />
              <Prices market={m} />
            </>
          )}
          {m.override && data.review && data.capacity && (
            <Conditions
              key={m.hub + "-" + m.override.version}
              data={data}
              refresh={refresh}
              market={m}
            />
          )}
        </>
      )}
    </section>
  );
}
