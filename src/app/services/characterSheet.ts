import type {
  CharacterSheet,
  Review,
  SheetPatch,
  FieldKey,
  CareerPlan,
  RuleDecision,
} from "../../../shared/characterSheet";
import {
  applyFields,
  planClasses,
  fieldNames,
  objectKeys,
  savedSheetValue,
} from "../../../shared/characterSheet";
import {
  getDraftScope,
  postSheetAction,
  readCharacterSheet,
} from "../../google-sheets-api";
import { appStorage } from "../storage";
import { AppError } from "../errors";
import { captureSession, checkCharacter, withResourceWrite } from "./campaign";

export type SheetDraft = {
  characterId: string;
  base: number;
  changes: SheetPatch;
  careers?: CareerPlan;
};
function matchesCareers(sheet: CharacterSheet, draft: SheetDraft) {
  if (!draft.careers) return true;
  try {
    return (
      JSON.stringify(sheet.classes) ===
      JSON.stringify(planClasses(draft.careers))
    );
  } catch {
    return false;
  }
}
function key(id: string) {
  return (
    "pcm-sheet-draft:v1:" + JSON.stringify([getDraftScope(), id, "basics"])
  );
}
export function loadSheetDraft(id: string): SheetDraft | null {
  const raw = appStorage.getItem(key(id));
  if (raw === null) return null;
  try {
    const draft = JSON.parse(raw);
    if (
      draft.characterId !== id ||
      !Number.isSafeInteger(draft.base) ||
      draft.base < 1
    )
      throw Error();
    objectKeys(draft.changes, Object.keys(fieldNames));
    const plan = draft.careers;
    if (
      plan !== undefined &&
      (!plan ||
        typeof plan.sequential !== "boolean" ||
        !Array.isArray(plan.classes) ||
        !plan.classes.length ||
        plan.classes.length > 3 ||
        plan.classes.some(
          (c: unknown) =>
            !c ||
            typeof (c as { label: string }).label !== "string" ||
            typeof (c as { level: number }).level !== "number",
        ))
    )
      throw Error();
    return draft;
  } catch {
    throw new AppError(
      "storage",
      "Could not read this character's draft. The stored copy was kept.",
    );
  }
}
export function stageSheet(
  id: string,
  previous: SheetDraft | null,
  draft: SheetDraft | null,
) {
  if (draft) checkCharacter(id, draft);
  const storageKey = key(id);
  if (
    appStorage.getItem(storageKey) !==
    (previous ? JSON.stringify(previous) : null)
  )
    throw new AppError(
      "conflict",
      "The sheet draft changed in another tab. Reopen this character before editing.",
    );
  if (draft) appStorage.setItemDurably(storageKey, JSON.stringify(draft));
  else appStorage.removeItem(storageKey);
}
// A review adds a revision for the DM message without changing any sheet fields.
// Never skip a real edit, an exception, or even one intervening unknown revision.
function onlyReviewed(sheet: CharacterSheet, base: number) {
  return (
    sheet.revision === base + 1 &&
    sheet.review != null &&
    sheet.reviewMessage?.reviewedRevision === base &&
    sheet.reviewMessage.decision === sheet.review
  );
}
export async function openSheet(id: string) {
  const session = captureSession();
  const sheet = await readCharacterSheet(id, true);
  session.check();
  checkCharacter(id, sheet);
  let draft: SheetDraft | null;
  try {
    draft = loadSheetDraft(id);
  } catch (error) {
    // Keep the confirmed record readable without replacing an unreadable draft.
    if (error instanceof AppError && error.code === "storage")
      return { sheet, draft: null, draftError: error.message };
    throw error;
  }
  // A lost acknowledgment (or a closed page) may leave a confirmed edit
  // behind. Only remove it if every explicit value is in a newer snapshot.
  if (
    draft &&
    sheet.revision > draft.base &&
    matchesCareers(sheet, draft) &&
    Object.entries(draft.changes).every(
      ([k, v]) =>
        (sheet.fields[k as FieldKey] ?? null) === savedSheetValue(k, v),
    )
  ) {
    stageSheet(id, draft, null);
    return { sheet, draft: null };
  }
  if (draft && onlyReviewed(sheet, draft.base)) {
    const next = { ...draft, base: sheet.revision };
    stageSheet(id, draft, next);
    draft = next;
  }
  return { sheet, draft };
}
export async function confirmSheet(sheet: CharacterSheet, draft: SheetDraft) {
  const id = sheet.characterId;
  checkCharacter(id, draft);
  return withResourceWrite("sheet", id, async (session) => {
    if (sheet.revision !== draft.base)
      throw new AppError(
        "conflict",
        "Review the newer sheet before applying these changes.",
      );
    const updated = applyFields(sheet.fields, draft.changes);
    if (draft.careers) planClasses(draft.careers, sheet.classes);
    stageSheet(id, draft, draft);
    const submit = (expectedRevision: number) =>
      postSheetAction("sheet.update", {
        characterId: id,
        expectedRevision,
        section: "basics",
        changes: draft.changes,
        ...(draft.careers ? { careers: draft.careers } : {}),
      });
    const result = await submit(draft.base).catch(async (error) => {
      if (!(error instanceof AppError) || error.code !== "conflict")
        throw error;
      session.check();
      const current = await readCharacterSheet(id, true);
      session.check();
      checkCharacter(id, current);
      if (
        !onlyReviewed(current, draft.base) ||
        current.identityVersion !== sheet.identityVersion
      )
        throw error;
      stageSheet(id, draft, draft);
      return submit(current.revision);
    });
    session.check();
    checkCharacter(id, result);
    // A replay can acknowledge an older commit. Use the current authorized
    // snapshot, never the old acknowledgment, to refresh the displayed fields.
    const current = await readCharacterSheet(id, true);
    session.check();
    checkCharacter(id, current);
    if (
      current.revision < result.revision ||
      !matchesCareers(current, draft) ||
      Object.keys(draft.changes).some(
        (key) => current.fields[key as FieldKey] !== updated[key as FieldKey],
      )
    )
      throw new AppError(
        "conflict",
        "Saved values changed. Compare the current sheet with your draft.",
      );
    stageSheet(id, draft, null);
    return current;
  });
}
// A quick HP edit must never commit or replace an unfinished sheet draft.
export const hpChanged = "pcm-current-hp-changed";
export function saveCurrentHp(sheet: CharacterSheet, currentHp: number) {
  const { characterId, revision, fields } = sheet;
  return withResourceWrite("sheet", characterId, async (session) => {
    const changes = { currentHp };
    applyFields(fields, changes);
    if (currentHp === fields.currentHp) return;
    if (loadSheetDraft(characterId))
      throw new AppError(
        "validation",
        "Finish your pending sheet edits before changing HP.",
      );
    try {
      const receipt = await postSheetAction("sheet.update", {
        characterId,
        section: "basics",
        expectedRevision: revision,
        changes,
      });
      session.check();
      checkCharacter(characterId, receipt);
    } finally {
      // Re-read authoritative values on conflicts and lost acknowledgments too.
      if (session.current())
        window.dispatchEvent(
          new CustomEvent(hpChanged, { detail: characterId }),
        );
    }
  });
}

export function reviewSheet(
  sheet: CharacterSheet,
  decision: Review | RuleDecision,
  details?: import("../../../shared/sheetReviews").ReviewDetails,
) {
  const characterId = sheet.characterId;
  return withResourceWrite("sheet", characterId, async (session) => {
    if (loadSheetDraft(characterId))
      throw new AppError(
        "conflict",
        "Resolve the draft before reviewing the saved sheet.",
      );
    if (typeof decision !== "string") {
      const result = await postSheetAction("sheet.update", {
        characterId,
        expectedRevision: sheet.revision,
        section: "exception",
        changes: {},
        exception: decision,
      });
      session.check();
      const current = (await openSheet(characterId)).sheet;
      if (
        current.revision < result.revision ||
        !!current.exceptions?.includes(decision.id) !== decision.grant
      )
        throw new AppError(
          "conflict",
          "The rule changed. Check the saved decision.",
        );
      return current;
    }
    const result = await postSheetAction("sheet.review", {
      characterId,
      decision,
      ...(details ? { details } : {}),
      expectedRevision: sheet.revision,
    });
    session.check();
    const latest = (await openSheet(characterId)).sheet;
    if (latest.revision !== result.revision || latest.review !== decision)
      throw new AppError(
        "conflict",
        "The saved sheet changed after review. Check the latest revision.",
      );
    return latest;
  });
}
