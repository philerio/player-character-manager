import { useState } from "react";
import {
  defaultOrchardPolicy,
  orchardPolicies,
  type OrchardPolicy,
} from "../../shared/capacity";
import { coinValueInCopper } from "../../shared/coins";
import {
  fruitTravelDays,
  type OrchardComparison,
  type CropYear,
} from "../../shared/freight";
import { orchardYields } from "../../shared/harvest";
import type { LandAddress } from "../../shared/land";
import { useHoldingRecord } from "./useHoldingRecord";
import "./OrchardPlan.css";

const number = (n: number) =>
  n.toLocaleString(undefined, { maximumFractionDigits: 3 });
const gold = (cp: number) => number(cp / coinValueInCopper.gp) + " gp";
const change = (cp: number) => (cp > 0 ? "+" : "") + gold(cp);
const explanations = {
  feed: "Fill the year’s food gap before offering fruit to merchants.",
  sell: "Offer the crop to buyers. Use unsold fruit to cover a food shortage.",
  cash: "Offer the whole crop for sale. Even unsold fruit stays out of food stores.",
};

export function OrchardChoice({
  policy,
  choose,
  label = "Use of fruit",
}: {
  policy: OrchardPolicy;
  choose: (policy: OrchardPolicy) => void;
  label?: string;
}) {
  return (
    <div className="orchard-choice">
      <label>
        {label}
        <select
          value={policy}
          onChange={(event) => choose(event.target.value as OrchardPolicy)}
        >
          {Object.entries(orchardPolicies).map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <small>{explanations[policy]}</small>
    </div>
  );
}

function Outcomes({
  year: y,
  farm,
  price,
}: {
  year: CropYear;
  farm: CropYear;
  price: number;
}) {
  const imports = y.foodCp + y.freightCp;
  const extra = imports - farm.foodCp - farm.freightCp;
  const lost = farm.farmSalesCp - y.farmSalesCp;
  return (
    <>
      <p>
        {number(y.fruitLb)} lb of fruit across the holding · {number(y.eatenLb)}{" "}
        lb for food · {number(y.soldLb)} lb sold · {number(y.leftoverLb)} lb
        left
      </p>
      {y.buyers > 0 && (
        <p>
          {y.buyers === 1
            ? "Sole fruit buyer"
            : "Largest of " + y.buyers + " buyers"}{" "}
          · <b>{y.mainBuyer}</b>
        </p>
      )}
      {!y.buyers && y.leftoverLb >= 1 && (
        <p className="orchard-warning">
          No reachable buyer can take the remaining fruit at a profit.
        </p>
      )}
      <dl>
        <div>
          <dt>People fed locally</dt>
          <dd>
            {number(farm.supported)} → {number(y.supported)}
          </dd>
        </div>
        <div>
          <dt>Food units needed</dt>
          <dd>
            {number(farm.gap)} → {number(y.gap)}
          </dd>
        </div>
        <div>
          <dt>Fruit sales</dt>
          <dd>{gold(y.fruitSalesCp)}</dd>
        </div>
        <div>
          <dt>Other crop sales</dt>
          <dd>{gold(y.farmSalesCp)}</dd>
        </div>
        <div>
          <dt>Outbound freight</dt>
          <dd>{gold(y.salesFreightCp)}</dd>
        </div>
        <div>
          <dt>Food purchases</dt>
          <dd>{gold(y.foodCp)}</dd>
        </div>
        <div>
          <dt>Inbound freight</dt>
          <dd>{gold(y.freightCp)}</dd>
        </div>
        <div>
          <dt>Annual trade balance</dt>
          <dd>
            {gold(farm.netCp)} → {gold(y.netCp)}
          </dd>
        </div>
        {price > 0 && (
          <div>
            <dt>After planting, vs. fields</dt>
            <dd>{change(y.netCp - farm.netCp - price)}</dd>
          </div>
        )}
      </dl>
      {lost > 0 && (
        <p>
          Fields would bring in {gold(lost)} more from other crops before
          freight.
        </p>
      )}
      {extra !== 0 && (
        <p>
          {gold(Math.abs(extra))} {extra > 0 ? "more" : "less"} for delivered
          food than with fields.
        </p>
      )}
      {y.singleSupplier && (
        <p>Only {y.singleSupplier} supplies the planned food imports.</p>
      )}
      {y.missing > 0 && (
        <p className="orchard-warning">
          {number(y.missing)} food units still missing after deliveries. The
          balance excludes food that cannot be delivered.
        </p>
      )}
    </>
  );
}

function Projection({
  plan,
  policy,
}: {
  plan: OrchardComparison;
  policy: OrchardPolicy;
}) {
  const { farm, plantingCp } = plan;
  const stages = plan.stages[policy];
  return (
    <section className="orchard-plan" aria-label="Orchard comparison">
      <p>
        {plan.cell
          ? "Replacing the farm at " + plan.cell
          : "Planting instead of the standard field mix"}{" "}
        · {gold(plantingCp)} estimated once for planting. No charge now.
      </p>
      {!plan.cell && (
        <p>
          Current annual balance · {gold(plan.current.netCp)}. With new fields ·{" "}
          {gold(farm.netCp)}.
        </p>
      )}
      <strong>Change from fields by harvest</strong>
      {stages.map((y, i) => {
        const delta = y.netCp - farm.netCp - (i === 0 ? plantingCp : 0);
        return (
          <details key={i}>
            <summary>
              <span>
                {["First", "Second", "Mature"][i]} · {orchardYields[i]}%
              </span>
              <b className={delta < 0 ? "orchard-loss" : ""}>{change(delta)}</b>
              {y.missing > 0 && (
                <small className="orchard-warning">Food shortfall</small>
              )}
            </summary>
            <Outcomes year={y} farm={farm} price={i === 0 ? plantingCp : 0} />
          </details>
        );
      })}
      <p>
        First harvest includes planting. Later figures are annual. Each uses
        today’s buyers, residents and reserves. Sales belong to growers. The
        treasury funds imports.
      </p>
      <small>
        Fresh fruit must arrive within {fruitTravelDays} travel days of harvest.
        Counties already supply {number(plan.supplied)} of {number(plan.demand)}{" "}
        lb in local demand. Merchants can take up to {number(plan.available)} lb
        more.
      </small>
      {farm.missing > 0 && (
        <p className="orchard-warning">
          Fields would leave {number(farm.missing)} food units uncovered.
        </p>
      )}
    </section>
  );
}

export function OrchardReview({ plan }: { plan: OrchardComparison }) {
  const [policy, choose] = useState<OrchardPolicy>(defaultOrchardPolicy);
  return (
    <>
      {plan.current.fruitLb > 0 && (
        <div className="county-outlook">
          <strong>Orchards · next harvest</strong>
          <span>
            {number(plan.current.eatenLb)} lb for residents ·{" "}
            {number(plan.current.soldLb)} lb for buyers ·{" "}
            {number(plan.current.leftoverLb)} lb left
          </span>
          <span>
            {plan.current.buyers
              ? gold(plan.current.fruitSalesCp) +
                " before freight · " +
                (plan.current.buyers === 1 ? "Sole buyer" : "Largest buyer") +
                " · " +
                plan.current.mainBuyer
              : "No fruit sales expected"}
          </span>
          <small>
            Fresh fruit must reach buyers within {fruitTravelDays} travel days.
          </small>
        </div>
      )}
      <details>
        <summary>
          Farm or orchard{plan.cell ? " · " + plan.cell : " · New land"}
        </summary>
        <OrchardChoice
          policy={policy}
          choose={choose}
          label="Compare fruit use"
        />
        <Projection plan={plan} policy={policy} />
      </details>
    </>
  );
}

export function PlantingPreview({
  address,
  area,
  policy,
  choose,
}: {
  address: LandAddress;
  area: number;
  policy: OrchardPolicy;
  choose: (p: OrchardPolicy) => void;
}) {
  const { data, error } = useHoldingRecord(address, area);
  const plan = data?.freight?.orchard;
  return (
    <>
      <OrchardChoice policy={policy} choose={choose} />
      {error ? (
        <p>Couldn’t load the forecast. Reopen the order to retry.</p>
      ) : !data || (plan && plan.area !== area) ? (
        <p>Checking buyers and food routes…</p>
      ) : plan ? (
        <Projection plan={plan} policy={policy} />
      ) : (
        <p>Confirm the census and rent to compare farm income.</p>
      )}
    </>
  );
}
