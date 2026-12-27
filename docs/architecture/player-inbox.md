# 05.4 · Player inbox

Choose **Inbox** in the top bar, or the envelope on a phone. You can open it as soon as you sign in. The badge counts unread, unarchived deliveries for the whole account. The character filter only changes the list. It never selects a different character.

## Reading mail

- Select **Inbox**, **Sent** or **Archived** and optionally choose one of your own characters. Choose **All characters** to include mail addressed to the account. The DM can read correspondence addressed to the DM or their NPCs. The DM’s full roster is unavailable as an inbox filter.
- Choose a subject to see the conversation. The selected message is highlighted. On phones, use the back arrow to return to the list. Use **Older** and **Newer** to page through up to 20 entries at a time. When the selected letter predates the first page, **Show latest messages** jumps back to the most recent entries.
- **Mark read** and **Mark unread** change one delivery. Opening a message or conversation leaves every read flag unchanged. **Archive** removes one delivery from the inbox and unread total. **Restore** returns it with the same read status. A message still appears in its conversation when archived.
- The refresh button checks the server. If another device changed the same message first, check the refreshed status before trying again. Close the inbox with the close button, Escape or a click on the backdrop.

## Implementation

[InboxButton](../../src/components/InboxButton.tsx) loads after sign-in. The existing visible-page refresh cycle checks the account count every 30 seconds, even before character selection. Returning to the app or reconnecting rechecks mail. The [inbox](../../src/components/Inbox.tsx) loads when opened. It requests message bodies only for a selected conversation. The [API](messaging-api.md) enforces membership and validates delivery versions.

Mail stays in memory only while browsing. The dialog mounts above the current page, so closing it preserves the running character, wallet, page position and unsaved changes. Existing automatic saves still work. Messages render as plain text. Session and access checks discard stale responses. No new database migration or external notification is required.

## Local testing

Run `node scripts/integration/preview-inbox.mjs`. It builds a temporary copy and prints a local URL. Choose **Quick Login as Player** or **Quick Login as DM**. Use **Sign out** to switch roles. The disposable campaign includes three unread letters or announcements, three [campaign notices](campaign-notices.md), two player characters, a conversation and archived mail. Stopping it discards these records. It does not use the regular development database.

Run `npm.cmd test -- playerInbox backgroundWorkflow staleResponses mailApi` for state, access, retry and paging checks. Run `npm.cmd run test:integration` for the separate synthetic campaign and the [browser checks](../../scripts/integration/inbox.mjs), including simultaneous device updates, an unsaved sheet edit, focus and navigation.

See [correspondence and announcements](correspondence.md) for writing letters, replying privately and reviewing a DM announcement. Use the original gameplay screens for decisions until 05.7.
