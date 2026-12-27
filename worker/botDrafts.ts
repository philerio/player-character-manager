import type {
  BotDraft,
  DraftAudience,
  PendingDraft,
} from "../shared/botDrafts";
import {
  publishedText,
  type Recipient,
  type RulingForm,
} from "../shared/rulings";
import { canonicalJSON } from "../shared/records.mjs";
import { requireGrant, type BotBinding, type BotGrant } from "./botConnection";
import { verifyPersonal } from "./botLookup";
import {
  invalid,
  only,
  resolveAudience,
  route,
  stale,
  text,
  validateDraft,
} from "./botDraftContent";
import {
  digest,
  requireDm,
  SessionAccess,
  type CampaignReader,
} from "./permissions";
import { ApiError } from "./errors";
import type { Row } from "./ruleContext";
import { payment, rulings } from "./rulings";
import { prepareEffect } from "./rulingEffects";
import { write as sendMail } from "./mailApi";

const atMost = 12;
const receipt = (id: string, revision: number, state: string) => ({
  ok: true,
  id,
  revision,
  state,
});
async function replay(
  db: D1Database,
  dm: string,
  origin: "dm" | "bot",
  command: string,
  hash: string,
) {
  const row = await db
    .prepare(
      "SELECT id,revision,state,request_hash FROM bot_drafts WHERE dm_id=? AND origin=? AND command_id=?",
    )
    .bind(dm, origin, command)
    .first<Row>();
  if (!row) return;
  if (row.request_hash !== hash)
    throw new ApiError(
      409,
      "That draft command was already used. Check the current draft.",
    );
  return receipt(row.id, row.revision, row.state);
}
export async function proposeDraft(
  db: D1Database,
  env: BotBinding,
  grant: BotGrant,
  proof: string | null,
  input: Row,
) {
  await verifyPersonal(env, grant, proof, input, "prepareDraft");
  await requireGrant(db, env, grant);
  only(input, "commandId", "grantRevision", "draft");
  const { commandId, draft } = input;
  text(commandId);
  validateDraft(draft);
  const dm = grant.dmId;
  const hash = await digest(canonicalJSON(input));
  const existing = () => replay(db, dm, "bot", commandId, hash);
  const prior = await existing();
  if (prior) return prior;
  const guards: string[] = [],
    args: unknown[] = [];
  const reader: CampaignReader = {
    db,
    player: { role: "dm", id: dm },
    requireCurrent(sql, ...params) {
      guards.push("(" + sql + ")");
      args.push(...params);
    },
  };
  const { audience } = await resolveAudience(reader, draft);
  const id = crypto.randomUUID();
  try {
    const result = await db
      .prepare(
        `INSERT INTO bot_drafts(id,revision,dm_id,grant_revision,origin,command_id,request_hash,state,draft,audience)
     SELECT ?,1,?,?,'bot',?,?,'pending',?,? WHERE ${guards.join(" AND ")}`,
      )
      .bind(
        id,
        dm,
        grant.revision,
        commandId,
        hash,
        canonicalJSON(draft),
        canonicalJSON(audience),
        ...args,
      )
      .run();
    if (result.meta.changes !== 1) throw stale();
  } catch (e) {
    const saved = await existing();
    if (saved) return saved;
    if (/constraint|Campaign draft changed/i.test(String(e))) throw stale();
    throw e;
  }
  return receipt(id, 1, "pending");
}

async function queue(
  { db, player }: SessionAccess,
  before = Number.MAX_SAFE_INTEGER,
) {
  if (!Number.isSafeInteger(before) || before <= 0) throw invalid();
  const { results } = await db
    .prepare(
      `SELECT seq,id,revision,saved_ms at,json_extract(draft,'$.kind') kind,
 coalesce(json_extract(draft,'$.title'),json_extract(draft,'$.subject'),json_extract(audience,'$.subject')) title,
 json_extract(audience,'$.targets[0].label') firstRecipient,json_array_length(audience,'$.targets') n
 FROM open_bot_drafts WHERE dm_id=? AND seq<? ORDER BY seq DESC LIMIT ?`,
    )
    .bind(player.id, before, atMost + 1)
    .all<Row>();
  return {
    ok: true,
    items: results
      .slice(0, atMost)
      .map(({ seq, firstRecipient, n, ...item }) => ({
        ...item,
        to: n > 1 ? firstRecipient + " + " + (n - 1) : firstRecipient,
      })),
    ...(results.length > atMost ? { next: results[atMost - 1].seq } : {}),
  };
}
type Stored = {
  id: string;
  revision: number;
  grant_revision: number;
  draft: string;
  audience: string;
};
async function load(
  { db, player }: SessionAccess,
  id: string,
  version?: number,
) {
  const row = await db
    .prepare(
      "SELECT id,revision,grant_revision,draft,audience FROM open_bot_drafts WHERE dm_id=? AND id=?",
    )
    .bind(player.id, id)
    .first<Stored>();
  if (!row || (version !== undefined && row.revision !== version))
    throw stale();
  return row;
}
function decode(row: Stored): PendingDraft {
  return {
    id: row.id,
    revision: row.revision,
    draft: JSON.parse(row.draft),
    audience: JSON.parse(row.audience),
  };
}

// Use the same recipient checks and effect engine as a manual ruling. Only the
// DM command below can append the approval to a real game or mail transaction.
async function review(access: SessionAccess, row: Stored) {
  const { draft: d, id, revision } = decode(row);
  validateDraft(d);
  const action =
    d.kind === "ruling"
      ? "rulings.save"
      : d.kind === "letter"
        ? "mail.send"
        : d.kind === "reply"
          ? "mail.reply"
          : "mail.announce";
  const delivery = new SessionAccess(
    access.db,
    access.player,
    access.sessionHash,
    action,
  );
  const { audience, source } = await resolveAudience(delivery, d);
  if (canonicalJSON(audience) !== row.audience) throw stale();
  const { from, targets } = audience;
  const subject =
    d.kind === "ruling"
      ? d.title
      : d.kind === "reply"
        ? audience.subject!
        : d.subject;
  const messages: { to: string; body: string }[] = [];
  let record: RulingForm | undefined;
  const payees: (string | null)[] = [];
  if (d.kind === "ruling") {
    const group: Recipient[] = [];
    for (const [index, r] of d.recipients.entries()) {
      const funds = await payment(
        delivery,
        r.fee,
        r.characterId,
        r.playerId,
        true,
      );
      payees.push(funds.payeeOwner);
      const preview = r.effect
        ? (await prepareEffect(delivery, r)).preview
        : undefined;
      group.push({ ...r, preview });
      messages.push({
        to: targets[index].label,
        body: publishedText(r.outcome, r.fee, preview),
      });
    }
    record = {
      ...group[0],
      others: group.slice(1),
      id: source?.id ?? "event-" + id,
      revision: source?.revision ?? 0,
      answerId: source?.answerId ?? null,
      title: d.title,
      location: source?.location ?? "",
      situation: source?.situation ?? "",
      notes: source?.notes ?? "",
    };
  } else
    messages.push({ to: targets.map((t) => t.label).join(", "), body: d.body });
  const reviewKey = await digest(
    canonicalJSON({
      dm: access.player.id,
      id,
      revision,
      audience,
      d,
      record,
      payees,
      messages,
    }),
  );
  return {
    delivery,
    record,
    preview: { ok: true, id, revision, subject, from, messages, reviewKey },
  };
}
function mail(
  d: Exclude<BotDraft, { kind: "ruling" }>,
  audience: DraftAudience,
) {
  if (d.kind === "reply")
    return { threadId: d.threadId, replyTo: d.replyTo, body: d.body };
  const content = { subject: d.subject, body: d.body };
  if (d.kind === "letter")
    return {
      ...content,
      from: d.from,
      to: { playerId: d.playerId, characterId: d.characterId },
    };
  // Even "all" dispatches to the exact players shown at review.
  return {
    ...content,
    audience: { playerIds: audience.targets.map((t) => t.id) },
  };
}
async function change(access: SessionAccess, input: Row) {
  const { id, commandId, expectedRevision, operation, reviewKey, draft } =
    input;
  text(commandId);
  if (
    !["edit", "approve", "discard"].includes(operation) ||
    (operation === "edit") !== (draft !== undefined) ||
    (operation === "approve") !== (reviewKey !== undefined)
  )
    throw invalid();
  if (operation === "edit") validateDraft(draft);
  if (operation === "approve") text(reviewKey);
  const { db, player } = access;
  const hash = await digest(
    canonicalJSON({ id, expectedRevision, operation, reviewKey, draft }),
  );
  const existing = () => replay(db, player.id, "dm", commandId, hash);
  const prior = await existing();
  if (prior) return prior;
  const row = await load(access, id, expectedRevision);
  const saved = decode(row);
  if (
    operation === "edit" &&
    (route(saved.draft) !== route(draft) ||
      (saved.audience.subject &&
        draft.kind === "ruling" &&
        draft.title !== saved.audience.subject))
  )
    throw invalid();
  const revision = row.revision + 1;
  const state =
    operation === "edit"
      ? "pending"
      : operation === "approve"
        ? "approved"
        : "discarded";
  const deliveryId =
    state === "approved" ? "draft-" + crypto.randomUUID() : null;
  const commit = db
    .prepare(
      `INSERT INTO bot_drafts(id,revision,dm_id,grant_revision,origin,command_id,request_hash,state,draft,audience,delivery_id)
 VALUES(?,?,?,?,'dm',?,?,?,?,?,?)`,
    )
    .bind(
      id,
      revision,
      player.id,
      row.grant_revision,
      commandId,
      hash,
      state,
      operation === "edit" ? canonicalJSON(draft) : row.draft,
      row.audience,
      deliveryId,
    );
  try {
    if (deliveryId) {
      const { delivery, record, preview } = await review(access, row);
      if (preview.reviewKey !== reviewKey)
        throw new ApiError(
          409,
          "The preview changed. Review the latest consequences before sending.",
        );
      if (record)
        await rulings(
          delivery,
          { commandId: deliveryId, publish: true, record },
          commit,
        );
      else if (saved.draft.kind !== "ruling")
        await sendMail(
          delivery,
          { commandId: deliveryId, ...mail(saved.draft, saved.audience) },
          commit,
        );
      else throw invalid();
    } else await access.run(commit);
  } catch (e) {
    const done = await existing();
    if (done) return done;
    if (/Campaign draft changed|constraint/i.test(String(e))) throw stale();
    throw e;
  }
  return receipt(id, revision, state);
}
export async function manageDraft(access: SessionAccess, input: Row) {
  requireDm(access.player);
  const { action } = access;
  const common = ["sessionToken", "accessKey", "action"];
  if (action === "drafts.list") {
    only(input, ...common, "before");
    return queue(access, input.before);
  }
  text(input.id);
  if (action === "drafts.read") {
    only(input, ...common, "id");
    return { ok: true, ...decode(await load(access, input.id)) };
  }
  if (
    !Number.isSafeInteger(input.expectedRevision) ||
    input.expectedRevision < 1
  )
    throw invalid();
  if (action === "drafts.preview") {
    only(input, ...common, "id", "expectedRevision");
    return (
      await review(access, await load(access, input.id, input.expectedRevision))
    ).preview;
  }
  if (action !== "drafts.change") throw invalid();
  only(
    input,
    ...common,
    "id",
    "commandId",
    "expectedRevision",
    "operation",
    "draft",
    "reviewKey",
  );
  return change(access, input);
}
