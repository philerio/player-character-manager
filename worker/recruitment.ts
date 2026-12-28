import { purseValueInCopper, type CoinBalances } from "../shared/coins";
import {
  outfit,
  specialists,
  troopChoices,
  type Offer,
  type RecruitmentOrder,
  type RecruitmentFunds,
} from "../shared/recruitment";
import { ApiError } from "./errors";
import { territoryFlag, type SessionAccess } from "./permissions";
import { loadAccount } from "./financialAccounts";
import { runGameRules } from "./gameRules";
import type { RuleContext, Row } from "./ruleContext";

// A service visit already proves presence. Remote orders instead need the
// character's current position in the holding to use personal coins.
export async function recruitmentFunds(
  access: SessionAccess,
  at: { territoryId: string } | { hexId: string; cellKey?: string },
  databaseWallet: boolean,
  hiring: boolean,
  treasuryId: unknown,
) {
  const { db, target } = access;
  const service = "hexId" in at;
  const funds: RecruitmentFunds = { walletHere: service };
  if (!service) {
    const here =
      "SELECT p.version FROM geo_presence p JOIN geo_holding_control h ON h.hex_id=p.hex_id AND h.character_id=p.character_id AND (p.cell_key IS NULL OR p.cell_key=h.cell_key) WHERE p.character_id=? AND h.territory_id=?";
    const present = await db
      .prepare(here)
      .bind(target.id, at.territoryId)
      .first<{ version: number }>();
    funds.walletHere = !!present;
    if (hiring && treasuryId === undefined) {
      if (!present)
        throw new ApiError(
          403,
          "The character must be at this holding to pay from the wallet.",
        );
      access.requireCurrent(
        "EXISTS(" + here + " AND p.version=?)",
        target.id,
        at.territoryId,
        present.version,
      );
    }
  }
  if (!hiring || treasuryId !== undefined) {
    const scope = service
      ? "EXISTS(SELECT 1 FROM geo_holding_control h WHERE h.territory_id=a.territory_id AND h.character_id=a.character_id AND h.hex_id=? AND (? IS NULL OR h.cell_key=?))"
      : "a.territory_id=?";
    const args = service
      ? [target.id, at.hexId, at.cellKey ?? null, at.cellKey ?? null]
      : [target.id, at.territoryId];
    const owner =
      "SELECT a.account_id,a.territory_id,json_extract(a.data,'$.name') name FROM treasury_access a WHERE a.character_id=? AND a.permission='owner' AND NOT EXISTS(SELECT 1 FROM geo_paused_holdings p WHERE p.territory_id=a.territory_id) AND " +
      scope;
    const accounts =
      databaseWallet && (!service || territoryFlag(access.player))
        ? (
            await db
              .prepare(owner)
              .bind(...args)
              .all<{ account_id: string; territory_id: string; name: string }>()
          ).results
        : [];
    // Never guess which owner account to debit in a split hex.
    const holding = accounts.length === 1 ? accounts[0] : undefined;
    if (
      treasuryId !== undefined &&
      (!holding || holding.territory_id !== treasuryId)
    )
      throw new ApiError(
        403,
        "You can only pay from this holding’s own treasury.",
      );
    if (holding) {
      const account = await loadAccount(db, holding.account_id);
      funds.treasury = {
        territoryId: holding.territory_id,
        name: holding.name,
        cp: purseValueInCopper(account.balance),
      };
      if (hiring) {
        access.requireCurrent(
          "EXISTS(" + owner + " AND a.account_id=?)",
          ...args,
          account.id,
        );
        return { funds, account };
      }
    }
  }
  return { funds, account: undefined };
}

function nameForHire(name: unknown) {
  if (typeof name !== "string" || !name.trim() || name.length > 120)
    throw new ApiError(400, "Enter a name of up to 120 characters.");
  return name.trim();
}

function publicOffer(row: Row): Offer {
  const {
    offerId,
    soldierType,
    quantity,
    rollDate,
    status,
    percentileRoll,
    quantityRoll,
  } = row;
  return {
    offerId,
    soldierType,
    quantity,
    rollDate,
    status,
    percentileRoll,
    quantityRoll,
  };
}

// Map a verified visit to the existing roster and payment rules. Only the
// server supplies the site, wage, quantity, unit prices and purse balance.
export function recruit(
  context: RuleContext,
  site: string,
  characterId: string,
  order: RecruitmentOrder,
  balance?: CoinBalances,
): Row {
  const base = { authPlayer: context.player, characterId };
  if (order?.kind === "specialist") {
    const hire = specialists.find((s) => s.role === order.role);
    if (!hire || order.gp !== hire.gp)
      throw new ApiError(400, "Check the specialist and monthly wage.");
    return runGameRules(context, "retainer.create", {
      ...base,
      type: "individual",
      name: nameForHire(order.name),
      role: hire.role,
      costCoin: "gp",
      amount: hire.gp,
      wageFrequency: "monthly",
    });
  }
  if (order?.kind === "offer") {
    if (!balance)
      throw new ApiError(409, "Open your available purse before recruiting.");
    const result = runGameRules(
      context,
      "territory.recruitment.roll",
      base,
      site,
    );
    return {
      ok: true,
      offer: publicOffer(result.offer),
      balance: purseValueInCopper(balance),
    };
  }
  if (
    !order ||
    !["decline", "hire"].includes(order.kind) ||
    typeof order.offerId !== "string"
  )
    throw new ApiError(400, "Select a recruitment offer.");
  const offer = context.sheets["Territory Recruitment"].find(
    (r) =>
      r.offerId === order.offerId &&
      r.characterId === characterId &&
      r.recruitmentSite === site &&
      r.status === "available",
  );
  if (!offer)
    throw new ApiError(409, "This recruitment offer is no longer available.");
  const choice = { ...base, offerId: offer.offerId };
  if (order.kind === "decline") {
    const result = runGameRules(
      context,
      "territory.recruitment.deny",
      choice,
      site,
    );
    return { ok: true, offer: publicOffer(result.offer) };
  }
  if (!balance || !troopChoices(offer.soldierType).includes(order.type))
    throw new ApiError(400, "Choose an available troop type.");
  const kit = outfit(order.type, order.kit, offer.quantity);
  if (kit.error) throw new ApiError(400, kit.error);
  if (kit.cost !== order.cost)
    throw new ApiError(
      409,
      "Equipment prices changed. Review the offer again.",
    );
  const result = runGameRules(
    context,
    "territory.recruitment.complete",
    {
      ...choice,
      chosenSoldierType: order.type,
      newForceName: nameForHire(order.name),
      equipment: kit.equipment,
      walletBalance: balance,
      treasuryId: order.treasuryId,
    },
    site,
  );
  if (!kit.cost) delete result.transaction;
  return { ...result, offer: publicOffer(result.offer) };
}
