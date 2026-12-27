import { objectKeys, type CharacterSheet } from "./characterSheet.ts";
import { assessCharacter } from "./characterRules.ts";
import {
  progressions,
  usesBook,
  classSlots,
  type Source,
  type Slots,
} from "./spellSlots.ts";
import { spellCatalog } from "./spellCatalog.ts";

type Details = { book: string; notes: string };
export type Spell = Details & {
  id: string;
  source: Source;
  rank: number;
  name: string;
  ready: number;
  spent: number;
  custom: boolean;
};
export type MagicBook = {
  characterId: string;
  sheetRevision: number;
  revision: number;
  entries: Spell[];
};
export type MagicChange =
  | ({
      kind: "add";
      source: Source;
      rank: number;
      name: string;
      prepare: boolean;
    } & Details)
  | ({ kind: "edit"; id: string } & Details)
  | {
      kind: "prepare" | "release" | "cast" | "recover" | "clear" | "remove";
      id: string;
    };
type Sheet = Pick<CharacterSheet, "fields" | "classes" | "exceptions">;
export function spellsAt(source: Source, rank: number) {
  return spellCatalog[progressions[source].tradition][rank - 1] ?? [];
}
export function spellLimits(sheet: Sheet, source: Source) {
  const active = assessCharacter(
    sheet.fields,
    sheet.classes,
    sheet.exceptions,
  ).active;
  return classSlots(source, active, sheet.fields.wisdom);
}
export function usage(entries: Spell[], source: Source, slot: Slots[number]) {
  const spells = entries.filter(
    (s) => s.source === source && s.rank === slot.rank,
  );
  const ready = spells.reduce((n, s) => n + s.ready, 0);
  const spent = spells.reduce((n, s) => n + s.spent, 0);
  const remaining = slot.capacity - ready - spent;
  return { spells, ready, spent, remaining };
}
function text(value: string, max: number) {
  if (typeof value !== "string" || value.length > max)
    throw Error("Use up to " + max + " characters.");
  return value.trim();
}
function details(input: Details, source: Source) {
  const book = text(input.book, 100);
  if (book && !usesBook(source))
    throw Error("Divine spells do not use a spellbook.");
  return { book, notes: text(input.notes, 500) };
}
function validSource(source: Source, rank: number) {
  if (
    typeof source !== "string" ||
    !Object.hasOwn(progressions, source) ||
    !Number.isInteger(rank) ||
    rank < 1 ||
    rank > progressions[source].rows.at(-1)!.length
  )
    throw Error("Choose a valid class and spell level.");
}
export function validateSpells(entries: Spell[]) {
  const ids = new Set(),
    names = new Set();
  for (const s of entries) {
    objectKeys(s, [
      "id",
      "source",
      "rank",
      "name",
      "book",
      "notes",
      "ready",
      "spent",
      "custom",
    ]);
    validSource(s.source, s.rank);
    details(s, s.source);
    const key = JSON.stringify([
      s.source,
      s.rank,
      text(s.name, 100).toLowerCase(),
    ]);
    if (
      !text(s.id, 80) ||
      !s.name.trim() ||
      ids.has(s.id) ||
      names.has(key) ||
      typeof s.custom !== "boolean" ||
      ![s.ready, s.spent].every(
        (n) => Number.isSafeInteger(n) && n >= 0 && n <= 99,
      )
    )
      throw Error("Invalid magic record.");
    ids.add(s.id);
    names.add(key);
  }
}
// Existing choices survive sheet changes. Only spending, preparing, and
// restoring require current capacity. A spent slot stays occupied until rest.
export function changeSpell(
  sheet: Sheet,
  entries: Spell[],
  change: MagicChange,
  id: string,
  dm: boolean,
): Spell | null {
  let spell: Spell;
  const { kind } = change;
  if (kind === "add") {
    objectKeys(change, [
      "kind",
      "source",
      "rank",
      "name",
      "book",
      "notes",
      "prepare",
    ]);
    const { source, rank } = change;
    validSource(source, rank);
    const name = text(change.name, 100);
    if (!name || typeof change.prepare !== "boolean")
      throw Error("Choose a spell and preparation.");
    const standard = spellsAt(source, rank).find(
      (n) => n.toLowerCase() === name.toLowerCase(),
    );
    if (!standard && !dm)
      throw Error(
        "Choose a listed spell at this level. The DM can add custom spells.",
      );
    if (
      entries.some(
        (s) =>
          s.source === source &&
          s.rank === rank &&
          s.name.toLowerCase() === name.toLowerCase(),
      )
    )
      throw Error(
        "Already recorded. Prepare another copy from the existing entry.",
      );
    spell = {
      id,
      source,
      rank,
      name: standard ?? name,
      custom: !standard,
      ...details(change, source),
      ready: 0,
      spent: 0,
    };
  } else {
    const current = entries.find((s) => s.id === change.id);
    if (!current) throw Error("Spell entry not found.");
    spell = { ...current };
    if (kind === "edit") {
      objectKeys(change, ["kind", "id", "book", "notes"]);
      return { ...spell, ...details(change, spell.source) };
    }
    objectKeys(change, ["kind", "id"]);
    if (kind === "remove") {
      if (spell.ready || spell.spent)
        throw Error(
          "Release prepared copies and clear spent copies after rest before removing.",
        );
      return null;
    }
    if (kind === "release") {
      if (!spell.ready) throw Error("There is no prepared copy to release.");
      spell.ready--;
      return spell;
    }
    if (kind === "clear") {
      if (!spell.spent) throw Error("No spent copies to clear.");
      spell.spent = 0;
      return spell;
    }
  }
  const { source, rank } = spell;
  const slot = spellLimits(sheet, source)[rank - 1];
  if (!slot.base)
    throw Error(source + " must be active and reach level " + slot.from + ".");
  if (slot.locked)
    throw Error(
      "Cleric spell level " + rank + " requires Wisdom " + slot.required + ".",
    );
  if (kind === "add" && !change.prepare) return spell;
  const { remaining } = usage(entries, source, slot);
  if (remaining < 0)
    throw Error("Over capacity. Release excess preparations first.");
  if (kind === "cast") {
    if (!spell.ready) throw Error("Prepare a copy before casting.");
    spell.ready--;
    spell.spent++;
    return spell;
  }
  if (usesBook(source) && !spell.book)
    throw Error("Record the spellbook before preparing this spell.");
  if (kind === "recover") {
    if (!spell.spent) throw Error("No spent copies to recover.");
    spell.ready += spell.spent;
    spell.spent = 0;
  } else if (kind === "prepare" || kind === "add") {
    if (!remaining) throw Error("No free slots at this level.");
    spell.ready++;
  } else throw Error("Unknown spell action.");
  return spell;
}
export function afterSpell(
  book: MagicBook,
  id: string,
  state: Spell | null,
): MagicBook {
  const entries = book.entries.filter((s) => s.id !== id);
  if (state) entries.push(state);
  return { ...book, revision: book.revision + 1, entries };
}
