import { useState } from "react";
import { CirclePause, Pickaxe } from "lucide-react";
import type { LandCommand } from "../../shared/land";
import type { Deposit } from "../../shared/capacity";
import { minerals } from "../../shared/commodities";
import "./TerritoryIncome.css";
import { coinValueInCopper } from "../../shared/coins";
import {
  maxMiners,
  engineerCost,
  describeDeposit,
  fullGradeLb,
  oreForProject,
  reservedOre,
  sameOre,
  validOreWeight,
  type MineReport,
  type OreLot,
  type OreReserve,
} from "../../shared/mining";
import { silver } from "../app/territoryIncome";

const amount = (cp: number) => silver(cp / coinValueInCopper.sp);
const weight = (lb: number) => lb.toLocaleString() + " lb";
const inventory = (lots: OreLot[]) =>
  lots.map((l) => weight(l.lb) + " " + describeDeposit(l)).join(", ") || "None";

function heldInventory(lots: OreLot[], reserves: OreReserve[]) {
  return (
    reservedOre(lots, reserves)
      .map(
        (l) =>
          weight(l.lb) +
          " " +
          minerals[l.mineral] +
          " (" +
          l.grade +
          "%) · " +
          weight(fullGradeLb(l.lb, l.grade)) +
          " at 100%",
      )
      .join(", ") || "None"
  );
}

function OreReserveControl({
  id,
  ore,
  saved,
  opening,
  busy,
  assign,
}: {
  id: string;
  ore: Deposit;
  saved?: OreReserve;
  opening: OreLot[];
  busy?: boolean;
  assign: (order: LandCommand["order"]) => void;
}) {
  const { mineral, grade } = ore;
  const [mode, choose] = useState(
    saved?.projectLb
      ? "project"
      : saved?.lb === "all"
        ? "all"
        : saved
          ? "weight"
          : "sell",
  );
  const [value, set] = useState(
    typeof saved?.lb === "number" ? String(saved.projectLb ?? saved.lb) : "",
  );
  const project = mode === "project";
  const requested = Number(value);
  const target =
    mode === "sell"
      ? 0
      : mode === "all"
        ? "all"
        : project
          ? oreForProject(requested, grade)
          : requested > 0 && validOreWeight(requested)
            ? requested
            : undefined;
  const changed =
    target !== (saved?.lb ?? 0) ||
    (project ? requested : undefined) !== saved?.projectLb;
  const available =
    reservedOre(opening, [{ mineral, grade, lb: "all" }])[0]?.lb ?? 0;
  return (
    <form
      className="mine-reserve"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy && changed && target !== undefined)
          assign({
            op: "oreReserve",
            id,
            mineral,
            grade,
            lb: project ? requested : target,
            ...(project ? { basis: "project" as const } : {}),
          });
      }}
    >
      <label>
        {minerals[mineral]} · {grade}% quality
        <select
          value={mode}
          disabled={busy}
          onChange={(e) => {
            choose(e.target.value);
            set("");
          }}
        >
          <option value="sell">Sell available ore</option>
          <option value="weight">Reserve by weight</option>
          <option value="project">Reserve for a project</option>
          <option value="all">Stockpile everything</option>
        </select>
      </label>
      {(project || mode === "weight") && (
        <label>
          {project ? "Required at 100% (lb)" : "Ore to keep (lb)"}
          <input
            type="number"
            inputMode="decimal"
            required
            min={project ? 0.001 : 0.2}
            step={project ? 0.001 : 0.2}
            value={value}
            disabled={busy}
            onChange={(e) => set(e.target.value)}
          />
        </label>
      )}
      {changed && (
        <button
          className="secondary-action"
          disabled={busy || target === undefined}
        >
          {target === 0 ? "Release reserve" : "Save reserve"}
        </button>
      )}
      {mode !== "sell" && (
        <div className="mine-preview" aria-live="polite">
          {target === "all" ? (
            "Keep all current and future ore of this quality."
          ) : target === undefined ? (
            project ? (
              "Enter the weight the project needs at 100% quality."
            ) : (
              "Enter pounds in steps of 0.2."
            )
          ) : (
            <>
              {weight(target)} of ore supplies{" "}
              {weight(fullGradeLb(target, grade))} at 100% quality.
              {project &&
                fullGradeLb(target, grade) > requested &&
                " Rounded up to the next 0.2 lb of ore."}{" "}
              {available < target
                ? weight(target - available) + " still needed from production."
                : "Enough in stock."}
            </>
          )}
        </div>
      )}
    </form>
  );
}

export function MineStatus({
  report,
  held,
}: {
  report?: Pick<MineReport, "miners">;
  held?: boolean;
}) {
  const running = !!report?.miners && !held;
  const Icon = running ? Pickaxe : CirclePause;
  return (
    <span className={"mine-status " + (running ? "working" : "stopped")}>
      <Icon aria-hidden size={15} />
      {held ? "On hold" : running ? "Operating" : "Stopped"}
    </span>
  );
}

export function MineAccounts({
  report: r,
  available = 0,
  estimates,
  dwarvenEstimates,
  held,
  busy,
  assign,
}: {
  report: MineReport;
  available?: number;
  estimates?: number[];
  dwarvenEstimates?: number[];
  held?: boolean;
  busy?: boolean;
  assign?: (order: LandCommand["order"]) => void;
}) {
  const [value, set] = useState(String(r.miners || (available ? 1 : 0)));
  const [useDwarf, chooseDwarf] = useState(false);
  const [dismissing, confirmDismissal] = useState(false);
  const dwarf = useDwarf && !!r.dwarfAvailable;
  const hire = dwarf ? "dwarven" : !r.engineer ? "standard" : undefined;
  const crew = Number(value);
  const limit = Math.min(maxMiners, r.miners + available);
  const valid =
    value !== "" && Number.isInteger(crew) && crew >= 1 && crew <= limit;
  const net = valid && (dwarf ? dwarvenEstimates : estimates)?.[crew];
  const title =
    r.engineer === "dwarven" ? "Dwarven engineer" : "Engineer-miner";
  const rate = r.engineer ? engineerCost(r.engineer) / coinValueInCopper.gp : 0;
  const sold = r.sales.reduce((n, s) => n + s.lb, 0);
  const distant = r.sales.reduce((n, s) => n + (s.longHaul ? s.lb : 0), 0);
  const grades = [r.deposit, ...r.opening, ...(r.reserves ?? [])].filter(
    (ore, i, all) => all.findIndex((x) => sameOre(x, ore)) === i,
  );
  return (
    <section className="mine-accounts" aria-label={"Mine at " + r.cell}>
      <h4>
        {r.depot ? (
          "Ore from stores"
        ) : (
          <>
            Mine · {r.cell} <MineStatus report={r} held={held} />
          </>
        )}
      </h4>
      {!r.depot && (
        <p>
          <b>{describeDeposit(r.deposit)}</b> ·{" "}
          {r.miners
            ? r.miners + (r.miners === 1 ? " miner" : " miners")
            : "No extraction"}
        </p>
      )}
      {held ? (
        <p>Work and payments are frozen.</p>
      ) : (
        !r.depot &&
        !r.miners &&
        r.engineerCp != null && (
          <p className="mine-reason">
            {r.engineer
              ? title + " retained · " + rate + " gp/month until dismissed."
              : assign
                ? "Hire an engineer-miner to start extraction. Choose 1–30 residents below."
                : "No engineer hired."}{" "}
            Unreserved ore can still sell.
          </p>
        )
      )}
      <dl className="harvest-lines">
        <div>
          <dt>In stock</dt>
          <dd>{inventory(r.opening)}</dd>
        </div>
        {!!r.reserves?.length && (
          <div>
            <dt>Reserved in stock</dt>
            <dd>{heldInventory(r.opening, r.reserves)}</dd>
          </div>
        )}
        <div>
          <dt>Extracted</dt>
          <dd>{weight(r.extractedLb)}</dd>
        </div>
        <div>
          <dt>Sold · {weight(sold)}</dt>
          <dd>{amount(r.grossCp)}</dd>
        </div>
        {r.longHaul != null && (
          <div>
            <dt>Local / long-haul</dt>
            <dd>
              {weight(sold - distant)} / {r.longHaul ? weight(distant) : "Off"}
            </dd>
          </div>
        )}
        <div>
          <dt>Miner wages</dt>
          <dd>{amount(r.wagesCp)}</dd>
        </div>
        {r.engineerCp != null && (
          <div>
            <dt>{title}</dt>
            <dd>{amount(r.engineerCp)}</dd>
          </div>
        )}
        <div>
          <dt>Site upkeep</dt>
          <dd>{amount(r.maintenanceCp)}</dd>
        </div>
        <div>
          <dt>Freight</dt>
          <dd>{amount(r.freightCp)}</dd>
        </div>
        {r.commissionPercent != null && r.longHaul && (
          <div>
            <dt>
              Merchant commission · {r.commissionPercent}% of long-haul sales
            </dt>
            <dd>{amount(r.commissionCp ?? 0)}</dd>
          </div>
        )}
        <div>
          <dt>Net income</dt>
          <dd className={r.netCp < 0 ? "unpaid" : ""}>{amount(r.netCp)}</dd>
        </div>
        <div>
          <dt>Stock after sales</dt>
          <dd>{inventory(r.stock)}</dd>
        </div>
        {!!r.reserves?.length && (
          <div>
            <dt>Reserved after sales</dt>
            <dd>{heldInventory(r.stock, r.reserves)}</dd>
          </div>
        )}
      </dl>
      {r.sales.length > 0 && (
        <details>
          <summary>Buyers and cargo</summary>
          <p>
            When mines compete, buyers give larger orders to mines with lower
            freight costs. Beyond 162 miles, each additional 27 miles adds 10%
            of base freight. Dwarven guilds share their orders among mines with
            a hired dwarven engineer.
          </p>
          {r.sales.map((s, i) => (
            <p key={i}>
              {s.buyer} · {weight(s.lb)} {describeDeposit(s)} ·{" "}
              {s.longHaul != null && (s.longHaul ? "Long-haul · " : "Local · ")}
              {amount(s.grossCp)} less {amount(s.freightCp)} freight
              {!!s.commissionCp && (
                <> and {amount(s.commissionCp)} commission</>
              )}
              {s.miles != null && <> · {s.miles.toLocaleString()} mi</>}
              {!!s.premiumPercent && (
                <>
                  {" "}
                  (includes +
                  {s.premiumPercent.toLocaleString(undefined, {
                    maximumFractionDigits: 1,
                  })}
                  % for distance)
                </>
              )}
            </p>
          ))}
        </details>
      )}
      {r.recruiting && (
        <p role="status">Dwarven engineer requested · Awaiting DM ruling</p>
      )}
      {r.dwarfAvailable && (
        <p role="status">Dwarven engineer available · No fee until hired</p>
      )}
      {assign && !r.depot && (
        <>
          <h4>Ore reserve</h4>
          <p>
            Keep ore for gifts or projects. Each month, new production fills the
            reserve before merchants sell the surplus.
          </p>
          {grades.map((ore) => {
            const saved = r.reserves?.find((x) => sameOre(x, ore));
            return (
              <OreReserveControl
                key={[ore.mineral, ore.grade, saved?.lb, saved?.projectLb].join(
                  "-",
                )}
                id={r.id}
                ore={ore}
                opening={r.opening}
                saved={saved}
                busy={busy}
                assign={assign}
              />
            );
          })}
          <label className="mine-actions">
            <input
              type="checkbox"
              checked={r.longHaul !== false}
              disabled={busy}
              onChange={(e) =>
                assign({
                  op: "mineFreight",
                  id: r.id,
                  longHaul: e.currentTarget.checked,
                })
              }
            />
            Sell surplus on long-haul routes
          </label>
          <p>
            Buyers within six travel hexes (162 miles) get first choice.
            {r.commissionPercent != null && r.commissionPercent > 0 && (
              <>
                {" "}
                Merchants arrange guarded caravans for a {r.commissionPercent}%
                commission on distant sales.
              </>
            )}{" "}
            Surplus ships only when the sale earns more than freight and
            commission.
          </p>
          {limit > 0 ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (valid && (hire || crew !== r.miners) && !busy)
                  assign({
                    op: "miners",
                    id: r.id,
                    miners: crew,
                    ...(hire ? { hire } : {}),
                  });
              }}
            >
              {r.dwarfAvailable && (
                <label>
                  Engineer
                  <select
                    value={dwarf ? "dwarven" : "standard"}
                    onChange={(e) => chooseDwarf(e.target.value === "dwarven")}
                  >
                    <option value="standard">
                      {r.engineer ? "Keep standard" : "Standard"} · 150 gp/month
                    </option>
                    <option value="dwarven">Dwarven · 300 gp/month</option>
                  </select>
                </label>
              )}
              <label>
                Miners at {r.cell} · 1–{limit}
                <input
                  required
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={limit}
                  value={value}
                  onChange={(e) => set(e.target.value)}
                />
              </label>
              <div className="mine-preview" aria-live="polite">
                {hire && (
                  <p>
                    {dwarf
                      ? "Dwarven engineer · +20% output and guild buyers"
                      : "Engineer-miner"}{" "}
                    · {engineerCost(hire) / coinValueInCopper.gp} gp/month until
                    dismissed.
                  </p>
                )}
                {!valid ? (
                  <p>Choose 1–{limit} available miners.</p>
                ) : (
                  typeof net === "number" && (
                    <p className={net < 0 ? "unpaid" : ""}>
                      Projected net with this crew · {amount(net)}
                    </p>
                  )
                )}
              </div>
              <button
                className="secondary-action"
                disabled={busy || !valid || (!hire && crew === r.miners)}
              >
                {hire
                  ? r.engineer
                    ? "Replace engineer and save crew"
                    : "Hire engineer and start mine"
                  : r.miners
                    ? "Save crew"
                    : "Restart extraction"}
              </button>
            </form>
          ) : (
            <p>No residents are available to work this mine.</p>
          )}
          {r.engineer && (
            <div className="mine-actions">
              {r.miners > 0 && (
                <>
                  <button
                    className="secondary-action"
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      assign({ op: "miners", id: r.id, miners: 0 })
                    }
                  >
                    Stop extraction
                  </button>
                  <span>The engineer stays on payroll at {rate} gp/month.</span>
                </>
              )}
              {!dismissing ? (
                <button
                  type="button"
                  className="secondary-action"
                  disabled={busy}
                  onClick={() => confirmDismissal(true)}
                >
                  Dismiss engineer
                </button>
              ) : (
                <>
                  <p>
                    End the {rate} gp monthly wage
                    {r.miners ? " and release the crew" : ""}?
                    {r.engineer === "dwarven"
                      ? " Hiring another dwarf requires a new ruling."
                      : ""}
                  </p>
                  <button
                    className="secondary-action"
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      assign({ op: "engineer", action: "dismiss", id: r.id })
                    }
                  >
                    Confirm dismissal
                  </button>
                  <button
                    className="secondary-action"
                    type="button"
                    disabled={busy}
                    onClick={() => confirmDismissal(false)}
                  >
                    Keep engineer
                  </button>
                </>
              )}
            </div>
          )}
          {r.recruiting ? (
            <button
              type="button"
              className="secondary-action"
              disabled={busy}
              onClick={() => assign({ op: "cancel", id: r.recruiting! })}
            >
              Cancel search
            </button>
          ) : (
            !r.dwarfAvailable &&
            r.engineer !== "dwarven" && (
              <div className="mine-actions">
                <button
                  type="button"
                  className="secondary-action"
                  disabled={busy}
                  onClick={() =>
                    assign({ op: "engineer", action: "attract", id: r.id })
                  }
                >
                  Attract a dwarven engineer
                </button>
                <span>
                  Requires a DM ruling. If hired, 300 gp/month for 20% more
                  output and access to city guild buyers for iron, copper and
                  rare metals.
                </span>
              </div>
            )
          )}
        </>
      )}
    </section>
  );
}
