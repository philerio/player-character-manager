import { captureSession, checkCharacter } from "./campaign";
import { postSheetAction } from "../../google-sheets-api";
import { validateHoldings, type GearBook } from "../../../shared/gear";
import { phase, type ConditionBook } from "../../../shared/conditions";
import { sourcesFor } from "../../../shared/spellSlots";
import type { CharacterSheet } from "../../../shared/characterSheet";

// The printer only needs public sheet fields. Do not pass a DM inbox,
// private notes, payment details, history or a pending draft into the record.
export async function printSnapshot(
  sheet: CharacterSheet,
  displayedGear: GearBook,
  displayedConditions: ConditionBook,
) {
  return sheetSnapshot(sheet, { displayedGear, displayedConditions });
}

// In an adventure the first view starts from a fresh server read. The print
// preview also checks that it still matches the gear and conditions on screen.
export async function sheetSnapshot(
  sheet: CharacterSheet,
  displayed?: { displayedGear: GearBook; displayedConditions: ConditionBook },
) {
  const session = captureSession();
  const {
    characterId,
    revision,
    name,
    fields,
    classes,
    missing,
    exceptions,
    rulesVersion,
  } = sheet;
  const query = { characterId };
  const [gear, conditions, progress, magic] = await Promise.all([
    postSheetAction("gear.read", query),
    postSheetAction("conditions.read", query),
    postSheetAction("progress.read", query),
    sourcesFor(classes).length
      ? postSheetAction("magic.read", query)
      : undefined,
  ]);
  session.check();
  for (const row of [
    displayed?.displayedGear,
    displayed?.displayedConditions,
    gear,
    conditions,
    progress,
    magic,
  ]) {
    if (!row) continue;
    checkCharacter(characterId, row);
    if ("sheetRevision" in row && row.sheetRevision !== revision)
      throw Error(
        "The saved sheet has changed. Reopen it to print the current revision.",
      );
  }
  validateHoldings(gear.items);
  if (
    displayed &&
    (gear.revision !== displayed.displayedGear.revision ||
      gear.purse !== displayed.displayedGear.purse ||
      conditions.revision !== displayed.displayedConditions.revision ||
      conditions.entries.some(
        (c) =>
          phase(c, conditions.now) !==
          phase(c, displayed.displayedConditions.now),
      ))
  )
    throw Error(
      "Equipment, carried coins or conditions have changed. Close the preview and refresh the sheet.",
    );
  const record: CharacterSheet = {
    characterId,
    revision,
    name,
    fields,
    classes,
    missing,
    exceptions,
    rulesVersion,
    scoresAdjusted: true,
    review: null,
  };
  return {
    sheet: record,
    gear,
    conditions: {
      ...conditions,
      entries: conditions.entries.map(({ privateNote, ...rest }) => rest),
    },
    courses: progress.state.requests.map(({ slot, level, day }) => ({
      slot,
      level,
      day,
      ...(day && progress.trainingDueAt
        ? { dueAt: progress.trainingDueAt }
        : {}),
    })),
    spells: magic?.entries ?? [],
    magicRevision: magic?.revision,
    trainingRevision: progress.revision,
  };
}
export type Snapshot = Awaited<ReturnType<typeof printSnapshot>>;
