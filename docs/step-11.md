# 11 · Hidden loyalty and conduct

**DM Home → Find a character → Loyalty** opens a private reference for the selected character’s hirelings and forces. You can also open it beside **Character Sheet** while reviewing a decision, or from **Characters → Details → Hirelings** for a specific person or force. Closing the panel returns to your work.

## 11.1 · What counts

Use the figure as a guide, roll against it or ignore it. You never have to maintain a score. The starting point and length of service follow the [first-edition loyalty guidance](https://www.1eonline.info/3dmg/lohahoam.htm) (DMG pp. 36–37). The app uses a simplified check for both obedience and [morale under pressure](https://www.1eonline.info/3dmg/morale.htm).

| Factor          | Local rule                                                                                                                                                                              |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Base            | 50 unless you change it for that hireling or force.                                                                                                                                     |
| Employer        | Use the saved sheet’s Charisma loyalty adjustment from the existing PHB table. A missing or unlisted score adds nothing.                                                                |
| Time in service | Subtract 5 during the first month. Add 10 from the first through the fifth anniversary and 25 after that. All other dates add zero.                                                     |
| Type of service | Campaign defaults give pledged troops +10, including those exempt from upkeep, and a clerical fighting force +20. These never stack. Individuals and mercenaries start without a bonus. |
| Circumstances   | A temporary adjustment from −100 to +100. You decide whether danger, treatment, pay, promises or any other factor matters.                                                              |

The app uses the hire date when known, never the date someone entered the record. It compares calendar anniversaries in Eastern time, using the last day of a shorter month. Missing or future dates give no adjustment. A holding’s arrears can include unrelated unpaid expenses, so they never trigger a penalty by themselves.

## 11.2 · Optional private record

Under **Private notes & adjustments**, save a new base from 0 to 100, a service start date or a brief note. Clearing the date restores the roster date if one exists. **Undo edits** restores the saved values. No profile needs to be created to see the reference or roll. A second editor cannot silently overwrite a newer save.

## 11.3 · Optional rolls

Choose **Loyalty** when deciding whether someone will follow an order. Choose **Morale** when deciding whether they will stand their ground. Both use the same adjusted chance, limited to 0–100%. A d100 result equal to or below the target passes. The two prompts and the tie rule are campaign simplifications.

For example, mercenaries with base 50, a +15 Charisma adjustment and two years of service start at 75%. You could enter −10 for a dangerous crossing, consult the 65% chance, and decide what they do without rolling. Closing the check discards the adjustment and any roll.

The result never sends a reply, changes an order, removes troops or modifies the character. Existing territory scouting keeps its separate encounter and morale rules. There are no scheduled checks or alerts.

## 11.4 · Conduct and access

Keep relevant incidents with the hireling under **Conduct notes**. For the character’s wider conduct, use **Private notes** beside **Loyalty** in DM Home. No behavior score, alignment change or class penalty is automatic.

Each saved profile belongs to its authoring DM, character and roster entry. The Worker checks the active character and roster membership again before returning a result or committing a change. The private record is separate from ordinary roster edits. It stays out of player responses, cached rosters, printed sheets, the shared history and the bot feed. It remains in the private campaign backup. The existing public Charisma modifier is unchanged.

A [verified personal assistant lookup](architecture/campaign-bot-lookups.md) can read the authorizing DM’s reference and note. It has no roll history or edit action. The local test uses a simulated personal caller.

## Local checks

The existing 0081 schema stores private profiles in scoped settings. No migration, roster backfill or player action is needed. Use `npm run test:loyalty` for the disposable browser, recovery and assistant checks. The shared [rules checks](../tests/loyalty.test.ts) cover dates, modifiers and roll boundaries. The [Worker checks](../worker/tests/d1.test.ts) cover authorization, stale edits and roster changes. The wider layout review stays with the UI overhaul.
