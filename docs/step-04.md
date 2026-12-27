# 04 · Character management and AD&D First Edition sheets

## 04.1 · Audit complete

The [architecture audit](architecture/characters.md) traces current storage, permissions, sign-in, character switching and linked records. The [First Edition rules audit](architecture/first-edition.md) maps both sides of the campaign sheet to book references, proposed calculations and test cases. Neither audit changes runtime behavior.

## 04.2 · Character database and API complete locally

[Try the basic sheet](architecture/character-sheets.md) using **Add character** or the pencil next to the current character. Existing characters keep their IDs and purses. The database stores adjusted scores, ordered class levels and optional basic details separately from the roster. The editor checks confirmed saves and retains conflicting drafts.

## 04.3 · Character roster and availability complete locally

Open [Characters](architecture/character-roster.md) above **Wallet** to see the roster for the signed-in account. Players can run one of their own characters. The DM can view all characters and search by player. Viewing or completing a sheet keeps the current selection. **Select Character** switches to that character. A verified returning session resumes the last choice.

The local app uses the proposed checklist below to explain missing fields. Training and adventure commitments can block a new adventure. Their gameplay workflows arrive in later steps.

## 04.4 · Registration and the basic player sheet complete locally

[Register a character](architecture/character-registration.md) with a name, one to three classes and levels, and six adjusted scores. The wallet opens after confirmation. **Continue sheet** lets players fill in the remaining fields now or return later. **Character Sheet** opens the saved record. **Edit Sheet** inside the record allows changes in place. **Done** returns to the saved record without switching characters. Optional equipment and skill lists are available now. These paper entries remain separate from the inventory and calculated load.

## 04.5 · Ability scores and modifiers complete locally

[Check the modifiers](architecture/ability-modifiers.md) beneath the six scores on **Character Sheet**. The preview uses the draft during edits. Reading mode includes active conditions and shows the original scores alongside changes. Each ability lists the source page and relevant conditions. Recorded HP and AC stay as entered.

## 04.6 · Race, class and special abilities complete locally

[Check race and class rules](architecture/character-rules.md) on the character sheet. Enter separate classes, their levels and the order of a change of profession. A saved character can continue using the ordinary app while a conflict awaits correction or an individual DM exception. Map adventures require resolved rules.

The [printed spell table review](architecture/character-rules.md) records the corrected Cleric footnote and separates minimum Wisdom from bonus spell slots.

## 04.7 · Combat and saving throws complete locally

[Check attacks and saves](architecture/character-combat.md) just below the scores. Use the optional **Weapon vs. armor** popup to match a weapon to the DM's chosen armor type, even with the opponent's AC unknown. The sheet leaves paper HP and AC intact.

## 04.8 · Gear and movement complete locally

[Manage equipment and movement](architecture/character-gear.md) on the sheet. Record owned items without a charge, buy new gear in Wallet, move packs between locations and check the effects of weight, armor and helmets. The paper lists are preserved.

## 04.9a · Printed spell table review

The physical Cleric table places the Wisdom 17 footnote at sixth-level spells. The PDF places it at fifth. All slot counts match. The DM approved the correction for Clerics only.

## 04.9 · Magic complete locally

On the saved sheet, choose **Open spells** to [check slots, record spells and prepare copies](architecture/character-magic.md). Clerics gain fifth-level spells at Cleric 9 without an additional Wisdom minimum. Sixth-level spells require Cleric 11 and Wisdom 17. Seventh-level spells require Cleric 16 and Wisdom 18. Other classes use their own progressions.

## 04.10 · Experience and training complete locally

Use **Character Sheet → Manage XP** to [record XP and request training](architecture/experience-training.md). The DM sets the date and fee, directs payments to a trainer's purse or out of play, and can waive an unpaid balance. The server applies approved levels even after downtime.

## 04.11 · Conditions complete locally

Use **Character Sheet → Manage conditions** to [track temporary changes](architecture/conditions.md), schedule their start or expiry and record situational reminders. Permanent scores stay on the saved sheet. The DM can restrict map adventures or add a private ruling.

## 04.12 · DM review and edit policy complete locally

Use **Player Management → Sheet changes** or **Characters → Sheet changes** to [review saved player changes](architecture/sheet-review.md). The local Campaign Bot API supports automatic clearance of rule-compliant changes. Exceptions remain with the DM. Saved corrections remain visible to the player until the next decision.

## 04.13 · Interactive and printable sheets complete locally

The [character sheet](architecture/printable-sheets.md) keeps play values visible, opens the attack chart and equipped weapon adjustments on demand and offers a compact printout with optional combat charts. A DM can enter Player Management before selecting a character.

## 04.14 · Integration and performance complete locally

The [character integration checks](architecture/character-integration.md) cover sheet and print consistency, competing edits, permissions and recovery for a synthetic campaign with 100 players. Keep the 100 ms median target for the DM selector and monitor first openings separately.

Next is **05 · Messaging and notifications**. Give players a primary place to see and act on campaign messages and notices. Connect existing training, review and payment events to that workflow.

| Step  | Scope                                                                     | Acceptance example                                                                                    |
| ----- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 04.2  | [Character database and API](architecture/character-sheets.md)            | Reopening a new character restores the exact scores. A retry cannot create another wallet.            |
| 04.3  | [Roster and availability](architecture/character-roster.md)               | Select a character without opening another character's wallet. Explain each restriction.              |
| 04.4  | [Registration and sheet view](architecture/character-registration.md)     | Enter the minimum fields or finish an existing record without replacing its history.                  |
| 04.5  | [Ability modifiers](architecture/ability-modifiers.md)                    | Handle exceptional Strength and show how each modifier was determined.                                |
| 04.6  | [Race, class and special abilities](architecture/character-rules.md)      | Preserve distinct simultaneous and sequential careers.                                                |
| 04.7  | [Combat and saving throws](architecture/character-combat.md)              | Match the printed tables including repeated 20s and negative AC.                                      |
| 04.8  | [Gear and movement](architecture/character-gear.md)                       | A purchase produces one ledger expense and one inventory change. Manual gear entry costs nothing.     |
| 04.9a | [Printed spell table review with the DM](architecture/character-rules.md) | Compare typed corrections or a physical-book photo before implementing spell selection.               |
| 04.9  | [Magic](architecture/character-magic.md)                                  | Expend one prepared copy while preserving the spellbook.                                              |
| 04.10 | [XP, levels and training](architecture/experience-training.md)            | Handle the cap, immediate DM approval, availability, nonrefundable fees, waivers and completion once. |
| 04.11 | [Conditions](architecture/conditions.md)                                  | Show an effect starting and expiring without changing a permanent score.                              |
| 04.12 | [DM review and edit policy](architecture/sheet-review.md)                 | A stale review cannot certify a newer change. Player views omit private information.                  |
| 04.13 | [Interactive and printable sheets](architecture/printable-sheets.md)      | Both views agree on current values and adjustments.                                                   |
| 04.14 | [Integration and performance](architecture/character-integration.md)      | Repeat the two-profile, 500-character, concurrent-save and recovery checks with complete sheets.      |

## Campaign decisions

- Keep initial registration short. Players can add gear and other details as they become relevant. The portrait is optional.
- Require all six ability scores when creating a character. Include Strength, Intelligence, Wisdom, Dexterity, Constitution and Charisma. Omit Comeliness (CMS), its associated adjustments and Honor.
- Players enter the adjusted values from their paper sheets. Adding a race later must never apply the adjustments twice. Include all applicable player-visible adjustments on the printable sheet.
- Enforce the First Edition race and class requirements, combinations and level limits unless the DM explicitly grants an exception. Keep records with missing information intact and explain which check is pending.
- Block access to map adventures for an incomplete character. Every notice about an incomplete sheet must name the character and list exactly what is missing.
- Use weapon proficiencies and secondary skills. Omit nonweapon proficiencies. Keep secondary skills separate from weapon training.
- Use the applicable Dungeon Masters Guide attack table for THAC0 and target AC lookups. Fighters, Paladins and Rangers improve THAC0 by one per level from 20 at level 1 to 4 at level 17. Retain 4 thereafter. Keep weapon and situational adjustments identifiable.
- Use the [weapon card](architecture/first-edition.md#weapon-versus-armor) by armor type. The DM can designate an equivalent for armor-like protection. Players can look up the weapon adjustment against that type without knowing the target's effective AC. Keep the adjustment off when no qualifying protection applies.
- Defer psionics for later development. Leave them out of registration and readiness requirements.
- Preserve existing characters and their connections to wallets, journals, holdings, retainers and forces.
- Players can increase or decrease their own XP and level. Removing XP below the minimum for the current level automatically lowers that level.
- Each class has its own XP cap and requires its own training. Notify the player which class reached its cap. Stop that class's XP gain until training completes. A capped class loses its share of later awards.
- A training request notifies the DM. The DM sets the completion day and sends a bill on approval. Training starts immediately on approval, before payment of the new bill. The character is unavailable for play and cannot lose XP during training.
- Players can cancel their character's active training. Warn them before cancellation that any training fees already paid will not be refunded. Require a separate confirmation before making changes.
- Canceling training leaves the full unpaid balance due. Before the character can begin another training session, all earlier training bills must be paid in full or canceled by the DM.
- The DM can cancel a training bill independently of training, including when the trainer accepts a task in place of payment.

## Minimum for character creation

Collect **name, class, level and all six ability scores** in one short form. Show an optional exceptional Strength field at Strength 18. Default the level to 1 and let the player change it. Use the signed-in player as the owner. A DM selects the owner explicitly. Allow additional classes and their levels where applicable.

After creation, the player can select the character, open the wallet and write journal entries. Offer a single optional **Continue sheet** action. Returning players can resume at any time. Existing characters start with their saved information and retain their IDs.

## Map adventure access

Check the selected character individually, including characters created before Step 04. A player with one incomplete character can still use another complete character for map adventures. Keep the character sheet, wallet, journal and messages available so the player can finish the sheet and read instructions.

### Proposed completion checklist

Require the creation fields plus **race, alignment, current HP, maximum HP and current AC** for map adventures. Allow a player to record AC without entering a full equipment list. Show calculated values such as THAC0 and saving throws without asking the player to reenter them. Leave the portrait, gear, XP and background optional for this check. DM verification and adventure availability are separate decisions.

### Player messages and enforcement

- Use the same list of missing fields on the roster, in messages, on the sheet and at the map adventure entrance. For example, **Aldric can’t enter map adventures yet. Add race, maximum HP and AC.** Offer a shortcut to the first missing field on Aldric’s sheet. If a value is invalid, explain how to correct it.
- Update the list after each confirmed save. When the last required value is saved, clear the incomplete status and let the player return to the adventure without signing in again. Opening a message or returning to the sheet should show the current list.
- Check the saved character on the server for map adventure access and actions, including direct links and requests from an already open screen. Return the missing field names to the authorized player. If the sheet cannot be checked, explain the connection or save problem separately.
- Test a new character, an older partial record, switching between complete and incomplete characters, a direct link and a pending save. Verify that entering the final field clears the restriction and leaving optional fields blank never triggers it. A recorded zero for HP or AC counts as a value. Any rule about being able to act at zero HP belongs to gameplay.

## Proposed timing for the remaining fields

| When                                 | Details                                                                                                                                                                                                                |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Before using the sheet at the table  | Recommend race, alignment, current and maximum HP, and current AC. Derive base THAC0 and saving throws as the necessary inputs become available.                                                                       |
| When a feature first matters         | Add weapons, armor, ammunition, weapon proficiencies, secondary skills, racial and class abilities, languages, senses, spells, conditions and special defenses. Show spell preparation only for applicable characters. |
| As possessions change                | Track equipment, where it is kept, what is equipped, supplies, valuables, encumbrance and movement. Count carried items and carried coins once. Read money from the wallet.                                            |
| During advancement and campaign play | Record XP and training by class, titles, affiliations, commitments and location. Link related campaign records when available.                                                                                         |
| At the player's discretion           | Add a portrait, appearance, personal history, family and other descriptive details.                                                                                                                                    |

## Proposed behavior for partial sheets

- Let a player enter the current AC from a paper sheet before entering equipment. When armor is recorded, show any difference between the entered and calculated AC for review. Avoid applying the same adjustment twice.
- Distinguish unknown values from zero. Blank HP does not mean the character has been reduced to zero HP. An unfinished equipment list cannot establish the character's full carried weight.
- For existing characters, keep all saved values and ask only for the missing fields. Leave dependent calculations blank until the inputs are available.
- Track DM verification separately from creation and sheet completion. Keep optional fields out of completion requirements. Decide which actions need verification when defining DM permissions.

## Experience and training

### Player controls and level loss

Keep **Add XP**, **Remove XP** and **Adjust level** together on the sheet. Show each class's level, XP, minimum XP for this level and progress toward training. Enter an earned award once for the character. Preview the allocation and any lost XP before confirming. Keep corrections class-specific and record who changed what and when.

Outside training, **Remove XP** compares the new total with the minimum for the current level in that class's progression table. Exactly the minimum keeps the level. Even one point below it triggers a decrease. If the loss crosses several thresholds, reduce the character to the highest lower level supported by the remaining XP. Leave other classes unchanged.

Safeguards in the local app

- Preview the new XP and level together before confirming a loss. Save both changes together and recalculate level-dependent statistics, including attack rolls and saving throws. Preserve DM adjustments. A retry must never deduct the XP twice.
- Keep a normal player character at level 1 or higher and disallow negative XP. Treat an unrecorded XP total as unknown. Ask for the starting total before applying a change.
- Keep direct level adjustments available for corrections. Show any mismatch with recorded XP and avoid silently changing XP. A manual level change does not create a bill.

### Multiclass XP and training

Divide each XP award by the total number of simultaneous classes, including capped classes. **Round down** to whole XP per class and discard the remainder. Then apply each class's limit. A capped class loses its share. Never redistribute lost XP, carry it forward or award it retroactively. A class that reaches its book level limit cannot train beyond it without DM approval.

For example, 101 XP split between two classes gives each 50 XP, with 1 XP lost. For three classes, 100 XP gives each 33 XP, with 1 XP lost. If one of those three classes is capped, the other two still get 33 XP each. The total loss is 34 XP, including the remainder.

| Fighter / Thief receiving 600 XP | Fighter gains | Thief gains | XP lost |
| -------------------------------- | ------------: | ----------: | ------: |
| Both have room for their shares  |           300 |         300 |       0 |
| Fighter capped                   |             0 |         300 |     300 |
| Thief capped                     |           300 |           0 |     300 |
| Both capped                      |             0 |           0 |     600 |

| Fighter / Magic-User / Thief receiving 600 XP | Fighter gains | Magic-User gains | Thief gains | XP lost |
| --------------------------------------------- | ------------: | ---------------: | ----------: | ------: |
| All three have room for their shares          |           200 |              200 |         200 |       0 |
| Fighter capped                                |             0 |              200 |         200 |     200 |
| Fighter and magic-user capped                 |             0 |                0 |         200 |     400 |
| All three capped                              |             0 |                0 |           0 |     600 |

Each class follows the single-class training procedure when eligible. Completing fighter training advances only the fighter class. A capped thief remains capped until thief training is completed. The character's availability and outstanding bills still apply across all classes. Distinguish simultaneous multiclass progression from a character who changed professions.

### XP cap and availability

Reaching a cap stops XP gain for the affected class. Training makes the whole character unavailable for play. Neither restriction affects the player's other characters.

| State                                                         | XP gain                                                                  | Availability for play                                         |
| ------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------- |
| Below the cap, no training restriction                        | Allowed up to the cap                                                    | Subject to other commitments                                  |
| Cap reached, including while waiting for the DM               | Capped shares lost. Other classes retain only their own shares.          | Available until training starts, subject to other commitments |
| In training from DM approval until completion or cancellation | Blocked at the cap                                                       | Unavailable for map adventures, other adventures and game day |
| Training canceled                                             | Any existing XP cap remains in force                                     | Training restriction cleared. Recheck other commitments.      |
| Training completed and new level applied                      | Only the trained class clears its training cap. Recheck its level limit. | Training restriction cleared. Recheck other commitments.      |

Enforce the cap on the server for every source of XP. Show the player the amount accepted and any excess when an award crosses the cap. Do not bank excess XP, queue blocked awards for later or replay them after training. Do not clear a recorded cap because the player requested training, paid a bill, changed a level manually or reloaded the app.

During training, disable **Remove XP** and explain when it becomes available again. Reject any deduction on the server, including a stale request from another device. Leave XP, level and training unchanged. Never queue a rejected deduction for later.

Show **In training** and the completion day on the roster and in adventure availability checks. Explain why the character cannot join an activity and when that restriction ends. Keep the sheet, messages, journal and wallet accessible, including the training bill. Check availability again on the server when a player tries to commit the character. Report all applicable restrictions, including missing sheet fields.

### Training flow

1. When an XP award reaches or crosses the configured cap, notify the player once for that crossing. Name the character, class and level, show the XP total and offer **Request training** when eligible. Track eligibility and the cap separately. Reaching the cap does not automatically grant a level.
2. A request creates a persistent DM notification with the character, class, current and requested levels, and XP. Allow one outstanding request per character, class and target level.
3. The DM can decline with a reason or enter a completion date, training fee and payee and choose **Approve and send bill**. Check current eligibility, commitments and outstanding earlier training bills before approval. At approval, start training, mark the character unavailable, protect XP from deductions and issue one linked [wallet obligation](step-02.md). The player's notice confirms that training has started and shows the completion day, fee and bill link. Retrying approval must preserve the original start and issue no duplicate bill.
4. Track payment separately in the wallet. A balance can remain outstanding after the scheduled completion day. It prevents subsequent training without delaying the session already approved.
5. Use the [server scheduler](architecture/server-time.md) to check the approved completion day in the campaign time zone, including after a restart. Check the approved target against the current level before advancing. Apply the new level, mark training complete, restore XP adjustments and clear the training restriction in one transaction. Notify both parties once.

Use simple in-app notifications in Step 04. Reuse the same requests in the Step 05 inbox and Step 06 DM controls. The DM can choose a PC trainer’s purse or remove the paid amount from play. A fee of zero creates no debt.

### Outstanding training bills

Check prior training bills for the selected character across all classes and trainers. If a balance remains, show the amount and a link to each unpaid bill to the player and DM. Recheck the balance on the server when approving training. An unrelated debt or another character's bill does not affect eligibility. Paying or canceling the last outstanding bill clears this restriction. A new session still needs DM approval.

Wallet behavior

- Record the fee as an obligation when training begins. Do not collect coins automatically. A player cannot dismiss the charge by declining an ordinary payment request or canceling training. Keep ordinary wallet requests unchanged.
- Give the DM a separate **Cancel training bill** action on the linked bill, including after training ends. Show the fee, amount paid and outstanding amount. Allow a reason such as **Task for trainer** and an optional note describing the arrangement. The DM decides when to accept the task in lieu of payment.
- On confirmation, release only the outstanding balance. Retain the original fee, actual payments, amount waived, DM, date and reason. Notify the player. Never record a fictitious transfer, reverse a past payment, cancel a training session or grant a level through this action.
- A player offering a task does not clear the bill. Only a confirmed DM decision or full payment clears it. Check the current balance again before releasing it so a concurrent payment cannot be counted twice.

### Canceling active training

**Cancel training** opens a warning. Show the character, class, target level, amount paid and any remaining balance from the linked bill. Explain the effect on advancement and the XP cap. For a partially paid example:

> **Cancel Aldric’s training for Fighter level 6?**
>
> **The 200 GP you’ve paid is nonrefundable.** You’ll still owe 300 GP. Aldric can’t start another training session until you pay the balance or the DM cancels the bill.
>
> Aldric will stay at Fighter level 5 and can’t earn more Fighter XP until he completes Fighter training.
>
> **Keep training** · **Confirm cancellation**

Use the actual amount paid, including partial payments. If nothing has been paid, say so. Show the remaining balance warning only when money is owed. A bill already canceled by the DM stays canceled. Only show the XP cap warning when it applies. Closing the warning or choosing **Keep training** leaves the training and bill unchanged.

After confirmation

- End training immediately, clear its availability restriction and notify the DM. Leave the character's current level, XP and any existing XP cap intact. Allow a new training request if eligible.
- Preserve the bill, payment history and cancellation record. Never issue a refund, reverse a payment or create an extra charge for cancellation.
- Recheck ownership, training status and the bill before committing. If a payment changed the amounts, show a fresh warning. If training finished first, report completion. A canceled training record must never grant a level, including after a server restart or a repeated request.

### Threshold and correction decisions

- The DM confirmed that XP stops at the next level’s minimum. Discard all excess from the crossing award.
- A class correction withdraws its pending request. Check the preview and submit a new request if still eligible. A manual level adjustment preserves the training cap.

### Checks for implementation

Use the selected class's actual thresholds. Test exactly the current minimum, one XP below, and a loss spanning multiple levels. Test every combination of capped classes for both two-class and triple-class awards. Include awards with a remainder and awards smaller than the class count. Verify that credited and lost XP add up to the original award. Check exact and excess awards, concurrent awards, retries after training, a manual level change and a restart after the scheduled date. Verify that approval starts training with an unpaid bill, repeat approval issues no duplicate bill and a deduction during training leaves XP intact. Check that the trainee cannot join an adventure, another character can play, and only fresh awards count after completion.

Test dismissing the warning, confirming with a fully paid, partially paid or unpaid bill, a payment arriving while the warning is open, double confirmation and cancellation racing the scheduled completion. Verify no refunds, duplicate bills or advancement after cancellation.

Verify that a prior balance blocks new training after completion or cancellation. Test partial payment, full payment, a task accepted by the DM, multiple unpaid bills, another character on the same account and simultaneous payment and DM cancellation. A player cannot waive their own fee. Confirm that canceling a bill preserves active training and its completion date.

These are planning notes. The campaign decisions above are confirmed. See [rulings and proposed defaults](architecture/first-edition.md#rulings-and-proposed-defaults) for the remaining choices.
