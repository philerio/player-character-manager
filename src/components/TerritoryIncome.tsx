import { Coins } from "lucide-react";
import { useState } from "react";
import type { Workforce } from "../../shared/census";
import type { HoldingRecord } from "../../shared/holding";
import { commodities } from "../../shared/commodities";
import {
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

function Breakdown({ data, rent }: { data: HoldingRecord; rent: Rent }) {
  const rows = rentLines(data.rentRoll ?? [], rent);
  if (!rows.length) return null;
  const parcels = new Map(data.parcels.map((p) => [p.key, p]));
  return (
    <details>
      <summary>Dues by subhex</summary>
      <p>
        Settlement size sets the silver rate. Each community receives credit for
        its share of the goods delivered. Monthly averages before tithe.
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
                    {row.tier} · {percent(row.silverPercent)} silver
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
export function IncomeSummary(props: Props & { financesOnly?: boolean }) {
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
      {d?.review && <CountyMarket data={d} refresh={props.refresh} />}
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
                  " per month before harvest limits and relief."}
          </p>
        </div>
      </div>
      <div className="territory-income-grid">
        <div>
          <span>Monthly silver{tithe ? " after tithe" : ""}</span>
          <strong>{silver(income.netSilver)}</strong>
        </div>
        <div>
          <span>Monthly goods value{tithe ? " after tithe" : ""}</span>
          <strong>{silver(income.netGoods)}</strong>
        </div>
        <div>
          <span>Church tithe value</span>
          <strong>{silver(income.church)}</strong>
        </div>
      </div>
      {rent && rent.duesSp > 0 && (
        <>
          <p className="rent-mix">
            <strong>Target by settlement size</strong>{" "}
            {percent(rent.silverPercent)} silver ·{" "}
            {percent(100 - rent.silverPercent)} goods
            {rent.shortfallSp >= 0.001 && (
              <span>
                At the standard 10% share, farms fall {silver(rent.shortfallSp)}{" "}
                short of the {silver(rent.targetGoodsSp)} monthly goods target
                before tithe. Residents owe no extra silver.
              </span>
            )}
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
          <details>
            <summary>
              What arrives at harvest{share !== saved ? " · Preview" : ""}
            </summary>
            <p>
              {data?.harvest?.harvestDate ?? "All-Harvest"} ·{" "}
              {silver(income.netGoods! * 12)} worth of goods
              {tithe && " after tithe"}.
            </p>
            {rent.capped && (
              <p>
                The goods portion of annual dues limits the standard farm share.
              </p>
            )}
            <dl className="harvest-lines">
              {(Object.keys(rent.delivery) as (keyof Rent["delivery"])[]).map(
                (k) => (
                  <div key={k}>
                    <dt>{commodities[k].name}</dt>
                    <dd>
                      {goods![k].toLocaleString()}{" "}
                      {commodities[k].unit === "lb" ? "lb" : "food units"}
                    </dd>
                  </div>
                ),
              )}
            </dl>
            <p>
              Fruit has no assessed price yet. The household food forecast
              already excludes food owed as rent.
            </p>
          </details>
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
