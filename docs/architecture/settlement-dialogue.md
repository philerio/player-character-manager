# 08.17 · NPC dialogue and service requests

## At the table

1. On **DM Home → Settlements & places**, choose an existing place or create one. In **Panorama & services**, turn on **Open to visitors** and review the entries. Save the directory record. A new local symbol also needs publication on the local map. The visitor must know the settlement.
2. As a player, visit with the character who is there. Choose **Talk** next to a person or open establishment. Select **Speak** or **Request a service**, type the exact words and send. Opening a chat without sending creates no request. To buy equipment in person, use **Shop** at a provisioner, **Mounts & supplies** at stables or **Purchase** at a smith, temple or accessible thieves’ guild. Browsing the inventory is free. [Review and confirm](provisioner.md) before spending carried coins.
3. On **DM Home → Needs your decision**, select the request. **Active chats** beside Inbox also opens the conversation. The transcript shows the PC, settlement, establishment and campaign-local date and time. A linked proprietor is a DM reference. A DM can reply, ask for details, defer to the table, or resolve and close. Review the latter three before sending. An optional note saved with a message is visible only to the DM who wrote it.
4. The next player message brings the conversation back to the decision queue. Either party can continue an existing exchange after departure from **Active chats**, including during travel. Either can end it unless the player has started library research that still needs a result. **History** keeps closed conversations available to read. A new visit is required to speak again from elsewhere.

The chat badge counts conversations with unread activity, including an unread final response in History. Viewing a conversation marks the displayed revision seen on that login. The Inbox has separate read controls and receives no duplicate messages. Delivery commits immediately. A visible chat checks for replies about every 1.6 seconds. The DM badge and active chat badges refresh about every three seconds. Hidden tabs pause until visible.

Sending a service request by itself has no automatic consequences. A promise of payment or a request for training does not initiate a bill, debit a purse, recruit soldiers, start training, reveal a rumor or advance campaign time. Use the existing game controls for mechanical effects. Administrative history records DM handling with the place and reference. Dialogue text and notes stay out of that history and the approved campaign log.

## Proprietor profiles

Select the establishment in **Panorama & services** and expand **Private NPC bio**. **Name shown to players** is the only public field from the bio. Enter a name or alias, or leave it blank to show just the establishment. An NPC link is optional and stays private. Different establishments can keep separate profiles even for the same NPC. The separate **Description for visitors** field is public.

DM Home identifies the PC, establishment, settlement, regional hex, optional subhex and contact. **View bio** opens the profile inside the DM chat. It uses the directory revision from the start of the exchange, so later moves or edits cannot change the identity of a speaker mid-conversation. Player visits, ongoing conversations and history exclude the NPC link, age, tendencies, short description and private notes at the API boundary.

An authorized personal Campaign Bot can use the `thread` from a chat decision as `recordId` with `lookupCampaign` topic `proprietor`. This returns the same location, contact and profile. It excludes message text and referee notes. The lookup is separate from sending replies in 08.18.

## Service defaults

Opening a previously unconfigured settlement to visitors starts it with the defaults below. **Add preset** fills in missing types without replacing DM edits. The size of a typed settlement takes precedence over the illustration. The generic printed Settlement type uses its scene. Keeps and castles keep their individual presets.

| Size              | Services added at this size                                                  |
| ----------------- | ---------------------------------------------------------------------------- |
| Dwelling or thorp | Ask the locals. All supplies require a ruling. There is no automatic shop.   |
| Hamlet            | Provisioner                                                                  |
| Village           | Inn, tavern, blacksmith, stables                                             |
| Town              | Armorer, weaponsmith, recruitment, training, temple, moneychanger, guildhall |
| City              | Magical services, library, noble residence                                   |

Each larger size from hamlet up includes the services of smaller settlements. **Blacksmith** uses the existing Smithy type. Keeps and castles have noble residences. Castles also have temples. Configure [wound spells](../step-10.md#temple-services-and-magical-delivery) per temple. Existing service lists stay intact. Thief restrictions, selected audiences and closure status still apply.

## Library research

From the [10.12h service menu](../step-10.md#guildhalls-libraries-and-noble-audiences), a request begins in the establishment's existing chat. The DM can quote and revise a fee and number of days in a library thread. Only the player who owns the character can accept or decline. A competing revision invalidates the old offer. Closing an unaccepted offer spends nothing.

Each open offer or study uses one `library-research` entry in `records`, keyed by thread. Acceptance rechecks the original visit, current library access, speaker, character availability and carried purse. The payment, research timer, chat line and command receipt commit together. Active research blocks new journeys, including party departures and teleportation. The shared movement check compares the deadline at read time and again inside the transaction. Existing chat messages, sheet access and the DM's placement tools remain available.

When the agreed interval expires, the map releases the PC without waiting for a background job. The result stays in **Needs your decision** across follow-up messages until a DM sends the findings or resolves the chat with an answer. This removes the pending entry and leaves the transcript and ledger intact. The ordinary request and reply paths cannot start a paid stay.

Run `node scripts/integration/world-requests.mjs --screens` after building the client to check the phone layouts, DM and player chats, ordinary letter choices, failed payments, recovery and travel restrictions with disposable records.

## Data, access and recovery

- Migration 0060 adds immutable dialogue lines with a unique thread and revision pair, plus read positions for each viewer. The original site revision, service identifier, owner, PC, visit and campaign time zone are retained. Renaming an establishment cannot redirect a pending reply.
- The first **chat.read** and **chat.send** use the current visit, the server-filtered establishment list and the selected character. The same visibility and location conditions are checked within the database transaction. An existing thread permits follow-up messages only for its original owner and PC or a DM. This permission never opens a remote settlement or its shop. Reassignment cuts off the earlier conversation.
- **chat.list** serves badge totals and pages of 12 conversations, **chat.read** pages 30 lines at a time and **chat.seen** advances a viewer’s read position monotonically. **chat.send** uses command receipts. A duplicate send returns the original receipt and competing sends for the same previous revision cannot both commit. A DM who already answered can add details. A second DM cannot answer the same turn.
- For an older development database, create and verify a local backup before running `npm.cmd run d1:migrate:local`. A code rollback can leave the additive tables in place. Keep a verified copy of later activity before any database restore. Follow [backup and recovery](../d1-recovery.md) and use a separate disposable database for rehearsal.
- For the disposable fixture, run `npm.cmd run d1:test -- -t 08[.]17`, `npm.cmd run build` and `node scripts/integration/world-settlement.mjs --screens`. The two-session test covers a player and DM, two taverns, the named contact, the private bio, three smith inventories, a remote follow-up and closed history. Screenshots are under `.wrangler/world-settlement/`. Browser emulation leaves physical phone verification for 08.19.

## Local verification

The 08.17 build passed 445 UI and shared tests, 405 Worker tests, 21 backup tests, five local safety checks, both TypeScript checks and the startup budget. Two browser sessions verified player and DM privacy, continuing after departure, smith stock and chat history. The local backup was verified through a disposable restore. The browser fixture also restored all 96 tables. Synthetic examples are saved in the workspace outputs as `08.17-services-phone.png`, `08.17-smith-phone.png`, `08.17-dialogue-phone.png` and `08.17-proprietor-dm.png`.

[08.18](campaign-bot-world.md) adds authorized Campaign Bot participation, conversation history and direct replies. The local fork remains disconnected. [10.13](../step-10.md#custom-order-conversations) shares Active chats, unread badges and history with freeform land orders. Each order has a separate transcript tied to the original character, player and controlled parcel. It grants no remote NPC access. The DM or authorized assistant can finish it with a written ruling.
