import { ApiError } from "./errors";
import { characterAccounts } from "./financialAccounts";
import type { SessionAccess } from "./permissions";
export { characterCommand as purseCommand } from "./characterCommand";

export async function primaryPurse(access: SessionAccess, expected?: string) {
  const [purse] = await characterAccounts(access.db, access.target.id, false);
  if (
    !purse ||
    purse.kind !== "character" ||
    (expected !== undefined && expected !== purse.id)
  )
    throw new ApiError(403, "Use this character’s available purse.");
  if (expected !== undefined && !purse.revision)
    throw new ApiError(409, "Open Wallet before spending coins.");
  return purse;
}
