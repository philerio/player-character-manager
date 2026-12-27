import type { Career, SheetFields } from "./characterSheet";
import { effectiveStats, type Condition } from "./conditions";
import { wornGear, type GearItem } from "./gear";
import { abilityModifiers } from "./abilityModifiers";

// Keep the written AC intact for unarmored characters and custom suits.
// Apply condition changes to Dexterity before calculating defense, then AC effects once.
export function equippedStats(
  base: SheetFields,
  entries: Condition[],
  now: number,
  items: GearItem[],
  classes: Pick<Career, "label" | "level">[],
) {
  const effects = effectiveStats(base, entries, now);
  const { armor, shield, gearAC } = wornGear(items);
  if ((!armor && !shield) || gearAC === undefined) return effects;
  const dex =
    abilityModifiers(effects.fields, classes).dexterity?.armorClass ?? 0;
  return effectiveStats({ ...base, armorClass: gearAC + dex }, entries, now);
}
