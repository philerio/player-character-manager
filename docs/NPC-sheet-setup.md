# Match NPCs to settlement services

Add **Hex** and **Service** to row 1 of each NPC tab that contains proprietors. You can put them in any free columns from A through Z. Keep **Location** for the existing description. Leave **Service** blank for anyone who does not run a service.

| Name       | Hex | Service         | Settlement | Location      |
| ---------- | --- | --------------- | ---------- | ------------- |
| Alys Reed  | J2  | Tavern          |            | Market square |
| Torren Ash | I5  | Noble residence | Damocles   | North keep    |
| Mira Quill |     |                 |            | Old library   |

Use the service label from the settlement menu, such as **Tavern**, **Stables**, **Blacksmith** or **Docks**. You can also enter a shop's exact saved name. If two settlements in a hex have a tavern, fill in **Settlement**. If there are two in the same town, use the individual shop name or link the NPC by hand.

## Try the sample

1. As DM, open **Inbox → NPCs**. Choose **Download sample sheet** for the [six-tab example](../public/Sample-NPCs.xlsx). Choose **Sync sample NPCs** or **Sync now** to load the built-in fictional records. Editing the download does not update the local app.
2. Go to **DM Home → Settlements & places → Helmfirth → Panorama & services**. Open **Tavern**. Alys Reed appears under **Sheet proprietor** when there is a single matching service and NPC.
3. For a new conversation, have a character at Helmfirth choose **Tavern → Talk** and send a message. In the DM's **Events**, open that chat and choose **View bio**. The name from the sheet, age, tendencies and bio stay in the DM view. A separately configured public name can still be visible to players.

Matching uses saved services in the regional hex, including smaller settlements you add. It does not create shops or change the map. A manual NPC link or a hand-written proprietor profile takes priority. When several matches are possible, use **Possible proprietor → Link** and save the place, or narrow the match in the sheet and sync again. Existing conversations keep their original speaker. A linked person's updated bio appears after sync.

## Prepare your Google Sheet

- Keep the six tab names **Commoners**, **Nobles**, **Sages**, **Adventurers**, **Enemies** and **Unique**. Each tab needs **Name**, **Location** and **NPC ID** in row 1. **Nobles** also needs **Title**. Preserve the existing IDs and include all columns when sorting. See [automatic IDs](architecture/npc-correspondence.md#automatic-ids-in-google-sheets) if setting up a new file.
- Add **Hex** and **Service** together. On these tabs, the reader can also use **Settlement**, **Age**, **General tendencies** and **Bio**. It accepts **Description** in place of **Bio**. Keep the description and tendencies to 4,000 characters each. The reader ignores **NPC Notes**.
- Use one row per person, with a regional coordinate such as **J2**. The current map is Damocles. Leave existing correspondence permissions in place. Linking a proprietor does not introduce them to a player by letter.

## Connect a private sheet on a hosted installation

The local development app always uses fictional records. A hosted installation needs the matching app and Worker, database migration **0097**, and one HTTPS origin in `ALLOWED_ORIGINS`. Use a campaign that has never synced the sample directory. The app refuses to switch an existing directory to a different data source.

1. Keep the file private. Give a dedicated Google account **Viewer** access to this spreadsheet only. The [read-only Sheets scope](https://developers.google.com/workspace/sheets/api/scopes) covers every spreadsheet that account can read.
2. In your Google Cloud project, enable the Google Sheets API. Configure OAuth consent and create a **Web application** OAuth client. If using [Google OAuth Playground](https://developers.google.com/oauthplayground/), add `https://developers.google.com/oauthplayground` as an authorized redirect URI. In Playground settings, use your own OAuth client credentials and **Offline** access.
3. Authorize only `https://www.googleapis.com/auth/spreadsheets.readonly` as the viewer account. Exchange the authorization code for tokens and keep the **refresh token** private. See [Google's offline access instructions](https://developers.google.com/identity/protocols/oauth2/web-server#offline). With an external consent screen in Testing, [Google expires this refresh token after seven days](https://developers.google.com/identity/protocols/oauth2#expiration).
4. Have the server administrator store a [Worker secret](https://developers.cloudflare.com/workers/configuration/secrets/) named `NPC_SHEET` under **Settings → Variables and Secrets**. Use the JSON shape below. The owner is the DM's internal player ID. The spreadsheet ID is the part of its URL between `/d/` and `/edit`. Keep these credentials out of chat, the workbook and source control.

```json
{
  "owner": "DM_PLAYER_ID",
  "spreadsheetId": "SPREADSHEET_ID",
  "clientId": "GOOGLE_OAUTH_CLIENT_ID",
  "clientSecret": "GOOGLE_OAUTH_CLIENT_SECRET",
  "refreshToken": "GOOGLE_REFRESH_TOKEN"
}
```

5. Sign in as that DM. In **Inbox → NPCs**, confirm the source says **Google Sheets** before choosing **Sync now**. Check one known proprietor in **Settlements & places**. The first sync enables hourly refresh through the server scheduler. Use **Sync now** to pick up changes sooner. The app only reads the sheet.
