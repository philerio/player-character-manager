# 08.15 · Settlement panoramas

## Open a preview

Go to **DM Home → Settlements & places**. Search for a printed place like Damocles or choose **Add settlement**. For a keep or castle, use **Add point of interest**. Expand **Panorama & services**.

1. Choose Lowland or Northern. The scene follows the settlement type unless you select another. Dwellings through villages use the village scene. Towers and forts share the keep scene. An unclassified printed settlement starts with the town scene.
2. Turn on **Open to visitors** for the [settlement size defaults](settlement-dialogue.md#service-defaults). Check individual services or use **Add preset** to add missing service types while preserving existing names and choices. Select **Tavern**, enter a name and use **Add another tavern** for a separate establishment. Each entry has its own identity and opening status.
3. Add people, landmarks and rumors as needed. A linked NPC is optional. The DM can search the local NPC directory. Linking a person can fill in the public name. Review the name and description before sharing. Linking a proprietor to a service keeps that association private.
4. Ordinary entries are available to visitors. **Thieves only** requires a current Thief level, including one class of a multiclass PC. Black markets and thieves’ guilds always require it. **Limit to selected characters** further restricts access. No selected characters means hidden. New rumors start hidden. Visitor and Thief previews show generic audiences, so neither shows a character-specific entry.
5. Under **Custom panorama & city map**, choose a PNG, JPEG or WebP (up to 10 MB each). The browser converts each to a bounded WebP and the combined settlement record has a size limit. Review the actual artwork before checking its share box. A private panorama falls back to a built-in scene. City map controls appear only for shared attachments. Tall sections scroll and zoom. Never use a referee key or assume that the app can recognize secrets inside an image.
6. Select **Open to visitors** and save. Directory saves update the visitor settings for a place already available. For a new local site, choose **Map visibility on placement**, save to the draft and review and publish the local map. By default a new symbol remains hidden. An existing symbol keeps its rule. Use **Automatic** for a normal village or **Ruled stronghold** for a visible keep. Selectively reveal private places to the appropriate characters. [Placement and visibility](site-directory.md) remain separate from service settings.

## Visiting

In **World**, select the PC’s current regional hex. Each available settlement has a **Visit** banner. Multiple banners show the place type and any known local subhex. Open any one of them without moving the PC or starting a journey. The X returns to the list. **Leave** returns to the world map.

The printed settlement remains available before the DM completes the map. Local places require a published symbol and a matching current discovery. Public mapped places are available across the hex. Smaller passage sites can also appear after a firsthand sighting. A hidden or scout-only site requires a disclosure identifying that specific site at Located, Visited or Surveyed level. Closed sites, drafts and rumors give no access.

Visitors can [shop at an open provisioner, blacksmith, armorer or weaponsmith](provisioner.md) or [talk to people and ask for services](settlement-dialogue.md). DMs can open the [private proprietor profile](settlement-dialogue.md#proprietor-profiles) from the conversation. See [direct replies and conversation history](campaign-bot-world.md) and the [decisions and sequence](../step-08.md).

## Storage and verification

The optional panorama is part of the existing DM directory revision in migration 0055. The server strips it from search results and loads the full record by ID for the editor. The player’s local response contains only the available entrance and a visit key. The read-only `world.settlement` action checks the current visit, regional hex, permitted symbol, revision and class before returning the visitor view. Visitor data excludes audience IDs, NPC links, hidden descriptions, private images and DM notes. On a character, class or directory change, the old visit key stops working.

No new migration or import is needed. Keep worker and UI together. Back up first. If reverting, preserve the newer directory revisions and use a separate matching backup for an older build, which cannot edit the extra fields.

Run `node scripts/integration/settlements-ui.mjs --screens` after building for the desktop and phone examples of three entrances in J2. This checks both exits, separate services and hidden, closed and draft settlements.

Run `npm.cmd run build` then `node scripts/integration/world-settlement.mjs --screens`. The test uses a disposable fictional town in F5 with a provisioner, two taverns and private entries. It covers save and reopen, preview, explicit map sharing, both entrances, departure and restore. Desktop and 390 px screenshots are saved in `.wrangler/world-settlement/`. This is browser emulation. Physical phone checks are still due in 08.19. Also run `npm.cmd test -- tests/settlement.test.ts` and `npm.cmd run d1:test -- -t 08[.]15` for the data and access rules.
