import { useState } from "react";
import { IncomeStatement } from "./IncomeStatement";
import { coinValueInCopper, type CoinType } from "../../shared/coins";
import type { HoldingRecord } from "../../shared/holding";
import { silver } from "../app/territoryIncome";
import { useForecastCommand } from "./HarvestPanel";
import { MineAccounts } from "./MineAccounts";

const cost = (cp: number) => silver(cp / coinValueInCopper.sp);
const frequency = { monthly: "month", weekly: "week", annually: "year" };
export function HoldingAccounts({
  showStatement = true,
  data,
  refresh,
  locked,
}: {
  showStatement?: boolean;
  data: HoldingRecord;
  refresh: () => void;
  locked?: boolean;
}) {
  const { last, next, expenses, seat } = data.monthlyAccounts!;
  const held = data.heldAt != null;
  const { save, busy, error } = useForecastCommand({ data, refresh });
  const [label, name] = useState("");
  const [amount, set] = useState("");
  const [coin, choose] = useState<CoinType>("gp");
  const cp = Number(amount) * coinValueInCopper[coin];
  return (
    <section
      aria-label="Monthly accounts"
      className="territory-development-card territory-income-card rent-card upkeep"
    >
      {showStatement && <IncomeStatement data={data} />}
      {!!last?.unpaidCp && (
        <p className="unpaid" role="status">
          Unpaid upkeep · {cost(last.unpaidCp)} carried forward
        </p>
      )}
      {last && (
        <details>
          <summary>
            Last month’s payments · {cost(last.paidCp)} upkeep paid
          </summary>
          <dl className="harvest-lines">
            {last.taxable != null && (
              <div>
                <dt>Taxable residents</dt>
                <dd>{last.taxable.toLocaleString()}</dd>
              </div>
            )}
            {!!last.carrySp && (
              <div>
                <dt>Silver toward next month</dt>
                <dd>{silver(last.carrySp)}</dd>
              </div>
            )}
            <div>
              <dt>Prior debt</dt>
              <dd>{cost(last.priorCp)}</dd>
            </div>
            {last.costs.map((c, i) => (
              <div key={i}>
                <dt>{c.label}</dt>
                <dd>{cost(c.cp)}</dd>
              </div>
            ))}
            <div>
              <dt>Still owed</dt>
              <dd>{cost(last.unpaidCp)}</dd>
            </div>
          </dl>
          {last.mines?.map((r) => (
            <MineAccounts key={r.id} report={r} />
          ))}
        </details>
      )}
      {!!next.mines?.length && (
        <p>
          Mine forecast · {next.date} · {data.workforce?.available ?? 0}{" "}
          available workers. Buyers and freight can change before month end.
        </p>
      )}
      {next.mines?.map((r) => (
        <MineAccounts
          key={[
            r.id,
            r.miners,
            r.engineer,
            r.dwarfAvailable,
            held,
            locked,
          ].join("-")}
          held={held}
          report={r}
          busy={busy}
          available={data.workforce?.available}
          estimates={data.monthlyAccounts?.crewEstimates?.[r.id]}
          dwarvenEstimates={data.monthlyAccounts?.dwarvenEstimates?.[r.id]}
          assign={
            data.review || held || locked
              ? undefined
              : (order) => void save(order)
          }
        />
      ))}
      {(seat || data.review) && <h4>Ruling seat</h4>}
      {seat ? (
        <p>
          Subhex {seat.cell} · {seat.valueGp.toLocaleString()} gp ·{" "}
          {(seat.valueGp / 100).toLocaleString()} gp monthly (1%)
        </p>
      ) : (
        data.review && <p>No manor or keep assessed.</p>
      )}
      {data.review && (
        <p>
          Select a subhex on the DM’s local map and choose{" "}
          <b>Manor or keep value</b> to set or change the ruling seat.
        </p>
      )}
      <h4>Wages and recurring bills</h4>
      {!expenses.length && (held || locked || data.review) && (
        <p>No recurring costs assigned.</p>
      )}
      {expenses.map((e) => (
        <div key={e.id} className="upkeep-row">
          <div>
            <b>{e.label}</b>
            <span>
              {e.warning ||
                (e.cp
                  ? cost(e.cp) + " / " + frequency[e.frequency ?? "monthly"]
                  : "No wage due")}
            </span>
          </div>
          {!data.review && !e.retainerId && (
            <button
              disabled={held || locked || busy}
              type="button"
              className="secondary-action"
              aria-label={"Stop " + e.label}
              onClick={() =>
                void save({ op: "upkeep", action: "stop", id: e.id })
              }
            >
              Stop
            </button>
          )}
        </div>
      ))}
      {!data.review && !held && !locked && (
        <>
          <details>
            <summary>Add monthly bill</summary>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (label.trim() && cp > 0)
                  void save({ op: "upkeep", action: "bill", label, cp });
              }}
            >
              <label>
                Monthly bill
                <input
                  required
                  maxLength={80}
                  placeholder="Agreement or purchase"
                  value={label}
                  onChange={(e) => name(e.target.value)}
                />
              </label>
              <label>
                Amount
                <input
                  type="number"
                  min={1}
                  step={1}
                  inputMode="numeric"
                  required
                  value={amount}
                  onChange={(e) => set(e.target.value)}
                />
              </label>
              <label>
                Coin
                <select
                  value={coin}
                  onChange={(e) => choose(e.target.value as CoinType)}
                >
                  {Object.keys(coinValueInCopper).map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
              <button
                className="secondary-action"
                disabled={
                  busy || !label.trim() || !Number.isSafeInteger(cp) || cp < 1
                }
              >
                Add monthly bill
              </button>
            </form>
          </details>
          <p>Manage assignments in Hirelings. Bills repeat until stopped.</p>
          {error && <p role="alert">{error}</p>}
        </>
      )}
    </section>
  );
}
export function Station({
  data,
  refresh,
}: {
  data: HoldingRecord;
  refresh: () => void;
}) {
  const { available, expenses } = data.monthlyAccounts!;
  const { save, busy, error } = useForecastCommand({ data, refresh });
  const [station, pick] = useState("");
  const person = available.find((p) => p.id === station);
  if (data.heldAt != null || data.review) return null;
  return (
    <section className="upkeep">
      <p>Assigned wages come from this holding’s treasury.</p>
      {expenses
        .filter((e) => e.retainerId)
        .map((e) => (
          <div key={e.id} className="upkeep-row">
            {e.label} · {cost(e.cp ?? 0)}
            <button
              className="secondary-action"
              disabled={busy}
              onClick={() =>
                void save({ op: "upkeep", action: "stop", id: e.id })
              }
            >
              Unassign
            </button>
          </div>
        ))}
      {available.length > 0 && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (person && !person.unavailable)
              void save({
                op: "upkeep",
                action: "station",
                retainerId: station,
              });
          }}
        >
          <label>
            Station at {data.name}
            <select value={station} onChange={(e) => pick(e.target.value)}>
              <option value="">Choose a hireling or force</option>
              {available.map((p) => (
                <option key={p.id} value={p.id} disabled={!!p.unavailable}>
                  {p.name} ·{" "}
                  {p.unavailable ||
                    (!p.cp
                      ? "No wage due"
                      : cost(p.cp) + " / " + frequency[p.frequency])}
                </option>
              ))}
            </select>
          </label>
          <button
            className="secondary-action"
            disabled={busy || !person || !!person.unavailable}
          >
            Station here
          </button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
