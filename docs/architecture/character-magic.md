# 04.9 · Magic

Open **Characters → Character Sheet → Open spells** below combat. When editing, choose **Done** first. Spell actions use confirmed scores and levels. Opening another sheet keeps the running character selected.

## At the table

1. Choose the casting class if several lists are available. Each spell level shows the number of free slots and the total.
2. Pick a level and a spell. Divine casters can prepare it immediately or save it for later. Record an arcane spell once learned. Give its spellbook a name to prepare it. A blank book records knowledge alone. Use notes for components or rulings. The DM can also enter custom names at an available level.
3. **Prepare +1** uses another free slot. **Cast** moves one copy from ready to spent and keeps the spell, book and notes. A spent copy continues to occupy its slot.
4. Under **Manage**, release one uncast copy if needed. After rest and study or prayer, **Recover** restores all spent copies of that spell. **Clear spent slots** frees them for different choices. The player or DM decides when rest is complete. No timer resets spells.
5. To remove a spell, release ready copies and clear any spent copies after rest. Removal asks for confirmation.

The index contains 414 entries across four lists, counting a spell separately wherever it appears. It stores names and levels. Players and the DM handle learning checks, components, casting outcomes and spell effects. Record [conditions and durations](conditions.md) separately. Active Wisdom adjustments affect spell access and bonus slots. Saved copies survive expiry.

## Rules and assumptions

The [printed Cleric correction](character-rules.md) applies to Cleric slots only. Use the adjusted score on the sheet. At Cleric 9, fifth-level spells have no further Wisdom minimum. Sixth-level spells require both Cleric 11 and Wisdom 17. Seventh-level spells require both Cleric 16 and Wisdom 18. Missing Wisdom leaves those two levels locked. No other spell levels have ability score minimums.

| Class       | Spell list        | First class level | PHB     |
| ----------- | ----------------- | ----------------- | ------- |
| Cleric      | Cleric            | 1                 | 11, 20  |
| Druid       | Druid             | 1                 | 11, 21  |
| Paladin     | Cleric            | 9                 | 24      |
| Ranger      | Druid, Magic-User | 8, 9 respectively | 24–25   |
| Magic-User  | Magic-User        | 1                 | 25      |
| Illusionist | Illusionist       | 1                 | 26      |
| Bard        | Druid             | 1                 | 117–118 |

Use the [slot tables](../../shared/spellSlots.ts) for both the ability summary and the spell record. PHB pp. 40–42 supply the [spell index](../../shared/spellCatalog.ts). Keep separate allocations for each active class and each Ranger list. Apply cumulative Wisdom bonuses to Clerics and Druids once the class reaches that spell level. Leave secondary casting on its printed progression. Use the final printed allocation if a level exceeds the table.

A change of profession follows the [active class rules](character-rules.md). Preserve entries and counts through class, level and ability changes. A locked or overfilled level blocks preparation, casting and recovery. Release excess copies or clear spent slots after rest. Other levels and classes remain usable.

## Persistence and checks

[Migration 0028](../../worker/migrations/0028_magic.sql) adds spell events to the local database. Existing characters start with no entries. The sheet loads the spell panel and private records on demand. Only the owner and DM may use `magic.read` and `magic.change`.

The Worker checks the sheet revision, spell revision, class access and operation. It commits a new event and retry receipt together. Repeating a command cannot spend another copy. When another device has changed the record, refresh spells and check the counts before acting. A changed sheet needs a reload. Backup verification replays each event against its saved sheet revision and checks the resulting state and receipt.

Run `npm.cmd test -- magic abilityModifiers`, `npm.cmd run d1:test`, `npm.cmd run d1:backup:test` and `npm.cmd run test:integration`. The browser scenario prepares Raise Dead twice, casts one copy, checks the DM's counts and verifies recovery from another session.
