import type { Deposit } from "./capacity";
import { marketQuote, type MarketForecast } from "./market";
import { capitalKind, capitalMarket } from "./capitals";
import { regionMiles } from "./travelMap";
import {
  defaultMineRates,
  guildOrders,
  guildPriceFactor,
  mintOnly,
  mintMetal,
  mineOutput,
  type MineRates,
  type MarketOre,
  mineExpenses,
  engineerCost,
  type Engineer,
  minerWageCp,
  mineMaintenanceCp,
  type MineReport,
  type OreLot,
  type OreReserve,
  sameOre,
  reservedOre,
} from "./mining";

export type Mine = {
  depot?: boolean;
  id: string;
  cell: string;
  deposit: Deposit;
  engineer?: Engineer;
  longHaul?: boolean;
  reserves?: OreReserve[];
  dwarfAvailable?: boolean;
  recruiting?: string;
  miners: number;
  since: number;
  stock: OreLot[];
};
export type MineSource = {
  book: Pick<MarketForecast, "hub" | "name" | "closed"> & {
    quotes: Partial<Pick<MarketForecast["quotes"], MarketOre>>;
  };
  outbound?: { daily: number; freightPerUnit: number; miles?: number };
  loadsPerDay?: number;
};
type Used = Record<string, number>;

// Carrier rates cover two pounds. After roughly a week by wagon,
// the distance premium is linear and prorated for water legs.
export const localOreMiles = 6 * regionMiles;
export function oreFreightPercent(miles: number) {
  return (Math.max(0, miles - localOreMiles) / regionMiles) * 10;
}

// County volumes are annual. Distribute whole pounds across twelve closes,
// including small openings that are less than one pound a month.
function share(annual: number, month: number) {
  const i = month % 12;
  return Math.floor((annual * (i + 1)) / 12) - Math.floor((annual * i) / 12);
}

export type MineSeller = { mine: Mine; sources: MineSource[] };
type Bid = {
  report: MineReport;
  lots: OreLot[];
  freight: number;
  commissionPercent: number;
  miles: number;
  room: number;
};
type Buyer = {
  hub: string;
  name: string;
  key: string;
  quote: number;
  sold: number;
  mint: boolean;
  limit: number;
  price: (lb: number) => number;
  bids: Bid[];
};

function offer(
  buyers: Map<string, Buyer>,
  report: MineReport,
  good: MarketOre,
  lots: OreLot[],
  { book, outbound: path, loadsPerDay = 1 }: MineSource,
  days: number,
  month: number,
  used: Used,
  rates: MineRates,
) {
  if (!path || book.closed) return;
  const hub = book.hub;
  const kind = capitalKind(hub);
  const city = kind !== "Town" && kind !== "Keep";
  const royal = kind === "Capital city";
  if (mintOnly(good) && !royal) return;
  const room = Math.floor(path.daily * 2 * loadsPerDay * days);
  if (room <= (used[hub] ?? 0)) return;
  const miles = path.miles ?? 0;
  const freight =
    (path.freightPerUnit / 2) * (1 + oreFreightPercent(miles) / 100);
  const commissionPercent = miles > localOreMiles ? rates.commissionPercent : 0;
  const bid = { report, lots, freight, miles, room, commissionPercent };
  const baseCp = rates.prices[good];
  function register(channel: "county" | "guild" | "mint") {
    const guild = channel === "guild",
      mint = channel === "mint";
    const key = hub + (channel === "county" ? "/" : "/" + channel + "/") + good;
    const existing = buyers.get(key);
    if (existing) {
      existing.bids.push(bid);
      return;
    }
    const moved = used[key] ?? 0;
    const pool = { supply: 0, demand: 0, ...book.quotes[good], baseCp };
    const opening = guild
      ? ((guildOrders[good] ?? 0) * capitalMarket(hub).demand) / 10000
      : marketQuote(good, pool).buying;
    const limit = mint ? Infinity : share(opening, month) - moved;
    if (limit <= 0) return;
    const price = (lb: number) =>
      mint
        ? baseCp
        : guild
          ? baseCp * guildPriceFactor
          : marketQuote(good, pool, [], Math.min((moved + lb) * 12, opening))
              .priceCp;
    buyers.set(key, {
      hub,
      key,
      quote: 0,
      sold: 0,
      mint,
      limit,
      price,
      bids: [bid],
      name:
        book.name + (mint ? " royal mint" : guild ? " · Dwarven guild" : ""),
    });
  }
  if (royal && mintMetal(good)) register("mint");
  if (!mintOnly(good)) register("county");
  if (report.engineer === "dwarven" && city && guildOrders[good])
    register("guild");
}

type Claim = Bid & { max: number; lb: number; remainder: number };
// A mine gets one claim per buyer regardless of stock age, grades or volume.
// Give out whole pounds, redistributing capped shares before rounding ties.
function apportion(claims: Claim[], remaining: number) {
  let open = claims;
  while (remaining > 0 && open.length) {
    const weight = open.reduce((n, c) => n + 1 / (1 + c.freight), 0);
    const perWeight = remaining / weight;
    const next: Claim[] = [];
    for (const c of open) {
      const ideal = perWeight / (1 + c.freight);
      if (ideal >= c.max) {
        c.lb = c.max;
        remaining -= c.lb;
      } else {
        c.remainder = ideal;
        next.push(c);
      }
    }
    if (next.length === open.length) {
      for (const c of next) {
        c.lb = Math.floor(c.remainder);
        c.remainder -= c.lb;
        remaining -= c.lb;
      }
      next.sort(
        (a, b) =>
          b.remainder - a.remainder ||
          a.freight - b.freight ||
          a.report.id.localeCompare(b.report.id),
      );
      for (let i = 0; i < remaining; i++) next[i].lb++;
      break;
    }
    open = next;
  }
}

type Order = { buyer: Buyer; bid: Claim; lot: OreLot; margin: number };
type Delivery = Pick<Order, "bid" | "lot"> & { lb: number };
// Rank offers by net return per pound. Before committing any cargo, check
// the whole-copper payment with the same rounding as the final receipt.
function margin(quote: number, lot: OreLot, bid: Bid) {
  return (
    (quote * lot.grade * (100 - bid.commissionPercent)) / 10000 - bid.freight
  );
}
function shipment(quote: number, lot: OreLot, lb: number, bid: Bid) {
  const grossCp = Math.floor(((quote * lot.grade) / 100) * lb + 1e-8);
  const freightCp = Math.ceil(bid.freight * lb - 1e-8);
  const commissionCp = Math.ceil((grossCp * bid.commissionPercent) / 100);
  return { grossCp, freightCp, commissionCp };
}
function match(buyers: Buyer[], used: Used) {
  // Buyers divide their openings simultaneously. A seller can decline a
  // distant allocation for a better offer. Give that space back to other
  // sellers in the next round, without repricing individual sellers.
  const deliveries = new Map<Buyer, Map<OreLot, Delivery>>();
  const remaining = (x: Bid, hub: string) => x.room - (used[hub] ?? 0);
  const weight = (lots: OreLot[]) =>
    lots.reduce((n, l) => n + Math.floor(l.lb), 0);
  for (const b of buyers) {
    b.bids.sort((a, b) => a.report.id.localeCompare(b.report.id));
    // Quote against the most that can actually reach the buyer. Small
    // loads retain any shortage price. Selling less can only improve it.
    const offered = b.bids.reduce(
      (n, bid) => n + Math.min(weight(bid.lots), remaining(bid, b.hub)),
      0,
    );
    b.quote = b.price(Math.min(b.limit, offered));
  }
  for (;;) {
    const orders: Order[] = [];
    for (const buyer of buyers) {
      if (!buyer.limit) continue;
      const room = Math.max(...buyer.bids.map((x) => remaining(x, buyer.hub)));
      const limit = Math.min(room, buyer.limit);
      if (limit <= 0) continue;
      const claims: Claim[] = [];
      for (const bid of buyer.bids) {
        const lots = bid.lots.filter(
          (l) => l.lb >= 1 && margin(buyer.quote, l, bid) > 0,
        );
        const max = Math.min(remaining(bid, buyer.hub), weight(lots));
        if (max > 0) claims.push({ ...bid, lots, max, lb: 0, remainder: 0 });
      }
      apportion(claims, limit);
      for (const bid of claims)
        if (bid.lb) {
          for (const lot of bid.lots)
            orders.push({
              buyer,
              bid,
              lot,
              margin: margin(buyer.quote, lot, bid),
            });
        }
    }
    orders.sort(
      (a, b) =>
        b.margin - a.margin ||
        a.bid.freight - b.bid.freight ||
        a.buyer.key.localeCompare(b.buyer.key) ||
        a.bid.report.id.localeCompare(b.bid.report.id),
    );
    let moved = false;
    for (const { buyer, bid, lot } of orders) {
      const lb = Math.min(
        Math.floor(lot.lb),
        bid.lb,
        remaining(bid, buyer.hub),
      );
      if (lb <= 0) continue;
      const { grossCp, freightCp, commissionCp } = shipment(
        buyer.quote,
        lot,
        lb,
        bid,
      );
      if (grossCp <= freightCp + commissionCp) continue;
      const sales = deliveries.get(buyer) ?? new Map<OreLot, Delivery>();
      const delivery = sales.get(lot) ?? { bid, lot, lb: 0 };
      delivery.lb += lb;
      sales.set(lot, delivery);
      deliveries.set(buyer, sales);
      moved = true;
      bid.lb -= lb;
      buyer.limit -= lb;
      buyer.sold += lb;
      lot.lb = Math.round((lot.lb - lb) * 5) / 5;
      if (!buyer.mint) used[buyer.key] = (used[buyer.key] ?? 0) + lb;
      used[buyer.hub] = (used[buyer.hub] ?? 0) + lb;
    }
    if (!moved) break;
  }
  for (const [buyer, sales] of deliveries) {
    const price = buyer.price(buyer.sold);
    for (const { lot, lb, bid } of sales.values()) {
      const { report: r, miles } = bid;
      const { grossCp, freightCp, commissionCp } = shipment(
        price,
        lot,
        lb,
        bid,
      );
      r.sales.push({
        ...lot,
        lb,
        buyer: buyer.name,
        grossCp,
        freightCp,
        commissionCp,
        miles,
        longHaul: miles > localOreMiles,
        premiumPercent: oreFreightPercent(miles),
      });
      r.grossCp += grossCp;
      r.freightCp += freightCp;
      r.commissionCp = (r.commissionCp ?? 0) + commissionCp;
    }
  }
}

// Simulations operate on fresh lots. A later DM correction cannot regrade
// previously mined stock, and a stopped crew can still sell its inventory.
export function clearMineMonth(
  sellers: MineSeller[],
  month: number,
  used: Used = {},
  rates: MineRates = defaultMineRates,
): MineReport[] {
  const days = new Date(
    Date.UTC(Math.floor(month / 12), (month % 12) + 1, 0),
  ).getUTCDate();
  // Set aside actual available weight once, before either round of bids.
  // These lots stay in the same mine inventory when settlement is complete.
  const protectedLots = new Map<OreLot, number>();
  const reports = sellers.map(({ mine: m }) => {
    const engineer = m.since <= month ? m.engineer : undefined;
    const miners = engineer ? m.miners : 0;
    const extractedLb = mineOutput(
      rates.yields[m.deposit.mineral],
      miners,
      engineer,
    );
    const lots: OreLot[] = [];
    function add(ore: Deposit, lb: number) {
      const lot = lots.find((x) => sameOre(x, ore));
      if (lot) lot.lb = Math.round((lot.lb + lb) * 5) / 5;
      else lots.push({ ...ore, lb });
    }
    for (const lot of m.stock) add(lot, lot.lb);
    if (extractedLb) add(m.deposit, extractedLb);
    for (const held of reservedOre(lots, m.reserves)) {
      const lot = lots.find((x) => sameOre(x, held))!;
      protectedLots.set(lot, held.lb);
      lot.lb = Math.round((lot.lb - held.lb) * 5) / 5;
    }
    const r: MineReport = {
      id: m.id,
      ...(m.depot ? { depot: true } : {}),
      cell: m.cell,
      deposit: m.deposit,
      longHaul: m.longHaul !== false,
      ...(m.reserves?.length ? { reserves: m.reserves } : {}),
      engineer,
      ...(m.dwarfAvailable ? { dwarfAvailable: true } : {}),
      ...(m.recruiting ? { recruiting: m.recruiting } : {}),
      miners,
      extractedLb,
      opening: m.stock,
      stock: lots,
      sales: [],
      grossCp: 0,
      freightCp: 0,
      commissionCp: 0,
      commissionPercent: rates.commissionPercent,
      wagesCp: minerWageCp * miners,
      engineerCp: engineer ? engineerCost(engineer) : 0,
      maintenanceCp: miners ? mineMaintenanceCp : 0,
      netCp: 0,
    };
    return r;
  });
  // Settle all local sales before opening distant bids. Both rounds draw on
  // the same lots, buyer demand and carrier space. Local prices stay settled.
  for (const distant of [false, true]) {
    const buyers = new Map<string, Buyer>();
    for (const [i, r] of reports.entries()) {
      if (distant && !r.longHaul) continue;
      const groups = new Map<MarketOre, OreLot[]>();
      for (const lot of r.stock) {
        if (lot.lb < 1) continue;
        const group = groups.get(lot.mineral) ?? [];
        group.push(lot);
        groups.set(lot.mineral, group);
      }
      if (!groups.size) continue;
      for (const source of sellers[i].sources) {
        const longHaul = (source.outbound?.miles ?? 0) > localOreMiles;
        if (longHaul !== distant) continue;
        for (const [good, group] of groups)
          offer(buyers, r, good, group, source, days, month, used, rates);
      }
    }
    if (buyers.size) match([...buyers.values()], used);
  }
  for (const [lot, lb] of protectedLots)
    lot.lb = Math.round((lot.lb + lb) * 5) / 5;
  for (const r of reports) {
    r.stock = r.stock.filter((l) => l.lb > 0);
    r.netCp = r.grossCp - mineExpenses(r);
  }
  return reports;
}

export function mineMonth(
  mines: Mine[],
  sources: MineSource[],
  month: number,
  used: Used = {},
  rates: MineRates = defaultMineRates,
): MineReport[] {
  return clearMineMonth(
    mines.map((mine) => ({ mine, sources })),
    month,
    used,
    rates,
  );
}
