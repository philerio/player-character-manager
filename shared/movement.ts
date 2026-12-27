import type { Career } from "./characterSheet";
import { horseLoads, loadFactor } from "./horseLoads";
import { canonicalCharacterClass } from "./characterClasses";
import { wornGear, type GearBook, type GearItem } from "./gear";
import { weight } from "./gearWeight";

// MM 53. Cargo is independent of the rider's own carrying allowance.
const horses: Record<string, [speed: number, normal: number, maximum: number]> =
  {
    e090: [24, ...horseLoads["Draft horse"]],
    e091: [15, ...horseLoads["Heavy horse"]],
    e092: [24, ...horseLoads["Light horse"]],
    e093: [18, ...horseLoads["Medium horse"]],
    e094: [24, ...horseLoads["Light horse"]],
    e100: [12, ...horseLoads.Pony],
  };
type Load = { known: number; missing: string[] };
const empty = (): Load => ({ known: 0, missing: [] });
// DMG 28. These are situational defenses, never changes to sheet AC.
export function headProtection(
  _armor?: GearItem,
  helmet?: GearItem,
  sheetAC?: number | null,
) {
  // Campaign ruling: a great helm cannot worsen a better recorded AC.
  if (helmet?.catalogId === "e003")
    return {
      kind: "great",
      ...(sheetAC != null && sheetAC < 1 ? {} : { ac: 1 }),
      vision: 60,
    } as const;
  if (helmet) return { kind: "ordinary" } as const;
  return { kind: "uncovered", ac: 10, ordinary: 1, intelligent: 3 } as const;
}
export function movement(
  book: GearBook,
  adjustment: number | undefined,
  classes: Career[] = [],
  sheetAC?: number | null,
) {
  const map = new Map(book.items.map((i) => [i.id, i]));
  const cargo = new Map(
    book.items.filter((i) => i.kind === "Mount").map((i) => [i, empty()]),
  );
  const personal = empty();
  // Historic fixed counts are retained only for the one-time review notice.
  const coins = book.purse;
  if (coins === null)
    personal.missing.push("open the Wallet to check carried coins");
  else personal.known += coins;
  const { armor, shield, helmet, profile, gearAC } = wornGear(book.items);
  const baseRate = profile?.[1] ?? armor?.armorRate;
  const armorRate = baseRate
    ? Math.min(12, baseRate + (armor!.magic ? 3 : 0))
    : undefined;
  if (armor && !armorRate) personal.missing.push("custom armor movement");
  let bulk = 0;
  const rows = book.items.map((item) => {
    // A validated location graph has one root per item, including nested packs.
    let root = item;
    while (map.has(root.location)) root = map.get(root.location)!;
    const carried = root.location !== "stored";
    const { total, basis } =
      root.kind === "Mount" &&
      (item.catalogId === "e145" || item.catalogId === "e147")
        ? { total: 0, basis: "Tack · no added load" }
        : weight(item, !!armor);
    const load = carried
      ? personal
      : root !== item
        ? cargo.get(root)
        : undefined;
    if (load) {
      if (total === null) load.missing.push(item.name);
      else load.known += total;
      if (
        carried &&
        !(item.kind === "Shield" && item.magic && item.location === "equipped")
      )
        bulk = Math.max(bulk, item.bulk);
    }
    return {
      item,
      carried,
      total,
      basis,
      where: map.get(item.location)?.name ?? item.location,
    };
  });
  const mounts = [...cargo].map(([item, load]) => {
    const stats = horses[item.catalogId ?? ""];
    const speed =
      !stats || load.missing.length || item.quantity !== 1
        ? undefined
        : stats[0] * (loadFactor(load.known, [stats[1], stats[2]]) ?? 0);
    return { item, ...load, stats, speed };
  });
  const monk = classes.find(
    (c) => canonicalCharacterClass(c.label) === "Monk",
  )?.level;
  const base =
    monk && monk <= 17 && !armor && !shield
      ? monk === 17
        ? 32
        : 14 + monk
      : 12;
  // PHB 9, 101–102 and DMG 27–28, 225. Apply the most restrictive
  // limit. Band 3 represents the printed 3–4 inch range.
  if (adjustment == null) personal.missing.push("Strength allowance");
  const limits = [350, 700, 1050, 1500].map((n) => n + (adjustment ?? 0));
  const band = limits.findIndex((n) => personal.known <= n);
  const weightRate = [base, 9, 6, 3][band] ?? 0;
  const speed = personal.missing.length
    ? undefined
    : Math.min(weightRate, [base, 9, 6, 3][bulk], armorRate ?? base);
  return {
    personal,
    rows,
    mounts,
    armor,
    shield,
    armorRate,
    gearAC,
    head: headProtection(armor, helmet, sheetAC),
    coins,
    limits,
    overloaded: adjustment != null && band < 0,
    bulk,
    speed,
  };
}
