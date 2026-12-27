import {
  validPauseId,
  type BotWork,
  type wakeResults,
} from "../shared/campaignBot";
import { BotTimeout, withBotDeadline } from "../shared/botDeadline";
import {
  activeGrantSql,
  canWake,
  connection,
  pairedDm,
  prepareBotWakeup,
  type BotBinding,
  type BotGrant,
} from "./botConnection";
import { firstBotChange } from "./sheetReviews";
import { ApiError } from "./errors";

// The approval log and outstanding reviews are the queue. Only progress
// and retry timing belong here. A fresh grant always starts unconfirmed.
type Progress = {
  grantRevision: number;
  confirmedThrough: number;
  confirmedAt?: number;
  attempts: number;
  nextAttemptAt: number;
  lastAttemptAt?: number;
  batchThrough?: number;
  batchChanges?: boolean;
  firstChange?: number | null;
  lastReplies?: string;
  lastAcceptedAt?: number;
  lastFailedAt?: number;
  lastResult?: (typeof wakeResults)[number];
  lastLimitedAt?: number;
  lastTimeoutAt?: number;
  lastResumedAt?: number;
  // An explicit deadline and a pause until the bot's next check are exclusive.
  retryAt?: number;
  pauseId?: string;
  serviceRetryAt?: number;
};
const key = "backend.botSync";
const minute = 60_000;
const maxDelay = 60 * minute;
const invalid = () =>
  new ApiError(409, "Campaign Bot progress changed. Check pending work again.");

export async function loadProgress(
  db: D1Database,
  grant: Pick<BotGrant, "revision">,
) {
  const row = await db
    .prepare("SELECT value FROM settings WHERE key=?")
    .bind(key)
    .first<{ value: string }>();
  const previous = row?.value ?? null;
  const saved = previous === null ? undefined : JSON.parse(previous);
  if (
    previous !== null &&
    (!Number.isSafeInteger(saved?.grantRevision) ||
      saved.grantRevision < 1 ||
      saved.grantRevision > grant.revision)
  )
    throw invalid();
  const state: Progress =
    saved?.grantRevision === grant.revision
      ? saved
      : {
          grantRevision: grant.revision,
          confirmedThrough: 0,
          attempts: 0,
          nextAttemptAt: 0,
        };
  if (
    ![state.confirmedThrough, state.attempts, state.nextAttemptAt].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    )
  )
    throw invalid();
  if (
    (state.pauseId !== undefined &&
      (!validPauseId(state.pauseId) || state.retryAt !== undefined)) ||
    ((state.pauseId !== undefined || state.retryAt !== undefined) &&
      state.lastResult !== "limited") ||
    [state.retryAt, state.serviceRetryAt].some(
      (at) =>
        at !== undefined &&
        (!Number.isSafeInteger(at) || at <= 0 || at > 8.64e15),
    )
  )
    throw invalid();
  return { previous, state };
}

// Compare and swap in the same statement that rechecks the current DM.
// A delayed webhook response must never undo a newer receipt or grant.
async function save(
  db: D1Database,
  grant: BotGrant,
  previous: string | null,
  state: Progress,
) {
  const result = await db
    .prepare(
      `INSERT INTO settings(key,value)
    SELECT ?,? WHERE ${activeGrantSql}
    AND (SELECT value FROM settings WHERE key=?) IS ?
    ON CONFLICT(key) DO UPDATE SET value=excluded.value`,
    )
    .bind(key, JSON.stringify(state), grant.revision, grant.dmId, key, previous)
    .run();
  return result.meta.changes === 1;
}

async function work(db: D1Database, state: Progress) {
  const row = await db
    .prepare(
      `SELECT
    coalesce((SELECT max(seq) FROM campaign_entries WHERE state='approved'),0) AS latest,
    ${firstBotChange} AS pending`,
    )
    .first<{ latest: number; pending: number | null }>();
  if (!row || row.latest < state.confirmedThrough) throw invalid();
  return {
    firstChange: row.pending,
    report: {
      ok: true,
      grantRevision: state.grantRevision,
      approvedThrough: row.latest,
      confirmedThrough: state.confirmedThrough,
      changesPending: !!row.pending,
    } satisfies BotWork,
  };
}

// Only a change marker is kept with the wake-up backoff. Thread IDs and
// content stay behind the personal lookup boundary.
export async function pendingReplies(db: D1Database, dmId: string) {
  const r = await db
    .prepare(
      `SELECT
   (SELECT max(id) FROM (
      SELECT i.id FROM geo_dialogue_latest d JOIN notice_owners o USING(character_id,player_id)
      JOIN travel_chat_index t ON t.dialogue=d.id JOIN order_chat_index z ON z.previous=t.id JOIN diplomacy_index di ON di.previous=z.id JOIN adventure_index i ON i.previous=di.id WHERE d.kind IN ('say','request')
      UNION ALL SELECT i.id FROM order_chat_latest d JOIN order_chat_index z ON z.message=d.id JOIN diplomacy_index di ON di.previous=z.id JOIN adventure_index i ON i.previous=di.id
      WHERE d.status='requested' AND d.held=0 AND d.actor_id=d.player_id AND d.kind IN ('request','say','reopen')
      UNION ALL SELECT i.id FROM diplomacy_latest d JOIN diplomacy_index di ON di.message=d.id JOIN adventure_index i ON i.previous=di.id WHERE d.actor_id=d.player_id AND d.kind='say'
      UNION ALL SELECT i.id FROM adventure_latest d JOIN adventure_index i ON i.message=d.id WHERE d.thread_rank=1 AND
        (d.kind='say' OR EXISTS(SELECT 1 FROM adventure_dice_review r WHERE r.thread=d.thread))
   )) chat,
   (SELECT max(i.id) FROM adventure_leader_clock s JOIN adventure_latest d USING(thread)
    JOIN adventure_index i ON i.message=d.id WHERE d.thread_rank=1 AND (s.last_post_ms IS NOT NULL OR s.due_ms<=?2)) scene,
   (SELECT max(printf('%016d-%016d',d.delivered_ms,q.message_id)) FROM mail_reply_queue q
    JOIN mail_deliveries d ON d.message_id=q.message_id AND d.player_id=q.player_id WHERE q.player_id=?1) letter`,
    )
    .bind(dmId, Date.now())
    .first<{
      chat: number | null;
      letter: string | null;
      scene: number | null;
    }>();
  return r && (r.chat || r.letter || r.scene)
    ? String(r.chat ?? 0) +
        "/" +
        (r.letter ?? "") +
        (r.scene ? "/" + r.scene : "")
    : undefined;
}
export async function readWork(
  db: D1Database,
  grant: BotGrant,
  personal = false,
) {
  const { state } = await loadProgress(db, grant);
  const { report } = await work(db, state);
  return {
    ...report,
    ...(personal && (await pendingReplies(db, grant.dmId))
      ? { repliesPending: true as const }
      : {}),
    ...(state.pauseId ? { pauseId: state.pauseId } : {}),
    ...(state.retryAt && state.retryAt > Date.now()
      ? { retryAt: state.retryAt }
      : {}),
  };
}

// Only a bot-initiated check with the current pause ID can release an
// undated limit. A stale response or duplicate cannot lift a newer pause.
export async function resumeWork(
  db: D1Database,
  grant: BotGrant,
  pauseId: unknown,
) {
  if (!validPauseId(pauseId)) throw new ApiError(400, "Invalid pause.");
  for (let tries = 0; tries < 3; tries++) {
    const { state, previous } = await loadProgress(db, grant);
    if (state.pauseId !== pauseId) throw invalid();
    const now = Date.now();
    const resumed: Progress = {
      ...state,
      pauseId: undefined,
      lastResumedAt: now,
      attempts: 1,
      nextAttemptAt: now + 5 * minute,
    };
    if (await save(db, grant, previous, resumed))
      return { ok: true, grantRevision: grant.revision };
  }
  throw invalid();
}

// Caller has verified the immutable approval marker and the grant revision.
export async function confirmSync(
  db: D1Database,
  grant: BotGrant,
  after: number,
) {
  for (let tries = 0; tries < 3; tries++) {
    const { previous, state } = await loadProgress(db, grant);
    if (after <= state.confirmedThrough)
      return { ok: true, confirmedThrough: state.confirmedThrough };
    // An event receipt never settles a sheet notification. Give the same
    // routine time to handle the rest of its batch before waking it again.
    const waitForReviews = state.batchChanges && state.batchThrough === after;
    const updated = {
      ...state,
      confirmedThrough: after,
      confirmedAt: Date.now(),
      ...(!waitForReviews ? { attempts: 0, nextAttemptAt: 0 } : {}),
    };
    if (await save(db, grant, previous, updated))
      return { ok: true, confirmedThrough: after };
  }
  throw invalid();
}

// Accept delay seconds or a UTC HTTP date. Invalid limits wait for the
// bot's own check. Never interpret free text in an error body as a schedule.
function retryTime(header: string | null, now: number) {
  if (!header) return;
  const value = header.trim();
  let at: number;
  if (/^\d+$/.test(value)) at = now + Number(value) * 1000;
  else {
    at = Date.parse(value);
    if (!Number.isFinite(at) || new Date(at).toUTCString() !== value) return;
  }
  if (!Number.isSafeInteger(at) || at > 8.64e15) return;
  // Even a zero or expired delay must not cause a tight retry loop.
  return at > now ? at : now + minute;
}

async function signal(
  env: BotBinding,
  options: Awaited<ReturnType<typeof prepareBotWakeup>>,
  at?: number,
) {
  try {
    const response = await withBotDeadline(5000, (signal) =>
      env.CAMPAIGN_BOT_WAKE!.fetch("https://campaign-bot.invalid/wake", {
        ...options,
        redirect: "manual",
        signal,
      }),
    );
    if (response.ok) return { result: "accepted" as const };
    if (response.status === 429 || response.status === 503) {
      const retryAt = retryTime(
        response.headers.get("Retry-After"),
        at ?? Date.now(),
      );
      return {
        result:
          response.status === 429 ? ("limited" as const) : ("failed" as const),
        retryAt,
      };
    }
    return { result: "failed" as const };
  } catch (error) {
    return {
      result:
        error instanceof BotTimeout
          ? ("timeout" as const)
          : ("failed" as const),
    };
  }
}

// Status and the scheduler use the same early retry rules.
export function wakePlan(
  state: Progress,
  latest: number,
  firstChange: number | null,
  now: number,
  replies?: string,
) {
  const deferred = state.retryAt ?? state.serviceRetryAt;
  if (deferred !== undefined && deferred > now)
    return { due: deferred, attempts: 1 };
  if (deferred !== undefined) return { due: now, attempts: 1 };
  const freshEvents =
    state.lastResult === "accepted" &&
    ((!!replies && state.lastReplies !== replies) ||
      (state.batchThrough === state.confirmedThrough &&
        latest > state.confirmedThrough));
  const reviewProgress =
    state.lastResult === "accepted" &&
    state.firstChange != null &&
    firstChange != null &&
    firstChange > state.firstChange;
  const next = state.nextAttemptAt - now > maxDelay ? 0 : state.nextAttemptAt;
  const resume = (state.lastAttemptAt ?? now) + 30_000;
  return {
    due: freshEvents ? now : reviewProgress ? Math.min(next, resume) : next,
    attempts:
      freshEvents || (reviewProgress && now >= resume)
        ? 1
        : Math.min(7, state.attempts + 1),
  };
}

// A claim includes its own retry deadline, so even a crash before sending
// recovers without new user activity. One claim covers both kinds of work.
export async function monitorBot(db: D1Database, env: BotBinding, at?: number) {
  const now = at ?? Date.now();
  if (!canWake(env)) return;
  const { granted, revision } = await connection(db, env);
  if (!granted) return;
  const grant = { dmId: pairedDm(env)!, revision };
  const { previous, state } = await loadProgress(db, grant);
  // Avoid scanning work on every scheduler tick during a long pause.
  if (state.pauseId || (state.retryAt ?? state.serviceRetryAt ?? 0) > now)
    return;
  const { report: pending, firstChange } = await work(db, state);
  const replies = env.CAMPAIGN_BOT_CALLER
    ? await pendingReplies(db, grant.dmId)
    : undefined;
  if (
    !replies &&
    !pending.changesPending &&
    pending.approvedThrough === state.confirmedThrough
  ) {
    if (state.attempts)
      await save(db, grant, previous, {
        ...state,
        attempts: 0,
        nextAttemptAt: 0,
      });
    return;
  }
  const { due, attempts } = wakePlan(
    state,
    pending.approvedThrough,
    firstChange,
    now,
    replies,
  );
  if (now < due) return;
  const delay = Math.min(maxDelay, minute * 2 ** (attempts - 1));
  const claim: Progress = {
    ...state,
    retryAt: undefined,
    serviceRetryAt: undefined,
    attempts,
    lastAttemptAt: now,
    lastResult: "sending",
    nextAttemptAt: now + delay,
    batchThrough: pending.approvedThrough,
    batchChanges: pending.changesPending,
    lastReplies: replies,
    firstChange,
  };
  if (!(await save(db, grant, previous, claim))) return;
  const options = await prepareBotWakeup(db, env, grant);
  const response = await signal(env, options, at);
  const active = await connection(db, env);
  if (!active.granted || active.revision !== grant.revision) return;
  // A receipt can land between reading the claim and saving the outcome.
  // Rebase on that receipt, but never update a newer claim or permission.
  for (let tries = 0; tries < 3; tries++) {
    const current = await loadProgress(db, grant);
    if (
      current.state.lastAttemptAt !== now ||
      current.state.lastResult !== "sending"
    )
      return;
    const outcome: Progress = { ...current.state, lastResult: response.result };
    if (response.result === "accepted") {
      outcome.lastAcceptedAt = now;
      if (outcome.attempts)
        outcome.nextAttemptAt = now + Math.min(maxDelay, 5 * delay);
    } else if (response.result === "limited") {
      outcome.lastLimitedAt = now;
      outcome.retryAt = response.retryAt;
      if (!response.retryAt) outcome.pauseId = crypto.randomUUID();
      outcome.nextAttemptAt = response.retryAt ?? 0;
    } else if (response.result === "timeout") {
      outcome.lastTimeoutAt = now;
    } else {
      outcome.lastFailedAt = now;
      if (response.retryAt) {
        outcome.serviceRetryAt = Math.max(
          response.retryAt,
          outcome.nextAttemptAt,
        );
        outcome.nextAttemptAt = outcome.serviceRetryAt;
      }
    }
    if (await save(db, grant, current.previous, outcome)) return;
  }
  throw invalid();
}
