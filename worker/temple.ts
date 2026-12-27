import {
  cures,
  templeSpells,
  templeLimit,
  type TempleMenu,
  type TempleReceipt,
} from "../shared/temple";
import { listingName, serviceSize } from "../shared/settlement";
import { coinValueInCopper, purseValueInCopper } from "../shared/coins";
import { ApiError } from "./errors";
import { primaryPurse, purseCommand } from "./purse";
import { visitDirectory } from "./settlement";
import { loadCharacterSheet } from "./characterSheets";
import { commandHash } from "./game";
import { holdingEntry } from "./finance";
import { accountPosting } from "./financialAccounts";
import { restoreHp } from "./bedrest";
import { die } from "./travelWatch";
import type { SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";

async function templeMenu(access: SessionAccess, input: Row) {
  const { settlement, entries } = await visitDirectory(access, input);
  const service = settlement.entries.find((e) => e.id === input.serviceId);
  if (!service || service.type !== "Temple" || service.closed)
    throw new ApiError(403, "Visit an open temple to do that.");
  const [purse, sheet] = await Promise.all([
    primaryPurse(access),
    loadCharacterSheet(access),
  ]);
  const quoteId = await commandHash({
    key: input.key,
    service: service.id,
    visit: input.visit,
    pc: sheet.characterId,
    sheet: sheet.revision,
    purse: purse.id,
    revision: purse.revision,
    cures,
  });
  const maxSpellLevel = templeLimit(
    serviceSize(settlement.kind, settlement.scene),
  );
  const menu: TempleMenu = {
    maxSpellLevel,
    spells: templeSpells(
      entries.find((e) => e.id === service.id)?.cures,
      maxSpellLevel,
    ).map((c) => c.id),
    quoteId,
    balance: purseValueInCopper(purse.balance),
    hp: sheet.fields.currentHp ?? null,
    max: sheet.fields.maximumHp ?? null,
  };
  return {
    menu,
    purse,
    sheet,
    temple: listingName(settlement.entries, service),
    place: settlement.name,
  };
}
export async function templeAction(access: SessionAccess, input: Row) {
  const { action, db, player } = access;
  if (action === "world.templeHistory") {
    // Project only the public donation receipt, never a player's private ledger.
    const rows = await db
      .prepare(
        `SELECT json_extract(response,'$.receipt') AS item
      FROM command_receipts WHERE action='world.templeOrder' AND json_extract(response,'$.receipt.choice')='donate'
      ORDER BY rowid DESC LIMIT 50`,
      )
      .all<{ item: string }>();
    return { ok: true, donations: rows.results.map((r) => JSON.parse(r.item)) };
  }
  if (action === "world.temple")
    return { ok: true, ...(await templeMenu(access, input)).menu };
  return purseCommand(
    access,
    input,
    async (hash) => {
      const { menu, purse, sheet, temple, place } = await templeMenu(
        access,
        input,
      );
      if (menu.quoteId !== input.quoteId)
        throw new ApiError(
          409,
          "The visit, purse or HP changed. Refresh the temple before paying.",
        );
      const { choice, donation } = input;
      const cure = cures.find((c) => c.id === choice);
      if (cure && !menu.spells.includes(cure.id))
        throw new ApiError(403, "This temple does not offer that spell.");
      const cost = cure ? cure.gp * coinValueInCopper.gp : donation;
      if (
        (!cure && choice !== "donate") ||
        (cure && donation !== undefined) ||
        !Number.isSafeInteger(cost) ||
        cost < 1
      )
        throw new ApiError(400, "Choose a spell or a positive donation.");
      if (!purse.revision || cost > menu.balance)
        throw new ApiError(409, "Not enough money in the available purse.");
      const receipt: TempleReceipt = {
        name: sheet.name,
        temple,
        place,
        choice,
        cost,
        when: Date.now(),
      };
      const { hp, max } = menu;
      const statements: D1PreparedStatement[] = [];
      if (cure) {
        if (hp === null || max === null || hp <= 0 || hp >= max)
          throw new ApiError(
            409,
            "Wound spells require a living, injured character with current and maximum HP recorded.",
          );
        let roll: number = cure.bonus;
        for (let i = 0; i < cure.dice; i++) roll += die(8);
        const after = Math.min(hp + roll, max);
        receipt.healing = { roll, before: hp, after, max };
        statements.push(
          ...(await restoreHp(
            db,
            player.id,
            sheet,
            after - hp,
            "temple",
            receipt.when,
          )),
        );
      }
      const tx = holdingEntry(
        purse,
        cure?.name ?? "Temple donation",
        temple +
          " · " +
          place +
          (receipt.healing
            ? " · " +
              receipt.healing.before +
              " → " +
              receipt.healing.after +
              " HP"
            : ""),
        -cost,
      );
      statements.push(
        accountPosting(
          db,
          purse,
          player.id,
          "temple:" + input.commandId,
          hash,
          { origin: "manual", transactions: [tx] },
        ),
      );
      return { result: { receipt }, statements };
    },
    "The purse or HP changed. Refresh the temple before paying.",
  );
}
