# 04.12 · DM review and edit policy

## Reviewing changes

Each save takes effect immediately. A player can edit the same field repeatedly while a review or correction is outstanding. The DM gets one grouped notification for the character and can see every saved change. A draft on a device only generates a notice once saved to the database. The client retries a basic sheet save once if a single DM review is the only intervening revision. Competing edits still require reconciliation.

On **DM Home**, use [Needs your decision](reviews-advancement.md) to handle grouped edits or track outstanding corrections. For a history of individual saves, open **Player Management** (Players on a phone) or **Characters** as the DM. **Sheet changes** shows the number of pending saves and the latest player activity. It refreshes every five seconds while visible and when the window regains focus. **View** shows pending edits. **Show all activity** includes decisions already handled. Pages contain up to 20 events. Use **Open sheet** to inspect the character without switching your running character.

On the saved sheet choose **Review changes**. On DM Home, open the corresponding sheet review in **Needs your decision**. Read the entries and load any older outstanding changes before submitting. **Mark reviewed** clears the request silently. **Request correction** requires a message and sends that message to the player. The optional private note is for the DM alone. Review text is saved only on submission. The player sees the last message on the character sheet. Another edit keeps a correction open for DM follow-up. Earlier reviews remain in the history.

The queue starts with player saves made after local migration 0032. It covers registration, identity, permanent scores and paper lists, class and XP changes, training actions, inventory including purchases, spells and conditions. It omits local drafts, reads, DM edits and imported history. A save that changes both XP and the sheet appears once.

Players retain their existing editing permissions. An outstanding notification or correction alone does not block map adventures. Missing fields, unresolved rule conflicts, active DM restrictions and commitments still do. Marking a sheet reviewed does not grant a rule exception, change XP, authorize training, move money or clear an unrelated character's alerts.

## Campaign Bot

The [OpenAPI description](campaign-bot.openapi.json) defines two sheet review operations and an [approved event feed](campaign-bot.md). The development Worker listens only on this PC at `http://127.0.0.1:8788`. A remote computer cannot use this loopback address. Keep the fork isolated. Step 07 covers the actual connection to a separately authorized hosted service.

The Worker requires [server pairing](campaign-bot-connection.md) through `CAMPAIGN_BOT_DM_ID`, a server-only `CAMPAIGN_BOT_KEY` and the single DM grant under **DM Home → Administration → Campaign Bot**. Migration 0047 starts with permission off even if a key already exists. The grant covers only the approved event feed and sheet notification triage. It grants no player login, sheet update, rule exception, training, wallet or general DM access. Keep the key out of browser settings, client bundles, chat, request URLs and the OpenAPI file.

1. Send an authenticated POST to `/campaign-bot/changes` with the JSON body `{}`. Use the `Authorization` header with the Bearer scheme. A standalone software client can poll every five seconds while connected. For Grok Bot, use the [07.1 delivery proposal](campaign-bot-audit.md) to avoid a routine run for each check. A read leaves work queued. Each batch returns up to 20 outstanding items, oldest first.
2. For each entry, copy `grantRevision`, `id`, `through` and `sheetRevision` unchanged to a POST to `/campaign-bot/review`. Set `result` to the returned `suggested` value. A routine change can also be escalated by choosing `flag`. Poll again immediately after processing a full batch.
3. Retry a lost response with the identical request. For a conflict, fetch the queue again and reassess. On an authorization failure check the key or DM-only rule. Back off when the service is unavailable. No notification is lost if the bot is offline.
4. The sheet notification endpoint returns event numbers, section, summary labels and the rule outcome. It omits player names, character names, free text, private notes, credentials and balances. The separate event feed includes approved character names and outcomes. The server validates the character rules again before accepting a clear. Book-rule conflicts, unresolved corrections and training requests are flagged for the DM. A later routine save cannot erase an earlier flag.

The local app records each change immediately. It makes no outbound call to Campaign Bot. [Automatic reviews](campaign-bot-reviews.md) run after a simulated wake-up in disposable tests. The API-enabled indicator reports whether the key and permission are both present. It cannot tell whether the external app is running.

## Persistence and recovery

[Migration 0032](../../worker/migrations/0032_sheet_reviews.sql) captures committed changes in append-only activity records. A review records the exact permanent revision and the last activity ID for this character. An intervening inventory, condition or spell change also invalidates a stale decision. The DM's review, notes, receipt and sheet revision commit together. The receipt omits note text. Its request hash allows restore verification to detect altered notes. Campaign Bot records a separate notification decision and cannot approve a permanent sheet.

Run `npm.cmd run d1:test -- -t 04[.]12` for the API and recovery checks. The integration suite uses separate DM and player browser profiles and a disposable campaign. The API tests use an independent synthetic key.
