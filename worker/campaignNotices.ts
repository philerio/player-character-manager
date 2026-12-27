import { messageReceipt, type MailMember } from "./mail";
import type { Row } from "./ruleContext";

// The server stores only the event's approved public fields in the queue.
// Never look up a wallet, a review note, a mission roll or a map here.
type EventRow = {
  id: number;
  thread_id: string;
  player_id: string;
  character_id: string | null;
  topic: string;
  source_id: string;
  revision: number;
  ready_ms: number;
  payload: string;
};
function coins(amount: Record<string, number>) {
  return (
    ["pp", "gp", "sp", "cp"]
      .filter((k) => amount[k] > 0)
      .map((k) => amount[k].toLocaleString("en-US") + " " + k)
      .join(", ") || "0 gp"
  );
}
function date(time: number) {
  return new Date(time).toISOString().replace("T", " ").slice(0, 16) + " UTC";
}
function describe(event: EventRow): [string, string] {
  const data: Row = JSON.parse(event.payload);
  const { name, party, description, feedback } = data;
  const title = party ? description + " · " + party : description;
  switch (event.topic) {
    case "holding.month":
    case "travel.arrived":
    case "travel.party":
      return [data.title, data.text];
    case "ruling":
    case "bill.ruling":
      return [data.title, data.outcome];
    case "transfer":
      return [
        "Payment received",
        coins(data.coins) + " received from " + party + ".",
      ];
    case "treasury":
      return [
        "Treasury deposit",
        coins(data.coins) + " deposited in " + name + ".",
      ];
    case "bill.request":
    case "bill.outstanding":
      return [
        event.topic === "bill.request"
          ? "Payment requested"
          : "Outstanding balance",
        title +
          "\n" +
          coins(data.coins) +
          (data.due ? " due " + data.due : "") +
          (data.scheduled
            ? "\nPayment scheduled for " + data.scheduled + "."
            : ""),
      ];
    case "bill.approve":
      return [
        "Payment request accepted",
        title + "\n" + coins(data.coins) + " outstanding.",
      ];
    case "bill.reject":
      return [
        "Payment request declined",
        title + "\n" + coins(data.coins) + " declined.",
      ];
    case "bill.cancel":
      return [
        "Payment request withdrawn",
        title + "\nThe request was withdrawn.",
      ];
    case "bill.release":
      return [
        "Balance forgiven",
        title + "\n" + coins(data.coins) + " forgiven.",
      ];
    case "bill.scheduled":
    case "bill.pay":
      return [
        data.status === "settled"
          ? "Payment received in full"
          : "Partial payment received",
        title +
          "\n" +
          coins(data.coins) +
          " received. " +
          (data.status === "settled"
            ? "Paid in full."
            : coins(data.remaining) + " remaining."),
      ];
    case "review.pending":
      return [
        "Sheet review · " + name,
        "Player changes to " +
          name +
          " are ready for review in the DM hub. The review includes all pending edits to this character.",
      ];
    case "review.correction":
      return [
        "Sheet correction requested",
        feedback || "The DM requested a correction to your character sheet.",
      ];
    case "training.request":
      return ["Training requested · " + name, name + "\n" + data.text];
    case "training.cancel":
      return ["Training canceled · " + name, name + "\n" + data.text];
    case "training.withdraw":
      return [
        "Training request withdrawn · " + name,
        "An XP or level correction withdrew a training request for " +
          name +
          ".",
      ];
    case "progress.approve":
      return [
        "Training approved",
        data.text +
          "\nUnavailable during training." +
          (data.fee
            ? "\nYour wallet has the bill." +
              (data.trainer ? " Payment goes to " + data.trainer + "." : "")
            : " No payment is due."),
      ];
    case "progress.complete":
      return ["Training complete", data.text];
    case "progress.decline":
      return ["Training declined", data.text];
    case "progress.waive":
      return ["Training balance waived", data.text];
    case "progress.permit":
      return ["Advancement permitted", data.text];
    case "progress.start":
    case "progress.adjust":
    case "progress.award":
    case "progress.remove":
      return [
        data.text.includes("reached the XP cap")
          ? "XP cap reached"
          : "Advancement updated",
        data.text,
      ];
    case "condition.add":
      return [
        "DM condition · " + name,
        name +
          " applies from " +
          date(data.start) +
          (data.until ? " until " + date(data.until) : "") +
          "." +
          (data.blocks
            ? " Map adventures are blocked while this condition is active."
            : ""),
      ];
    case "condition.end":
      return ["Condition ended", "The DM ended " + name + "."];
    case "condition.expired":
      return ["Condition expired", name + " expired."];
    case "scouting.ready":
      return [
        "Scouting report ready",
        "Your scouts have a report. Open the report in Territories to see the outcome.",
      ];
    case "custom.active":
      return ["Mission started", data.objective + "\nThe mission has begun."];
    case "custom.completed":
      return [
        "Mission complete",
        data.objective +
          "\nThe mission has ended. Check Territories for details.",
      ];
    case "development":
      return [
        "Land development complete",
        name +
          "\n" +
          [
            data.fields && "Field expansions completed · " + data.fields,
            data.farms && "Farmland projects completed · " + data.farms,
          ]
            .filter(Boolean)
            .join("\n"),
      ];
    default:
      throw Error("Unknown campaign notice type");
  }
}

// A private source link in mail_messages points at the permanent event row.
// The row keeps the original entity and revision. The text lives only in
// mail_messages once published. Use the same receipt format as noticeStatements.
async function prepare(event: EventRow) {
  const [title, text] = describe(event);
  const subject = Array.from(title).slice(0, 240).join("").trim();
  const body = text.trim();
  const recipient: MailMember =
    event.character_id === null
      ? { voice: "dm", playerId: event.player_id }
      : {
          voice: "character",
          playerId: event.player_id,
          characterId: event.character_id,
        };
  const commandId = "event:" + event.id;
  const message = {
    threadId: event.thread_id,
    commandId,
    body,
    recipient,
    source: {
      kind: event.topic,
      id: String(event.id),
      revision: event.revision,
    },
  };
  const { hash: requestHash } = await messageReceipt(
    message,
    { kind: "notice", subject, members: [recipient] },
    null,
    null,
    message,
  );
  return { thread: event.thread_id, subject, body, commandId, requestHash };
}

// Publish in bounded sets, also on a mailbox refresh so a local server without
// Cron has immediate delivery. A competing publisher will see zero still-queued
// rows inside the transaction. Failed batches leave every intent intact.
const pending = ` FROM json_each(?1) j JOIN notice_allowed e
 ON e.thread_id=json_extract(j.value,'$.thread')
 WHERE e.message_id IS NULL AND e.ready_ms<=?2`;
export async function publishNotices(db: D1Database, playerId?: string) {
  for (let pass = 0; pass < 4; pass++) {
    const now = Date.now();
    const { results } = await db
      .prepare(
        `SELECT id,thread_id,player_id,character_id,topic,source_id,revision,ready_ms,payload
   FROM notice_allowed WHERE message_id IS NULL AND ready_ms<=?1 ${playerId ? "AND player_id=?2" : ""}
   ORDER BY ready_ms,id LIMIT 100`,
      )
      .bind(now, ...(playerId ? [playerId] : []))
      .all<EventRow>();
    if (!results.length) return;
    const batch = JSON.stringify(await Promise.all(results.map(prepare)));
    const insert = (sql: string) =>
      db.prepare(sql + pending + " ORDER BY e.ready_ms,e.id").bind(batch, now);
    await db.batch([
      insert(`INSERT INTO mail_threads(id,kind,subject)
      SELECT e.thread_id,'notice',json_extract(j.value,'$.subject')`),
      insert(`INSERT INTO mail_members(thread_id,player_id,voice,character_id)
      SELECT e.thread_id,e.player_id,CASE WHEN e.character_id IS NULL THEN 'dm' ELSE 'character' END,e.character_id`),
      insert(`INSERT INTO mail_messages(thread_id,notice_for,sender_name,body,sent_ms,command_id,request_hash,source_kind,source_id,source_revision)
      SELECT e.thread_id,e.player_id,'Campaign',json_extract(j.value,'$.body'),e.ready_ms,json_extract(j.value,'$.commandId'),
       json_extract(j.value,'$.requestHash'),e.topic,cast(e.id AS TEXT),e.revision`),
      db
        .prepare(
          `UPDATE notice_events SET payload=NULL,message_id=(
       SELECT id FROM mail_messages m WHERE m.thread_id=notice_events.thread_id)
       WHERE message_id IS NULL AND thread_id IN (SELECT json_extract(value,'$.thread') FROM json_each(?))
       AND EXISTS(SELECT 1 FROM mail_messages m WHERE m.thread_id=notice_events.thread_id)`,
        )
        .bind(batch),
    ]);
    if (results.length < 100) return;
  }
}

// Gather only committed transitions. A catch-up pass may cross both the start
// and end of a mission. It should report just the final state.
type WorldEvent = {
  topic: string;
  id: string;
  territory: string;
  payload: Row;
};
export class WorldNotices {
  private events: WorldEvent[] = [];
  private projects = new Map<string, { fields: number; farms: number }>();
  track(kind: string, id: string, prior: Row | undefined, row: Row) {
    const territory = row.territoryId;
    if (!territory) return;
    if (
      kind === "scouting" &&
      prior &&
      !["failed", "completed"].includes(prior.status) &&
      ["failed", "completed"].includes(row.status)
    ) {
      this.events.push({ topic: "scouting.ready", id, territory, payload: {} });
    }
    if (
      kind === "custom" &&
      prior?.status !== row.status &&
      ["active", "completed"].includes(row.status)
    ) {
      this.events.push({
        topic: "custom." + row.status,
        id,
        territory,
        payload: {
          objective: String(row.objective || "Custom mission").slice(0, 300),
        },
      });
    }
    if (kind !== "hex" || !prior) return;
    const fields = !!(
      prior.fieldExpansionCompletesAt &&
      !prior.fieldExpansionCompletedAt &&
      row.fieldExpansionCompletedAt
    );
    const farms = !!(
      prior.farmlandCompletesAt &&
      !prior.farmlandCompletedAt &&
      row.farmlandCompletedAt
    );
    if (!fields && !farms) return;
    const group = this.projects.get(territory) ?? { fields: 0, farms: 0 };
    if (fields) group.fields++;
    if (farms) group.farms++;
    this.projects.set(territory, group);
  }
  append(db: D1Database, char: string, statements: D1PreparedStatement[]) {
    for (const [territory, payload] of this.projects)
      this.events.push({
        topic: "development",
        id: crypto.randomUUID(),
        territory,
        payload,
      });
    if (!this.events.length) return;
    // Immediate notices use the publisher's clock. SQLite's subsecond
    // clock can be a millisecond ahead of the Worker on the first refresh.
    statements.push(
      db
        .prepare(
          `INSERT INTO notice_events(player_id,character_id,territory_id,topic,source_id,revision,ready_ms,payload)
    SELECT o.player_id,o.character_id,t.id,json_extract(j.value,'$.topic'),json_extract(j.value,'$.id'),1,?,
      json_set(json_extract(j.value,'$.payload'),'$.name',coalesce(json_extract(t.data,'$.name'),'Territory'))
    FROM json_each(?) j JOIN territories t ON t.id=json_extract(j.value,'$.territory') AND t.active=1
    JOIN notice_owners o ON o.character_id=t.character_id WHERE o.character_id=?
    ON CONFLICT(player_id,topic,source_id,revision) DO NOTHING`,
        )
        .bind(Date.now(), JSON.stringify(this.events), char),
    );
  }
}
