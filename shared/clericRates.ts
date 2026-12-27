// Suggested fees, DMG pp. 103–104. The clergy set the final terms in chat.
// The three automatic wound cures have their own per-temple switches.
const caster = (gp: number) =>
  gp.toLocaleString("en-US") + " gp per caster level";
const heal = { level: 6, name: "Heal", rate: "200 gp per HP restored" };
const fees = [
  { level: 1, name: "Bless", rate: "5 gp per person per caster level" },
  { level: 1, name: "Detect Evil or Good", rate: "100 gp to check an item" },
  { level: 1, name: "Detect Magic", rate: "150 gp to check an item" },
  { level: 1, name: "Protection from Evil", rate: caster(50) },
  { level: 1, name: "Purify Food & Drink", rate: "100 gp" },
  { level: 1, name: "Resist Cold", rate: caster(50) },
  { level: 2, name: "Augury", rate: "300 gp" },
  { level: 2, name: "Resist Fire", rate: caster(100) },
  { level: 2, name: "Silence 15′ Radius", rate: caster(100) },
  { level: 3, name: "Continual Light", rate: "500 gp" },
  { level: 3, name: "Cure Blindness", rate: "1,000 gp" },
  { level: 3, name: "Cure Disease", rate: "1,000 gp" },
  { level: 3, name: "Dispel Magic", rate: caster(100) },
  { level: 3, name: "Glyph of Warding", rate: caster(100) },
  { level: 3, name: "Prayer", rate: caster(50) },
  { level: 3, name: "Remove Curse", rate: caster(500) },
  { level: 4, name: "Divination", rate: "1,000 gp" },
  { level: 4, name: "Exorcise", rate: caster(1000) },
  { level: 4, name: "Neutralize Poison", rate: "1,000 gp" },
  { level: 4, name: "Tongues", rate: "500 gp" },
  { level: 5, name: "Atonement", rate: "500 gp per recipient level" },
  { level: 5, name: "Commune", rate: "1,000 gp plus 500 gp per question" },
  { level: 5, name: "Dispel Evil or Good", rate: "1,000 gp" },
  { level: 5, name: "Plane Shift", rate: "4,000 gp" },
  { level: 5, name: "Raise Dead", rate: "1,000 gp plus " + caster(500) },
  { level: 5, name: "True Seeing", rate: caster(400) },
  { level: 6, name: "Find the Path", rate: caster(500) },
  heal,
  { level: 6, name: "Part Water", rate: caster(1000) },
  { level: 7, name: "Astral Spell", rate: "5,000 gp per traveler" },
  { level: 7, name: "Control Weather", rate: "10,000 gp" },
  { level: 7, name: "Earthquake", rate: "10,000 gp" },
  { level: 7, name: "Gate", rate: "50,000 gp" },
  { level: 7, name: "Regenerate", rate: "15,000 gp" },
  {
    level: 7,
    name: "Restoration",
    rate: "10,000 gp plus 10,000 gp per recipient level",
  },
];
export const clericRates = (maxLevel: number) =>
  fees.filter((spell) => spell.level <= maxLevel);
export type ClericService = (typeof fees)[number];
export function clericPrompt(spell: ClericService) {
  return (
    "I’d like to hire a cleric for the " +
    spell.name +
    " spell. The listed rate is " +
    spell.rate +
    ". Could you confirm the total cost and the result?"
  );
}
