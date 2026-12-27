# 04.4 · Character registration and the player’s sheet

[Local setup](../../README.md) · [Roadmap](../step-04.md) · [Character roster](character-roster.md) · [Saved sheets](character-sheets.md)

## Register a character

1. In the [local app](http://127.0.0.1:5174/), choose **Characters → Add character**. Players register under their own login. Only players can create PCs. Both creation routes enforce ownership on the server. Existing DM-owned PCs remain available in the DM roster.
2. Enter a name, choose a class and keep level 1 or change it. **Add class** allows up to three simultaneous classes with independent starting levels.
3. Copy the six adjusted scores from the paper sheet. At Strength 18, use the optional percentile when applicable. Enter 00 for 18/00. The database stores that percentile as 100.
4. Choose **Create Character** once. After confirmation the new character becomes active and its wallet opens. The notice names the character and lists the remaining fields for map adventures. **Continue sheet** goes straight to the first missing editable field. You can also continue later from **Characters**.

The required details fit in one form. Race, alignment, current HP, maximum HP and AC can wait until before map adventures. Portrait and gear are optional. Basic registration validates the stored values. The sheet calculates [ability modifiers](ability-modifiers.md) as you edit. [Race, class and special abilities](character-rules.md) appear on the same sheet. Choose Sequential in Edit Sheet to record a change of profession. Players should copy any adjustments only once.

## Look up a character

**Character Sheet** opens the confirmed record in the roster. It works before the player chooses a character to run. It shows the name, optional portrait, class levels, HP, AC, race, alignment, ability scores, missing fields and DM review status. A dash means the value has yet to be entered. Zero remains visible. The view leaves local edits alone and flags a pending draft separately.

Choose **Edit Sheet** at the top of the record to edit the same sheet in place. **Done** confirms pending edits and returns to the saved view. Errors or competing edits keep the form open for review. Use the pencil beside the active character to change the name or other supported identity fields. Existing characters keep their wallets, journals, hirelings and territories. Only **Select Character** changes which existing character is running. Navigation stays visible.

**Equipment** includes weapons, armor and shields, carried gear and other equipment. **Proficiencies and skills** keeps weapon proficiencies and secondary skills separate from owned items. All six lists are optional. Enter one item per line, up to 4,000 characters per list. These entries save with the character and have no effect on the wallet, AC or map requirements. Step 04.8 will add inventory, purchase links, encumbrance and movement. Keep existing lists available when introducing item records. The full interactive and printable sheets in 04.13 should use the same saved values and calculations.

## Duplicate names and recovery

The [registration form](../../src/components/CharacterRegistration.tsx) checks active characters for the chosen owner. **Review** opens the existing sheet in place. To deliberately reuse the name, check **Create a separate character with this name**. The confirmation applies only to the matching IDs shown. A different player can independently use the same name.

The [Worker](../../worker/characterSheets.ts) checks spelling using Unicode normalization, lowercasing and collapsed whitespace. It preserves the entered display name apart from trimming the ends. A new request must acknowledge the current matches. A change to that owner's roster names during the write stops the entire transaction. The form refreshes the roster after a conflict and keeps the entered values for review. A new character, first sheet, ordered classes and purse succeed or fail together. There is no new migration after 0025.

A repeat of an already committed request with the same creation ID and character data returns the existing character. Name confirmation is separate from that identity. After an interrupted response, check the roster and retry the same details if necessary. Closing an unsubmitted registration form discards its values. Regular sheet edits use the existing draft and recovery service.

## Local checks

Run `npm.cmd test`, `npm.cmd run d1:test` and `npm.cmd run test:integration`. The [two-profile test](../../scripts/integration/registration.mjs) leaves a player's form open while another login for the same player registers the character. It checks ownership, continued editing, duplicate handling, preserved selection, one purse, and read-only access after signing in again. The campaign restore check includes both newly created characters.
