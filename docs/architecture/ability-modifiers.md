# 04.5 · Ability scores and modifiers

[Character management](../step-04.md) · [Local app](http://127.0.0.1:5174/) · [Register a character](character-registration.md) · [Rule references](first-edition.md)

## Read and check the sheet

Open **Characters → Character Sheet**. The six paper scores stay together above **Ability modifiers**. Each group shows the input, the printed First Edition page and the applicable results. PHB refers to the Players Handbook and DMG to the Dungeon Masters Guide. **Edit Sheet** previews the draft as you type. Valid changes save automatically. **Done** returns to the confirmed record.

- For a fighter, compare Strength 18, 18/50, 18/51 and 18/00. The damage bonuses are +2, +3, +3 and +6. The to-hit bonus rises from +1 to +2 at 51. Enter 00 for the top band. Leave the percentile blank for ordinary 18.
- A level 1 cleric with Wisdom 16 gets two extra first-level spells. The two extra second-level spells become available at cleric level 3.
- At Constitution 18 a fighter/magic-user sees +4 per fighter die and +2 per magic-user die. At Dexterity 18 a character normally gets −4 AC and +4 on applicable saves to dodge. Copy total HP and AC from the paper sheet once. Editing a score leaves those totals untouched.

A blank score prompts for that field. A valid score beyond the printed table prompts for DM review. The prompt is informational. It does not send a request, mark a sheet approved or grant permission to bypass class restrictions.

## Rules and scope

| Score        | Application                                                                                                                                                                                                                                                                                                                                                    | Printed pages                      |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| Strength     | Signed melee and coin-weight adjustments, ordinary doors, one special door attempt where allowed and bend bars/lift gates. Use the fighter, ranger or paladin percentile band when supplied. Retain an unexpected percentile, flag it and show plain 18. Monks receive no positive melee bonus. For 19–24 use the giant-strength reference as a single result. | PHB 9, 30, 32 · DMG 145            |
| Intelligence | Additional languages exclude starting tongues. Recognized standard race names apply the language limit. Otherwise display the base. Class progression sets spell levels. Show learning chances and repertoire separately. The learning table extends to 19 and above, while the language table ends at 18.                                                     | PHB 10, 15–17, 25–26               |
| Wisdom       | Only attacks against the will use the mental save adjustment. Calculate spell failure and cumulative bonus spells for each eligible class. Distinguish available slots from those that require more levels. Only Clerics need Wisdom 17 for sixth-level spells and 18 for seventh-level spells.                                                                | PHB 11, 20–21                      |
| Dexterity    | Personal surprise changes in segments. A bonus removes existing surprise. Separate missile attacks, AC, saves to dodge and thief adjustments in percentage points. A monk omits picking pockets and the AC adjustment. Assassin thief abilities begin with the first corresponding thief level at assassin 3. Bards retain thief abilities.                    | PHB 11–12, 28–31, 118 · DMG 28, 62 |
| Constitution | System shock and resurrection survival are separate chances. Show each class’s per-die adjustment through its last Hit Die, capped at +2 outside the fighter family. Apply a minimum of 1 HP per die before multiclass division. Leave flat increases alone.                                                                                                   | PHB 12, 19–32, 117–118             |
| Charisma     | Show the henchman maximum, with the ranger, monk and bard level restrictions, plus base reaction and loyalty adjustments. An assassin’s hireling restriction is separate. Actual NPC attitudes remain private.                                                                                                                                                 | PHB 13, 24, 30, 32, 119            |

**Interpretation for this campaign.** Use the magic-user learning table for illusionists and for a ranger’s magic-user spells. Use the cleric Wisdom bonuses and failure chances for druids with the druid progression. Secondary divine casting by paladins, rangers and bards does not grant cleric bonus slots. These are references for planning. They do not add spells, spend slots, modify equipment or move money.

## Data and future steps

[The calculation module](../../shared/abilityModifiers.ts) takes adjusted fields and ordered class labels and levels. It has no storage or network access. The character sheet loads it on demand. Saved values come from the existing authorized sheet read. A pending draft affects only the editing preview. There is no second set of derived values to synchronize or migrate. Character selection and roster responses stay the same.

Each separate class uses its own level. An unrecognized legacy label such as a combined class name keeps its original text. It requires review before class-specific results can be determined. Missing levels leave spell access unconfirmed.

[04.6](character-rules.md) checks eligibility, class combinations, special abilities, career history, level limits and DM exceptions. [Magic](character-magic.md) uses the same slots and Wisdom rules as the sheet. Recalculate availability from confirmed levels when adding XP and training. Server decisions must use trusted campaign data.

## Checks

Run `npm.cmd test -- abilityModifiers characterSheets` for boundary, class and sheet checks. Run `npm.cmd run test:integration` for the production build budget and the isolated player/DM campaign. The registration scenario checks Wisdom at the original level, a live edit, persistence after a new sign-in, and a read without a wallet switch or an extra save.
