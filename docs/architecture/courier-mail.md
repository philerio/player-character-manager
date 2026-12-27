# 09.10 · Correspondence

## Sending a letter

Open **Inbox → Write letter** and select a permitted NPC contact, or **Reply** in an NPC thread. DMs can write as a directory NPC or sign a single conversation with a name. The delivery selector shows the fee and estimated arrival. **Refresh delivery** checks the current route, prices and services again. The server makes the final check when sending.

| Channel                                  | Delivery                                                        | Charge                     |
| ---------------------------------------- | --------------------------------------------------------------- | -------------------------- |
| PC to PC, direct DM, announcement        | Immediate or the chosen date                                    | None                       |
| Active chat or answer to a formal choice | Immediate                                                       | None                       |
| Foot courier                             | 12″ walker, 27 normal miles per day                             | 1 sp per letter initially  |
| Mounted courier                          | Light horse, 54 normal miles per day                            | 5 sp per letter initially  |
| Magic                                    | Immediate with an open magical service at the sender’s location | 10 gp per letter initially |

An NPC letter that presents a formal choice travels normally. The player's answer is immediate. Active chats keep the place and Eastern campaign date and time of the first line even after the character moves. Availability restrictions still apply.

[Custom order conversations](../step-10.md#custom-order-conversations) use Active chats, including the final ruling. They remain immediate when the owner travels, use no postage and leave the Inbox clear.

## DM controls

Open **Inbox → NPCs → Courier prices** to set whole silver pieces per letter for the campaign. Zero permits free dispatch. The rates apply to future letters. The player pays from the sending character's carried purse when sending, even for a same-hex courier or a later delivery. NPC payments happen off-screen. Canceling a letter does not return the postage.

On an NPC's card, **Courier location** accepts a printed regional hex code. Clearing the field restores matching by exact directory location (printed settlement name, regional code or map ID). This override stays in Campaign Manager across directory syncs. No directory data is written back. An address in a hex with a printed settlement uses that settlement for the NPC's magical services. A PC needs an actual visit with a visible open service. A one-off signature has no verified location.

## Timing and privacy

- The same regional hex means immediate arrival. Otherwise the fastest passable public land route uses the campaign terrain rules, ordinary river crossings and 8 a.m. to 5 p.m. Eastern marching window. The route starts at the sender.
- Without a known route or an endpoint, allow three calendar days at the same Eastern wall time. Across the missing spring hour, use the next hour at the same minute. A mounted service cannot shorten an unknown route.
- The sender sees the timing and cost. Private location text, path and proprietor records stay off the wire to players. An instant or estimated arrival may itself suggest proximity.
- Delivery uses the later of the courier arrival and the chosen date. In **Scheduled**, the sender can cancel or change the date without bypassing travel. A later PC move or price change leaves the original travel calculation intact. A letter stays out of the recipient's Inbox, alerts and reply queue until delivery, which rechecks the original audience. The existing scheduler and mailbox catch-up handle downtime.

## Implementation and recovery

In 10.12d local migration `0080_magical_postage.sql` adds the magic rate and permits paid instant mail. It copies previous postage unchanged and restores the receipt and dispatch guards. Back up and verify the local database first. All wire prices use silver pieces. The default is 200 sp. Older rate updates without a magic price keep the current setting. To test the player shortcut, run `node scripts/integration/world-temple.mjs` after a build.

Migration `0068_correspondence.sql` adds campaign rates, DM address overrides and immutable postage records. It leaves earlier schedules and messages alone. The mail receipt includes the original method, price, arrival and requested time. The account entry, message, schedule and postage commit together. A lost response can be retried with the same command. Backup verification checks the postage against the corresponding carried-purse expense.

`mail.postage` accepts the same authorized sender and recipient as a new letter, or the thread and received message ID for a reply. Include `postage: {method, price}` when sending as a PC in an NPC thread. The API determines the actual sender, fee, purse and due time. The DM's `mail.address` and `mail.rates` writes require the expected version. The assistant's existing `replyToPlayer` operation accepts `method` for NPC mail. Omission uses a foot courier. Chats remain immediate. No external connection is required.

Run `npm run d1:test -- -t "09[.]10"`, `node scripts/integration/mail-recovery.mjs` after building, and `node scripts/integration/preview-inbox.mjs --check` for the phone flows. These use fictional records.
