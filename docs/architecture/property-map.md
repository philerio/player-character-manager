# 08.12 · Map layers and property management

## Open a holding

1. Select an owning character. If an older holding has no confirmed map link, the DM can review it in [World → Territories & scouting](legacy-scouting.md). Unlinked territories retain their previous tools.
2. On **World → Damocles**, choose a green outlined regional hex and select **Open property**. From **Territories**, use **Open property** on the holding’s card. On site, selecting owned land in the local map immediately shows **Available orders**. The optional **Open property** link opens the wider holding view.
3. Tap a parcel or choose its coordinate. Green marks controlled land and gold marks the selection. **Layers** switches land, coordinates, terrain, roads, rivers, landmarks and historical markings independently. A crossing needs both route layers. Use the wheel, pinch or zoom controls for a closer look.
4. The panel shows the confirmed regional code, area, primary territory treasury and number of asset records. A missing treasury is unavailable. Each asset entry counts once, regardless of quantity. **Details** expands the dated reports on phones.
5. **Manage territory** and **Active missions** open the existing dialogs. The existing management layout includes preview controls. Close a dialog to resume the map. Use the back button to return to the original screen.
6. **[Holding record](holding-records.md)** opens the land register. Choose a coordinate to return to that parcel. A PC with multiple confirmed holdings can switch between them below the property name.

Opening a property for the first time starts at 4.4 unless a local selection is supplied. Switching tabs within the app remembers the last selected coordinate separately for each player, character, territory and regional hex. Refreshing the browser clears this convenience setting.

**Proposed for [14.6](../step-14.md).** Keep character interactions in World and remote land orders in Territories. Use a shortcut to the selected parcel. See the [phone and desktop references](../../design/World-Adventures-and-Character-Play.md#step-145--world-and-territories).

## Authority and knowledge

- `world.holdings` supplies confirmed links, codes and controlled cells for the selected character. The server excludes disputed and inactive holdings. `world.property` checks the exact character, territory and regional hex and rechecks the grant before returning the response.
- The map reads only that character’s dated, located observations, approved reports and opened scouting evidence on controlled land. Unknown ground stays fogged. A regional rumor has no parcel marker. Neither ownership nor opening a property creates a visit, reveals nearby activity or opens an unread report. Use the local map for exploration while physically present.
- Selecting a parcel on World or the property map shows residents and the taxable subset when the owner's census permits it. A visitor seeing the same village does not get its census. The DM can inspect the counts in World. Private reasons for adjustments stay in census review.
- Balances come from the primary owner entry in `treasury_access` and the financial ledger totals. Opening the property has no financial side effects. Delegated treasury access alone gives no map control.
- The property checks access on entry, refresh, focus, reconnection and every 15 seconds while visible. Losing verification removes the details and tools. Switching the active character drops the previous screen. The client retains no copy of a property map between tabs.
- Use the UI and Worker together with the existing schema through 0058. No new migration or import is required. Rolling both components back to 08.11 leaves holdings, scouting records and ledger history intact.

## Land orders

[08.13](land-projects.md) adds the catalog, custom requests, crew assignments, progress and final confirmation to this screen. Use schema 0059 with that version. A character must control the selected parcel. Explanations for unavailable orders depend on that character’s knowledge.

## Verification

The [browser test](../../scripts/integration/world-property.mjs) runs against a disposable fictional campaign as part of `npm.cmd run test:world`. It covers both entrances, touch selection, layer visibility, the treasury, existing dialogs, reconnect, switching characters, the local return path and loss of control. Run `node scripts/integration/world-property.mjs --screens` after building to capture phone and desktop views locally. The Worker checks a second character on the same account, a mismatched map, an ownership change during a read and visibility of dated evidence.
