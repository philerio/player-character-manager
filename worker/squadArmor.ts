import { armorInfo, catalogById } from "../shared/gear";

// Pre-existing combined labels share AC but may have different movement.
// Until the owner specifies the exact armor, use the slower of the two.
const armorRates = new Map(
  Object.entries(armorInfo).map(([id, [, rate]]) => [
    catalogById.get(id)!.name,
    rate,
  ]),
);
armorRates.set("None", 12);
armorRates.set("Unarmored", 12);
for (const [label, a, b] of [
  ["Leather or padded armor", "Leather armor", "Padded armor"],
  ["Studded leather or ring mail", "Studded leather", "Ring mail"],
  ["Splint or banded mail", "Splint mail", "Banded mail"],
])
  armorRates.set(label, Math.min(armorRates.get(a)!, armorRates.get(b)!));
export function squadRate(armor: string) {
  return armorRates.get(armor) ?? 0;
}
