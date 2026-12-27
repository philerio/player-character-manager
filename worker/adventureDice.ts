import { adventureThread } from "../shared/adventure";
import type { AdventureDice, RollRequest } from "../shared/adventureDice";
import { diceExpression } from "../shared/encounters";
import { ApiError } from "./errors";
import type { Row } from "./ruleContext";
import { die } from "./travelWatch";

const invalid = () =>
  new ApiError(
    400,
    "Choose a participant and dice such as 1d20, 2d6+3 or 1d100.",
  );
const denied = () =>
  new ApiError(403, "That roll is unavailable for this character.");

export async function pendingRolls(db: D1Database, thread: string) {
  const { results } = await db
    .prepare(
      "SELECT dice FROM adventure_dice_pending WHERE thread=? ORDER BY revision",
    )
    .bind(thread)
    .all<{ dice: string }>();
  return results.map((r) => JSON.parse(r.dice) as RollRequest);
}

// A request fixes the PC, dice and purpose. Both the player and referee
// resolve that same ID. Only the worker generates faces and totals.
export async function prepareDice(
  db: D1Database,
  head: Row,
  input: Row,
  dm: boolean,
): Promise<AdventureDice> {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw invalid();
  const op = input.operation;
  const single = !adventureThread(head.thread);
  if (single && (op !== "roll" || input.characterId !== undefined))
    throw invalid();
  const fields =
    op === "fulfill"
      ? ["operation", "requestId"]
      : [
          "operation",
          "characterId",
          "expression",
          "purpose",
          ...(op === "roll" ? ["visibility"] : []),
        ];
  if (
    !["request", "roll", "fulfill"].includes(op) ||
    Object.keys(input).some((k) => !fields.includes(k))
  )
    throw invalid();
  let requestId: string | undefined;
  let { characterId, expression, purpose = "" } = input;
  if (op === "fulfill") {
    if (typeof input.requestId !== "string" || input.requestId.length !== 36)
      throw invalid();
    const saved = await db
      .prepare(
        "SELECT dice FROM adventure_dice_pending WHERE thread=? AND request_id=?",
      )
      .bind(head.thread, input.requestId)
      .first<{ dice: string }>();
    if (!saved)
      throw new ApiError(
        409,
        "This request is no longer open. Check the latest scene.",
      );
    ({ requestId, characterId, expression, purpose } = JSON.parse(
      saved.dice,
    ) as RollRequest);
  }
  if (!dm) {
    if (
      op === "request" ||
      input.visibility === "referee" ||
      (characterId !== undefined && characterId !== head.character_id)
    )
      throw denied();
    characterId = head.character_id;
  }
  if (
    input.visibility !== undefined &&
    !["referee", "party"].includes(input.visibility)
  )
    throw invalid();
  const expr = diceExpression(expression);
  if (
    !expr ||
    typeof purpose !== "string" ||
    purpose.length > 120 ||
    /[\x00-\x1f\x7f]/.test(purpose)
  )
    throw invalid();
  purpose = purpose.trim();
  if (op === "request" && (!purpose || !characterId))
    throw new ApiError(
      400,
      "Choose a character and describe what the roll is for.",
    );
  let characterName: string | undefined;
  if (characterId !== undefined) {
    if (typeof characterId !== "string" || !characterId) throw invalid();
    const member = single
      ? { name: head.name }
      : await db
          .prepare(
            `SELECT coalesce(c.character_name,o.name) name FROM adventure_cast c
      JOIN notice_owners o USING(character_id,player_id) WHERE c.opening=? AND c.character_id=?`,
          )
          .bind(head.opening, characterId)
          .first<{ name: string }>();
    if (!member) throw denied();
    characterName = member.name;
  }
  const details = { purpose, expression: expr.label, modifier: expr.modifier };
  if (op === "request")
    return {
      ...details,
      kind: "request",
      requestId: crypto.randomUUID(),
      private: false,
      characterId,
      characterName: characterName!,
    };
  const faces = Array.from({ length: expr.count }, () => die(expr.sides));
  return {
    ...details,
    kind: "roll",
    private: dm && op === "roll" && input.visibility !== "party",
    ...(characterId ? { characterId, characterName } : {}),
    ...(requestId ? { requestId } : {}),
    faces,
    total: faces.reduce((sum, n) => sum + n, expr.modifier),
  };
}
