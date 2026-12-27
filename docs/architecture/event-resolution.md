# 06.8 · Event resolution

## Send a ruling

On **DM Home**, open **Needs your decision**. Choose **New event** or open an existing answer or scouting report.

1. Choose the affected character for a new event. Give the event a shared title that everyone involved can see. Keep hidden information in the situation or DM notes.
2. Write the character’s outcome. Optionally request payment, adjust HP or XP, or both. Use **Add another character** to give a second PC their own outcome. A character can appear only once.
3. **Save draft** keeps the event private. **Review ruling** shows the outcomes, requests and calculated changes. If anything looks wrong, return to editing.
4. **Confirm and notify** applies the reviewed sheet changes and queues each character’s own result in the inbox. Every participant sees the shared title. Other outcomes, responses, the situation and DM notes stay private. The DM can reopen the result under **Published rulings**.

A bill leaves the balance unchanged until the player confirms payment from the affected character’s purse or an owned treasury. Existing balance checks and destination rules apply. The DM can choose a receiving purse or remove the payment from play.

## Sheet changes

- **Heal** and **Damage** change recorded current HP. Enter current and maximum HP on the sheet first. Healing above the saved maximum is rejected. Temporary modifiers stay separate.
- **Award XP** follows the normal progression rules, including multiclass division, rounding down, training and caps. The preview reports discarded XP. **Remove XP** targets one class and can reduce its level. Check the preview before confirming.
- Scheduling is available for messages and bills. A scheduled or repeating outcome cannot change a sheet. Each occurrence sends separate results and bills. The scheduler checks every recipient and payment destination before releasing the group.
- A question with choices goes to one character. When the player answers, the DM can include other characters in the ruling without sharing the original response.

## Scouting

A completed or failed mission with a saved scouting notice appears once for follow-up, including after downtime. Review the report and send a ruling if there are consequences. Otherwise, leave the outcome blank and use **Close privately** and **Confirm private closure**. This saves the DM’s notes and clears the follow-up without a second message, bill or sheet change. It leaves the player’s report, read status and map discovery alone.

## Local implementation

Migration `0044_event_resolution.sql` associates additional outcomes with the exact event revision and stores each effect with the confirmed preview and its sheet or progression commands. Existing rulings remain readable. The DM queue derives scouting follow-ups from stored reports. No second mission timer is needed.

The DM-only `rulings.preview` reads saved revisions. On confirmation, `rulings.save` recalculates each preview and checks ownership, accounts and event state. All outcomes, sheet changes, payment requests and notification records commit together. If a reviewed sheet changed, review again. A retry with the same command and content returns the original result. The backup verifier checks the new relationships and still accepts older exports.

Regression coverage includes the Worker tests in `worker/tests/d1.test.ts`, the browser workflow in `scripts/integration/rulings.mjs` and the scouting restart scenario in `scripts/integration/check.mjs`. Use synthetic local campaigns only.
