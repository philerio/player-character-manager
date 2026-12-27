# 05.5 · Correspondence and announcements

## Writing a letter

Open the [inbox](player-inbox.md) and choose **Write letter**. The sender defaults to your running character when you own it. You can write as another of your characters without changing who you are playing. Choose **DM** to write to the referee. **My account** works even without a character.

For another player, enter the character’s full name with matching capitalization and choose **Check name**. The app offers no suggestions. Editing the name clears the match. The [messaging API](messaging-api.md) checks that the same character still belongs to the same account at send time. A DM can select a character and owner from the campaign roster. A change of owner clears that choice during editing.

**Reply** continues a private letter using the identities already in that conversation. **Reply privately** on an announcement starts a separate letter between the recipient’s account and the DM who sent it. Opening or answering leaves the original unread until **Mark read**. Campaign notices have no reply button.

## Announcing as DM

Choose **Announce**, then select players or choose **All players**. There is one delivery per active player account, even for players with multiple characters. For longer lists, a name filter helps you find players without clearing earlier selections.

**Review announcement** shows the names, count, subject and message before sending. Choose **Edit** to revise them. If the displayed audience changes, review again. The request lists the reviewed player IDs explicitly, so someone who joins later cannot receive that announcement by accident. The server checks eligibility. Recipients see the announcement without the recipient list.

## Delivery and recovery

- **Sent** shows the current public name of the other active participant in a private letter. If that identity is unavailable, the name is omitted. For announcements only the sender sees a recipient count.
- An unsent draft stays in memory. Closing the composer with text prompts for confirmation. Reloading, signing out or closing the page loses the draft. The app stores no letter text in browser recovery data.
- A send in progress blocks repeated submissions. **Retry same message** reuses the original command ID, text and recipients when delivery is uncertain. After a reload, check **Sent** before composing a replacement.
- Confirmed messages use local D1 with migration 0033. The regular development database and the [temporary preview](../../scripts/integration/preview-inbox.mjs) are separate. Discord, Campaign Bot and phone delivery remain disconnected.

## Checks

Run `npm.cmd test -- correspondence playerInbox` for composer and inbox state, `npm.cmd run d1:test -- -t 05.3` for API access and `npm.cmd run test:integration` for the [phone and desktop exchange](../../scripts/integration/correspondence.mjs) and backup checks. The [README](../../README.md) gives a short walkthrough.
