# 05.8 · NPC correspondence and player decisions

## 05.8a · Write as anyone

As DM, choose **Inbox → Write letter**. Leave **Send as** blank for the DM or type a name and an optional title. A typed name stays in that conversation, including subsequent replies and decision requests. It needs no spreadsheet entry and grants no new contact rights. An exact spelling match never links a conversation by itself.

Choose one of up to five suggestions to use an existing identity. Search by name, title, location or group. Titles are public. The location and group help the DM distinguish namesakes and stay private. A DM's own characters can also appear. Editing a selected name clears the link. Use the arrow keys and Enter to pick a suggestion or Escape to dismiss the list. **Inbox → NPCs** provides search and five results per page for managing contact rights.

The DM-only `mail.suggest` endpoint returns a maximum of five records. A `mail.send` request with a `mask` voice creates an internal NPC signature and its first letter in one transaction. The reserved `mask-` prefix keeps it out of the directory, new conversations and contact grants. Backup verification checks the signature against the original sender and command. This uses migration 0035 unchanged.

## Try it in the local app

1. As DM, open **Inbox → NPCs → Sync sample NPCs**. This starts the fictional directory. **Add NPC** creates an independent local identity with an optional title and portrait or emblem.
2. Find an NPC by name, title, group or location. Select a character to see their current access. The default hides the NPC. **Known by name** shows a disabled contact. **Can start letters** permits a new conversation from that character. Each permission is tied to the current login and character.
3. Choose **Write as NPC** and a character. Use **Request a decision** for two to six distinct choices. This also works on ordinary DM letters.
4. As the receiving player, open **Inbox**. Reply freely in that conversation. To start a new one, choose **Write letter**, a character, then **Known NPCs**. The running character stays selected.
5. Choose **Pending decisions** in the folder selector to find open requests, including archived ones. A normal reply leaves the decision open. The character can confirm one answer and the DM can withdraw an open request. Both create a dated letter. Only **Mark read** changes read status. No funds, training or game actions are committed by answering.

## Service proprietors

See [sample data and connection instructions](../NPC-sheet-setup.md). Migration 0097 adds private service assignments to NPC sources. Matching uses the latest saved directory revision at each settlement in the hex. Both the person and the service must be unique. Manual links and profiles take priority. The first message pins a match for each DM. Previous conversations stay intact. The service view never publishes the sheet biography, tendencies or private identity to players.

## Sheet maintenance

The directory reads Commoners, Nobles, Sages, Adventurers, Enemies and Unique. The initial ID columns are P, Q, S, P, P and P respectively. Sort whole rows. Check the filter range first if using a header menu. A range that stops at NPC Notes leaves IDs behind. When moving an NPC, copy the **NPC ID** value into the matching destination header. Never recycle IDs. With the ID script installed, type a name on a fresh row and leave its ID blank. When copying an existing row to make a different NPC, omit the old ID. An existing value is always preserved. The app never writes to the Sheet.

### Automatic IDs in Google Sheets

The script [NpcIds.gs](../../scripts/google/NpcIds.gs) runs in the spreadsheet independently of the app. The campaign spreadsheet already has this file in its existing project. Google recorded a completed `onOpen` check, and both the original script and all existing IDs were unchanged. For a new spreadsheet only, open **Extensions → Apps Script**, add a script file and save the code there. Preserve existing scripts. If an `onEdit` or `onOpen` function already exists, add the corresponding call inside it, keeping only one definition of each trigger. No web app, API key or deployment is needed. See Google's guides to [bound scripts](https://developers.google.com/apps-script/guides/bound) and [simple triggers](https://developers.google.com/apps-script/guides/triggers).

On a manual edit, the script checks the edited tab. Opening the file in edit mode checks all six tabs to catch missed events or imports. It locates the headers by name, leaves formulas and existing IDs intact, and fills blank IDs for named rows with literal UUIDs. Sorting or moving must always include the ID. An existing NPC with a missing ID needs its original value restored to retain the link. The script does not infer identities from names. Test with `node scripts/google/npc-ids.test.mjs` using fictional rows.

A sync reads the six header rows, then reads Name, NPC ID, Location and the Nobles Title column. Tabs with both Hex and Service can also supply Settlement, Age, General tendencies and Bio. Names and titles are public signatures. Location and category are for the DM. Players never receive underlying sheet keys, location, category, grants for others or NPC notes. A rename or move retains the internal identity. Old messages keep the signature used when sent. A missing row is flagged for review, blocks new player letters, and keeps existing conversations and access settings. Restore its original ID to clear the flag. If a new row is still waiting for an ID, the other complete rows sync and the DM sees the row number. Duplicate or malformed IDs, missing names for assigned keys, unreadable tabs and empty snapshots leave the last successful directory intact. A sync failure displays a sanitized reason.

## Server and recovery

The local HTTP origin always selects the six fictional fixtures. There are no Google credentials, private rows, sharing changes or calls to Google from this fork. The chat connector is independent. First manual sync opts the DM into hourly refresh on the existing server job. An overdue refresh runs when the scheduler resumes. Refreshes compare a revision before applying a complete snapshot. Directory edits never update gameplay or campaign notes.

A future connected installation needs a single HTTPS application origin and the Worker secret `NPC_SHEET` with `owner` (the DM account ID), `spreadsheetId`, `clientId`, `clientSecret` and `refreshToken` as JSON. Use a dedicated reader authorized only for the intended sheet and read-only Sheets scope. Keep secrets out of the client, repository and logs. The reader uses [Google OAuth token refresh](https://developers.google.com/identity/protocols/oauth2/web-server#offline) and [Sheets batchGet](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/batchGet). Never reuse a synthetic directory as a live directory. A source mismatch is refused.

Migration 0035 adds source associations, sync revisions, contact permissions, immutable decision requests and final answers. `mail.directory`, `mail.sync`, `mail.npc` and `mail.contact` are DM-only. `mail.contacts` checks character ownership. `mail.send` checks first contact again in the write transaction. `mail.decide` verifies delivery, membership and the original request. A single database transaction creates the request or resolution, its letter and recipient delivery. Duplicate commands replay the same receipt. Competing choices or withdrawals cannot create a second result. Restore verification includes the schema and reconstructs the send hashes with the decision data.

The Worker tests use mocked Google requests, simulated tab moves, invalid snapshots, permission races, replay and recovery. The disposable preview exercises phone interactions. Large campaign restore includes NPC contacts, a request and a confirmed choice.
