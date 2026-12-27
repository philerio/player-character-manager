import { isApiAction, operations } from "../shared/apiContracts";
import { ApiError } from "./errors";
import {
  type SessionAccess,
  policies,
  requireDm,
  requireTerritories,
  territoryFlag,
} from "./permissions";

// Check only the actor's exact request. Returning the old response could
// reveal details the player can no longer see. A miss is inconclusive.
export async function checkRecovery(
  access: SessionAccess,
  input: Record<string, unknown>,
) {
  const { originalAction, reference, requestHash } = input;
  if (
    !isApiAction(originalAction) ||
    operations[originalAction].identity !== "commandId" ||
    typeof reference !== "string" ||
    !reference.trim() ||
    reference.length > 200 ||
    typeof requestHash !== "string" ||
    !/^(?:[0-9a-f]{64}|[A-Za-z0-9_-]{43}=)$/.test(requestHash)
  )
    throw new ApiError(400, "Invalid save reference.");
  const { db, player, target } = access;
  const policy = policies[originalAction];
  if (policy === "dmCharacter") requireDm(player);
  if (policy === "territory")
    requireTerritories({
      role: player.role,
      territoriesEnabled: territoryFlag(player),
    });
  const actor = player.id,
    char = target.id;
  let query: D1PreparedStatement;
  switch (originalAction) {
    case "world.report":
      query = db
        .prepare(
          "SELECT 1 FROM geo_sight_memory WHERE actor_id=? AND character_id=? AND command_id=? AND request_hash=?",
        )
        .bind(actor, char, reference, requestHash);
      break;
    case "world.move":
      query = db
        .prepare(
          "SELECT 1 FROM geo_movements WHERE actor_id=? AND character_id=? AND command_id=? AND request_hash=?",
        )
        .bind(actor, char, reference, requestHash);
      break;
    case "finance.post":
    case "finance.transfer":
      query = db
        .prepare(
          `SELECT 1 FROM account_events e
 WHERE e.actor_id=? AND e.command_id=? AND e.request_hash=?
 AND (EXISTS (SELECT 1 FROM payment_purses p WHERE p.character_id=? AND p.account_id=e.account_id)
 OR (?=1 AND EXISTS (SELECT 1 FROM treasury_access t WHERE t.character_id=? AND t.account_id=e.account_id AND t.permission IN ('owner','withdraw','both'))))`,
        )
        .bind(
          actor,
          (originalAction === "finance.post" ? "wallet:" : "transfer:") +
            reference,
          requestHash,
          char,
          Number(player.role === "dm" || territoryFlag(player)),
          char,
        );
      break;
    case "finance.access":
      query = db
        .prepare(
          "SELECT 1 FROM account_access_events WHERE actor_id=? AND owner_id=? AND command_id=? AND request_hash=?",
        )
        .bind(actor, char, reference, requestHash);
      break;
    case "finance.obligation":
      query = db
        .prepare(
          `SELECT 1 FROM obligation_events e JOIN obligations o ON o.id=e.obligation_id
 JOIN payment_purses p ON p.account_id IN (o.creditor,o.debtor) WHERE p.character_id=? AND e.actor_id=? AND e.command_id=? AND e.request_hash=?`,
        )
        .bind(char, actor, "manual:" + reference, requestHash);
      break;
    default:
      query = db
        .prepare(
          "SELECT 1 FROM command_receipts WHERE actor_id=? AND character_id=? AND action=? AND mutation_id=? AND payload_hash=?",
        )
        .bind(actor, char, originalAction, reference, requestHash);
  }
  return {
    ok: true,
    characterId: char,
    originalAction,
    reference,
    requestHash,
    confirmed: !!(await query.first()),
  };
}
