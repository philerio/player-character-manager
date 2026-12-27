import {
  activityLimit,
  wakeResults,
  type BotActivity,
  type BotHealth,
  type Delegation,
} from "../shared/campaignBot";
import { canWake, type BotBinding } from "./botConnection";
import { loadProgress, wakePlan, pendingReplies } from "./botSync";
import { ApiError } from "./errors";
import { outstandingReviews } from "./sheetReviews";

// No message, character, lookup, draft content or identity enters the timeline.
// Limit each stream before merging. Pairing can change, so use the signed-in
// DM for both draft queries, even while the switch is off.
const recent = `SELECT * FROM (
 SELECT saved_ms AS at, CASE enabled WHEN 1 THEN 'enabled' ELSE 'disabled' END AS kind
 FROM bot_delegations ORDER BY revision DESC LIMIT ${activityLimit})
 UNION ALL SELECT * FROM (
 SELECT unixepoch(checked_at)*1000 AS at, result AS kind
 FROM sheet_bot_checks ORDER BY checked_at DESC, activity_id DESC LIMIT ${activityLimit})
 UNION ALL SELECT * FROM (
 SELECT saved_ms AS at, CASE WHEN origin='bot' THEN 'proposed'
 WHEN state='pending' THEN 'edited' ELSE state END AS kind
 FROM bot_drafts WHERE dm_id=? ORDER BY seq DESC LIMIT ${activityLimit})
 UNION ALL SELECT * FROM (
 SELECT saved_ms AS at, kind FROM bot_actions WHERE dm_id=?1 ORDER BY id DESC LIMIT ${activityLimit})
 ORDER BY at DESC LIMIT ${activityLimit}`;

type Totals = {
  reviews: number;
  firstChange: number | null;
  flagged: number;
  drafts: number;
  events: number;
  latest: number;
  validCursor: number;
};

async function progress(db: D1Database, grant: Delegation) {
  try {
    const { state } = await loadProgress(db, grant);
    // Older settings can lack optional timestamps. Never copy raw settings
    // or unknown strings to the client, even when a restore is incomplete.
    const dates = [
      state.confirmedAt,
      state.lastAttemptAt,
      state.lastAcceptedAt,
      state.lastFailedAt,
      state.lastLimitedAt,
      state.lastResumedAt,
      state.lastTimeoutAt,
      state.nextAttemptAt,
    ];
    if (
      dates.some(
        (at) =>
          at !== undefined &&
          (!Number.isSafeInteger(at) || at < 0 || at > 8.64e15),
      ) ||
      state.confirmedThrough > 0 !== !!state.confirmedAt ||
      (state.lastResult !== undefined &&
        !wakeResults.includes(state.lastResult)) ||
      !!state.lastResult !== !!state.lastAttemptAt
    )
      return null;
    return state;
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof ApiError) return null;
    throw error;
  }
}

export async function readBotHealth(
  db: D1Database,
  env: BotBinding,
  dmId: string,
  grant: Delegation & { granted: boolean },
): Promise<BotHealth> {
  const state = await progress(db, grant);
  const cursor = state?.confirmedThrough ?? 0;
  // A superseded approval is still a valid receipt. Only the newest
  // approved copy per event counts toward the work remaining.
  const totals = await db
    .prepare(
      `SELECT
    count(*) FILTER (WHERE b.activity_id IS NULL) reviews,
    min(a.id) FILTER (WHERE b.activity_id IS NULL) firstChange,
    count(*) FILTER (WHERE b.result='flag') flagged,
    (SELECT count(*) FROM open_bot_drafts WHERE dm_id=?) drafts,
    (SELECT count(*) FROM bot_approved_events WHERE seq>?) events,
    coalesce((SELECT max(seq) FROM campaign_entries WHERE state='approved'),0) latest,
    EXISTS(SELECT 1 FROM campaign_entries WHERE state='approved' AND seq=?) validCursor
    ${outstandingReviews}`,
    )
    .bind(dmId, cursor, cursor)
    .first<Totals>();
  if (!totals) throw new ApiError(503, "Couldn’t check Campaign Bot work.");
  const { reviews, firstChange, flagged, drafts, events, latest, validCursor } =
    totals;
  const { results: activity } = await db
    .prepare(recent)
    .bind(dmId)
    .all<BotActivity>();
  const asOf = Date.now();
  const wakeConfigured = canWake(env);
  let sync: BotHealth["sync"] = null;
  if (state && (!cursor || validCursor)) {
    const {
      confirmedAt,
      lastResult,
      lastAttemptAt,
      lastAcceptedAt,
      lastFailedAt,
    } = state;
    sync = { events, confirmedAt };
    if (confirmedAt) activity.push({ kind: "confirmed", at: confirmedAt });
    if (lastAcceptedAt) activity.push({ kind: "accepted", at: lastAcceptedAt });
    const failed = lastResult === "failed" ? lastAttemptAt : lastFailedAt;
    if (failed) activity.push({ kind: "failed", at: failed });
    if (state.lastLimitedAt)
      activity.push({ kind: "limited", at: state.lastLimitedAt });
    if (state.lastResumedAt)
      activity.push({ kind: "resumed", at: state.lastResumedAt });
    if (state.lastTimeoutAt)
      activity.push({ kind: "timeout", at: state.lastTimeoutAt });
    if (lastAttemptAt && lastResult)
      sync.wake = { at: lastAttemptAt, result: lastResult };
    if (state.pauseId) sync.paused = true;
    if (state.retryAt && state.retryAt > asOf) sync.retryAt = state.retryAt;
    const replies =
      grant.granted && env.CAMPAIGN_BOT_CALLER
        ? await pendingReplies(db, dmId)
        : undefined;
    if (
      grant.granted &&
      wakeConfigured &&
      (events || reviews || replies) &&
      !sync.paused
    ) {
      const { due } = wakePlan(state, latest, firstChange, asOf, replies);
      sync.nextAttemptAt = Math.max(asOf, due);
    }
  }
  return {
    asOf,
    wakeConfigured,
    personalConfigured: !!env.CAMPAIGN_BOT_CALLER,
    reviews,
    flagged,
    drafts,
    sync,
    activity: activity.sort((a, b) => b.at - a.at).slice(0, activityLimit),
  };
}
