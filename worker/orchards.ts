import {
  areaUnits,
  defaultMix,
  type LandCapacity,
  type OrchardPolicy,
} from "../shared/capacity";
import { coinValueInCopper } from "../shared/coins";
import { lotCost } from "../shared/supply";
import {
  fruitTravelDays,
  type CropYear,
  type OrchardComparison,
  type ImportEstimate,
} from "../shared/freight";
import {
  forecast,
  harvestLabel,
  orchardYields,
  productiveFields,
  type HarvestForecast,
  type HarvestGood,
} from "../shared/harvest";
import type { HoldingRecord } from "../shared/holding";
import { marketQuote, marketPrices } from "../shared/market";
import type { WorldCalendar } from "../shared/worldClock";
import {
  arrivalDays,
  importForecast,
  planImports,
  type Source,
  type Commitments,
} from "./freight";

// Trial price for saplings and establishment on an entire parcel. No posting.
const plantingCp = 500 * coinValueInCopper.gp;

// One outbound allowance per county. Inbound freight already includes a
// return journey. The returning carriers may take goods back in that direction.
// Each pound competes with all other exports on that leg.
export function buyersFor(sources: Source[], days: number) {
  const seen = new Set<string>();
  const buyers = [];
  let demand = 0,
    supplied = 0,
    available = 0;
  for (const {
    book,
    outbound: path,
    express,
    loadsPerDay = 1,
    outboundUsed,
  } of sources) {
    if (!path || book.closed || seen.has(book.hub)) continue;
    seen.add(book.hub);
    const slots = Math.max(0, days - Math.ceil(path.days));
    const room = path.days
      ? Math.max(
          0,
          Math.floor(
            (slots -
              (outboundUsed?.slice(0, slots).reduce((a, b) => a + b, 0) ?? 0)) *
              loadsPerDay *
              path.daily *
              2 +
              1e-7,
          ),
        )
      : Number.MAX_SAFE_INTEGER;
    if (!room) continue;
    const freight = path.freightPerUnit / 2;
    const q = book.quotes.fruit;
    // One departure allowance per day. Use a faster route if that's
    // the only way a later load can still reach the buyer in time.
    const departures = [];
    for (let day = 0; day < fruitTravelDays; day++) {
      const remaining = fruitTravelDays - day;
      const route = path.days <= remaining + 1e-9 ? path : express;
      if (
        !route ||
        route.days > remaining + 1e-9 ||
        route.freightPerUnit / 2 >= marketPrices.fruit
      )
        break;
      const lb = route.days
        ? Math.floor(
            route.daily * loadsPerDay * 2 * (1 - (outboundUsed?.[day] ?? 0)) +
              1e-7,
          )
        : room;
      if (lb)
        departures.push({
          lb,
          rate: route.freightPerUnit / 2,
        });
      if (!route.days) break;
    }
    const fresh = Math.min(
      room,
      departures.reduce((sum, d) => sum + d.lb, 0),
    );
    if (fresh) {
      demand += q.demand;
      supplied += Math.min(q.demand, q.supply);
      available += Math.min(fresh, marketQuote("fruit", q).buying);
    }
    buyers.push({ book, room, freight, fresh, departures });
  }
  return { buyers, demand, supplied, available };
}

type Outlets = ReturnType<typeof buyersFor>;
function sales(outlets: Outlets, f: HarvestForecast, committed?: Commitments) {
  const lots = outlets.buyers.map((b) => ({ ...b }));
  let farmSalesCp = 0,
    fruitSalesCp = 0,
    salesFreightCp = 0;
  let buyers = 0,
    largest = 0,
    mainBuyer: string | undefined;
  // A quote is for the lot actually offered to this market. Avoid offering
  // the whole crop to every buyer or repricing a lot after counting it.
  function sell(good: HarvestGood, amount: number) {
    for (const deal of committed?.sales ?? []) {
      if (deal.good !== good || !deal.planned || !amount) continue;
      const n = Math.min(amount, deal.planned);
      const value = lotCost(n, deal.priceCp);
      if (good === "fruit") {
        fruitSalesCp += value;
        buyers++;
        if (n > largest) {
          largest = n;
          mainBuyer = deal.partner;
        }
      } else farmSalesCp += value;
      if (deal.included)
        salesFreightCp += Math.ceil((deal.freightCp * n) / deal.planned);
      amount -= n;
    }
    if (good !== "fruit" && committed && !committed.policy.sellSurplus) return;
    if (!amount) return;
    const weight = good === "grain" || good === "pastureFood" ? 2 : 1;
    const offers = lots
      .flatMap((target) => {
        const pool = target.book.quotes[good];
        const volume = Math.min(
          marketQuote(good, pool).buying,
          Math.floor(target.room / weight),
          amount,
          good === "fruit" ? target.fresh : amount,
        );
        const freight =
          good === "fruit"
            ? target.departures[0]?.rate
            : target.freight * weight;
        if (!volume || freight >= marketPrices[good]) return [];
        const net = marketQuote(good, pool, [], volume).priceCp - freight;
        return [{ target, volume, net, freight }];
      })
      .sort(
        (a, b) =>
          b.net - a.net ||
          a.freight - b.freight ||
          a.target.book.hub.localeCompare(b.target.book.hub),
      );
    for (const { target, volume, freight } of offers) {
      if (!amount) break;
      const n = Math.min(amount, volume);
      const price = marketQuote(good, target.book.quotes[good], [], n).priceCp;
      const receipts = Math.floor(n * price);
      if (good === "fruit") {
        let left = n,
          cost = 0;
        for (const load of target.departures) {
          const packed = Math.min(left, load.lb);
          cost += packed * load.rate;
          left -= packed;
        }
        salesFreightCp += Math.ceil(cost - 1e-8);
      } else salesFreightCp += Math.ceil(n * freight - 1e-8);
      target.room -= n * weight;
      amount -= n;
      if (good === "fruit") {
        fruitSalesCp += receipts;
        buyers++;
        if (n > largest) {
          mainBuyer = target.book.name;
          largest = n;
        }
      } else farmSalesCp += receipts;
    }
  }
  const { delivery } = f.rent!;
  const residents = f.residents!;
  sell("fruit", f.fruit?.sold ?? 0);
  sell(
    "cotton",
    Math.max(
      0,
      Math.floor(f.goods.cotton - delivery.cotton - residents * 0.25),
    ),
  );
  sell(
    "wool",
    Math.max(0, Math.floor(f.goods.wool - delivery.wool - residents)),
  );
  let extra = Math.max(
    0,
    f.food -
      f.supply!.year.need -
      (committed?.policy.reserveDays ?? 0) * residents,
  );
  const promisedPasture =
    committed?.sales.reduce(
      (n, d) => n + (d.good === "pastureFood" ? d.planned : 0),
      0,
    ) ?? 0;
  for (const id of ["grain", "pastureFood"] as const) {
    const offer = Math.min(
      id === "grain" ? Math.max(0, extra - promisedPasture) : extra,
      f.goods[id] - delivery[id],
    );
    sell(id, offer);
    extra -= offer;
  }
  return { farmSalesCp, fruitSalesCp, salesFreightCp, buyers, mainBuyer };
}

// Hold prices, the census, opening reserves, existing plantings and the
// harvest window constant to isolate the difference made by the chosen plot.
export function cropOutlook(
  record: HoldingRecord,
  calendar: WorldCalendar,
  at: number,
  home: string,
  sources: Source[],
  newArea?: number,
  includeComparison = true,
  committed?: Commitments,
) {
  const f = record.harvest!;
  if (!f.supply || f.residents == null || !f.rent || !record.capacity)
    return {};
  const residents = f.residents;
  const { fields, policies } = productiveFields(record.capacity, f.cropYear!);
  const outlets = buyersFor(sources, f.following - f.next);
  const { demand, supplied } = outlets;
  const promised =
    committed?.sales
      .filter((d) => d.good === "fruit")
      .reduce((n, d) => n + d.planned, 0) ?? 0;
  const available = outlets.available + promised;
  function project(
    land: LandCapacity["fields"],
    use = policies,
  ): HarvestForecast {
    const next = forecast({
      residents,
      today: f.today,
      next: f.next,
      following: f.following,
      plan: f.plan,
      carried: f.opening,
      fields: land,
      orchards: { policies: use, buyers: available },
      dues: {
        taxable: record.workforce?.taxable,
        rateSp: record.taxRateSp ?? 0,
        share: f.rent!.share,
        roll: record.rentRoll,
      },
    });
    const day = next.supply?.first;
    return {
      ...f,
      ...next,
      carried: f.carried,
      recorded: f.recorded,
      shortageDate: day == null ? undefined : harvestLabel(calendar, day),
    };
  }
  const harvest = fields.orchard ? project(fields) : f;
  if (!includeComparison) return { harvest };
  const arrival = arrivalDays(calendar, at);
  const freight = importForecast(
    calendar,
    at,
    home,
    harvest,
    sources,
    arrival,
    committed,
  )!;
  const imports = new Map<number, ImportEstimate>([
    [harvest.supply!.stored, freight.year],
  ]);
  function evaluate(crop: HarvestForecast): CropYear {
    const opening = crop.supply!.stored;
    let inbound = imports.get(opening);
    if (!inbound) {
      inbound = planImports(
        calendar,
        at,
        home,
        {
          residents,
          start: f.next,
          end: f.following,
          opening,
          annual: true,
          commitments: committed,
        },
        sources,
        arrival,
      );
      imports.set(opening, inbound);
    }
    const suppliers = new Set(inbound.deliveries.map((d) => d.hub));
    const sale = sales(outlets, crop, committed);
    const { foodCp, freightCp, gap, missing } = inbound;
    return {
      supported: crop.supported,
      gap,
      missing,
      foodCp,
      freightCp,
      singleSupplier:
        suppliers.size === 1 ? inbound.deliveries[0].supplier : undefined,
      fruitLb: crop.goods.fruit,
      eatenLb: crop.fruit?.eaten ?? 0,
      soldLb: crop.fruit?.sold ?? 0,
      leftoverLb: crop.fruit?.leftover ?? 0,
      ...sale,
      netCp:
        sale.farmSalesCp +
        sale.fruitSalesCp -
        sale.salesFreightCp -
        foodCp -
        freightCp,
    };
  }
  const site =
    newArea == null
      ? record.capacity.sites.find(
          (s) => s.kind === "field" && s.area === 100 && s.mix,
        )
      : undefined;
  const area = newArea ?? 100;
  const units = areaUnits(area);
  const bare = { ...fields },
    mixed = { ...fields };
  for (const id of ["cereal", "pasture", "cotton"] as const) {
    if (site?.mix) bare[id] -= (units * site.mix[id]) / 100;
    else mixed[id] += (units * defaultMix[id]) / 100;
    if (bare[id] < 0) return { harvest, freight };
  }
  const current = evaluate(harvest);
  const stages = (policy: OrchardPolicy) =>
    orchardYields.map((percent) => {
      const yieldUnits = (units * percent) / 100;
      return evaluate(
        project(
          { ...bare, orchard: bare.orchard + yieldUnits },
          { ...policies, [policy]: policies[policy] + yieldUnits },
        ),
      );
    });
  const comparison: OrchardComparison = {
    cell: site?.cell,
    area,
    plantingCp: (plantingCp * area) / 100,
    demand,
    supplied,
    available,
    current,
    farm: site ? current : evaluate(project(mixed)),
    stages: {
      feed: stages("feed"),
      sell: stages("sell"),
      cash: stages("cash"),
    },
  };
  freight.orchard = comparison;
  return { harvest, freight };
}
