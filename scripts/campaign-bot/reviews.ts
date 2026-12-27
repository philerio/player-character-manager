import { reviewLimit, type BotReview } from "../../shared/campaignBot.ts";
import { invoke, record, ReviewChanged, type Caller } from "./rpc.ts";

export type ReviewTool =
  | { name: "readChanges"; arguments: { grantRevision: number } }
  | { name: "reviewChange"; arguments: BotReview };

const invalid = () =>
  new Error(
    "Invalid review response. Check the pending changes before resuming.",
  );
const positive = (n: unknown): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n > 0;
const areas = new Set(["sheet", "gear", "magic", "conditions", "progress"]);

// Validate the entire page before sending its first decision. Never copy
// instructions, descriptive text, or private data into a command or memory.
function decisions(value: unknown, grantRevision: number): BotReview[] {
  const page = record(value, ["ok", "changes"]);
  if (
    page.ok !== true ||
    !Array.isArray(page.changes) ||
    page.changes.length > reviewLimit
  )
    throw invalid();
  let lastId = 0;
  return page.changes.map((item) => {
    const change = record(item, [
      "grantRevision",
      "id",
      "through",
      "sheetRevision",
      "area",
      "summary",
      "reason",
      "suggested",
    ]);
    const { id, through, sheetRevision, area, summary, reason, suggested } =
      change;
    if (
      change.grantRevision !== grantRevision ||
      !positive(id) ||
      id <= lastId ||
      !positive(through) ||
      through < id ||
      !positive(sheetRevision) ||
      typeof area !== "string" ||
      !areas.has(area) ||
      typeof summary !== "string" ||
      (reason !== "routine" &&
        reason !== "rule" &&
        reason !== "training" &&
        reason !== "correction") ||
      (reason === "training" && area !== "progress")
    )
      throw invalid();
    lastId = id;
    const result = reason === "routine" ? "clear" : "flag";
    if (suggested !== result) throw invalid();
    return { grantRevision, id, through, sheetRevision, result };
  });
}

export async function reviewPending(
  call: Caller<ReviewTool>,
  grantRevision: number,
) {
  if (!positive(grantRevision)) throw invalid();
  const totals = { cleared: 0, flagged: 0, conflicts: 0 };
  // Each successful receipt removes that item from the bot's queue. Read
  // from the front again so stale items are freshly classified. Limit busy
  // or continually edited campaigns to five pages per scheduled pass.
  const handled = new Set<number>();
  for (let page = 0; page < 5; page++) {
    const rows = decisions(
      await invoke(call, { name: "readChanges", arguments: { grantRevision } }),
      grantRevision,
    );
    if (rows.some((r) => handled.has(r.id))) throw invalid();
    const stale = new Set<number>();
    for (const decision of rows) {
      // through is the globally unique latest activity ID for this character.
      if (stale.has(decision.through)) continue;
      try {
        const receipt = record(
          await invoke(call, { name: "reviewChange", arguments: decision }),
          ["ok", "id", "result"],
        );
        if (
          receipt.ok !== true ||
          receipt.id !== decision.id ||
          receipt.result !== decision.result
        )
          throw invalid();
        handled.add(decision.id);
        if (decision.result === "clear") totals.cleared++;
        else totals.flagged++;
      } catch (error) {
        if (!(error instanceof ReviewChanged)) throw error;
        stale.add(decision.through);
        totals.conflicts++;
      }
    }
    if (!stale.size && rows.length < reviewLimit) break;
  }
  return totals;
}
