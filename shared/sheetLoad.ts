import {
  type CharacterSheet,
  type Career,
  type CareerPlan,
  type SheetPatch,
} from "./characterSheet";
import type { GearBook } from "./gear";
import { equippedStats } from "./defense";
import { type ConditionBook } from "./conditions";
import { assessCharacter } from "./characterRules";
import { abilityModifiers } from "./abilityModifiers";

import { movement } from "./movement";
export function sheetLoad(
  sheet: CharacterSheet,
  book?: ConditionBook,
  gear?: GearBook,
  preview?: SheetPatch,
  plan?: CareerPlan,
) {
  const effects = equippedStats(
    sheet.fields,
    preview ? [] : (book?.entries ?? []),
    book?.now ?? 0,
    gear?.items ?? [],
    sheet.classes,
  );
  const values = preview ?? effects.fields;
  const classes: Career[] = plan
    ? plan.classes.map((c, i) => ({
        label: c.label,
        level: c.level || null,
        slot: i + 1,
        xp: null,
        kind:
          plan.classes.length > 1 && !plan.sequential
            ? "simultaneous"
            : "single",
      }))
    : sheet.classes;
  const rules = assessCharacter(
    preview ?? sheet.fields,
    classes,
    sheet.exceptions,
  );
  const modifiers = abilityModifiers(
    values,
    rules.active,
    rules.issues.some((i) => i.code === "percentile" && i.approved),
  );
  const load =
    gear &&
    movement(gear, modifiers.strength?.weight, rules.active, values.armorClass);
  const temporaryMovement =
    load && effects.movementMode
      ? {
          speed: effects.movement(load.speed),
          range: load.speed === 3 && effects.movementMode === "add",
        }
      : undefined;
  const speed = temporaryMovement ? temporaryMovement.speed : load?.speed;
  const range = temporaryMovement ? temporaryMovement.range : speed === 3;
  const speedText =
    speed === undefined
      ? "—"
      : speed === 0 && !temporaryMovement
        ? "Overloaded"
        : speed + (range ? "–" + (speed + 1) : "") + "″";
  return {
    effects,
    values,
    classes,
    rules,
    modifiers,
    load,
    temporaryMovement,
    speed,
    speedText,
  };
}
