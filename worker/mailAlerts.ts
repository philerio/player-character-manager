import {
  alertBits as bit,
  alertTopics,
  validTopics,
  type MailPreferences,
  type AlertSignal,
} from "../shared/mailAlerts";
import type { MailCounts } from "../shared/mail";
import { ApiError } from "./errors";
import type { SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";
import { inboxCounts, canReadNotice } from "./mail";

const latest =
  "coalesce((SELECT max(seq) FROM mail_alert_events WHERE player_id=?),0)";
export async function preferences(
  access: SessionAccess,
): Promise<MailPreferences> {
  const row = await access.db
    .prepare(
      `SELECT version,banners,topics,${latest} cursor
    FROM (SELECT ? AS player_id) LEFT JOIN mail_alert_preferences USING(player_id)`,
    )
    .bind(access.player.id, access.player.id)
    .first<Row>();
  if (!row) throw Error("Mailbox preferences unavailable.");
  return {
    version: row.version ?? 0,
    cursor: row.cursor,
    banners: row.banners === 1,
    topics: alertTopics.filter(
      (t) => row.topics === null || (row.topics & bit[t]) !== 0,
    ),
  };
}

export async function savePreferences(
  access: SessionAccess,
  input: Row,
): Promise<MailPreferences> {
  const { expectedVersion, banners, topics } = input;
  if (
    !Number.isSafeInteger(expectedVersion) ||
    expectedVersion < 0 ||
    typeof banners !== "boolean" ||
    !validTopics(topics)
  )
    throw new ApiError(400, "Check the alert settings and try again.");
  const mask = topics.reduce((bits, t) => bits | bit[t], 0);
  const id = access.player.id;
  // Confirm the starting cursor in the same guarded write as the settings.
  const [saved, baseline] = await access.batch([
    access.db
      .prepare(
        `INSERT INTO mail_alert_preferences(player_id,version,banners,topics)
    SELECT ?,1,?,? WHERE ?=0 OR EXISTS(SELECT 1 FROM mail_alert_preferences WHERE player_id=? AND version=?)
    ON CONFLICT(player_id) DO UPDATE SET version=version+1,banners=excluded.banners,topics=excluded.topics
    WHERE version=? RETURNING version`,
      )
      .bind(
        id,
        +banners,
        mask,
        expectedVersion,
        id,
        expectedVersion,
        expectedVersion,
      ),
    access.db.prepare(`SELECT ${latest} cursor`).bind(id),
  ]);
  if (!saved.results.length)
    throw new ApiError(
      409,
      "Notification preferences changed on another device. Reload preferences before saving.",
    );
  return {
    version: expectedVersion + 1,
    cursor: Number((baseline.results[0] as Row).cursor),
    banners,
    topics: alertTopics.filter((t) => topics.includes(t)),
  };
}

// Classify from authoritative records after the send transaction (including
// any decision) commits. Unknown future topics are silent by default.
const topic = `CASE
 WHEN i.kind='announcement' THEN ${bit.announcements}
 WHEN EXISTS(SELECT 1 FROM npc_decisions WHERE message_id=i.message_id)
   OR EXISTS(SELECT 1 FROM npc_answers WHERE message_id=i.message_id) THEN ${bit.decisions}
 WHEN i.kind='letter' THEN ${bit.letters}
 WHEN m.source_kind IN ('transfer','treasury') OR m.source_kind GLOB 'bill.*' THEN ${bit.money}
 WHEN m.source_kind GLOB 'training.*' OR m.source_kind IN ('progress.approve','progress.complete','progress.decline','progress.waive') THEN ${bit.training}
 WHEN m.source_kind GLOB 'review.*' OR m.source_kind GLOB 'progress.*' OR m.source_kind GLOB 'condition.*' THEN ${bit.character}
 WHEN m.source_kind IN ('scouting.ready','map.discovery','bot.map') OR m.source_kind GLOB 'custom.*' THEN ${bit.scouting}
 WHEN m.source_kind IN ('development','land.project') THEN ${bit.territory}
 ELSE 0 END`;

export async function alertCounts(
  access: SessionAccess,
  after: number,
): Promise<MailCounts> {
  if (!Number.isSafeInteger(after) || after < -1)
    throw new ApiError(400, "Invalid alert position.");
  // One snapshot for the badge, access checks and cursor. An initial -1
  // records a baseline only. A new preference version never replays old mail.
  const signal = access.db
    .prepare(
      `SELECT ${latest} cursor,
   CASE WHEN ?>=0 THEN (SELECT p.banners FROM mail_alert_events e
   JOIN mail_alert_preferences p ON p.player_id=e.player_id AND p.version=e.pref_version
   JOIN mail_inbox i ON i.player_id=e.player_id AND i.message_id=e.message_id
   JOIN mail_messages m ON m.id=e.message_id
   WHERE e.player_id=? AND e.seq>? AND i.read_ms IS NULL AND i.archived_ms IS NULL
   AND ${canReadNotice("i.thread_id")} AND (p.topics & (${topic}))<>0 LIMIT 1) END enabled`,
    )
    .bind(access.player.id, after, access.player.id, after);
  const [badge, attention] = await access.db.batch([
    inboxCounts(access),
    signal,
  ]);
  const { cursor, enabled } = attention.results[0] as Row;
  const alerts: AlertSignal = {
    cursor: Number(cursor),
    eligible: enabled != null,
    banner: enabled === 1,
  };
  const { version, unread, letters, reports } = badge.results[0] as MailCounts;
  return {
    version: Number(version),
    unread: Number(unread),
    letters,
    reports,
    alerts,
  };
}
