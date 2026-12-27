import type { Tradition } from "./spellSlots.ts";
// PHB 40–42. Name index only. The key is the tradition and spell level,
// since names can recur in different lists and at different levels.
const names = (rows: string[]) => rows.map((row) => row.split("|"));
export const spellCatalog: Record<Tradition, string[][]> = {
  Cleric: names([
    "Bless|Command|Create Water|Cure Light Wounds|Detect Evil|Detect Magic|Light|Protection From Evil|Purify Food & Drink|Remove Fear|Resist Cold|Sanctuary",
    "Augury|Chant|Detect Charm|Find Traps|Hold Person|Know Alignment|Resist Fire|Silence 15′ Radius|Slow Poison|Snake Charm|Speak With Animals|Spiritual Hammer",
    "Animate Dead|Continual Light|Create Food & Water|Cure Blindness|Cure Disease|Dispel Magic|Feign Death|Glyph Of Warding|Locate Object|Prayer|Remove Curse|Speak With Dead",
    "Cure Serious Wounds|Detect Lie|Divination|Exorcise|Lower Water|Neutralize Poison|Protection From Evil 10′ Radius|Speak With Plants|Sticks To Snakes|Tongues",
    "Atonement|Commune|Cure Critical Wounds|Dispel Evil|Flame Strike|Insect Plague|Plane Shift|Quest|Raise Dead|True Seeing",
    "Aerial Servant|Animate Object|Blade Barrier|Conjure Animals|Find The Path|Heal|Part Water|Speak With Monsters|Stone Tell|Word Of Recall",
    "Astral Spell|Control Weather|Earthquake|Gate|Holy (Unholy) Word|Regenerate|Restoration|Resurrection|Symbol|Wind Walk",
  ]),
  Druid: names([
    "Animal Friendship|Detect Magic|Detect Snares & Pits|Entangle|Faerie Fire|Invisibility To Animals|Locate Animals|Pass Without Trace|Predict Weather|Purify Water|Shillelagh|Speak With Animals",
    "Barkskin|Charm Person Or Mammal|Create Water|Cure Light Wounds|Feign Death|Fire Trap|Heat Metal|Locate Plants|Obscurement|Produce Flame|Trip|Warp Wood",
    "Call Lightning|Cure Disease|Hold Animal|Neutralize Poison|Plant Growth|Protection From Fire|Pyrotechnics|Snare|Stone Shape|Summon Insects|Tree|Water Breathing",
    "Animal Summoning I|Call Woodland Beings|Control Temperature 10′ Radius|Cure Serious Wounds|Dispel Magic|Hallucinatory Forest|Hold Plant|Plant Door|Produce Fire|Protection From Lightning|Repel Insects|Speak With Plants",
    "Animal Growth|Animal Summoning II|Anti-Plant Shell|Commune With Nature|Control Winds|Insect Plague|Pass Plant|Sticks To Snakes|Transmute Rock To Mud|Wall Of Fire",
    "Animal Summoning III|Anti-Animal Shell|Conjure Fire Elemental|Cure Critical Wounds|Feeblemind|Fire Seeds|Transport Via Plants|Turn Wood|Wall Of Thorns|Weather Summoning",
    "Animate Rock|Chariot Of Sustarre|Confusion|Conjure Earth Elemental|Control Weather|Creeping Doom|Finger Of Death|Fire Storm|Reincarnate|Transmute Metal To Wood",
  ]),
  "Magic-User": names([
    "Affect Normal Fires|Burning Hands|Charm Person|Comprehend Languages|Dancing Lights|Detect Magic|Enlarge|Erase|Feather Fall|Find Familiar|Friends|Hold Portal|Identify|Jump|Light|Magic Missile|Mending|Message|Nystul’s Magic Aura|Protection From Evil|Push|Read Magic|Shield|Shocking Grasp|Sleep|Spider Climb|Tenser’s Floating Disc|Unseen Servant|Ventriloquism|Write",
    "Audible Glamer|Continual Light|Darkness 15′ Radius|Detect Evil|Detect Invisibility|ESP|Fools Gold|Forget|Invisibility|Knock|Leomund’s Trap|Levitate|Locate Object|Magic Mouth|Mirror Image|Pyrotechnics|Ray Of Enfeeblement|Rope Trick|Scare|Shatter|Stinking Cloud|Strength|Web|Wizard Lock",
    "Blink|Clairaudience|Clairvoyance|Dispel Magic|Explosive Runes|Feign Death|Fireball|Flame Arrow|Fly|Gust Of Wind|Haste|Hold Person|Infravision|Invisibility 10′ Radius|Leomund’s Tiny Hut|Lightning Bolt|Monster Summoning I|Phantasmal Force|Protection From Evil 10′ Radius|Protection From Normal Missiles|Slow|Suggestion|Tongues|Water Breathing",
    "Charm Monster|Confusion|Dig|Dimension Door|Enchanted Weapon|Extension I|Fear|Fire Charm|Fire Shield|Fire Trap|Fumble|Hallucinatory Terrain|Ice Storm|Massmorph|Minor Globe Of Invulnerability|Monster Summoning II|Plant Growth|Polymorph Other|Polymorph Self|Rary’s Mnemonic Enhancer|Remove Curse|Wall Of Fire|Wall Of Ice|Wizard Eye",
    "Airy Water|Animal Growth|Animate Dead|Bigby’s Interposing Hand|Cloudkill|Conjure Elemental|Cone Of Cold|Contact Other Plane|Distance Distortion|Extension II|Feeblemind|Hold Monster|Leomund’s Secret Chest|Magic Jar|Monster Summoning III|Mordenkainen’s Faithful Hound|Passwall|Stone Shape|Telekinesis|Teleport|Transmute Rock To Mud|Wall Of Force|Wall Of Iron|Wall Of Stone",
    "Anti-Magic Shell|Bigby’s Forceful Hand|Control Weather|Death Spell|Disintegrate|Enchant An Item|Extension III|Geas|Glassee|Globe Of Invulnerability|Guards And Wards|Invisible Stalker|Legend Lore|Lower Water|Monster Summoning IV|Move Earth|Otiluke’s Freezing Sphere|Part Water|Project Image|Reincarnation|Repulsion|Spiritwrack|Stone To Flesh|Tenser’s Transformation",
    "Bigby’s Grasping Hand|Cacodemon|Charm Plants|Delayed Blast Fireball|Drawmij’s Instant Summons|Duo-Dimension|Limited Wish|Mass Invisibility|Monster Summoning V|Mordenkainen’s Sword|Phase Door|Power Word, Stun|Reverse Gravity|Simulacrum|Statue|Vanish",
    "Antipathy/Sympathy|Bigby’s Clenched Fist|Clone|Glassteel|Incendiary Cloud|Mass Charm|Maze|Mind Blank|Monster Summoning VI|Otto’s Irresistible Dance|Permanency|Polymorph Any Object|Power Word, Blind|Serten’s Spell Immunity|Symbol|Trap The Soul",
    "Astral Spell|Bigby’s Crushing Hand|Gate|Imprisonment|Meteor Swarm|Monster Summoning VII|Power Word, Kill|Prismatic Sphere|Shape Change|Temporal Stasis|Time Stop|Wish",
  ]),
  Illusionist: names([
    "Audible Glamer|Change Self|Color Spray|Dancing Lights|Darkness|Detect Illusion|Detect Invisibility|Gaze Reflection|Hypnotism|Light|Phantasmal Force|Wall Of Fog",
    "Blindness|Blur|Deafness|Detect Magic|Fog Cloud|Hypnotic Pattern|Improved Phantasmal Force|Invisibility|Magic Mouth|Mirror Image|Misdirection|Ventriloquism",
    "Continual Darkness|Continual Light|Dispel Illusion|Fear|Hallucinatory Terrain|Illusionary Script|Invisibility 10′ Radius|Non-detection|Paralyzation|Rope Trick|Spectral Force|Suggestion",
    "Confusion|Dispel Exhaustion|Emotion|Improved Invisibility|Massmorph|Minor Creation|Phantasmal Killer|Shadow Monsters",
    "Chaos|Demi-Shadow Monsters|Major Creation|Maze|Projected Image|Shadow Door|Shadow Magic|Summon Shadow",
    "Conjure Animals|Demi-Shadow Magic|Mass Suggestion|Permanent Illusion|Programmed Illusion|Shades|True Sight|Veil",
    "Alter Reality|Astral Spell|Prismatic Spray|Prismatic Wall|Vision|First Level Magic-User Spells",
  ]),
};
