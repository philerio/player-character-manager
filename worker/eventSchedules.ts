import {
  eventOccurrence,
  validTiming,
  type UpcomingEvent,
  type EventTiming,
} from "../shared/eventTiming";
import { publishedText } from "../shared/rulings";
import { ApiError } from "./errors";
import { letterStatements } from "./mail";
import { digest, type SessionAccess, type CampaignReader } from "./permissions";
import type { Row } from "./ruleContext";
import {
  rulingStatements,
  linkParticipant,
  campaignDraft,
  rulings,
} from "./rulings";

const clock = "CAST(unixepoch('subsec')*1000 AS INTEGER)";
const conflict = () =>
  new ApiError(
    409,
    "This event changed or is no longer available. Refresh Upcoming dates.",
  );
const invalid = () =>
  new ApiError(400, "Check the delivery date, repeat interval and end date.");
const read = `SELECT e.*,(SELECT account_id FROM payment_purses p WHERE p.character_id=e.character_id AND p.player_id=e.player_id) debtor
  FROM group_calendar e`;

// The release guard checks the scheduled version, recipient, DM and any
// receiving purse inside the same transaction as the actual consequence.
async function release(db: D1Database, e: Row, access?: SessionAccess) {
  const timing: EventTiming = JSON.parse(e.timing);
  const next = eventOccurrence(timing, e.position + 1);
  const ref = "event-" + crypto.randomUUID();
  const command = "occurrence:" + crypto.randomUUID();
  const statements = [
    db
      .prepare(
        "INSERT INTO event_releases(id,version,due_ms,sent_ms,reference,manual) VALUES(?,?,?,?,?,?)",
      )
      .bind(e.id, e.version, e.due_ms, Date.now(), ref, Number(!!access)),
  ];
  if (e.choices) {
    const q = await letterStatements(db, e.dm_id, {
      threadId: ref,
      commandId: command,
      body: e.outcome,
      decision: { choices: JSON.parse(e.choices) },
      opening: {
        kind: "letter",
        subject: e.title,
        members: [
          { playerId: e.dm_id, voice: "dm" },
          {
            playerId: e.player_id,
            voice: "character",
            characterId: e.character_id,
          },
        ],
      },
    });
    statements.push(...q.statements);
  } else {
    statements.push(
      ...rulingStatements(
        db,
        e.dm_id,
        {
          id: ref,
          revision: 1,
          answerId: null,
          characterId: e.character_id,
          playerId: e.player_id,
          title: e.title,
          location: e.location,
          situation: e.situation,
          notes: e.notes,
          outcome: e.outcome,
          fee: e.fee ? JSON.parse(e.fee) : null,
        },
        true,
        command,
        await digest(command),
        e.debtor,
      ),
    );
    const others = await db
      .prepare(
        `SELECT a.*,p.account_id debtor FROM additional_outcomes a
      LEFT JOIN payment_purses p ON p.character_id=a.character_id AND p.player_id=a.player_id
      WHERE a.parent_id=? AND a.parent_revision=? ORDER BY a.position`,
      )
      .bind(e.id, e.revision)
      .all<Row>();
    for (const a of others.results) {
      const child = "participant-" + crypto.randomUUID();
      statements.push(
        ...rulingStatements(
          db,
          e.dm_id,
          {
            id: child,
            revision: 1,
            answerId: null,
            characterId: a.character_id,
            playerId: a.player_id,
            title: e.title,
            location: "",
            notes: "",
            situation: "",
            outcome: a.outcome,
            fee: a.fee ? JSON.parse(a.fee) : null,
          },
          true,
          "part:" + crypto.randomUUID(),
          await digest(child),
          a.debtor,
        ),
        linkParticipant(db, ref, 1, a.position, child, a.payee_owner),
      );
    }
    statements.push(campaignDraft(db, ref));
  }
  statements.push(
    db
      .prepare(
        `UPDATE event_schedules SET version=version+1,position=position+1,
    due_ms=?,state=? WHERE id=? AND version=?`,
      )
      .bind(
        next ?? e.due_ms,
        next === null ? "complete" : "scheduled",
        e.id,
        e.version,
      ),
  );
  try {
    if (access) await access.batch(statements);
    else await db.batch(statements);
  } catch (err) {
    if (/Event already sent|event_releases.id/i.test(String(err))) {
      if (access) throw conflict();
      return;
    }
    throw err;
  }
}

// Bound work per request. Advance from the original schedule, never from
// the time of this run. Further checks drain every overdue occurrence.
export async function releaseDueEvents(db: D1Database, refresh = false) {
  for (let i = 0; i < (refresh ? 4 : 12); i++) {
    const event = await db
      .prepare(
        read +
          ` WHERE e.state='scheduled' AND e.due_ms<=${clock} ORDER BY e.due_ms,e.id LIMIT 1`,
      )
      .first<Row>();
    if (!event) break;
    if (event.available) {
      try {
        await release(db, event);
        continue;
      } catch (err) {
        // A rejected audience or payment rolls back this entire occurrence.
        // Isolate just this schedule. Let transient database errors retry.
        if (
          !/Invalid or closed audience|Invalid message sender or recipients|Invalid decision request|Invalid ruling payment constraint/i.test(
            String(err),
          )
        )
          throw err;
      }
    }
    await db
      .prepare(
        `UPDATE event_schedules SET version=version+1,state='blocked'
        WHERE id=? AND version=? AND state='scheduled'
        AND (?=1 OR EXISTS(SELECT 1 FROM group_calendar WHERE id=? AND available=0))`,
      )
      .bind(event.id, event.version, Number(!!event.available), event.id)
      .run();
  }
}

export async function readScheduledEvents(
  { db, player }: CampaignReader,
  input: Row,
) {
  if (player.role !== "dm") throw new ApiError(403, "DM only.");
  const { id, after } = input;
  if (
    (id !== undefined &&
      (typeof id !== "string" || !id || after !== undefined)) ||
    (after !== undefined &&
      (!Number.isSafeInteger(after?.at) ||
        after.at < 0 ||
        typeof after.id !== "string"))
  )
    throw invalid();
  const { results } = await db
    .prepare(
      `SELECT id,version,character_id,player_id,title,due_ms,timing,state,available,
        1+(SELECT count(*) FROM additional_outcomes a WHERE a.parent_id=g.id AND a.parent_revision=g.revision) recipients,
        choices IS NOT NULL question ${id ? ",outcome,choices,fee,revision" : ""}
      FROM group_calendar g WHERE dm_id=? AND state IN ('scheduled','blocked')
        AND (due_ms,id)>(?,?) ${id ? "AND id=?" : ""} ORDER BY due_ms,id LIMIT 13`,
    )
    .bind(player.id, after?.at ?? 0, after?.id ?? "", ...(id ? [id] : []))
    .all<Row>();
  const others =
    id && results[0]?.recipients > 1
      ? (
          await db
            .prepare(
              `SELECT a.character_id,a.outcome,a.fee,coalesce(o.name,'Unavailable character') name FROM additional_outcomes a
      LEFT JOIN notice_owners o ON o.character_id=a.character_id AND o.player_id=a.player_id
      WHERE a.parent_id=? AND a.parent_revision=? ORDER BY a.position`,
            )
            .bind(id, results[0].revision)
            .all<Row>()
        ).results
      : [];
  return {
    ok: true,
    more: results.length > 12,
    events: results.slice(0, 12).map((e): UpcomingEvent => ({
      id: e.id,
      version: e.version,
      characterId: e.character_id,
      playerId: e.player_id,
      title: e.title,
      dueMs: e.due_ms,
      timing: JSON.parse(e.timing),
      ...(e.recipients > 1 ? { recipients: e.recipients } : {}),
      kind: e.question ? "question" : "outcome",
      blocked: e.state === "blocked" || !e.available,
      ...(id
        ? {
            preview: {
              content: {
                title: e.title,
                ...(e.choices ? { choices: JSON.parse(e.choices) } : {}),
                outcomes: [e, ...others].map((row) => ({
                  characterId: row.character_id,
                  outcome: row.outcome,
                  fee: row.fee ? JSON.parse(row.fee) : null,
                })),
              },
              body: publishedText(e.outcome, e.fee ? JSON.parse(e.fee) : null),
              ...(others.length
                ? {
                    others: others.map((r) => ({
                      name: r.name,
                      body: publishedText(
                        r.outcome,
                        r.fee ? JSON.parse(r.fee) : null,
                      ),
                    })),
                  }
                : {}),
              ...(e.choices ? { choices: JSON.parse(e.choices) } : {}),
            },
          }
        : {}),
    })),
  };
}

export async function events(access: SessionAccess, input: Row) {
  const { db, player } = access;
  if (player.role !== "dm") throw new ApiError(403, "DM only.");
  const { id, expectedVersion, operation, timing } = input;
  if (access.action === "events.list")
    return readScheduledEvents(access, input);
  if (
    !Number.isSafeInteger(expectedVersion) ||
    expectedVersion < 1 ||
    typeof id !== "string" ||
    !["cancel", "now", "reschedule", "edit"].includes(operation)
  )
    throw invalid();
  if (operation === "edit") {
    const event = await db
      .prepare(
        read +
          ` WHERE e.id=? AND e.dm_id=? AND e.version=? AND e.state='scheduled' AND e.available=1 AND e.due_ms>${clock}`,
      )
      .bind(id, player.id, expectedVersion)
      .first<Row>();
    if (!event) throw conflict();
    const content = input.content;
    if (
      !Array.isArray(content?.outcomes) ||
      !!event.choices !== (content.choices !== undefined)
    )
      throw new ApiError(400, "Keep the event type and recipients.");
    const extra = await db
      .prepare(
        "SELECT character_id,player_id FROM additional_outcomes WHERE parent_id=? AND parent_revision=? ORDER BY position",
      )
      .bind(id, event.revision)
      .all<Row>();
    const audience = [event, ...extra.results];
    if (content.outcomes.length !== audience.length) throw conflict();
    const [first, ...others] = audience.map((o, i) => {
      const value = content.outcomes[i];
      if (
        value?.characterId !== o.character_id ||
        value.effect !== undefined ||
        value.preview !== undefined
      )
        throw conflict();
      return {
        characterId: o.character_id,
        playerId: o.player_id,
        outcome: value.outcome,
        fee: value.fee,
      };
    });
    // Reuse the initial publication checks without trusting a client-provided
    // audience, private context, series anchor or mechanical consequences.
    await rulings(
      access,
      {
        publish: true,
        commandId: input.commandId,
        schedule: {
          timing: JSON.parse(event.timing),
          ...(event.choices ? { choices: content.choices } : {}),
        },
        record: {
          ...first,
          id,
          revision: event.revision,
          answerId: null,
          title: content.title,
          location: event.location,
          notes: event.notes,
          situation: event.situation,
          others,
        },
      },
      undefined,
      { version: expectedVersion },
    );
  } else if (operation === "now") {
    const event = await db
      .prepare(
        read +
          " WHERE e.dm_id=? AND e.id=? AND e.version=? AND e.state='scheduled' AND e.available=1",
      )
      .bind(player.id, id, expectedVersion)
      .first<Row>();
    if (!event) throw conflict();
    await release(db, event, access);
  } else {
    const moving = operation === "reschedule";
    if (moving && (!validTiming(timing) || timing.firstMs <= Date.now()))
      throw invalid();
    const change = moving ? "timing=?,due_ms=?,position=0" : "state='canceled'";
    const updated = await access.first(
      db
        .prepare(
          `UPDATE event_schedules SET version=version+1,${change}
      WHERE id=? AND version=? AND id IN(SELECT id FROM group_calendar WHERE dm_id=? AND id=?
      AND ${moving ? `state='scheduled' AND available=1 AND due_ms>${clock} AND ?>${clock}` : "state IN ('scheduled','blocked')"}) RETURNING version`,
        )
        .bind(
          ...(moving ? [JSON.stringify(timing), timing.firstMs] : []),
          id,
          expectedVersion,
          player.id,
          id,
          ...(moving ? [timing.firstMs] : []),
        ),
    );
    if (!updated) throw conflict();
  }
  return { ok: true, id, version: expectedVersion + 1 };
}
