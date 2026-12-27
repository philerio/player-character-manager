import { catalogById, type GearItem } from "./gear.ts";
const lanceWeights: Record<string, number> = {
  "Light lance": 50,
  "Medium lance": 100,
  "Heavy lance": 150,
};
export function weight(item: GearItem, armored: boolean) {
  const worn = item.location === "equipped",
    code = item.catalogId;
  let unit = item.weight;
  if (item.kind === "Helmet" && code === "e004" && armored && worn)
    return { total: 0, basis: "Helm with armor" };
  let basis = unit === null ? "Weight needed" : "Recorded";
  if (code) {
    const catalog = catalogById.get(code)!;
    if (unit === null && catalog.encumbrance === "—")
      return { total: 0, basis: "No listed weight" };
    if (catalog.encumbrance === unit + " coin") basis = "Catalog";
    if ((code === "e074" || code === "e078") && unit === null) {
      unit = worn ? 25 : 50;
      basis = worn ? "Worn" : "Folded";
    }
    if (
      code === "e045" &&
      unit === null &&
      item.weapon &&
      Object.hasOwn(lanceWeights, item.weapon)
    ) {
      unit = lanceWeights[item.weapon];
      basis = item.weapon;
    }
    // DMG 225. Only one set can be equipped. Extra copies are carried separately.
    if (worn && catalog.category === "Clothing")
      return {
        total: 0,
        basis: "One worn set exempt",
      };
  }
  if (unit === null) return { total: null, basis };
  if (item.rationDays)
    return {
      total: Math.ceil((unit * item.quantity) / 7),
      basis: "Daily rations · prorated weekly weight",
    };
  if (item.kind === "Armor" && worn && item.magic !== 0)
    return { total: (item.quantity * unit) / 2, basis: "Magic armor · half" };
  return { total: unit * item.quantity, basis };
}
