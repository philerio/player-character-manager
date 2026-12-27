# 04.13 · Interactive and printable character sheets

## At the table

Use **Characters → Character Sheet** to read a saved sheet. This keeps the current character running in Wallet, Journal, Hirelings and Territories. **Select Character** changes who is running and opens that character’s wallet. On a fresh login, choose a character to enable those sections. The DM can open Player Management immediately.

- The record keeps HP, AC, movement, ability scores and THAC0 visible. Expand ability details and the longer reference sections when needed. Use **Edit Sheet** to change the record. Finish edits before printing.
- **THAC0 chart** shows the required totals for each effective AC, including the repeated 20s. The base THAC0 includes the class and level progression. When a condition changes the target, the sheet and chart show the current THAC0 alongside the base value. A level 3 Fighter with a +1 Blessing sees THAC0 17 and Base 18. Use 17 against AC 0, with the weapon’s attack modifier added to the roll. Count Blessing only once.
- Each equipped weapon shows its name, attack modifier and damage against small or medium and large opponents. The attack includes the applicable ability, racial bonus and the magic bonus on that copy. The damage line lists base ranges and a separate adjustment. Use short range as the starting point for missiles. Account for magical ammunition and non-proficiency separately.
- Tap a weapon to see its armor adjustments. A dagger has distinct melee and thrown entries. Choose the armor type named by the DM independently of effective AC. The popup also supports range, a known target AC and an explicit non-proficiency penalty. Click outside it, press Escape or use **Close** to return. See [combat](character-combat.md) for the campaign rules.

## Paper or PDF

Choose **Print sheet** to review the saved record. Select **Add combat charts on a separate page** for the full attack table and equipped weapon adjustments. Use **Print / Save PDF** and choose the desired printer or PDF destination. The default sheet stays compact. Longer lists of gear, spells, classes or conditions can continue onto additional pages. The charts always start on a fresh page.

**Back to sheet** or Escape returns to the same character. Opening a preview makes no changes to the record, wallet or review status. The paper excludes navigation, draft edits, private DM notes, review conversations and training payment history.

## Implementation and checks

The screen and paper share [sheet calculations](../../src/components/sheetValues.ts). The [print reader](../../src/app/services/sheetPrint.ts) checks the signed-in session, character ID, sheet revision, inventory, carried coins and condition phases. It loads training and any relevant spell data only for the selected sheet. The print button checks again, including training and spell revisions. A changed record requires a fresh preview or a refreshed sheet. No migration or new API is required.

Run `npm.cmd test -- printSheet characterCombat characterSheets` for weapon selection, attack and damage adjustments, print privacy, changed data and dialog behavior. Run `npm.cmd run test:integration` for the synthetic player and DM workflows. Inspect the browser print preview both with and without the optional reference page. Check that returning from preview restores navigation and that a private DM condition note never reaches the printed record.
