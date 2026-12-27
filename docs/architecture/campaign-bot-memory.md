# 07.3 · Campaign log synchronization and persistent memory

**Local implementation.** The [receiver](../../scripts/campaign-bot/memory.ts) keeps the latest approved version of each event in a dedicated SQLite file. It uses the existing [Campaign Bot connector](campaign-bot-connection.md). The real bot and its cloud storage remain untouched. This step introduces no change to Campaign Manager’s database, browser storage or navigation.

## What the bot can remember

If a ruling affects Tamsin and Iris, the ruling first creates a DM draft. Approving the draft makes the shared title, dates, summary and each named outcome eligible for sync. Editing a player’s outcome in a draft leaves the previous approval visible. Approving again replaces the full entry, including the list of outcomes. Moving an approval back to drafts or setting it aside keeps its last approved version available.

A manual entry can have no named outcomes. The receiver preserves a real date and optional free-text world date separately. It orders history by real event date even when a DM records a past event today. Only the approval sequence determines what to download next.

[Feed validation](../../scripts/campaign-bot/approvedFeed.ts) accepts the structured event fields, the event ID and its revision. Additional event or outcome fields stop the page. The receiver ignores display text and connector metadata. The feed excludes private notes, original rulings, player messages and account identifiers. Review the actual approved text before saving it. Anything a DM includes there becomes available to the bot.

## Storage and use

The receiver runs under Node 24 using the standard SQLite module. Use a dedicated file next to the bot’s existing records. An unrelated populated database or unknown format is refused. The paired host chooses a stable source identifier for each campaign and supplies the authenticated transport. Changing an in-world campaign name or a character’s name does not change the source or the event key.

```ts
const memory = openCampaignMemory(file, source);
try {
  const progress = await memory.sync(call);
  const recent = memory.history({ character: "Tamsin" });
  // Pass recent.next as before with the same filter to get older records.
  // Schedule another pass when progress.more is true.
} finally {
  memory.close();
}
```

- `call` sends one JSON-RPC request over an already initialized, paired connection and returns its parsed response. The receiver itself has no key, network endpoint or scheduler. Its sole tool is `readEvents`.
- `sync(call, maxPages)` returns inserted and updated counts, pages read, the saved cursor and whether more work may remain. The default budget of 100 pages per invocation bounds one job. Subsequent calls resume without a lifetime limit.
- `status()` reports the saved cursor and number of events. `get(id)` looks up a current approved record. `history()` returns up to 25 entries and a position for the next page. The optional character filter matches whole historical names with SQLite’s case-insensitive comparison. Characters sharing a name can match the same search. Names never merge events.
- Preserve the existing bot database, files and backups. The local integration uses a temporary companion file. Confirm the actual cloud runtime, storage path, backup policy and who can access shared files before authorizing a real installation.

## Recovery rules

1. Begin with `after: 0` and `checkpoint: ""`. [Contract 2.1](campaign-bot.openapi.json) adds optional checkpoint support to both the direct feed and MCP. Clients that omit it keep the cursor-only response.
2. For each page of up to ten events, check the response ID, source position, shape and revisions. Commit the event changes, returned `next` and checkpoint together. A slow reader discards its page if another writer advanced the saved position. An interrupted write rolls back the entire page.
3. Resume with the committed position. Empty pages leave it unchanged. A later approval may supersede one already received. The server checks the original approval at the cursor even when it no longer appears in the current feed.
4. If the saved approval is missing or different, sync stops. Check the pairing and restore history. For a different campaign or a deliberate rollback, retain the old file and rebuild into a separate collection from zero. A checkpoint checks the last received approval. It cannot authenticate a source or detect every change elsewhere in the history.
5. Revoking access stops further reads. Existing copies remain on the receiver. [07.4](campaign-bot-sync.md) coordinates wake-ups, confirmation and retry timing. A local write alone does not tell Campaign Manager that a bot is online.

## Repeatable checks

Run `npm.cmd run test:bot-memory` from the development directory. The [receiver tests](../../worker/tests/botMemory.test.ts) cover foreign files, overlapping syncs, transaction rollback, wrong or private fields, campaign isolation and pagination. The [integration run](../../scripts/integration/bot-memory.mjs) creates a fictional two-character ruling and a private note, checks a 74-table restore, revokes and restores access, then interrupts a 2,500-event catch-up. The final count is 2,501 distinct events. An empty retry adds none. Both a missing checkpoint and a reused sequence on another database stop the import. The test cleans up its temporary files.
