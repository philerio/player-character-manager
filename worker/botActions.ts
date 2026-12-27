import { adventureThread } from "../shared/adventure";
import { nextTurn } from "./adventureTurns";
import { prepareDice } from "./adventureDice";
import { dispatchPostage, postalPair, stampStatements } from "./postage";
import { orderHead, orderWrites } from "./orderDialogue";
import { orderThread } from "../shared/dialogue";
import { diplomacyThread } from "../shared/diplomacy";
import { mapChanges } from "../shared/mapChanges";
import { fields, type MapCell } from "../shared/mapEditor";
import { canonicalJSON } from "../shared/records.mjs";
import {
  activeGrantSql,
  botPausedSql,
  requireGrant,
  type BotBinding,
  type BotGrant,
} from "./botConnection";
import { verifyPersonal } from "./botLookup";
import { commandHash } from "./game";
import { ApiError } from "./errors";
import { letterStatements, noticeStatements } from "./mail";
import { readWorkspace, prepareDraftSave } from "./mapEditor";
import type { CampaignReader } from "./permissions";
import type { Row } from "./ruleContext";

const id = { type: "string", minLength: 1, maxLength: 120 };
const count = { type: "integer", minimum: 0, maximum: Number.MAX_SAFE_INTEGER };
const common = { commandId: id, grantRevision: { ...count, minimum: 1 } };
const annotations = {
  readOnlyHint: false,
  idempotentHint: true,
  openWorldHint: false,
};
export const replyTool = {
  name: "replyToPlayer",
  description:
    "Reply to an existing dialogue or letter. Chats and direct DM replies are immediate. NPC replies travel by courier unless magic is available at the sending settlement. Use the latest chat revision or letter needsReply message ID as turn. Reuse the exact commandId and arguments for a retry.",
  annotations,
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: [
      "grantRevision",
      "commandId",
      "channel",
      "thread",
      "turn",
      "body",
    ],
    properties: {
      ...common,
      channel: { type: "string", enum: ["chat", "letter"] },
      dice: {
        type: "object",
        additionalProperties: false,
        required: ["operation"],
        description:
          "Adventure only, with an empty body. Request a public roll with characterId, purpose and expression. Fulfill using only requestId. Direct rolls default to referee visibility. Supply characterId to roll for a PC. Never share private results.",
        properties: {
          operation: { type: "string", enum: ["request", "roll", "fulfill"] },
          characterId: { type: "string", minLength: 1, maxLength: 120 },
          expression: { type: "string", maxLength: 24 },
          purpose: { type: "string", maxLength: 120 },
          visibility: { type: "string", enum: ["referee", "party"] },
          requestId: { type: "string", minLength: 36, maxLength: 36 },
        },
      },
      npcName: {
        type: "string",
        minLength: 1,
        maxLength: 80,
        description:
          "Optional speaker for an adventure reply. A reply to a whisper stays private. Omit for narration, scene changes and dice.",
      },
      sceneTurn: {
        type: "object",
        additionalProperties: false,
        required: ["operation"],
        description:
          "Adventure only. Public even after a whisper. Keep private details out. Ask starts 24 hours for the adventure leader alone. Read the conversation to judge their decision. Rule after the leader speaks or time expires.",
        properties: {
          operation: { type: "string", enum: ["ask", "rule"] },
          askNext: {
            type: "boolean",
            description:
              "For a ruling that also asks the leader a new question, set true.",
          },
        },
      },
      thread: id,
      turn: { ...count, minimum: 1 },
      body: {
        type: "string",
        maxLength: 16000,
        description:
          "Chat up to 2,000 characters. Empty for adventure dice, closing a chat or reopening an order discussion.",
      },
      end: {
        type: "boolean",
        description:
          "Chat only. For a custom order, true with text records a final written ruling. An empty body closes the discussion without deciding.",
      },
      reopen: {
        type: "boolean",
        description:
          "Use true with an empty body to reopen a closed, pending custom order.",
      },
      method: {
        type: "string",
        enum: ["foot", "mounted", "magic"],
        description: "NPC letters only. Defaults to foot.",
      },
    },
  },
};
export const mapTool = {
  name: "saveMapDraft",
  description:
    "Read lookupCampaign topic map first. Send only campaign-map/v1 changes from its kit with the exact version and base. Saves to the private graphical draft and alerts the paired DM. Cannot publish or reveal discoveries. Re-read on a conflict.",
  annotations,
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: [
      "grantRevision",
      "commandId",
      "expectedVersion",
      "base",
      "changes",
    ],
    properties: {
      ...common,
      expectedVersion: count,
      base: count,
      changes: {
        type: "object",
        additionalProperties: false,
        required: ["hexId", "format"],
        properties: {
          hexId: id,
          format: { const: "campaign-map/v1" },
          cells: { type: "object" },
          paths: { type: "array", maxItems: 312 },
        },
      },
    },
  },
};

const conflict = () =>
  new ApiError(
    409,
    "This item changed or was already handled. Read the latest version.",
  );
const invalid = () =>
  new ApiError(400, "Check the operation, target, revision and content.");
const identifier = (v: unknown) =>
  typeof v === "string" &&
  v.length <= 120 &&
  !!v.trim() &&
  v.trim() === v &&
  !/[\x00-\x1f]/.test(v);
const version = (v: number) => Number.isSafeInteger(v) && v >= 0;
type Kind = "chat" | "letter" | "map";

// An unchecked field and an absent bitmask represent the same terrain.
const compareCell = (cell: MapCell = {}) =>
  canonicalJSON({ ...cell, drawing: cell.drawing ?? 0 });

// No DM session or general action dispatcher. Each write has a narrow set
// of statements, guarded together with its receipt in one D1 transaction.
export async function botAction(
  db: D1Database,
  env: BotBinding,
  grant: BotGrant,
  proof: string | null,
  input: Row,
  map: boolean,
) {
  const tool = map ? mapTool : replyTool;
  await verifyPersonal(
    env,
    grant,
    proof,
    input,
    map ? "saveMapDraft" : "replyToPlayer",
  );
  await requireGrant(db, env, grant);
  if (
    Object.keys(input).some(
      (k) => !Object.hasOwn(tool.inputSchema.properties, k),
    ) ||
    !identifier(input.commandId)
  )
    throw invalid();
  const { dmId, revision } = grant;
  const { commandId, body, end, reopen, changes } = input;
  const kind: Kind = map ? "map" : input.channel;
  const subject = map ? changes?.hexId : input.thread;
  const turn = map ? input.expectedVersion : input.turn;
  if (!identifier(subject) || !version(turn)) throw invalid();
  if (
    input.npcName !== undefined &&
    (kind !== "chat" ||
      !adventureThread(subject) ||
      input.sceneTurn !== undefined ||
      input.dice !== undefined ||
      end !== undefined ||
      reopen !== undefined)
  )
    throw invalid();
  if (map) {
    if (!version(input.base)) throw invalid();
  } else if (
    !["chat", "letter"].includes(kind) ||
    (input.sceneTurn !== undefined &&
      (kind !== "chat" ||
        !adventureThread(subject) ||
        end !== undefined ||
        reopen !== undefined)) ||
    !turn ||
    typeof body !== "string" ||
    (!body.trim() && !end && !reopen && input.dice === undefined) ||
    (input.dice !== undefined &&
      (kind !== "chat" ||
        !adventureThread(subject) ||
        body !== "" ||
        end !== undefined ||
        reopen !== undefined ||
        input.sceneTurn !== undefined)) ||
    (reopen !== undefined &&
      (reopen !== true ||
        end ||
        body.trim() ||
        kind !== "chat" ||
        !orderThread(subject))) ||
    body.length > (kind === "chat" ? 2000 : 16000) ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(body) ||
    (input.method !== undefined &&
      (kind !== "letter" ||
        !["foot", "mounted", "magic"].includes(input.method))) ||
    (end !== undefined && (kind !== "chat" || typeof end !== "boolean"))
  )
    throw invalid();

  const hash = await commandHash({ operation: tool.name, input });
  const receipt = (result: number) => ({
    ok: true,
    commandId,
    ...(map
      ? { hexId: subject, version: result }
      : {
          thread: subject,
          ...(kind === "letter" ? { messageId: result } : { revision: result }),
        }),
  });
  async function replay() {
    const prior = await db
      .prepare(
        "SELECT request_hash,result FROM bot_actions WHERE dm_id=? AND command_id=?",
      )
      .bind(dmId, commandId)
      .first<Row>();
    if (!prior) return;
    if (prior.request_hash !== hash) throw conflict();
    return receipt(prior.result);
  }
  const prior = await replay();
  if (prior) return prior;
  const checks = [activeGrantSql, "NOT " + botPausedSql];
  const params: unknown[] = [revision, dmId];
  const access: CampaignReader = {
    db,
    player: { id: dmId, role: "dm" },
    requireCurrent(sql, ...args) {
      checks.push("(" + sql + ")");
      params.push(...args);
    },
  };
  const writes: D1PreparedStatement[] = [];
  let resultSql = "?",
    resultArgs: unknown[] = [turn + 1];
  if (map) {
    const w = await readWorkspace(access, subject);
    if (w.version !== turn || w.base !== input.base || w.stale) {
      const saved = await replay();
      if (saved) return saved;
      throw conflict();
    }
    const source = w.draft ?? w.published;
    let proposal;
    try {
      proposal = mapChanges(changes, source, subject);
    } catch (error) {
      throw new ApiError(
        400,
        error instanceof Error ? error.message : "Invalid map edits.",
      );
    }
    const changed = Object.keys(proposal.draft.cells).filter(
      (k) =>
        compareCell(proposal.draft.cells[k]) !== compareCell(source.cells[k]),
    );
    if (!changed.length)
      throw new ApiError(400, "The draft already contains these changes.");
    const { batch, version: next } = await prepareDraftSave(
      access,
      w,
      proposal.draft,
    );
    const noticeId = crypto.randomUUID();
    const edited = new Set<string>();
    for (const key of changed) {
      const before = source.cells[key] ?? {},
        after = proposal.draft.cells[key];
      if (before.terrain !== after.terrain) edited.add("Terrain");
      if (
        before.landmark !== after.landmark ||
        before.siteName !== after.siteName ||
        before.ruled !== after.ruled
      )
        edited.add("Places");
      const bits = (before.drawing ?? 0) ^ (after.drawing ?? 0);
      if (bits & 63) edited.add("Roads");
      if (bits & (63 << 6)) edited.add("Rivers");
      if (bits & fields) edited.add("Fields");
      if (
        before.inhabitants !== after.inhabitants ||
        before.activity !== after.activity ||
        before.description !== after.description ||
        before.observable !== after.observable
      )
        edited.add("Discovery details");
    }
    writes.push(
      ...batch,
      ...(await noticeStatements(db, {
        threadId: noticeId,
        commandId: "map:" + noticeId,
        source: { kind: "bot.map", id: subject, revision: next },
        recipient: { voice: "dm", playerId: dmId },
        subject: "AI Assistant edited map draft",
        body:
          "Private draft " +
          next +
          " · " +
          subject +
          "\nChanged subhexes (" +
          changed.length +
          ") · " +
          changed.join(", ") +
          (edited.size ? "\n" + [...edited].join(" · ") : "") +
          "\n\nOpen World → Edit map → Review to inspect the changes. Nothing has been published or revealed.",
      })),
    );
  } else if (kind === "letter") {
    // Only the latest still-actionable incoming letter, under its original
    // identity. This also excludes announcements, notices and formal choices.
    access.requireCurrent(
      "EXISTS(SELECT 1 FROM mail_reply_queue WHERE player_id=? AND thread_id=? AND message_id=?)",
      dmId,
      subject,
      turn,
    );
    const mailId = "bot:" + crypto.randomUUID();
    const pair = await postalPair(db, { threadId: subject, replyTo: turn });
    if (input.method && !pair) throw invalid();
    const delivery = pair
      ? await dispatchPostage(access, pair, { npcMethod: input.method })
      : undefined;
    const letter = await letterStatements(db, dmId, {
      ...delivery,
      commandId: mailId,
      threadId: subject,
      replyTo: turn,
      body,
    });
    writes.push(...letter.statements);
    if (delivery && pair)
      writes.push(
        ...(await stampStatements(
          db,
          dmId,
          mailId,
          letter.hash,
          delivery.stamp,
          pair,
        )),
      );
    resultSql =
      "(SELECT id FROM mail_messages WHERE author_id=? AND command_id=?)";
    resultArgs = [dmId, mailId];
  } else if (
    adventureThread(subject) ||
    orderThread(subject) ||
    diplomacyThread(subject)
  ) {
    if (adventureThread(subject) && (end || reopen)) throw conflict();
    const head = await orderHead(access, subject);
    // A reply to a whisper must go to its original PC, even if the roster
    // changes ownership before the assistant responds.
    if (head.private_pc && head.private_pc !== head.character_id)
      throw conflict();
    if (
      head.revision !== turn ||
      (!adventureThread(subject) &&
        head.actor_id !== head.player_id &&
        !end &&
        !reopen &&
        head.kind !== "reopen")
    )
      throw conflict();
    writes.push(
      ...orderWrites(
        db,
        head,
        dmId,
        reopen ? "reopen" : end ? (body.trim() ? "resolve" : "end") : "reply",
        body,
        undefined,
        head.private_pc &&
          input.sceneTurn === undefined &&
          input.dice === undefined
          ? "whisper"
          : undefined,
        input.dice === undefined
          ? undefined
          : await prepareDice(db, head, input.dice, true),
        input.npcName,
      ),
    );
    if (input.sceneTurn !== undefined)
      writes.push(await nextTurn(db, subject, turn, input.sceneTurn));
  } else {
    if (end)
      access.requireCurrent(
        "NOT EXISTS(SELECT 1 FROM records WHERE kind='library-research' AND id=? AND json_extract(data,'$.due') IS NOT NULL)",
        subject,
      );
    const ready = `FROM geo_dialogue_latest d JOIN notice_owners o USING(character_id,player_id)
 WHERE d.thread=? AND d.revision=? AND (d.kind IN ('say','request') OR
 (?=1 AND d.kind='reply' AND EXISTS(SELECT 1 FROM bot_actions b WHERE b.kind='chat' AND b.subject=d.thread AND b.result=d.revision AND b.dm_id=?)))`;
    const match = [subject, turn, Number(!!end && !body.trim()), dmId];
    access.requireCurrent("EXISTS(SELECT 1 " + ready + ")", ...match);
    writes.push(
      db
        .prepare(
          `INSERT INTO geo_dialogue_lines
 (thread,encounter,revision,character_id,player_id,visit,site_id,directory_version,service_id,place,speaker,actor_id,kind,body,zone)
 SELECT d.thread,d.encounter,d.revision+1,d.character_id,d.player_id,d.visit,d.site_id,d.directory_version,d.service_id,d.place,d.speaker,?,?,?,
 coalesce((SELECT value FROM settings WHERE key='campaignTimeZone'),'UTC') ${ready}`,
        )
        .bind(
          dmId,
          end ? (body.trim() ? "resolve" : "end") : "reply",
          body.trim() ? body : "Conversation ended.",
          ...match,
        ),
    );
  }
  const guard = crypto.randomUUID();
  try {
    const results = await db.batch([
      db
        .prepare(
          "INSERT INTO transaction_guards(id,valid) VALUES(?,(" +
            checks.join(" AND ") +
            "))",
        )
        .bind(guard, ...params),
      ...writes,
      db
        .prepare(
          `INSERT INTO bot_actions(dm_id,grant_revision,command_id,request_hash,kind,subject,turn,result) VALUES(?,?,?,?,?,?,?,${resultSql}) RETURNING result`,
        )
        .bind(
          dmId,
          revision,
          commandId,
          hash,
          kind,
          subject,
          turn,
          ...resultArgs,
        ),
      db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(guard),
    ]);
    return receipt((results[results.length - 2].results[0] as Row).result);
  } catch (error) {
    await requireGrant(db, env, grant);
    const prior = await replay();
    if (prior) return prior;
    if (
      /constraint|Invalid or closed audience|Invalid message sender|Reply requires/i.test(
        String(error),
      )
    )
      throw conflict();
    throw error;
  }
}
