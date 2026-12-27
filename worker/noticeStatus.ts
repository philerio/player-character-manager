import type { NoticeStatus } from "../shared/mail";
import type { SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";
import { ApiError } from "./errors";
import { linkedBill } from "./obligations";

// An inbox entry proves delivery, not authority to execute a decision. Resolve
// only the immutable link on that delivery. Writes still use the domain APIs.
const delivery = `SELECT n.topic,n.source_id,n.revision,n.character_id,n.territory_id
 FROM mail_inbox i JOIN notice_allowed n USING(player_id,thread_id,message_id)
 JOIN mail_messages m ON m.id=i.message_id AND m.notice_for=i.player_id
  AND m.source_kind=n.topic AND m.source_id=CAST(n.id AS TEXT) AND m.source_revision=n.revision
 WHERE i.kind='notice' AND i.player_id=? AND i.message_id=? AND i.thread_id=?
 AND i.character_id IS n.character_id`;

function info(label?: string): NoticeStatus {
  return { kind: "info", label };
}

export async function noticeStatus(
  access: SessionAccess,
  messageId: number,
  threadId: string,
): Promise<NoticeStatus> {
  const { db, player } = access;
  const params = [player.id, messageId, threadId];
  const link = await db
    .prepare(delivery)
    .bind(...params)
    .first<Row>();
  // A direct draft alert belongs to the bound DM and has a bot receipt
  // instead of a queued campaign event. Keep old alerts readable after edits.
  if (!link && player.role === "dm") {
    const mapAlert = `SELECT e.version,b.result,e.draft IS NOT NULL pending
     FROM mail_inbox i JOIN mail_messages m ON m.id=i.message_id AND m.notice_for=i.player_id
     JOIN bot_actions b ON b.kind='map' AND b.subject=m.source_id AND b.result=m.source_revision AND b.dm_id=i.player_id
     JOIN geo_editor_maps e ON e.hex_id=b.subject
     WHERE i.player_id=? AND i.message_id=? AND i.thread_id=? AND i.kind='notice' AND m.source_kind='bot.map'`;
    const map = await db
      .prepare(mapAlert)
      .bind(...params)
      .first<Row>();
    if (map) {
      access.requireCurrent("EXISTS(" + mapAlert + ")", ...params);
      return info(
        map.version === map.result && map.pending
          ? "Private draft ready for review"
          : "The map has changed since this alert.",
      );
    }
  }
  if (!link) throw new ApiError(404, "This notice is unavailable.");
  access.requireCurrent("EXISTS(" + delivery + ")", ...params);
  const { topic, source_id: id, character_id: recipient, revision } = link;
  if (topic.startsWith("bill.") && recipient) {
    const bill = await linkedBill(db, recipient, id);
    return bill
      ? { kind: "bill", characterId: recipient, bill }
      : info("Bill unavailable");
  }
  if (topic === "review.pending" && !recipient) {
    // An old group must never reopen on a later batch of edits.
    const review = await db
      .prepare(
        `SELECT
     (SELECT max(id) FROM sheet_activity WHERE character_id=?1) through_id,
     (SELECT s.decision FROM sheet_review_details d JOIN character_sheets s USING(character_id,revision)
       WHERE d.character_id=?1 AND d.through_id>=?2 ORDER BY d.revision LIMIT 1) outcome,
     EXISTS(SELECT 1 FROM notice_reviews WHERE character_id=?1 AND id>=?2) pending,
     EXISTS(SELECT 1 FROM notice_events WHERE player_id=?3 AND topic='review.pending' AND source_id=?1 AND revision>?2) replaced
     FROM notice_owners WHERE character_id=?1`,
      )
      .bind(id, revision, player.id)
      .first<Row>();
    if (!review) return info("Character unavailable");
    if (review.outcome)
      return info(
        review.outcome === "approved"
          ? "Sheet reviewed"
          : "Correction requested",
      );
    if (!review.pending || review.replaced) return info("Review cleared");
    return { kind: "review", characterId: id, through: review.through_id };
  }
  if (
    topic.startsWith("training.") ||
    [
      "progress.approve",
      "progress.decline",
      "progress.complete",
      "progress.waive",
    ].includes(topic)
  ) {
    // The request event ID is the permanent course ID. A waiver points
    // at the bill instead. Do not fall back to the student's latest course.
    const request = await db
      .prepare(
        `SELECT r.character_id, r.course_id, a.bill_id,
     (SELECT kind FROM progress_events e WHERE e.character_id=r.character_id AND e.course_id=r.course_id
       AND kind IN ('cancel','complete','decline') ORDER BY revision DESC LIMIT 1) outcome,
     (SELECT q.value FROM progress_events last JOIN json_each(last.state,'$.requests') q
       WHERE last.character_id=r.character_id AND last.revision=(SELECT max(revision) FROM progress_events WHERE character_id=r.character_id)
       AND json_extract(q.value,'$.id')=r.course_id) current_request
     FROM progress_events r JOIN notice_owners o ON o.character_id=r.character_id
     LEFT JOIN progress_events a ON a.course_id=r.course_id AND a.kind='approve' AND a.character_id=r.character_id
     WHERE r.kind='request' AND r.event_id=r.course_id AND r.event_id=${topic === "progress.waive" ? "(SELECT course_id FROM progress_events WHERE bill_id=?)" : "?"}`,
      )
      .bind(id)
      .first<Row>();
    if (!request || (recipient && request.character_id !== recipient))
      return info("Training record unavailable");
    const {
      character_id: characterId,
      course_id: courseId,
      bill_id: billId,
      outcome,
      current_request,
    } = request;
    const pending = current_request ? JSON.parse(current_request) : null;
    const day = pending?.day;
    const state =
      outcome === "complete"
        ? "completed"
        : outcome === "decline"
          ? "declined"
          : outcome === "cancel"
            ? "canceled"
            : day
              ? "active"
              : pending
                ? "pending"
                : "withdrawn";
    return {
      kind: "training",
      characterId,
      courseId,
      state,
      day: day ?? undefined,
      bill: billId ? await linkedBill(db, characterId, billId) : undefined,
    };
  }
  if (topic.startsWith("progress.") && recipient)
    return { kind: "xp", characterId: recipient };
  if (topic === "scouting.ready") {
    const result = await db
      .prepare(
        `SELECT json_extract(data,'$.dismissedAt') dismissed,json_extract(data,'$.resultsViewedAt') viewed
      FROM records WHERE kind='scouting' AND id=? AND territory_id=? AND character_id=?`,
      )
      .bind(id, link.territory_id, recipient)
      .first<Row>();
    return info(
      !result
        ? "Report unavailable"
        : result.dismissed
          ? "Report dismissed"
          : result.viewed
            ? "Report viewed"
            : "Awaiting review in Territories",
    );
  }
  return info();
}
