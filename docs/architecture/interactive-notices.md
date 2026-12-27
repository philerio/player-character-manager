# 05.7 · Interactive notifications

Open the envelope and choose a campaign notice. The message at the top records what happened. **Current status** shows the linked record as of the last check. Choose **Refresh status** to check again after an action on another device. A settled or withdrawn request keeps its original text. The current status explains why there is no longer a payment button.

The inbox works before selecting a character. Actions use the character on the message. They leave the character you are running, your sheet draft, the read flag and the archive flag alone.

## Available actions

- **Payment requests.** Approve or decline. Accepting a debt moves no coins. Use **Pay** to check the purse or a permitted treasury, choose exact coins, review the payment and confirm. Partial payments leave a balance. Scheduling and cancellation follow the wallet's rules. An eligible creditor can forgive an ordinary balance.
- **Experience.** A cap notice checks current eligibility for each class. Request training for an eligible class. An old cap message cannot bypass current level limits.
- **Training.** The DM can approve the original request with a completion day and choose a trainer's purse, removal from play or a free course. A decline needs a reason. The student can pay the bill or cancel the course after a warning. Paid fees stay paid. Outstanding training balances still block another approval until paid or waived by the DM.
- **Sheet reviews.** The DM opens the grouped changes, checks all pages, then marks the changes reviewed or requests a correction. Private notes stay with the DM. A later group of changes has its own notice. Players can edit the same field repeatedly while the notice or correction is open.
- **Scouting.** Check whether the report awaits review, was viewed or was dismissed. Open it in Territories to see the result. Routine receipts, conditions, orders and development updates remain informational.

## Access and retries

[mail.notice](../../worker/noticeStatus.ts) accepts only a message ID and thread ID from the signed-in recipient. It joins a delivered message to the authorized event, verifies the stored source and checks access again at the end of the request. The client never chooses a target by subject or supplies a source to the lookup. An archived notice uses the same checks. A DM's authority over game records does not grant access to a player's mail.

The [inbox](../../src/components/NoticeActions.tsx) loads actions on demand. Wallet reads use `finance.snapshot`, which neither creates a purse nor runs collections. The existing `finance.obligation`, `progress.change` and `sheet.review` commands check current access, record versions and retry receipts. If a decision is uncertain, refresh its status before proceeding. A course and bill retain independent histories. The grouped review checks the activity covered by the decision.

No new migration, background timer or external delivery is required. The client and Worker use the existing local database through migration 0034.

## Local checks

- `node scripts/integration/preview-inbox.mjs` builds the disposable preview. Choose **Quick Login as Player**. Both practice purses start with 30 gp. Try the 3 gp request for Zelda and the 10 gp training bill for Test player. To try a DM decision, cancel the course, use the XP notice to request training again, sign out and choose **Quick Login as DM**. Waive the remaining fee from the cancellation notice or pay it as the student before approval.
- `node scripts/integration/preview-inbox.mjs --check` exercises these controls on a phone-sized player view and a desktop DM view. A second session pays Zelda's bill while the first is running a different character and has the payment confirmation open. The test verifies the single debit and preserved selection before discarding the temporary campaign.
- `npm.cmd run d1:test -- -t 05.7` checks the linked records, access changes, stale revisions, transfers, training, review groups and scouting privacy. `npm.cmd test -- mailApi playerInbox` checks client validation and navigation.
