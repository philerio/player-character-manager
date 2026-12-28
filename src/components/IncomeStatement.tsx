import { useState } from "react";
import { Archive, ArrowLeft, ChevronRight } from "lucide-react";
import type { HoldingRecord } from "../../shared/holding";
import {
  saleTotal,
  paidExpenses,
  type Statement,
} from "../../shared/holdingAccounts";
import { coinValueInCopper } from "../../shared/coins";
import { netAtClose } from "../../shared/economy";
import { silver } from "../app/territoryIncome";
import { settlerPreview } from "./HarvestPanel";
import "./IncomeStatement.css";

const value = (cp: number) =>
  silver(cp / coinValueInCopper.sp).replace("-", "−");

function period(report: Statement, settlersGp: number) {
  const dues = report.silverSp * coinValueInCopper.sp + (report.titheCp ?? 0);
  const sales = (report.mineSalesCp ?? 0) + saleTotal(report);
  const income = new Map<string, number>();
  if (report.rentSources?.length) {
    for (const line of report.rentSources) income.set(line.label, line.cp);
  } else income.set("Settlement rent", dues);
  if (report.mines?.length) {
    for (const mine of report.mines) {
      const label = "Mine sales · " + mine.cell;
      income.set(label, (income.get(label) ?? 0) + mine.grossCp);
    }
  } else if (report.mineSalesCp) income.set("Mine sales", report.mineSalesCp);
  for (const line of report.sales ?? []) income.set(line.label, line.cp);
  const local = new Map<string, string>();
  for (const line of report.localTextiles ?? []) {
    const label =
      (line.good === "cotton" ? "Cotton" : "Wool") +
      " textiles · 10% of local sales";
    income.set(label, line.cp);
    local.set(
      label,
      line.clothing
        .map((item) => item.name + " " + value(item.priceCp))
        .join(" + ") +
        " · " +
        value(line.monthlySalesCp) +
        " in sales",
    );
  }

  // A prior balance affects cash paid, but is not a new expense.
  const expenses = new Map<string, number>();
  function add(label: string, cp: number) {
    expenses.set(label, (expenses.get(label) ?? 0) + cp);
  }
  if (report.titheCp) add("Church tithe", report.titheCp);
  for (const line of report.costs) add(line.label, line.cp);
  const upkeep = report.dueCp - report.priorCp;
  const other = upkeep - report.costs.reduce((sum, line) => sum + line.cp, 0);
  if (other) add("Other upkeep", other);
  const settlers = settlersGp * coinValueInCopper.gp;
  if (settlers) add("Attract settlers", settlers);
  for (const line of paidExpenses(report)) add(line.label, line.cp);
  const spent = [...expenses.values()].reduce((sum, n) => sum + n, 0);
  return {
    report,
    local,
    income,
    expenses,
    revenue: dues + sales,
    spent,
    net: dues + sales - spent,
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
  const notes =
    kind === "income"
      ? [
          columns.some((c) => c.local.size > 0) &&
            "The manor earns 10% of local clothing sales each month at provisioner prices. The estimate assumes one of each garment per resident per year and falls when local cotton or wool after rent falls short of demand.",
          columns.some((c) => c.report.sales?.length) &&
            "Delivered shipments pay the manor all net proceeds from its own goods and 10% of residents’ net cotton and wool exports.",
        ]
      : [
          columns.some((c) => c.report.foodImportsCp) &&
            "Annual food transport is counted in full in the month paid. There is no monthly charge.",
          columns.some((c) => c.report.titheCp) &&
            "The church receives 10% of rent. Only the coin portion appears in expenses. Its share of goods comes out at harvest.",
        ];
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
                <td key={i}>
                  {value(c[kind].get(label) ?? 0)}
                  {kind === "income" && c.local.has(label) && (
                    <small>{c.local.get(label)}</small>
                  )}
                </td>
              ))}
            </tr>
          ))
        ) : (
          <tr className="statement-line">
            <td colSpan={columns.length + 1}>No expenses this period.</td>
          </tr>
        ))}
      {open && notes.some(Boolean) && (
        <tr className="statement-notes">
          <td colSpan={columns.length + 1}>
            {notes.map((note) => note && <small key={note}>{note}</small>)}
          </td>
        </tr>
      )}
    </>
  );
}

export function IncomeStatement({ data }: { data: HoldingRecord }) {
  const { last, next, archive = [] } = data.monthlyAccounts!;
  const [choice, select] = useState<number | "latest" | null>(null);
  const browsing = choice !== null;
  const selected = browsing
    ? (archive.find((entry) => entry.month === choice) ?? archive[0])
    : undefined;
  const f = data.harvest;
  const plan = f?.attraction;
  const projected =
    f && plan?.authorized && plan.remaining > 0 && data.heldAt == null
      ? settlerPreview(data, f, plan.gp).growth.cost
      : 0;
  const previous = f?.lastMonth;
  const forecast = period(next, projected);
  const columns = selected
    ? [period(selected.statement, selected.settlersGp)]
    : [forecast];
  if (last && !selected)
    columns.unshift(
      period(last, previous?.date === last.date ? previous.paid : 0),
    );
  const debt = columns.some((c) => c.report.unpaidCp || c.report.priorCp);
  return (
    <div className="income-statement">
      <header>
        <h3>{selected ? "Archived income statement" : "Income statement"}</h3>
        {data.heldAt != null && <span>On hold · Monthly payments paused</span>}
        <button
          type="button"
          className="statement-toggle"
          aria-expanded={browsing}
          onClick={() => select(browsing ? null : "latest")}
        >
          {browsing ? (
            <>
              <ArrowLeft size={16} aria-hidden="true" />
              Current statement
            </>
          ) : (
            <>
              <Archive size={16} aria-hidden="true" />
              Statement archive
            </>
          )}
        </button>
      </header>
      {selected ? (
        <label className="statement-archive">
          Archived month
          <select
            value={selected.month}
            onChange={(e) => select(Number(e.target.value))}
          >
            {archive.map((a) => (
              <option key={a.month} value={a.month}>
                {a.statement.date}
              </option>
            ))}
          </select>
        </label>
      ) : (
        browsing && (
          <small className="archive-empty" role="status">
            No archived statements yet. The first statement will appear at month
            end.
          </small>
        )
      )}
      <table
        key={selected?.month ?? next.date}
        aria-label="Monthly income statement"
      >
        <thead>
          <tr>
            <th scope="col">Month end</th>
            {columns.map((c) => (
              <th scope="col" key={c.report.date}>
                {c === forecast ? "Forecast" : "Actual"}
                <small>{c.report.date}</small>
              </th>
            ))}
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
    </div>
  );
}
