# 04.6 · Race, class and special abilities

[Roadmap](../step-04.md) · [Local character sheet](http://127.0.0.1:5174/) · [Ability modifiers](ability-modifiers.md) · [Printed rules index](first-edition.md)

## Use the character sheet

Choose **Characters → Character Sheet → Edit Sheet**. Select or type a race and alignment, then enter each class and its level. Registration still accepts a short initial record. Existing paper scores already include the racial changes. Editing a race never changes those scores, HP or AC.

- **Simultaneous** covers two or three classes advancing together. Their order has no effect on eligibility. Each one retains its own level, limit and abilities.
- **Sequential** records a change of profession. Enter the old profession first, then the current one. Retain the previous HP. A Fighter 5 who becomes a Magic-User 5 still lacks normal access to the old abilities. At Magic-User 6 those abilities return. The earlier class stays at 5. The bard uses a separate Fighter → Thief → Bard path.
- **Strength table** appears when the printed male and female bounds would give different answers. Choose the entry for the character. Halflings can specify Hairfoot, Stout or Tallfellow in the race field when the fighter limit depends on it. Unknown or combined legacy labels remain readable until corrected or reviewed.
- **Rule check needed** identifies the issue and the printed page. Players can keep editing and save incomplete or exceptional sheets. The roster keeps the wallet, journal, territory and ordinary scouting available. Map adventure entry requires all required inputs, no unresolved rule checks and no active commitment. A level equal to the limit is legal.

As DM, open the saved character and choose **Approve exception** on the specific rule. **Revoke exception** reverses that decision. Resolve unsaved entries before deciding. Normal sheet approval grants no rule exceptions. An exception stays with the same character, career path and rule inputs. Changing an unrelated item preserves it. Fixing the violation removes the exception from the current sheet. Reintroducing it requires another decision. The history retains earlier revisions.

## Printed rules and interpretations

The [checks](../../shared/characterRules.ts) use the First Edition Players Handbook, pp. 9–17 and 19–33, plus pp. 117–119 for bards. They cover player races, adjusted bounds, exceptional Strength, class requirements, alignment, combinations and score-dependent racial level limits. NPC-only classes require a DM exception. The sheet shows [racial and class features](../../shared/characterAbilities.ts) for the active careers. These are references. Combat rolls, item restrictions, training and campaign effects arrive later.

[Thief skills](../../shared/thiefSkills.ts) use PHB pp. 12 and 28–31. The displayed percentage adds race and Dexterity to the level row before target, gear or situational adjustments. An assassin uses two levels lower for these skills. A monk uses six skills, and a bard retains the earlier thief level. Outside the printed table, leave the missing part for the DM. Keep rolls private (DMG p. 19).

For campaign review, these readings are explicit and can be revisited.

- Use the detailed assassin progression through level 15 (PHB pp. 29–30). The summary on p. 19 says 14. The individual racial maximum may be lower.
- Use thief alignment guidance on pp. 27 and 33, including rare neutral good thieves. Use the p. 33 change-of-profession thresholds of 15 in prior principal abilities and 17 in the new ones. For classes without explicit prime requisites use their defining attributes, subject to DM exceptions.
- Interpret the bard transition as Fighter 5–7, then Thief 5–8, then Bard. The bard lore percentages printed on p. 118 dip from 56% at level 13 to 55% at 14. Treat them as reference values pending comparison with the physical copy.

## 04.9a · Printed Cleric spell table review

The DM supplied a photo of the physical Cleric progression on PHB p. 20. All 203 slot counts and dashes match the PDF. Its single asterisk is misplaced. The printed book and both Wisdom tables on p. 11 agree on the following reading.

| Cleric level | First slot of spell level | Physical book           | PDF on p. 20              |
| ------------ | ------------------------- | ----------------------- | ------------------------- |
| 9            | 5th                       | No extra Wisdom minimum | Misplaced single asterisk |
| 11           | 6th                       | Wisdom 17 or higher     | Missing single asterisk   |
| 16           | 7th                       | Wisdom 18 or higher     | Matching double asterisk  |

The minimum applies to the whole spell level for Clerics, including all subsequent rows. The marker appears at the first slot. The Druid progression on p. 21 has no corresponding markers. The Magic-User Intelligence rules on p. 10 are a separate issue. This review only identifies a correction to the Cleric table.

The [magic tests](../../tests/magic.test.ts) check Cleric levels 8–11 and 15–16 with Wisdom 16, 17 and 18. They also check later rows, a missing score and independent casting classes on one character.

**The DM approved the two Cleric minimums above for [04.9](character-magic.md).** Class progression alone sets spell levels for every other class. Keep learning chances, repertoire references, bonus slots and spell failure separate. Minimum scores for entering a class and racial caps on character levels remain distinct. Existing spell choices must survive any later rule change.

## Persistence and access

[Local migration 0026](../../worker/migrations/0026_character_exceptions.sql) adds an empty list of exceptions to prior revisions. It changes no existing scores, names, classes or purses. Ordered single-class stages record sequential careers. Multiple simultaneous rows record a multiclass character. A legacy row remains unresolved until confirmed. New classes start with unknown XP. A sheet correction cannot replace recorded XP.

The Worker validates career changes through `sheet.update` with section `basics`. It appends the new classes, sheet snapshot, roster identity and retry receipt atomically. Section `exception` requires the DM role, a current revision, one exact rule decision and no other edits. The server recomputes eligibility from saved inputs and includes only a pending flag in roster summaries. Await `mapAdventureGuard` before assembling the participation batch. The write rechecks the evaluated revision, owner, active status, completeness and commitments in the transaction.

Run `npm.cmd test`, `npm.cmd run d1:test`, `npm.cmd run d1:backup:test` and `npm.cmd run test:integration`. The browser scenario uses a synthetic level 16 dwarf cleric with Wisdom 13. The character can prepare Raise Dead at fifth level. Sixth and seventh stay locked even after the DM approves the unrelated player-race exception. A clean player sign-in and the restored campaign retain the approved exception.
