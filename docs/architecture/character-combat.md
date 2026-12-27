# 04.7 · Combat and saving throws

Open **Characters → Character Sheet**. Combat follows the six scores. The DM sees the same reference for a character the DM is reviewing. **Edit Sheet** previews the draft. Reading mode uses the confirmed class levels, scores, race, individual exceptions and equipment. Rules awaiting review are marked as a preview.

## Reading an attack

Open **THAC0 chart**. Use the target's effective AC across the top of each strip and read the required attack total directly below it. The highlighted AC 0 entry is THAC0. A first-level fighter needs 20 against AC 0 and also against AC −1. Use the actual column even when the target is below zero or the required total exceeds 20. The DMG p. 82 alternate natural-20 procedure is off.

The campaign uses the DMG p. 74 optional progression for **Fighters, Paladins and Rangers**. Apply +1 to hit on the second level in each two-level band, including repeated 20s. The sheet already subtracts this bonus from the required totals. THAC0 starts at 20, falls by one each level and stays at 4 from level 17 onward. Saving throws keep the printed bands.

| Level        | THAC0 | Where the number comes from       |
| ------------ | ----- | --------------------------------- |
| 1            | 20    | First fighter column              |
| 2            | 19    | First column with +1 to hit       |
| 3            | 18    | Second column                     |
| 16           | 5     | Level 15–16 column with +1 to hit |
| 17 and above | 4     | Final column                      |

For simultaneous classes, compare active classes separately at every AC. A previous profession becomes active again once the current level exceeds its level. Monks attack as clerics and save as thieves. Bards attack using their earlier Fighter level, including the campaign progression. Compare their Fighter, Thief and druid-equivalent bard saves per category (PHB p. 118). Missing levels or unrecognized careers supply no invented values.

## Using the weapon card

Tap an equipped weapon to see its armor adjustments in one click. **Weapon vs. armor** opens the same popup with the first equipped weapon. Click or tap outside it, press Escape or use **Close** to return to the same sheet. Choose a weapon and the protection named by the DM. Select range for a thrown weapon or missile. Leave **Target AC** unknown if the DM has kept it secret. The roll modifier combines the weapon adjustment, melee Strength or missile Dexterity, elf weapon bonus where applicable and missile range. Compare the modified roll with the required attack total. With an AC selected, the popup also shows what the d20 needs to reach before other circumstances. The [inventory](character-gear.md) supplies carried weapon types and the selected copy's magic bonus. Apply a non-proficiency penalty only when explicitly chosen. Check base damage, missile range and speed in the popup. Account for magical ammunition, cover and other circumstances separately.

The nine [campaign card columns](first-edition.md#weapon-versus-armor) correspond to the 44 hand and 15 missile rows on PHB p. 38. **No adjustment** is the default. **Unarmored** is a separate explicit choice. A DM can treat a dragon as Full Plate, regardless of the dragon's AC. With no other modifiers, a longsword receives −2, a footman's mace +1, a dagger −3 and a thrown dagger −5 at short range. If the required attack total is 11, the player needs a 10 on the die with the mace and a 13 with the longsword. Switching to Field Plate changes the longsword adjustment to −1. None of these choices changes the dragon's effective AC.

The card opens on the equipped copy and attack mode, with separate choices for uses such as thrown and held daggers. Without equipped weapons, carried items and the paper list provide suggested types. Use one specific name per line. An entry like “Bow” needs a manual choice. A trailing or leading +1 can be recognized as part of a name, but the player applies that bonus separately. Use the Longsword row for a one-handed bastard sword. Closing the card clears the temporary attack choices.

### 04.13 verification

The DM’s blank cards establish the nine column names. A separate comparison with PHB p. 38 found all 531 stored modifiers in agreement, covering 44 hand-held and 15 missile or thrown attacks. The automated checks verify the lookup, equipped weapon popup and optional printed table against those stored values. They also select each armor button for the Bo stick against its nine printed adjustments. If the source data changes, repeat the independent book comparison.

## Saving throws

The five rows show the best active class for each category, the printed base, the included die bonus and the minimum d20 roll. A natural 1 fails. The included bonuses are the paladin's general +2 and applicable Constitution-based racial bonuses against rods, staves, wands and spells. The poison-only target for dwarves and halflings is separate from paralysis and death magic. A gnome receives the magic bonus alone. Wisdom against attacks on the will, Dexterity when a dodge is possible and a druid's resistance to fire and lightning are conditional. Apply them only when the effect qualifies. Refer to DMG pp. 79–81 for exceptions.

## Implementation and verification

[Character combat](../../shared/characterCombat.ts) loads with the sheet. The [weapon calculations](../../shared/weaponCard.ts) stay separate from the interface. The sheet calculates equipped weapon summaries when opened. The app loads the interactive popup on demand. The [print preview](printable-sheets.md) offers both charts on an optional separate page. Combat reads the existing records and has no independent saved totals. Using the card makes no campaign write, changes no selection and creates no wallet activity. HP and AC remain the adjusted paper values. There is no automatic dice roll, damage application, equipment purchase or spell-level restriction.

Run `npm.cmd test -- characterCombat characterSheets` for band changes, multiclass comparisons, special careers, incomplete inputs, draft recovery and independent weapon lookups. Run `npm.cmd run test:integration` for the player and DM view, startup budget, large campaign and restore. See [gear and movement](character-gear.md) for helmet rulings, equipment and purchase history.
