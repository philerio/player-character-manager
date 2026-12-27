import { purseValueInCopper, type CoinBalances } from "../shared/coins";
import {
  outfit,
  specialists,
  troopChoices,
  type Offer,
  type RecruitmentOrder,
} from "../shared/recruitment";
import { ApiError } from "./errors";
import { runGameRules } from "./gameRules";
import type { RuleContext, Row } from "./ruleContext";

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
    },
    site,
  );
  if (!kit.cost) delete result.transaction;
  return { ...result, offer: publicOffer(result.offer) };
}
