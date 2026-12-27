import {
  categories,
  initiators,
  origins,
  selectableCategories,
  type LedgerFilter,
  type Trace,
} from "../shared/ledger";
import { ApiError } from "./errors";
import type { Row } from "./ruleContext";

export function chooseCategory(value: unknown, fallback: string) {
  if (value === undefined || value === "") return fallback;
  if (typeof value !== "string" || !Object.hasOwn(selectableCategories, value))
    throw new ApiError(400, "Invalid transaction category.");
  return value;
}
function invalid(): never {
  throw new ApiError(400, "Invalid ledger filters.");
}

// The caller resolves the authorized account. Both lists are bounded by the
// sequence high-water mark from its snapshot, including the reversal lookup.
export async function ledgerPage(
  db: D1Database,
  accountId: string,
  viewer: string,
  entries: number,
  page: number,
  pageSize: number,
  treasury: boolean,
  filter: LedgerFilter = {},
) {
  if (!filter || typeof filter !== "object" || Array.isArray(filter)) invalid();
  const conditions = ["l.account_id=?", "l.seq<=?"];
  const args: (string | number)[] = [accountId, entries];
  function select(value: unknown, column: string, options: object) {
    if (value === undefined || value === "") return;
    if (typeof value !== "string" || !Object.hasOwn(options, value)) invalid();
    conditions.push(column + "=?");
    args.push(value);
  }
  select(filter.category, "l.category", categories);
  select(filter.origin, "l.origin", origins);
  select(filter.initiator, "l.initiator", initiators);
  select(filter.direction, "json_extract(l.entry,'$.kind')", {
    income: true,
    expense: true,
  });
  if (
    filter.query !== undefined &&
    (typeof filter.query !== "string" || filter.query.length > 160)
  )
    invalid();
  const q = filter.query?.trim();
  if (q) {
    const fields = [
      "json_extract(l.entry,'$.label')",
      "json_extract(l.entry,'$.note')",
      "l.operation_id",
      "l.action",
      "l.game_record",
      "l.category",
      "l.origin",
      "l.initiator",
      "json_extract(l.entry,'$.timestamp')",
    ];
    fields.push(
      "CASE WHEN l.initiator IN ('player','dm') AND (l.actor_id=? OR EXISTS(SELECT 1 FROM players WHERE id=? AND role='dm' AND active=1)) THEN l.actor_name END",
    );
    args.push(viewer, viewer);
    if (!treasury)
      fields.push(
        "l.local_id",
        "l.reverses",
        "l.external_id",
        "l.obligation_id",
        "json_extract(l.entry,'$.scheduleId')",
        "json_extract(l.entry,'$.treasuryId')",
      );
    conditions.push(
      "instr(lower(" +
        fields.map((f) => "coalesce(" + f + ",'')").join("||char(10)||") +
        "),lower(?))>0",
    );
    args.push(q);
  }
  const filtered = conditions.length > 2;
  const offset = page * pageSize;
  if (page && offset >= entries)
    throw new ApiError(400, "Invalid ledger page.");
  // Match each entry once. Keep only sequence numbers in SQLite while
  // counting and paging, then retrieve details for the requested page.
  // A normal (unfiltered) page still seeks by sequence without scanning.
  const hits = filtered
    ? "WITH hits AS MATERIALIZED (SELECT l.seq FROM traced_ledger l WHERE " +
      conditions.join(" AND ") +
      ")"
    : "";
  const range = filtered
    ? "l.seq IN (SELECT seq FROM hits ORDER BY seq DESC LIMIT ? OFFSET ?)"
    : "l.seq<=?";
  const rows = await db
    .prepare(
      `${hits} SELECT l.*,${filtered ? "(SELECT count(*) FROM hits)" : "NULL"} AS matches,
 (l.actor_id=? OR EXISTS(SELECT 1 FROM players WHERE id=? AND role='dm' AND active=1)) AS show_actor,
 EXISTS(SELECT 1 FROM ledger_entries r WHERE r.account_id=l.account_id AND r.reverses=l.local_id AND r.seq<=?) reversed
 FROM traced_ledger l WHERE l.account_id=? AND ${range} ORDER BY l.seq DESC LIMIT ?`,
    )
    .bind(
      ...(filtered ? args : []),
      viewer,
      viewer,
      entries,
      accountId,
      ...(filtered ? [pageSize, offset] : [entries - offset]),
      pageSize,
    )
    .all<Row>();
  const total: number = filtered ? (rows.results[0]?.matches ?? 0) : entries;
  if (page && offset >= total) throw new ApiError(400, "Invalid ledger page.");
  if (rows.results.length !== Math.min(pageSize, total - offset))
    throw new ApiError(409, "Incomplete ledger page.");
  const transactions = rows.results.map((l) => {
    const tx = JSON.parse(l.entry);
    const { label, kind, timestamp, coins, note, transferId } = tx;
    const trace: Trace = {
      category: l.category,
      origin: l.origin,
      initiator: l.initiator,
      sequence: l.seq,
      operationId: l.operation_id,
      postedAt: l.created_at,
    };
    if (l.show_actor && l.origin !== "opening" && l.initiator !== "system") {
      trace.actorId = l.actor_id;
      if (l.actor_name) trace.name = l.actor_name;
    }
    if (l.action) {
      trace.action = l.action;
      trace.recordId = String(
        l.game_record ?? tx.transactionId ?? l.operation_id,
      );
    }
    if (!treasury) {
      if (l.obligation_id) trace.obligationId = l.obligation_id;
      if (l.origin === "recurring")
        trace.scheduleId =
          tx.scheduleId ??
          tx.transactionId?.match(/^local-recurring:(.*):\d+$/)?.[1];
      if (l.origin === "reversal") trace.reverses = tx.reverses;
      if (l.origin === "transfer" || l.origin === "reversal")
        trace.territoryId = tx.treasuryId;
    }
    return {
      ...(treasury
        ? { id: l.seq, label, kind, timestamp, coins, note, transferId }
        : tx),
      trace,
      reversed: !!l.reversed,
      runningBalance: { pp: l.pp, gp: l.gp, sp: l.sp, cp: l.cp },
    };
  });
  return { total, transactions };
}
