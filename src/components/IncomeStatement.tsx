import { useState } from "react";
import { ChevronRight } from "lucide-react";
import type { HoldingRecord } from "../../shared/holding";
import type { Statement } from "../../shared/holdingAccounts";
import { coinValueInCopper } from "../../shared/coins";
import { netAtClose } from "../../shared/economy";
import { silver } from "../app/territoryIncome";
import { settlerPreview } from "./HarvestPanel";
import "./IncomeStatement.css";

const value = (cp: number) =>
  silver(cp / coinValueInCopper.sp).replace("-", "−");

function period(report: Statement, settlersGp: number) {
  const dues = report.silverSp * coinValueInCopper.sp;
  const sales = report.mineSalesCp ?? 0;
  const income = new Map([["Silver dues", dues]]);
  if (sales || report.mines?.length) income.set("Mine sales", sales);

  // A prior balance affects cash paid, but is not a new expense.
  const expenses = new Map<string, number>();
  function add(label: string, cp: number) {
    expenses.set(label, (expenses.get(label) ?? 0) + cp);
  }
  for (const line of report.costs) add(line.label, line.cp);
  const upkeep = report.dueCp - report.priorCp;
  const other = upkeep - report.costs.reduce((sum, line) => sum + line.cp, 0);
  if (other) add("Other upkeep", other);
  const settlers = settlersGp * coinValueInCopper.gp;
  if (settlers) add("Attract settlers", settlers);
  return {
    report,
    income,
    expenses,
    revenue: dues + sales,
    spent: upkeep + settlers,
    net: dues + sales - upkeep - settlers,
    cash: netAtClose(report, settlersGp),
  };
}

function Breakdown({
  kind,
  columns,
}: {
  kind: "income" | "expenses";
  columns: ReturnType<typeof period>[];
}) {
  const [open, toggle] = useState(false);
  const labels = new Set(columns.flatMap((column) => [...column[kind].keys()]));
  const title = kind === "income" ? "Income" : "Expenses";
  return (
    <>
      <tr className="statement-total">
        <th scope="row">
          <button
            type="button"
            aria-expanded={open}
            onClick={() => toggle(!open)}
          >
            <ChevronRight size={17} aria-hidden="true" />
            {title}
          </button>
        </th>
        {columns.map((c, i) => (
          <td key={i}>{value(kind === "income" ? c.revenue : c.spent)}</td>
        ))}
      </tr>
      {open &&
        (labels.size ? (
          [...labels].map((label) => (
            <tr key={label} className="statement-line">
              <th scope="row">{label}</th>
              {columns.map((c, i) => (
                <td key={i}>{value(c[kind].get(label) ?? 0)}</td>
              ))}
            </tr>
          ))
        ) : (
          <tr className="statement-line">
            <td colSpan={columns.length + 1}>No expenses this period.</td>
          </tr>
        ))}
    </>
  );
}

export function IncomeStatement({ data }: { data: HoldingRecord }) {
  const { last, next } = data.monthlyAccounts!;
  const f = data.harvest;
  const plan = f?.attraction;
  const projected =
    f && plan?.authorized && plan.remaining > 0 && data.heldAt == null
      ? settlerPreview(data, f, plan.gp).growth.cost
      : 0;
  const previous = f?.lastMonth;
  const columns = [period(next, projected)];
  if (last)
    columns.unshift(
      period(last, previous?.date === last.date ? previous.paid : 0),
    );
  const debt = columns.some((c) => c.report.unpaidCp || c.report.priorCp);
  return (
    <div className="income-statement">
      <header>
        <h3>Income statement</h3>
        {data.heldAt != null && <span>On hold · Forecast only</span>}
      </header>
      <table aria-label="Monthly income statement">
        <thead>
          <tr>
            <th scope="col">Month end</th>
            {last && (
              <th scope="col">
                Actual<small>{last.date}</small>
              </th>
            )}
            <th scope="col">
              Forecast<small>{next.date}</small>
            </th>
          </tr>
        </thead>
        <tbody>
          <Breakdown kind="income" columns={columns} />
          <Breakdown kind="expenses" columns={columns} />
          <tr className="statement-net">
            <th scope="row">Net income</th>
            {columns.map((c, i) => (
              <td key={i} className={c.net < 0 ? "unpaid" : ""}>
                {value(c.net)}
              </td>
            ))}
          </tr>
        </tbody>
        {debt && (
          <tbody>
            <tr>
              <th scope="row">Prior debt</th>
              {columns.map((c, i) => (
                <td key={i}>{value(c.report.priorCp)}</td>
              ))}
            </tr>
            <tr>
              <th scope="row">Still owed</th>
              {columns.map((c, i) => (
                <td key={i} className={c.report.unpaidCp ? "unpaid" : ""}>
                  {value(c.report.unpaidCp)}
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">Net cash at close</th>
              {columns.map((c, i) => (
                <td key={i}>{value(c.cash)}</td>
              ))}
            </tr>
          </tbody>
        )}
      </table>
      <small>
        Month-end accounts in silver. Trade shipments settle separately.
      </small>
    </div>
  );
}
