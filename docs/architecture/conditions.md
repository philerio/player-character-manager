# 04.11 · Conditions

## Try it on a sheet

1. In **Characters**, open **Character Sheet** without switching the running character. If editing, choose **Done** first.
2. Choose **Manage conditions → Add condition**. Enter a condition name and a source the player may see. A note alone can describe a wound, disease, spell, poison, curse, item or another effect. Put secret information in **DM ruling (private)**.
3. For a timed test choose a character with Strength 12. Add a Strength adjustment of −2 and set a duration of one minute. In reading mode Strength becomes 10 and the base stays 12. **Edit Sheet** still shows 12. If a permanent correction changes that to 13, the effect gives 11 and expiry leaves 13.
4. **End condition** or **Cancel scheduled condition** requires confirmation. To correct an entry, end it and record the replacement. **Recent history** shows up to 20 closed entries. The database keeps earlier history too.

## Rules used locally

- The owner can record and end player entries. The DM can manage all entries and has exclusive control of private rulings and map adventure restrictions. A restriction appears on the roster with its public name. Normal sheet, wallet and other features remain available. A condition does not eject someone already participating.
- With no delay, the condition starts when the server accepts it. A duration counts real minutes, hours or days from the start. Leave duration blank for indefinite effects or those measured in combat rounds, rests or other campaign events. End those manually. Revisit campaign time in Step 09.
- Apply only differences from the permanent sheet. An explicit adjustment can change an ability, current or maximum HP, AC, movement after load, attack or damage rolls, all saves or an individual save. Lower AC is better. A positive attack or save bonus lowers the required roll. Direct replacements are available for abilities, HP, AC and movement. Missing bases and unsupported totals need a ruling. No automatic HP, armor, damage, death or healing changes follow from a name or from casting a spell.
- In **Applies only when**, describe any situation the table must judge. Its adjustments remain reminders. Only unconditional effects change calculated values or restrict map play. Overlapping adjustments to the same statistic require explicit stacking confirmation. Replacements cannot stack. All saves overlap each individual save.
- Permanent scores govern class eligibility, advancement and completeness. Active scores feed ability modifiers. Exceptional Strength is retained on the permanent sheet and applies only while Strength remains 18. Effective Wisdom affects spell capacity and the Cleric-only sixth- and seventh-level requirements. Losing access preserves the spellbook and prepared copies.
- The sheet checks the server on open, on return to the tab, near the next start or expiry and every 30 seconds while visible. A failed read shows a warning and base values. Refresh before using the totals. The server checks conditions independently for magic and map adventure entry.

## Persistence and verification

Migration `0031_conditions.sql` adds append-only `condition_events` and the `open_conditions` view. The interval includes the start and excludes the end. Opening the app after downtime evaluates the same timestamps without an expiry job. Manual ending adds an event. It never writes a compensating change to the permanent record.

`conditions.read` loads one authorized character. `conditions.change` requires a command ID, sheet revision and expected conditions revision. The event and receipt commit together. The API removes private notes before responding to players, including history and retries. The roster selects only blocking names. Adventure admission checks current restrictions again within the write batch.

New spell events capture the condition revision and server evaluation time. Backup verification rebuilds condition history and checks each spell against its historical sheet and applicable effects. Earlier spell events have revision zero. Existing characters and accounts require no conversion.
