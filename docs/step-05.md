# 05 · Messaging and notifications

## 05.1 · Messaging and notification audit complete locally

The [audit](architecture/messaging.md) maps current message sources, recipient access, delivery and recovery. Training, bills and sheet reviews already have independent histories. The app needs conversations and per-recipient read state. Opening an inbox item must preserve the running character and leave payments, reviews and map reveals to explicit actions.

## 05.2 · Communication database architecture complete locally

[Migration 0033 and the storage helpers](architecture/communication-storage.md) keep one copy of each letter, announcement or notice and independent delivery, read and archive state for each recipient. Access follows the login and current authority over the participating identity. Existing campaign records remain in place. There is no visible inbox or external delivery yet.

## 05.3 · Messaging API and permissions complete locally

The [messaging API](architecture/messaging-api.md) supports an account inbox, sent and archived messages, conversation history, private letters, replies and DM announcements. First contact uses an exact character name. Active ownership and participation are checked before private mail is returned. Reading and changing delivery state are separate operations.

## 05.4 · Player inbox complete locally

The [player inbox](architecture/player-inbox.md) is available from the top bar before or after choosing a character. It keeps the running character and drafts in place while browsing conversation history. The envelope shows the total unread count across characters. Players can filter by character and switch between received, sent and archived messages.

## 05.5 · Correspondence and announcements complete locally

[Write letters and announcements](architecture/correspondence.md) from the inbox. Players can address the DM or verify an exact character name. The DM can review selected recipients or all active players before sending. Announcement replies go privately to the sending DM. Replying leaves read status unchanged.

## 05.6 · Campaign event notifications complete locally

[Campaign notices](architecture/campaign-notices.md) use migration 0034. Saved payments, bills, training, XP caps, sheet review, DM conditions, scouting reports, custom orders and land projects can now reach the inbox. Grouped notices keep the individual game records intact. Reading never settles a bill or reveals a map hex.

## 05.7 · Interactive notifications complete locally

[Interactive notices](architecture/interactive-notices.md) show the original message and the current state. Players can handle bills and training, and the DM can decide requests and review sheet edits without switching the running character. The existing services check permissions and revisions at save time. Reading remains manual.

## 05.8 · NPC correspondence and player decisions complete locally

The [NPC directory](architecture/npc-correspondence.md) lives in the inbox. The DM can write as an NPC, manage contacts independently by character and request a decision. Both sides can find pending requests and see the outcome. The local server uses a fictional six-tab source. No live data flows into this fork.

## 05.8a · Ad hoc NPC identities complete locally

A DM can enter a one-off name directly in **Send as**. Only explicitly choosing a match uses the registered identity. Keep directory results to five at a time. [Sheet maintenance and script setup](architecture/npc-correspondence.md) cover the automatic IDs now active on the six tabs. The local directory still uses fictional NPCs.

## 05.9 · Delivery scheduling complete locally

[Scheduled delivery](architecture/delivery-scheduling.md) lets players and the DM schedule letters and replies. The DM can also schedule NPC correspondence and announcements. Senders can change the time, deliver immediately or cancel while mail is still waiting. Use real-world time until Step 09.

## 05.10 · Notification preferences and phone alerts complete locally

The [inbox bell](architecture/notification-preferences.md) opens account-wide alert choices and a private phone preview for this device. The badge counts all unread inbox mail even when alerts are muted. Both iPhone and Android are in scope for later real-device testing. External delivery remains disconnected.

## 05.11 · Messaging integration and performance complete locally

[Messaging checks](architecture/messaging-integration.md) cover 100,000 announcement deliveries, a 10,000-reply private conversation, conflicting NPC decisions, access changes and recovery into a fresh database. Migration 0039 improves Sent, archive and badge queries. Keep live phone delivery for a separately authorized environment.

Next is **06 · GM command center**. Plan a single place for the DM to see outstanding campaign decisions, inspect their context, act and confirm outcomes. Reuse existing permissions, event histories and notifications. Keep private player correspondence outside the DM view.

## Campaign decisions

- **05.8 includes one-way Google Sheets synchronization for NPCs.** Keep the DM's existing spreadsheet as the directory source. Refresh it periodically, match a stable NPC ID across renames and tab changes, and flag missing rows for DM review instead of deleting history. Keep character knowledge, permission to contact an NPC and correspondence in the app. Never expose DM notes or the full directory to players. Use synthetic fixtures for this disconnected fork. Connecting Drive in chat does not connect the application.

- **Discord remains an accepted way to communicate.** Players can also send correspondence through the app. Prioritize in-world letters over building a second place for casual chat. An app message does not need to be copied to Discord.
- **Players can look up an exact character name.** Return a contact for one unique, active match. Keep the rest of the roster private. No partial matches or suggestions.
- **Reading is explicit.** Opening a message leaves it unread until the player chooses **Mark read**. Archiving hides it from the unread count and preserves the read flag for later restoration.
- **The DM does not want to monitor routine correspondence.** Keep player-to-player letters out of the DM inbox by default. Messages addressed to the DM or an NPC the DM plays still reach the DM. The DM has not requested blanket access to private conversations.
- **The DM can speak as an NPC.** Show the NPC’s name, title and optional portrait. Let the player reply to that identity in the same conversation.
- **Phone alerts while the app is closed are desirable.** Plan them as an optional feature. The in-app inbox must work without phone notification permission. Keep external delivery and Campaign Bot disconnected in the local fork.

## Proposed direction

Give each login one inbox. Identify the relevant character on each item. Reading a message keeps the running character unchanged. Show unread messages separately from decisions that still need action. A player who reads a bill can return later to pay it.

Use the existing training request, payment obligation or sheet review as the authority for each action. A bill paid through the wallet should show as settled in the inbox. Recheck permissions and current state before accepting a response. Keep private DM notes out of player messages.

Treat campaign announcements and administrative notices separately from in-world letters. Step 09 will define travel time and delivery rules for correspondence. Step 12 can reuse NPC correspondence for sages and diplomacy.

## Proposed sequence

| Step  | Purpose                                                                                               |
| ----- | ----------------------------------------------------------------------------------------------------- |
| 05.1  | Audit existing notices, decisions, recipients and delivery paths. Identify reusable records and gaps. |
| 05.2  | Define conversations, participants, messages and per-recipient read and delivery records.             |
| 05.3  | Define API operations and permissions for reading, sending and replying.                              |
| 05.4  | Build a simple inbox with unread counts, character filters and paginated history. Load it on demand.  |
| 05.5  | Add replies, player correspondence and DM announcements to selected recipients or the campaign.       |
| 05.6  | Connect existing financial, character and campaign events. Group related updates to limit noise.      |
| 05.7  | Let players act on linked requests and see outcomes without duplicating decisions or payments.        |
| 05.8  | Add DM tools for NPC letters, Google Sheets directory sync and requests for player decisions.         |
| 05.8a | Allow typed NPC signatures, short suggestions and automatic IDs in the Sheet.                         |
| 05.9  | Prepare delivery scheduling for future campaign time and travel rules.                                |
| 05.10 | Add notification preferences and assess optional phone alerts.                                        |
| 05.11 | Test privacy, conflicting actions, retries, recovery and performance at campaign scale.               |
