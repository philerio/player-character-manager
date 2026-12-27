import {
  categories,
  origins,
  initiators,
  selectableCategories,
  type LedgerFilter,
  type Trace,
} from "../../shared/ledger";
import type { Transaction } from "../app/wallet";
import { formatLedgerDate } from "../app/core";
import { useState } from "react";

function options(values: Record<string, string>) {
  return Object.entries(values).map(([key, name]) => (
    <option value={key} key={key}>
      {name}
    </option>
  ));
}
export function CategoryField({
  fallback,
  initial = "",
}: {
  fallback: string;
  initial?: string;
}) {
  return (
    <label>
      Category
      <select name="category" defaultValue={initial}>
        <option value="">{fallback}</option>
        {options(selectableCategories)}
      </select>
    </label>
  );
}
export function LedgerTools({
  busy,
  apply,
}: {
  busy: boolean;
  apply: (f: LedgerFilter) => void;
}) {
  return (
    <form
      className="ledger-tools"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        if (busy) return;
        const form = new FormData(e.currentTarget);
        const f: LedgerFilter = {};
        for (const key of [
          "query",
          "category",
          "origin",
          "initiator",
          "direction",
        ] as const) {
          const value = String(form.get(key) || "").trim();
          if (value) f[key] = value;
        }
        apply(f);
      }}
      onReset={() => apply({})}
    >
      <input
        name="query"
        type="search"
        aria-label="Search ledger"
        placeholder="Search notes, names or references"
        maxLength={160}
      />
      <button type="submit" disabled={busy}>
        Search
      </button>
      <button type="reset" disabled={busy}>
        Clear
      </button>
      <div>
        <select name="category" aria-label="Filter by category">
          <option value="">All categories</option>
          {options(categories)}
        </select>
        <select name="origin" aria-label="Filter by source">
          <option value="">All sources</option>
          {options(origins)}
        </select>
        <select name="initiator" aria-label="Filter by initiator">
          <option value="">All initiators</option>
          {options(initiators)}
        </select>
        <select name="direction" aria-label="Filter by direction">
          <option value="">Both directions</option>
          <option value="income">Income</option>
          <option value="expense">Expense</option>
        </select>
      </div>
    </form>
  );
}
const gameNames: Record<string, string> = {
  "territory.fields.expand": "Field expansion",
  "territory.farmland.start": "Farmland development",
  "world.recruit": "Settlement recruitment",
  "territory.recruitment.complete": "Recruitment",
  "scouting.promote-serjeants": "Serjeant promotion",
};
export function LedgerTrace({ item }: { item: Transaction }) {
  const [open, setOpen] = useState(false);
  const t: Trace | undefined = item.trace;
  if (!t) return null;
  return (
    <details
      className="ledger-trace"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        {categories[t.category]} · {origins[t.origin]} ·{" "}
        {initiators[t.initiator]}
      </summary>
      {open && (
        <>
          <small>
            Entry #{t.sequence} · Posted {formatLedgerDate(t.postedAt)}
          </small>
          {t.actorId && (
            <small>
              Recorded by {t.name || t.actorId}
              {t.name && " (" + t.actorId + ")"}
            </small>
          )}
          {t.origin === "opening" && (
            <small>Opening data. Original author unavailable.</small>
          )}
          {t.origin === "import" && (
            <small>Attribution refers to the import.</small>
          )}
          {t.action && (
            <small>
              {gameNames[t.action] ?? t.action} · {t.recordId}
            </small>
          )}
          {t.obligationId && <small>Payment request {t.obligationId}</small>}
          {t.scheduleId && <small>Schedule {t.scheduleId}</small>}
          {t.territoryId && <small>Territory {t.territoryId}</small>}
          {t.reverses !== undefined && (
            <small>Reverses transaction {t.reverses}</small>
          )}
          {item.transactionId && item.transactionId !== t.operationId && (
            <small>
              Transaction {item.id} · {item.transactionId}
            </small>
          )}
          {(!item.transactionId || item.transactionId === t.operationId) && (
            <small>Entry ID {item.id}</small>
          )}
          <small>Reference {t.operationId}</small>
        </>
      )}
    </details>
  );
}
