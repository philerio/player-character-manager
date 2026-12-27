export const CHARACTER_CLASSES = [
  "Cleric",
  "Druid",
  "Fighter",
  "Paladin",
  "Ranger",
  "Magic-User",
  "Illusionist",
  "Thief",
  "Assassin",
  "Monk",
  "Bard",
  "Other",
] as const;

export function canonicalCharacterClass(value: string) {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ");
  if (normalized === "magic user" || normalized === "magic-user")
    return "Magic-User";
  return (
    CHARACTER_CLASSES.find(
      (className) => className.toLowerCase() === normalized,
    ) || "Other"
  );
}

/** Monthly domain revenue in silver per confirmed taxable resident. */
export function domainTaxRateSp(
  character: { class: string; level: number } | null | undefined,
) {
  if (!character?.class) return 0;
  const className = canonicalCharacterClass(character.class);
  const level = Math.max(0, Math.floor(Number(character.level) || 0));
  if (className === "Fighter" && level >= 9) return 7;
  if (className === "Cleric" && level >= 9) return 9;
  if (
    (className === "Magic-User" || className === "Illusionist") &&
    level >= 12
  )
    return 5;
  return 0;
}
