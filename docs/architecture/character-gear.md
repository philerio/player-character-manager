# 04.8 · Gear and movement

## Using the sheet

In **Character Sheet → Equipment**, select **Add item** to copy starting equipment from paper, record loot or add a custom item. Confirm each inventory change in its own dialog. The receipt and inventory revision are independent of sheet autosaves. Canceling the editor discards its unsubmitted values. Leaving the sheet or discarding a sheet draft does not undo a confirmed gear change.

- The pen icon changes quantity, location, bulk, unit weight, notes and relevant properties. **Use** subtracts a quantity. **Remove** removes the stack. Neither issues a refund. Add or split separately tracked copies by recording their actual quantities in separate entries. Imported paper lists remain private notes, excluded from load.
- Each item is equipped, carried, stored, or assigned to one single container or mount. A whole pack moves together. Empty a container before removing it. Owners and the DM retain the same access to mounted cargo. Nested contents count once. Attach & ride adds the rider and carried load once. The saddle and bit and bridle add no load to the horse. Saddlebags, their contents and other cargo count toward the MM p. 53 limits. The travel box shows half speed and how much to unload.
- For a purchase, select the intended character first and visit the appropriate settlement shop. The database wallet pays and delivers in one operation. Old expenses are not backfilled. Use **Add item** for an earlier purchase or the unpriced club. The legacy demonstration wallet remains cost-only.
- The Available Purse includes coins on the PC, attached transport and owned ships in the same regional hex. Only coins on the PC count toward personal load. Use [Moneychanger → Coin storage](provisioner.md#coin-storage) to put money aside with a location note. Equipment & movement shows a reminder for a former fixed count. **Refresh inventory** checks the gear and purse without collecting payments or opening an account. A purchase from a local provisioner uses the same gear rules.
- Arrow dozens, heavy bolt scores and bullet scores unpack into individual rounds. The sling and bullets package remains one combined item. Separate its contents manually if tracking shots. No automatic dice, ammunition use, sales or transfers of ownership.

## Campaign rules and sources

The two printed PHB price lists, pp. 35–36 and 123, disagree on plate barding. The first prints 15 sp. **Use 500 gp** from the reference sheet, confirmed by the DM. Stable keys preserve the existing 156-item catalog. Transport vehicles remain outside this catalog. PHB pp. 37–38 are the detailed sources for weapon damage, proficiency, speed and range. Follow p. 38 for hammer space and lance data where the recap on p. 124 differs.

**Helmets** follow DMG pp. 28 and 225 with the DM's great helm ruling. Buy and equip the helmet separately. Old suit flags confer no helmet. A normal helmet worn with armor adds no load. Carried helmets count. A great helm adds its weight even while worn and limits vision to the front 60°. Give it head AC 1 only if the recorded character AC is not better. At AC 0 or below omit that value, retaining weight and vision. Without a helmet the head is AC 10. Head blows occur on 1 in 6, or 1–3 on a d6 against an intelligent opponent. These are situational references. Equipping standard armor updates displayed AC including shield, Dexterity and condition modifiers. Removing the equipment restores the written base.

**Movement** uses ten coins per pound and the Strength allowance on each threshold. PHB pp. 9 and 101–102 and DMG p. 225 give the normal bands through 350, 700, 1,050 and 1,500 cn. The lowest applicable movement from weight, bulk or worn armor wins. Keep 3–4″ as a DM choice. Unarmored monks use PHB p. 31 for their normal rate. The DMG pp. 27–28 worn magic armor rule takes precedence over the PHB simplification. Halve the weight and improve the armor limit one band. Magic shields retain weight and lose their bulk while worn. One worn clothing set and ordinary thieves’ tools follow the DMG p. 225 exemptions.

**Weights.** A dash in the catalogue contributes zero unless a weight was entered. Variable weights and custom items with missing weights still show a subtotal and leave movement pending. Record the actual unit weight in cn and use Notes for the basis, such as a full waterskin, a box size or a DM ruling. Use 0 for an explicit exemption. Choose a specific lance type for its standard weight. Item weight is independent of price.

**Weapon vs. armor** remains optional. Carried weapon types and paper entries supply the choices. The popup shows damage by target size, speed or range, ammunition and special cases. It uses an identified copy's magic bonus, with a choice when multiple copies match. Enter trained weapons separately, one per line. Named proficiencies match both throwing and melee forms where applicable. A missing proficiency is unconfirmed by default. Select a class penalty only for an untrained attack. The per-class slot counts are references, never added together.

## Persistence and recovery

Migration **0027_gear.sql** adds append-only character history. Ship the corresponding frontend, Worker and local migration together. No rulebook files, seed reset, browser-only credentials or remote migration are needed.

- `gear.read` is a read-only POST for the sheet owner or DM. It reads the latest event per item and physical purse count in one snapshot. `gear.change` validates the complete location graph and expected revision. A repeated command with the same payload returns the latest snapshot. A stale edit requires review.
- `finance.post` with kind `purchase` checks the catalog ID, quantity, price, denomination, purse and ledger version. A single D1 batch records the expense and delivers the item with the same transaction identifier. Ledger reversal is unavailable for delivered items. Removal, consumption and renaming retain the original event and receipt.
- Restore verification replays gear history, checks map integrity, verifies manual receipts and matches purchase records to the original payment independently of today's prices. It also accepts older backups without gear.

Run `npm.cmd test -- gear characterSheets`, `npm.cmd run d1:test -- -t 04[.]8` and `npm.cmd run test:integration` using local disposable data. Cover stale writes, access, invalid prices, interrupted delivery, helmet changes across AC 1, separate mount load and player/DM readback after clearing browser state.
