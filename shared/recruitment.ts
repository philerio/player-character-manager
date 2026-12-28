import type { SheetRetainer, TerritoryRecruitmentOffer } from "./campaign";
import type { ShopVisit } from "./provisioner";
import { equipmentCatalog } from "./equipment";
import { coinValueInCopper } from "./coins";
import { SOLDIER_MONTHLY_WAGES_GP } from "./soldierPay";
import {
  RECRUIT_SHIELDS,
  recruitEquipmentRules,
  recruitGearValidation,
  recruitWeaponOptions,
} from "./recruitGear";

export const specialists = [
  { role: "Scribe", gp: 15 },
  { role: "Weapon maker", gp: 100 },
  { role: "Sapper/miner", gp: 4 },
] as const;
export type Offer = Pick<
  TerritoryRecruitmentOffer,
  | "offerId"
  | "soldierType"
  | "quantity"
  | "rollDate"
  | "status"
  | "percentileRoll"
  | "quantityRoll"
>;
export type Kit = { armor: string; weapons: string[]; shield: string };
export type RecruitmentFunds = {
  walletHere: boolean;
  walletCp?: number;
  treasury?: { territoryId: string; name: string; cp: number };
};
export type RecruitmentOrder =
  | { kind: "offer" }
  | { kind: "decline"; offerId: string }
  | {
      kind: "hire";
      treasuryId?: string;
      offerId: string;
      name: string;
      type: string;
      kit: Kit;
      cost: number;
    }
  | { kind: "specialist"; role: string; name: string; gp: number };
export type Recruitment = ShopVisit & {
  commandId: string;
  order: RecruitmentOrder;
};
export type Recruited = {
  funds?: RecruitmentFunds;
  offer?: Offer;
  balance?: number;
  retainer?: SheetRetainer;
};

export function troopChoices(offer: string) {
  const types = Object.keys(SOLDIER_MONTHLY_WAGES_GP);
  switch (offer) {
    case "Select any type of missile troop":
      return types.filter((t) => /archer|crossbowman|slinger/.test(t));
    case "Select any type of footman":
      return types.filter((t) => t.startsWith("footman,"));
    case "Select any type of horseman":
      return types.filter((t) => t.startsWith("horseman,"));
    case "Select any type of specialist or leader":
      // Leaders can be chosen for negotiation, but have no fixed wage.
      return ["artillerist", "sapper/miner", "captain", "lieutenant"];
    default:
      return types.includes(offer) ? [offer] : [];
  }
}
export function armory(type: string) {
  const rules = recruitEquipmentRules(type);
  const weapons = recruitWeaponOptions(rules).filter((i) => i.amount > 0);
  const armor = equipmentCatalog.filter((i) => rules.armor.includes(i.name));
  const shields = equipmentCatalog.filter(
    (i) => rules.shieldAllowed && RECRUIT_SHIELDS.includes(i.name),
  );
  return { rules, weapons, armor, shields };
}
// Both sides calculate the equipment payment from catalogue rows. The
// clerk charges once per soldier and never accepts a supplied unit price.
export function outfit(type: string, kit: Kit, men: number) {
  const { rules, weapons, armor, shields } = armory(type);
  if (
    !kit ||
    typeof kit.armor !== "string" ||
    typeof kit.shield !== "string" ||
    !Array.isArray(kit.weapons) ||
    new Set(kit.weapons).size !== kit.weapons.length ||
    kit.weapons.length > 3 ||
    !kit.weapons.every((w) => weapons.some((i) => i.name === w)) ||
    (kit.armor !== "Unarmored" && !armor.some((i) => i.name === kit.armor)) ||
    (kit.shield && !shields.some((i) => i.name === kit.shield))
  )
    return {
      error: "Select valid equipment for these recruits.",
      cost: 0,
      equipment: [],
    };
  const items = [
    ...armor.filter((i) => i.name === kit.armor),
    ...weapons.filter((i) => kit.weapons.includes(i.name)),
    ...shields.filter((i) => i.name === kit.shield),
  ];
  return {
    error: recruitGearValidation(rules, kit.armor, kit.weapons, kit.shield),
    cost: items.reduce(
      (s, i) => s + men * i.amount * coinValueInCopper[i.coin],
      0,
    ),
    equipment: items.map(({ name, coin, amount }) => ({
      name,
      coin,
      amount,
      quantityPerSoldier: 1,
    })),
  };
}
