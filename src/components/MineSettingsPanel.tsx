import { useState } from "react";
import { Pickaxe } from "lucide-react";
import { minerals } from "../../shared/commodities";
import { coinValueInCopper } from "../../shared/coins";
import type { HoldingRecord } from "../../shared/holding";
import {
  defaultMineRates,
  marketOres,
  maxMiners,
  mineLimits,
  type MineSettings,
  type MarketOre,
  type Engineer,
} from "../../shared/mining";
import { mineMonth, type Mine } from "../../shared/mineSales";
import { useForecastCommand } from "./HarvestPanel";
import "./MineSettingsPanel.css";

type Props = { data: HoldingRecord; refresh: () => void };
type Preview = NonNullable<NonNullable<HoldingRecord["review"]>["minePreview"]>;

function average(
  preview: Preview,
  rates: MineSettings,
  mineral: MarketOre,
  grade: number,
  miners: number,
  engineer: Engineer,
  longHaul: boolean,
) {
  const mine: Mine = {
    id: "preview",
    cell: "",
    miners,
    engineer,
    longHaul,
    stock: [],
    since: preview.month,
    deposit: { mineral, grade },
  };
  let net = 0;
  for (let i = 0; i < 12; i++) {
    const [report] = mineMonth(
      [mine],
      preview.sources,
      preview.month + i,
      {},
      rates,
    );
    mine.stock = report.stock;
    net += report.netCp;
  }
  return net / (12 * coinValueInCopper.gp);
}
const valid = (n: number, max: number) =>
  Number.isInteger(n) && n >= 1 && n <= max;

export function MineSettingsPanel({ data, refresh }: Props) {
  const [expanded, expand] = useState(false);
  const [grade, setGrade] = useState(50);
  const [miners, setMiners] = useState(maxMiners);
  const [longHaul, setLongHaul] = useState(true);
  const [draft, edit] = useState<MineSettings>();
  const { save, error, busy } = useForecastCommand({ data, refresh });
  const saved = data.review?.mineRates;
  const preview = data.review?.minePreview;
  if (!saved || !data.capacity || !data.controlled) return null;
  const rates = draft ?? saved;
  const dirty =
    rates.commissionPercent !== saved.commissionPercent ||
    marketOres.some(
      (k) =>
        rates.yields[k] !== saved.yields[k] ||
        rates.prices[k] !== saved.prices[k],
    );
  const stale = dirty && saved.version !== rates.version;
  const validCommission =
    Number.isInteger(rates.commissionPercent) &&
    rates.commissionPercent >= 0 &&
    rates.commissionPercent <= 100;
  const canTest = valid(grade, 100) && valid(miners, maxMiners);
  function field(key: MarketOre, prop: "yields" | "prices") {
    const price = prop === "prices";
    const label = price ? "cp/lb" : "lb/miner";
    return (
      <label>
        <span>{label}</span>
        <input
          type="number"
          min={1}
          max={price ? mineLimits.price : mineLimits.yield}
          step={1}
          required
          disabled={busy}
          aria-label={minerals[key] + " " + label}
          value={rates[prop][key] || ""}
          onChange={(e) =>
            edit({
              ...rates,
              version: dirty ? rates.version : saved!.version,
              [prop]: { ...rates[prop], [key]: Number(e.target.value) },
            })
          }
        />
      </label>
    );
  }
  return (
    <details
      className="mine-settings"
      onToggle={(e) => expand(e.currentTarget.open)}
    >
      <summary>
        <Pickaxe size={17} aria-hidden /> Mine production and prices · DM only
      </summary>
      {expanded && (
        <>
          <p>
            Set monthly pounds per miner and the price in copper per pound at
            100% quality. Saving updates all player holdings. Earlier statements
            stay unchanged.
          </p>
          <div className="mine-trial">
            <strong>Test at {data.name}</strong>
            <label>
              Ore quality (%){" "}
              <input
                type="number"
                min={1}
                max={100}
                value={grade || ""}
                onChange={(e) => setGrade(Number(e.target.value))}
              />
            </label>
            <label>
              Miners{" "}
              <input
                type="number"
                min={1}
                max={maxMiners}
                value={miners || ""}
                onChange={(e) => setMiners(Number(e.target.value))}
              />
            </label>
          </div>
          {preview && (
            <label className="mine-actions">
              <input
                type="checkbox"
                checked={longHaul}
                onChange={(e) => setLongHaul(e.currentTarget.checked)}
              />
              Include long-haul surplus sales in this trial
            </label>
          )}
          {preview && (
            <p>
              Average monthly profit over 12 months, after wages, upkeep and
              freight. Each row tests one new mine with today's routes, no
              starting stock and no competing mines. Grade and crew are for
              testing only.
            </p>
          )}
          {preview && !preview.sources.length && (
            <p role="status">
              No outbound trade routes are available. Ore stays in stock.
            </p>
          )}
          {!canTest && <p>Choose 1–100% quality and 1–{maxMiners} miners.</p>}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy && dirty && !stale && validCommission)
                void save({ op: "mineRates", ...rates });
            }}
          >
            <label className="mine-commission">
              Long-haul merchant commission (%)
              <input
                type="number"
                required
                min={0}
                max={100}
                step={1}
                disabled={busy}
                value={
                  Number.isNaN(rates.commissionPercent)
                    ? ""
                    : rates.commissionPercent
                }
                onChange={(e) =>
                  edit({
                    ...rates,
                    version: dirty ? rates.version : saved.version,
                    commissionPercent: e.currentTarget.valueAsNumber,
                  })
                }
              />
            </label>
            <p>
              Merchants arrange guarded caravans for sales beyond 162 miles.
              They take this percentage of the sale price in addition to
              freight. Local sales are exempt.
            </p>
            <div className="mine-grid mine-head" aria-hidden>
              <strong>Ore</strong>
              <strong>lb/miner</strong>
              <strong>cp/lb</strong>
              <strong>Standard</strong>
              <strong>Dwarven</strong>
            </div>
            {marketOres.map((k) => {
              const show =
                preview &&
                canTest &&
                validCommission &&
                valid(rates.yields[k], mineLimits.yield) &&
                valid(rates.prices[k], mineLimits.price);
              return (
                <div className="mine-grid" key={k}>
                  <strong>{minerals[k]}</strong>
                  {field(k, "yields")}
                  {field(k, "prices")}
                  {(["standard", "dwarven"] as const).map((engineer) => {
                    const net = show
                      ? average(
                          preview,
                          rates,
                          k,
                          grade,
                          miners,
                          engineer,
                          longHaul,
                        )
                      : undefined;
                    return (
                      <output
                        key={engineer}
                        aria-label={
                          minerals[k] + " with " + engineer + " engineer"
                        }
                        className={net != null && net < 0 ? "loss" : ""}
                      >
                        <span>
                          {engineer === "standard" ? "Standard" : "Dwarven"}
                        </span>
                        {net == null
                          ? "—"
                          : net.toLocaleString(undefined, {
                              maximumFractionDigits: 2,
                              signDisplay: "exceptZero",
                            }) + " gp"}
                      </output>
                    );
                  })}
                </div>
              );
            })}
            <p>
              Royal mints in Damocles and Beryll buy copper, silver, gold and
              platinum at the set price adjusted for quality. Copper can also go
              to county buyers. A mineral roll of 12 reveals platinum. Towns,
              keeps and cities buy cold iron, adamantite and mithral. Dwarven
              engineers also bring guild orders from cities for these metals,
              copper and iron at 125% of the grade-adjusted base price. In play,
              competing mines share each buyer’s orders. Local sales settle
              first. Only surplus ore travels farther than six hexes. Cheaper
              freight earns a larger share in each round. Beyond 162 miles, each
              additional 27 miles adds 10% of base freight. Unsold ore stays at
              the mine.
            </p>
            <div className="mine-buttons">
              <button
                className="primary-action"
                disabled={busy || stale || !dirty || !validCommission}
              >
                {busy ? "Saving…" : "Save campaign rates"}
              </button>
              <button
                type="button"
                className="secondary-action"
                disabled={busy || stale}
                onClick={() =>
                  edit({ ...defaultMineRates, version: saved.version })
                }
              >
                Use defaults
              </button>
              {dirty && (
                <button
                  type="button"
                  className="secondary-action"
                  disabled={busy}
                  onClick={() => edit(undefined)}
                >
                  Use saved rates
                </button>
              )}
            </div>
            {error && <p role="alert">{error}</p>}
            {stale ? (
              <p role="alert">
                Campaign rates changed while you were editing. Load the saved
                rates to continue.
              </p>
            ) : (
              <p role="status">
                {dirty
                  ? "Unsaved changes · Preview only"
                  : "Showing saved campaign rates"}
              </p>
            )}
          </form>
        </>
      )}
    </details>
  );
}
