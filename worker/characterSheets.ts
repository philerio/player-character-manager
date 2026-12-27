import {
  applyFields,
  missingInputs,
  objectKeys,
  registration,
  registrationName,
  matchesConfirmed,
  planClasses,
  classSummary,
  type Registration,
  type Career,
  type CharacterSheet,
  type Review,
} from "../shared/characterSheet";
import { reviewRules } from "../shared/characterRules";
import { checkDetails, type ReviewMessage } from "../shared/sheetReviews";
import { canonicalJSON } from "../shared/records.mjs";
import {
  progressRows,
  initialProgress,
  type Advancement,
} from "../shared/progression";
import { ApiError } from "./errors";
import { digest, type SessionAccess } from "./permissions";
import { publicCharacter } from "./projections";

type Input = Record<string, any>;
function validated<T>(read: () => T) {
  try {
    return read();
  } catch (e) {
    throw new ApiError(
      400,
      e instanceof Error ? e.message : "Invalid character fields.",
    );
  }
}
function keys(input: Input, allowed: string[]) {
  validated(() =>
    objectKeys(input, ["action", "accessKey", "sessionToken", ...allowed]),
  );
}
function identifier(value: unknown) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value !== value.trim() ||
    value.length > 120
  )
    throw new ApiError(400, "Invalid request ID.");
  return value;
}
function conflict(): never {
  throw new ApiError(
    409,
    "Conflict: this sheet has changed. Review the latest version before saving your draft.",
  );
}
type Identity = {
  id: string;
  player_id: string;
  data: string;
  version: number;
  active: number;
  creation_payload_hash: string;
  sheet_revision: number;
};
type Snapshot = {
  rule_exceptions: string;
  identity_version: number;
  revision: number;
  name: string;
  fields: string;
  decision: Review | null;
  rules_version: number;
} & Career;
export { load as loadCharacterSheet };
async function load(
  access: Pick<SessionAccess, "db" | "target">,
): Promise<CharacterSheet> {
  const characterId = access.target.id;
  const { results } = await access.db
    .prepare(
      `SELECT s.revision,s.name,s.fields,s.decision,s.rules_version,s.rule_exceptions,
 (SELECT version FROM characters WHERE id=s.character_id) identity_version,c.slot,c.label,c.level,c.kind,c.xp
 FROM character_sheets s JOIN character_classes c USING(character_id,revision)
 WHERE s.character_id=?1 AND s.revision=(SELECT max(revision) FROM character_sheets WHERE character_id=?1)
 ORDER BY c.slot`,
    )
    .bind(characterId)
    .all<Snapshot>();
  const row = results[0];
  if (!row)
    throw new ApiError(
      409,
      "Sheet unavailable. Ask the DM to check the character data.",
    );
  const fields = JSON.parse(row.fields);
  const classes = results.map(({ slot, label, level, kind, xp }) => ({
    slot,
    label,
    level,
    kind,
    xp,
  }));
  return {
    characterId,
    name: row.name,
    identityVersion: row.identity_version,
    exceptions: JSON.parse(row.rule_exceptions),
    revision: row.revision,
    fields,
    classes,
    missing: missingInputs(fields, classes, row.name),
    rulesVersion: row.rules_version,
    scoresAdjusted: true,
    review: row.decision,
  };
}
// Appending the same next revision twice conflicts on the primary key. All
// class rows and any receipt are part of the same authorized D1 transaction.
export function append(
  access: Pick<SessionAccess, "db" | "action"> & {
    player: Pick<SessionAccess["player"], "role" | "id">;
  },
  sheet: Pick<
    CharacterSheet,
    "characterId" | "name" | "fields" | "classes" | "revision" | "exceptions"
  >,
  command: string | null,
  decision: Review | null = null,
) {
  const { db, player, action } = access;
  const { characterId: id, revision } = sheet;
  return [
    db
      .prepare(
        `INSERT INTO character_sheets(character_id,revision,name,fields,source,actor_id,actor_role,decision,command_id,rule_exceptions)
 VALUES(?,?,?,?,?,?,?,?,?,?)`,
      )
      .bind(
        id,
        revision,
        sheet.name,
        JSON.stringify(sheet.fields),
        action,
        player.id,
        player.role,
        decision,
        command,
        JSON.stringify(
          reviewRules(sheet.fields, sheet.classes, sheet.exceptions),
        ),
      ),
    db
      .prepare(
        `INSERT INTO character_classes(character_id,revision,slot,label,level,kind,xp)
 SELECT ?,?,json_extract(value,'$.slot'),json_extract(value,'$.label'),json_extract(value,'$.level'),json_extract(value,'$.kind'),json_extract(value,'$.xp') FROM json_each(?)`,
      )
      .bind(id, revision, JSON.stringify(sheet.classes)),
  ];
}

// D1's lower() only folds ASCII. Compare names in JS and check the same
// owner-scoped snapshot inside the write, including simultaneous submissions.
const ownerNames = `SELECT json_group_array(json_array(id,name)) AS names
 FROM (SELECT id,json_extract(data,'$.name') name FROM characters
 WHERE player_id=? AND active=1 ORDER BY id)`;
function changedNames() {
  return new ApiError(
    409,
    "Check this player's roster for an existing character with the same name before creating another.",
  );
}
export async function registerCharacter(access: SessionAccess, input: Input) {
  const { db, player, action } = access;
  const legacy = action === "character.create";
  keys(input, [
    "name",
    "targetPlayerId",
    "clientMutationId",
    ...(legacy
      ? ["playerName", "class", "level"]
      : ["classes", "scores", "exceptionalStrength", "confirmedSameNameIds"]),
  ]);
  const mutationId = identifier(input.clientMutationId);
  const owner = player.id;
  const initial = legacy
    ? null
    : validated(() => registration(input as Registration));
  const payloadHash = await digest(
    canonicalJSON(
      initial
        ? {
            action,
            owner,
            name: initial.summary.name,
            fields: initial.fields,
            classes: initial.classes,
          }
        : {
            owner,
            name: String(input.name ?? "").trim(),
            class: String(input.class ?? "").trim(),
            level: input.level,
          },
    ),
  );
  const saved = () =>
    db
      .prepare(
        `SELECT id,player_id,data,version,active,creation_payload_hash,
 (SELECT max(revision) FROM character_sheets WHERE character_id=characters.id) sheet_revision
 FROM characters WHERE creation_player_id=? AND creation_mutation_id=?`,
      )
      .bind(player.id, mutationId)
      .first<Identity>();
  const names = async () =>
    (await db.prepare(ownerNames).bind(owner).first<{ names: string }>())!
      .names;
  // Read the creation receipt last so a retry always wins over a name warning.
  const snapshot = legacy ? "[]" : await names();
  let row = await saved();
  if (!row) {
    if (!initial)
      throw new ApiError(
        400,
        "Reload the app to create a character with all six ability scores.",
      );
    if (
      !(await db
        .prepare("SELECT 1 FROM players WHERE id=? AND active=1")
        .bind(owner)
        .first())
    )
      throw new ApiError(400, "Player not found.");
    const nameKey = registrationName(initial.summary.name);
    const matches = (JSON.parse(snapshot) as [string, string | null][])
      .filter(([, name]) => registrationName(name ?? "") === nameKey)
      .map(([id]) => id);
    if (!matchesConfirmed(matches, input.confirmedSameNameIds))
      throw changedNames();
    const guard = crypto.randomUUID();
    const id = crypto.randomUUID();
    const data = {
      characterId: id,
      playerId: owner,
      ...initial.summary,
      active: true,
      createdAt: new Date().toISOString(),
    };
    try {
      await access.batch([
        db
          .prepare(
            `INSERT INTO transaction_guards(id,valid) VALUES(?,(${ownerNames})=?)`,
          )
          .bind(guard, owner, snapshot),
        db
          .prepare(
            "INSERT INTO characters(id,player_id,active,data,creation_player_id,creation_mutation_id,creation_payload_hash) VALUES(?,?,1,?,?,?,?)",
          )
          .bind(
            id,
            owner,
            JSON.stringify(data),
            player.id,
            mutationId,
            payloadHash,
          ),
        ...append(
          access,
          {
            characterId: id,
            revision: 1,
            name: data.name,
            fields: initial.fields,
            classes: initial.classes,
          },
          mutationId,
        ),
        db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(guard),
      ]);
    } catch (error) {
      // A racing attempt may already have won the unique creation key.
      row = await saved();
      if (!row && !(error instanceof ApiError) && (await names()) !== snapshot)
        throw new ApiError(
          409,
          "This player's roster changed during registration. Review the updated roster and try again.",
        );
      if (!row) throw error;
    }
    row ??= await saved();
  }
  if (!row || !row.active || row.creation_payload_hash !== payloadHash)
    throw new ApiError(
      409,
      "This creation ID was already used. Check the roster before creating another character.",
    );
  if (row.player_id !== owner)
    throw new ApiError(403, "Character access changed.");
  access.character = { id: row.id, player_id: owner };
  return {
    ok: true,
    character: publicCharacter(row, player.role === "dm"),
    sheetRevision: row.sheet_revision,
  };
}

export async function updateIdentity(
  access: SessionAccess,
  input: Input,
  expectedVersion: number,
) {
  keys(input, ["characterId", "name", "class", "level", "expectedVersion"]);
  const { db, target } = access;
  const old = await load(access);
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name || name.length > 120)
    throw new ApiError(400, "Enter a character name up to 120 characters.");
  const multi = old.classes.length > 1;
  const label = typeof input.class === "string" ? input.class.trim() : "";
  const level = input.level;
  const prior = old.classes[0];
  if (
    multi &&
    (label !== old.classes.map((c) => c.label).join(" / ") ||
      level !== prior.level)
  )
    throw new ApiError(
      409,
      "Edit each class separately. The character's classes were kept.",
    );
  if (
    !multi &&
    (!label ||
      label.length > 80 ||
      !Number.isInteger(level) ||
      level < 1 ||
      level > 100)
  )
    throw new ApiError(400, "Enter a class and a whole level from 1 to 100.");
  if (prior.kind === "single" && label.includes("/"))
    throw new ApiError(400, "Enter each class separately.");
  const classes = multi ? old.classes : [{ ...prior, label, level }];
  if (
    old.classes.some((c) => c.xp !== null) &&
    (label !== old.classes.map((c) => c.label).join(" / ") ||
      level !== prior.level)
  )
    throw new ApiError(
      409,
      "Use Experience and training to change a level with recorded XP.",
    );
  const revision = old.revision + 1;
  const guard = crypto.randomUUID();
  let saved;
  try {
    const results = await access.batch([
      db
        .prepare(
          "UPDATE characters SET data=json_patch(data,?), version=version+1 WHERE id=? AND active=1 AND version=? RETURNING id,player_id,data,version",
        )
        .bind(
          JSON.stringify({ name, class: label, level }),
          target.id,
          expectedVersion,
        ),
      db
        .prepare(
          "INSERT INTO transaction_guards(id,valid) VALUES(?,changes()=1)",
        )
        .bind(guard),
      ...append(access, { ...old, revision, name, classes }, null),
      db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(guard),
    ]);
    saved = results[0].results[0] as Identity;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    const current = await db
      .prepare("SELECT version FROM characters WHERE id=?")
      .bind(target.id)
      .first<{ version: number }>();
    if (
      current?.version !== expectedVersion ||
      (await load(access)).revision !== old.revision
    )
      conflict();
    throw e;
  }
  return {
    ok: true,
    character: publicCharacter(
      { ...saved, sheet_revision: revision },
      access.player.role === "dm",
    ),
  };
}

export async function sheetAction(access: SessionAccess, input: Input) {
  const { db, player, action, target } = access;
  if (action === "sheet.read") {
    keys(input, ["characterId", "_", "afterMutation", "section"]);
    if (input.section !== undefined && input.section !== "basics")
      throw new ApiError(400, "Unknown sheet section.");
    const sheet = await load(access);
    const message = await db
      .prepare(
        `SELECT s.decision,s.revision-1 reviewedRevision,s.saved_at at_time,r.feedback
    ${player.role === "dm" ? ",r.private_note privateNote" : ""}
    FROM sheet_review_details r JOIN character_sheets s USING(character_id,revision)
    WHERE r.character_id=? AND r.revision<=? ORDER BY r.revision DESC LIMIT 1`,
      )
      .bind(target.id, sheet.revision)
      .first<Omit<ReviewMessage, "at"> & { at_time: string }>();
    if (message) {
      const { at_time, ...rest } = message;
      sheet.reviewMessage = { ...rest, at: at_time.replace(" ", "T") + "Z" };
    }
    return { ok: true, sheet };
  }
  const review = action === "sheet.review";
  const exception = !review && input.section === "exception";
  if (exception && player.role !== "dm")
    throw new ApiError(403, "Only the DM may decide a rule exception.");
  keys(input, [
    "characterId",
    "expectedRevision",
    "commandId",
    ...(review
      ? ["decision", "details"]
      : ["section", "changes", exception ? "exception" : "careers"]),
  ]);
  const command = identifier(input.commandId);
  if (
    !Number.isSafeInteger(input.expectedRevision) ||
    input.expectedRevision < 1
  )
    throw new ApiError(400, "Provide the saved sheet revision.");
  if (
    review
      ? !["approved", "correction"].includes(input.decision)
      : !exception && input.section !== "basics"
  )
    throw new ApiError(400, "Unknown sheet section or review decision.");
  const details =
    review && input.details !== undefined
      ? validated(() => checkDetails(input.details, input.decision))
      : undefined;
  const { sessionToken, accessKey, commandId, ...payload } = input;
  // Match the same credential-free canonical request used by withD1Command.
  const hash = Array.from(
    new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(canonicalJSON(payload)),
      ),
    ),
    (n) => n.toString(16).padStart(2, "0"),
  ).join("");
  async function replay() {
    const receipt = await db
      .prepare(
        "SELECT character_id,action,payload_hash,response FROM command_receipts WHERE actor_id=? AND mutation_id=?",
      )
      .bind(player.id, command)
      .first<{
        character_id: string;
        action: string;
        payload_hash: string;
        response: string;
      }>();
    if (!receipt) return;
    if (
      receipt.action !== action ||
      receipt.character_id !== target.id ||
      receipt.payload_hash !== hash
    )
      throw new ApiError(409, "This save ID was used for another change.");
    return JSON.parse(receipt.response);
  }
  const prior = await replay();
  if (prior) return prior;
  const old = await load(access);
  if (old.revision !== input.expectedRevision)
    return (await replay()) ?? conflict();
  const fields = review
    ? old.fields
    : validated(() => applyFields(old.fields, input.changes));
  if (
    details &&
    details.through !==
      (
        await db
          .prepare(
            "SELECT coalesce(max(id),0) n FROM sheet_activity WHERE character_id=?",
          )
          .bind(target.id)
          .first<{ n: number }>()
      )?.n
  )
    throw new ApiError(
      409,
      "This character changed. Check the latest activity before reviewing.",
    );
  if (
    exception &&
    (input.exception === undefined || Object.keys(input.changes).length)
  )
    throw new ApiError(400, "Decide one exception on the saved sheet.");
  const classes =
    input.careers === undefined
      ? old.classes
      : validated(() => planClasses(input.careers, old.classes));
  // Keep a later profession or a changed racial limit from invalidating
  // an already approved target, including concurrent DM approval.
  const progressGuard: D1PreparedStatement[] = [];
  if (
    old.classes.some((c) => c.xp !== null) &&
    (input.careers ||
      [
        "race",
        "strength",
        "dexterity",
        "intelligence",
        "wisdom",
        "constitution",
        "charisma",
        "exceptionalStrength",
      ].some((k) => Object.hasOwn(input.changes ?? {}, k)))
  ) {
    const event = await db
      .prepare(
        "SELECT revision,state FROM progress_events WHERE character_id=? ORDER BY revision DESC LIMIT 1",
      )
      .bind(target.id)
      .first<{ revision: number; state: string }>();
    const state: Advancement = event
      ? JSON.parse(event.state)
      : initialProgress();
    if (input.careers && state.requests.length)
      throw new ApiError(
        409,
        "Resolve pending or active training before adding a profession.",
      );
    const training = state.requests.find((q) => q.day);
    if (
      training &&
      !progressRows({ ...old, classes, fields }, state)[training.slot - 1]
        ?.eligible
    )
      throw new ApiError(
        409,
        "This edit would invalidate the approved training level. Finish or cancel training first.",
      );
    const id = crypto.randomUUID();
    progressGuard.push(
      db
        .prepare(
          "INSERT INTO transaction_guards(id,valid) VALUES(?,coalesce((SELECT max(revision) FROM progress_events WHERE character_id=?),0)=?)",
        )
        .bind(id, target.id, event?.revision ?? 0),
      db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(id),
    );
  }
  const exceptions = validated(() =>
    reviewRules(fields, classes, old.exceptions, input.exception),
  );
  if (
    !review &&
    !exception &&
    input.careers === undefined &&
    !Object.keys(input.changes).length
  )
    throw new ApiError(400, "Choose fields to update.");
  const revision = old.revision + 1;
  const changes = review
    ? null
    : Object.fromEntries(
        Object.keys(input.changes).map((k) => [
          k,
          fields[k as keyof typeof fields] ?? null,
        ]),
      );
  const result = {
    ok: true,
    characterId: target.id,
    revision,
    ...(review ? { decision: input.decision } : { changes }),
    ...(details ? { through: details.through } : {}),
    ...(input.careers ? { careers: input.careers } : {}),
    ...(exception ? { exception: input.exception } : {}),
  };
  try {
    await access.batch([
      ...progressGuard,
      ...append(
        access,
        { ...old, fields, revision, classes, exceptions },
        command,
        review ? input.decision : null,
      ),
      ...(details
        ? [
            db
              .prepare(
                "INSERT INTO sheet_review_details(character_id,revision,through_id,feedback,private_note) VALUES(?,?,?,?,?)",
              )
              .bind(
                target.id,
                revision,
                details.through,
                details.feedback,
                details.privateNote,
              ),
          ]
        : []),
      // A competing identity write also appends a revision. The unique key
      // above guards these summary changes in the same authorized transaction.
      ...(input.careers
        ? [
            db
              .prepare(
                "UPDATE characters SET data=json_patch(data,?),version=version+1 WHERE id=? AND active=1",
              )
              .bind(
                JSON.stringify({ classLevels: null, ...classSummary(classes) }),
                target.id,
              ),
          ]
        : []),
      db
        .prepare(
          "INSERT INTO command_receipts(actor_id,mutation_id,action,character_id,payload_hash,response,created_at) VALUES(?,?,?,?,?,?,?)",
        )
        .bind(
          player.id,
          command,
          action,
          target.id,
          hash,
          JSON.stringify(result),
          new Date().toISOString(),
        ),
    ]);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    const winner = await replay();
    if (winner) return winner;
    if (
      details ||
      progressGuard.length ||
      (await load(access)).revision !== old.revision
    )
      conflict();
    throw error;
  }
  return result;
}
