import { Coins } from "lucide-react";
import { useState } from "react";
import type { Workforce } from "../../shared/census";
import type { HoldingRecord } from "../../shared/holding";
import { coinValueInCopper } from "../../shared/coins";
import { asFields } from "../../shared/capacity";
import { commodities } from "../../shared/commodities";
import {
  annualGoodsValueSp,
  trialPrices,
  netRentDelivery,
  rentLines,
  standardShare,
  type Rent,
} from "../../shared/rent";
import { projectIncome, silver, type FarmFields } from "../app/territoryIncome";
import { useForecastCommand } from "./HarvestPanel";
import { HoldingAccounts } from "./HoldingAccounts";
import { CommodityStores } from "./CommodityStores";
import { CountyMarket } from "./CountyMarket";
import "./TerritoryIncome.css";

type Props = {
  workforce?: Workforce;
  rateSp: number;
  tithe?: boolean;
  fields?: FarmFields;
  workers?: number;
  data?: HoldingRecord;
  refresh: () => void;
  locked?: boolean;
};
function FarmShare({
  data,
  refresh,
  locked,
  next,
  set,
  supported,
}: {
  data: HoldingRecord;
  refresh: () => void;
  locked?: boolean;
  next: Rent;
  set: (share: number) => void;
  supported?: number;
}) {
  const f = data.harvest!,
    rent = f.rent!;
  const share = next.share;
  const { save, busy, error } = useForecastCommand({ data, refresh });
  const held = data.heldAt != null && !data.review;
  return (
    <div className="rent-share">
      <div className="rent-setting">
        <label>
          Farm share
          <select
            aria-label="Farm share"
            disabled={busy || held || locked}
            value={share}
            onChange={(e) => set(Number(e.target.value))}
          >
            {Array.from({ length: standardShare + 1 }, (_, n) => (
              <option value={n} key={n}>
                {n}%{n === standardShare ? " · Standard" : ""}
              </option>
            ))}
          </select>
        </label>
        {share !== rent.share && (
          <button
            type="button"
            className="primary-action"
            disabled={busy || held || locked}
            onClick={() =>
              void save({ op: "rent", share, today: f.today, harvest: f.next })
            }
          >
            {busy ? "Saving…" : "Save farm share"}
          </button>
        )}
      </div>
      {held || locked ? (
        <p>Orders are paused.</p>
      ) : (
        <p>
          Lowering the share leaves more produce with residents. Silver stays
          the same.
        </p>
      )}
      <p role="status">
        {share !== rent.share && <strong>Preview · </strong>}{" "}
        {share !== standardShare && (
          <>
            {silver(next.reliefSp)} waived per month ·{" "}
            {next.left.toLocaleString()} extra food units compared with
            10%.{" "}
          </>
        )}
        Local farms can feed <strong>{supported?.toLocaleString()}</strong>{" "}
        people after rent.
      </p>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

const percent = (value: number) =>
  value.toLocaleString(undefined, { maximumFractionDigits: 1 }) + "%";

function HarvestValue({
  production,
  fields,
  delivery,
  rent,
  date,
  tithe,
}: {
  production: Rent["delivery"];
  fields?: FarmFields;
  delivery: Rent["delivery"];
  rent: Rent;
  date?: string;
  tithe?: boolean;
}) {
  return (
    <details className="rent-harvest">
      <summary>Harvest quantities and prices</summary>
      {fields && (
        <p>
          <strong>
            {asFields(fields.cereal + fields.pasture + fields.cotton)} fields
          </strong>{" "}
          · {asFields(fields.cereal)} cereal · {asFields(fields.pasture)}{" "}
          pasture · {asFields(fields.cotton)} cotton
        </p>
      )}
      <p>
        These crops and livestock produce{" "}
        <strong>{silver(annualGoodsValueSp(production))}</strong> worth of goods
        per year. Pasture supplies both food and wool. Fruit is excluded from
        rent.
      </p>
      <table aria-label="Annual production and goods collected">
        <thead>
          <tr>
            <th>Goods</th>
            <th>Annual output</th>
            <th>Rent collected{tithe ? " after tithe" : ""}</th>
          </tr>
        </thead>
        <tbody>
          {(Object.keys(delivery) as (keyof Rent["delivery"])[]).map((k) => {
            const pound = commodities[k].unit === "lb";
            const unit = pound ? "lb" : "food units";
            return (
              <tr key={k}>
                <th scope="row">
                  {commodities[k].name}
                  <small>
                    {pound
                      ? silver(trialPrices[k] / coinValueInCopper.sp) + "/lb"
                      : trialPrices[k] + " cp/unit"}
                  </small>
                </th>
                <td>
                  {production[k].toLocaleString()} {unit}
                </td>
                <td>
                  {delivery[k].toLocaleString()} {unit}
                  <small>
                    {silver(
                      (delivery[k] * trialPrices[k]) /
                        coinValueInCopper.sp /
                        12,
                    )}
                    /mo
                  </small>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p>
        At a {rent.share}% farm share, the holding receives{" "}
        <strong>{silver(annualGoodsValueSp(delivery))}</strong> in goods on{" "}
        {date ?? "All-Harvest"}
        {tithe && " after tithe"}. Divide by 12 for the monthly average. One
        food unit feeds one person for a day.
      </p>
      {rent.capped && (
        <p>The goods target limits how much the holding can collect.</p>
      )}
    </details>
  );
}

function Breakdown({ data, rent }: { data: HoldingRecord; rent: Rent }) {
  const rows = rentLines(data.rentRoll ?? [], rent);
  if (!rows.length) return null;
  const parcels = new Map(data.parcels.map((p) => [p.key, p]));
  return (
    <details>
      <summary>Dues by subhex</summary>
      <p>
        Settlement size sets the base split. Silver includes any coin paid in
        place of goods. Monthly averages before tithe.
      </p>
      <table>
        <thead>
          <tr>
            <th>Subhex</th>
            <th>Taxable</th>
            <th>Silver</th>
            <th>Goods value</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const p = parcels.get(row.key);
            const label = p?.legacy?.settlement ?? p?.review?.sites[0]?.name;
            return (
              <tr key={row.key}>
                <th scope="row">
                  {row.key}
                  {label && <small>{label}</small>}
                  <small>
                    {row.tier} · {percent(row.silverPercent)} base silver
                  </small>
                </th>
                <td>{row.taxable.toLocaleString()}</td>
                <td>{silver(row.silverSp)}</td>
                <td>{silver(row.goodsSp)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </details>
  );
}
export function IncomeSummary(
  props: Props & { financesOnly?: boolean; inRegister?: boolean },
) {
  const d = props.data;
  return (
    <>
      <RentCard
        key={JSON.stringify([
          d?.territoryId,
          d?.characterId,
          d?.capacity?.revision,
          d?.harvest?.rent?.share,
          d?.heldAt,
          props.locked,
        ])}
        {...props}
      />
      {d?.supplyPlan?.commodities && (
        <CommodityStores
          key={[
            d.territoryId,
            d.characterId,
            d.capacity?.revision,
            d.supplyPlan.version,
          ].join("-")}
          data={d}
          refresh={props.refresh}
          locked={props.locked}
        />
      )}
      {!props.financesOnly && d?.monthlyAccounts && (
        <HoldingAccounts
          showStatement={!props.inRegister}
          key={JSON.stringify([
            d.characterId,
            d.territoryId,
            d.monthlyAccounts.expenses.map((e) => e.id),
          ])}
          data={d}
          refresh={props.refresh}
          locked={props.locked}
        />
      )}
      {d?.review && !props.inRegister && (
        <CountyMarket data={d} refresh={props.refresh} />
      )}
    </>
  );
}
function RentCard({
  workforce,
  rateSp,
  tithe,
  fields,
  workers = workforce?.available,
  data,
  refresh,
  locked,
}: Props) {
  const taxable = workforce?.taxable;
  const saved = data?.harvest?.rent?.share ?? standardShare;
  const [share, set] = useState(saved);
  const income = projectIncome(fields, taxable, rateSp, !!tithe, data, share);
  const rent = income.rent;
  const goods = rent && netRentDelivery(rent.delivery, tithe);
  return (
    <section
      className="territory-development-card territory-income-card rent-card"
      aria-label="Rent in silver and goods"
    >
      <div className="territory-card-heading">
        <span className="territory-section-icon">
          <Coins size={19} />
        </span>
        <div>
          <h3>Rent in silver and goods</h3>
          {share !== saved && <strong>Preview · {share}% farm share</strong>}
          <p>
            {!rateSp
              ? "No domain dues at this class and level."
              : taxable == null
                ? "The DM needs to confirm the taxable population."
                : taxable.toLocaleString() +
                  " taxable residents × " +
                  rateSp +
                  " sp = " +
                  silver(income.dues) +
                  " per month before relief and tithe."}
          </p>
        </div>
      </div>
      <div className="territory-income-grid">
        <div>
          <span>Monthly silver{tithe ? " after tithe" : ""}</span>
          <strong>{silver(income.netSilver)}</strong>
        </div>
        <div>
          <span>Goods per month (average){tithe ? " after tithe" : ""}</span>
          <strong>{silver(income.netGoods)}</strong>
        </div>
        <div>
          <span>Goods at harvest{tithe ? " after tithe" : ""}</span>
          <strong>{silver(goods && annualGoodsValueSp(goods))}</strong>
        </div>
        {tithe && (
          <div>
            <span>Monthly church tithe</span>
            <strong>{silver(income.church)}</strong>
          </div>
        )}
      </div>
      {rent && rent.duesSp > 0 && (
        <>
          <p className="rent-mix">
            <strong>
              Farm rent · {silver(rent.goodsSp + rent.shortfallSp)} per month
              {tithe ? " before tithe" : ""}
            </strong>
            <span>
              {silver(rent.goodsSp)} in goods and {silver(rent.shortfallSp)} in
              coin. The silver total above already includes this payment.
            </span>
          </p>
          {data?.harvest?.rent && data.capacity && (
            <FarmShare
              set={set}
              next={rent}
              supported={income.supported}
              data={data}
              refresh={refresh}
              locked={locked}
            />
          )}
          <details className="rent-calculation">
            <summary>How rent is calculated</summary>
            <p>
              Settlement sizes set the monthly target at{" "}
              {percent(rent.silverPercent)} silver and{" "}
              {percent(100 - rent.silverPercent)} goods. These amounts are
              before tithe.
            </p>
            <dl className="harvest-lines">
              <div>
                <dt>Base silver</dt>
                <dd>{silver(rent.baseSilverSp)}</dd>
              </div>
              <div>
                <dt>Farm rent target</dt>
                <dd>{silver(rent.targetGoodsSp)}</dd>
              </div>
              <div>
                <dt>Standard harvest share per month</dt>
                <dd>{silver(rent.goodsSp + rent.reliefSp)}</dd>
              </div>
              <div>
                <dt>Farm payment in silver</dt>
                <dd>{silver(rent.shortfallSp)}</dd>
              </div>
              {rent.reliefSp > 0 && (
                <div>
                  <dt>Goods waived by lowering the share</dt>
                  <dd>{silver(rent.reliefSp)}</dd>
                </div>
              )}
            </dl>
            <p>
              Farms pay the difference in silver between their rent target and
              the standard {standardShare}% harvest share. Lowering the share
              gives produce back to residents without increasing the coin
              payment.
            </p>
          </details>
          {income.production && goods && (
            <HarvestValue
              production={income.production}
              fields={fields ?? data?.capacity?.fields}
              delivery={goods}
              rent={rent}
              date={data?.harvest?.harvestDate}
              tithe={tithe}
            />
          )}
          {data && <Breakdown data={data} rent={rent} />}
        </>
      )}
      <div className="territory-population-breakdown">
        <span>
          <small>Food after rent</small>
          <strong>
            {income.supported == null
              ? "Unknown"
              : income.supported.toLocaleString() + " people"}
          </strong>
        </span>
        <span>
          <small>Available workers</small>
          <strong>{workers?.toLocaleString() ?? "Unknown"}</strong>
        </span>
        <span>
          <small>Taxable residents</small>
          <strong>{taxable?.toLocaleString() ?? "Unknown"}</strong>
        </span>
      </div>
      {workforce?.pending && (
        <p>
          Only confirmed taxable counts contribute. Some counts need DM review.
        </p>
      )}
      <p className="territory-season-note">
        {data?.monthlyAccounts
          ? "The treasury collects whole silver pieces at month end. Fractions carry forward. Goods go to stores at harvest."
          : "Forecast only. Goods are valued in silver."}{" "}
        {tithe && "The church receives 10% of each portion."}
      </p>
    </section>
  );
}
