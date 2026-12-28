import { IncomeStatement } from "../src/components/IncomeStatement";
import { HoldingAccounts, Station } from "../src/components/HoldingAccounts";
import { CommodityStores } from "../src/components/CommodityStores";
import { IncomeSummary } from "../src/components/TerritoryIncome";
import { workforce } from "../shared/census";
import { rentRow } from "../shared/rent";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { fieldUnit } from "../shared/capacity";
import {
  foodBalance,
  availableForExport,
  forecast,
  production,
  usualPlan,
  trialPrices,
  settlers,
  departures,
  campaignMonth,
} from "../shared/harvest";
import type { HoldingRecord } from "../shared/holding";
import * as api from "../src/google-sheets-api";
import { HarvestPanel } from "../src/components/HarvestPanel";
const fields = {
  cereal: 12 * fieldUnit,
  pasture: 6 * fieldUnit,
  cotton: 2 * fieldUnit,
  orchard: fieldUnit,
  idle: 0,
};
const input = {
  today: 1,
  next: 31,
  following: 396,
  fields,
  plan: usualPlan,
  residents: 100,
};
afterEach(() => {
  vi.restoreAllMocks();
});

it("uses the arrival day, even when a town finishes the month with food", () => {
  const town = (day: number) =>
    foodBalance(1, 31, 100, 600, [
      { day: 12, amount: 1200 },
      { day, amount: 1500 },
    ]);
  expect(town(4)).toEqual({
    need: 3000,
    missing: 0,
    first: undefined,
    closing: 300,
  });
  expect(town(8)).toEqual({ need: 3000, missing: 100, first: 7, closing: 400 });
  expect(town(7).missing).toBe(0);
  expect(availableForExport(1000, 600, 250)).toBe(150);
  expect(availableForExport(1000, 600, 400)).toBe(0);
});
it("keeps staple and other outputs separate and applies one persistent bonus", () => {
  expect(production(fields, usualPlan)).toMatchObject({
    food: 750 * 365,
    goods: { cotton: 730, wool: 840, fruit: 2000 },
  });
  expect(production(fields, { ...usualPlan, soil: "rich" }).food).toBe(
    924 * 365,
  );
  for (const help of ["clerical", "druidic"] as const) {
    const plan = { ...usualPlan, help };
    expect(forecast({ ...input, plan }).food).toBe(825 * 365);
    expect(
      forecast({ ...input, today: 32, next: 396, following: 760, plan }).food,
    ).toBe(825 * 365);
  }
  const pasture = 25 * 365 * trialPrices.pastureFood + 140 * trialPrices.wool;
  const cereal = 50 * 365 * trialPrices.grain;
  expect(trialPrices.pastureFood).toBe(2);
  expect(pasture).toBe(cereal + 140 * trialPrices.wool);
  expect(365 * trialPrices.cotton).toBe(2 * 50 * 365 * trialPrices.grain);
});
it("reserves cover until the harvest, a real zero is a shortage, and a missing census stays unknown", () => {
  expect(forecast(input)).toMatchObject({
    opening: 3000,
    supported: 750,
    supply: { shortfall: 0, bufferDays: 0 },
  });
  expect(
    forecast({ ...input, count: { amount: 0, day: 1, harvest: 31 } }),
  ).toMatchObject({
    opening: 0,
    supply: { first: 1, shortfall: 3000, leaving: 10 },
  });
  expect(
    forecast({
      ...input,
      today: 7,
      count: { amount: 700, day: 1, harvest: 31 },
    }).opening,
  ).toBe(100);
  expect(forecast({ ...input, residents: undefined }).supply).toBeUndefined();
  expect(forecast({ ...input, residents: 0 }).supply).toMatchObject({
    shortfall: 0,
    coverage: undefined,
  });
  expect(forecast({ ...input, carried: 0 }).opening).toBe(0);
});
it("keeps a surplus separate from sustainable production and counts actual days", () => {
  const long = { ...input, residents: 750, following: 402 };
  expect(forecast(long)).toMatchObject({
    supported: 737,
    supply: { first: 396, shortfall: 4500 },
  });
  const covered = forecast({ ...long, carried: 750 * 60 });
  expect(covered).toMatchObject({
    supported: 737,
    supply: { shortfall: 0, bufferDays: 30 },
  });
  expect(covered.supply?.year.closing).toBe(24 * 750);
});
it("limits hungry departures and boosts normal growth by up to half", () => {
  expect(departures(100, 3000, 30)).toBe(10);
  expect(departures(100, 90, 30)).toBe(3);
  expect(departures(100, 0, 30)).toBe(0);
  expect(settlers(50, 100, 100, 1, 500).bonus).toBe(1);
  expect(settlers(50, 100, 100, 50, 500).bonus).toBe(50);
  expect(settlers(1000, 480, 100, 1200, 1000)).toMatchObject({
    normal: 4,
    total: 6,
    bonus: 50,
    cost: 1000,
  });
  expect(settlers(1000, 480, 0, 500, 500).cost).toBe(0);
  expect(settlers(1000, 480, 100, 500, 499).cost).toBe(0);
  expect(settlers(1000, 480, 5, 1000, 1000).total).toBe(5);
  expect(
    campaignMonth(Date.UTC(2028, 1, 29) / 86400000) -
      campaignMonth(Date.UTC(2027, 11, 31) / 86400000),
  ).toBe(2);
});
function sample(dm = false) {
  return {
    territoryId: "holding",
    characterId: "owner",
    hexId: "M4",
    controlled: true,
    capacity: { revision: 3 },
    treasury: { balance: { gp: 500, pp: 0, cp: 0, sp: 0 } },
    review: dm ? { revision: 3 } : undefined,
    harvest: {
      ...forecast(input),
      annualBasisPoints: 100,
      date: "Today",
      harvestDate: "October",
      followingDate: "Next October",
    },
  } as HoldingRecord;
}
it("shows each month’s sources separately and keeps prior debt out of new expenses", () => {
  const last = {
    date: "Last month",
    silverSp: 100,
    mineSalesCp: 200,
    carrySp: 0,
    costs: [{ label: "Wages", cp: 300 }],
    priorCp: 0,
    dueCp: 300,
    paidCp: 200,
    unpaidCp: 100,
  };
  const next = {
    ...last,
    date: "Next month",
    mineSalesCp: 0,
    priorCp: 100,
    dueCp: 400,
    paidCp: 400,
    unpaidCp: 0,
  };
  render(
    <IncomeStatement
      data={{
        ...sample(),
        monthlyAccounts: { next, last, expenses: [], available: [] },
      }}
    />,
  );
  const values = (name: string) =>
    Array.from(
      screen.getByText(name).closest("tr")!.querySelectorAll("td"),
      (x) => x.textContent,
    );
  expect(values("Net income")).toEqual(["90 sp", "70 sp"]);
  expect(values("Net cash at close")).toEqual(["100 sp", "60 sp"]);
  expect(screen.queryByText("Mine sales")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Income" }));
  expect(values("Mine sales")).toEqual(["20 sp", "0 sp"]);
  expect(screen.queryByText("Wages")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Expenses" }));
  expect(values("Wages")).toEqual(["30 sp", "30 sp"]);
  fireEvent.click(screen.getByRole("button", { name: "Income" }));
  expect(screen.queryByText("Mine sales")).toBeNull();
  expect(screen.getByText("Wages")).toBeTruthy();
});
it.each([false, true])(
  "opens a frozen statement with tithe and a paid transport bill, DM view %s",
  (dm) => {
    const next = {
      date: "April",
      silverSp: 50,
      carrySp: 0,
      costs: [],
      priorCp: 0,
      dueCp: 0,
      paidCp: 0,
      unpaidCp: 0,
    };
    const prior = {
      ...next,
      date: "March",
      silverSp: 90,
      titheCp: 100,
      foodImportsCp: 50,
      rentSources: [{ label: "Town rent", cp: 1000 }],
      sales: [{ label: "Raw wool · manor sales", cp: 70 }],
      localTextiles: [
        {
          good: "wool" as const,
          annualHundredths: 12000,
          clothing: [
            { name: "Cloak", priceCp: 50 },
            { name: "Hat", priceCp: 70 },
          ],
          monthlySalesCp: 1200,
          cp: 120,
          remainder: 0,
        },
      ],
    };
    render(
      <IncomeStatement
        data={{
          ...sample(dm),
          monthlyAccounts: {
            next,
            expenses: [],
            available: [],
            archive: [
              { month: 3, statement: prior, settlersGp: 1 },
              {
                month: 2,
                statement: { ...next, date: "February", silverSp: 30 },
                settlersGp: 0,
              },
            ],
          },
        }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Statement archive" }));
    const archive = screen.getByRole("combobox", { name: "Archived month" });
    expect((archive as HTMLSelectElement).value).toBe("3");
    fireEvent.change(archive, { target: { value: "2" } });
    expect(screen.getByText("Net income").closest("tr")!.textContent).toContain(
      "30 sp",
    );
    fireEvent.change(archive, { target: { value: "3" } });
    const income = screen.getByRole("button", { name: "Income" });
    const expenses = screen.getByRole("button", { name: "Expenses" });
    expect(income.getAttribute("aria-expanded")).toBe("false");
    expect(expenses.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Town rent")).toBeNull();
    expect(screen.queryByText(/Annual food transport/)).toBeNull();
    fireEvent.click(income);
    expect(screen.getByText("Town rent")).toBeTruthy();
    expect(screen.queryByText("Church tithe")).toBeNull();
    fireEvent.click(expenses);
    expect(screen.getByText(/Annual food transport/)).toBeTruthy();
    expect(
      screen.getByText("Church tithe").closest("tr")!.textContent,
    ).toContain("10 sp");
    expect(screen.getByText("Income").closest("tr")!.textContent).toContain(
      "119 sp",
    );
    expect(
      screen.getByText("Wool textiles · 10% of local sales").closest("tr")!
        .textContent,
    ).toContain("12 sp");
    expect(
      screen.getByText("Cloak 5 sp + Hat 7 sp · 120 sp in sales"),
    ).toBeTruthy();
    expect(screen.getByText("Expenses").closest("tr")!.textContent).toContain(
      "35 sp",
    );
    expect(screen.getByText("Net income").closest("tr")!.textContent).toContain(
      "84 sp",
    );
    fireEvent.click(screen.getByRole("button", { name: "Current statement" }));
    for (const name of ["Income", "Expenses"])
      expect(
        screen.getByRole("button", { name }).getAttribute("aria-expanded"),
      ).toBe("false");
    expect(screen.getByText("Net income").closest("tr")!.textContent).toContain(
      "50 sp",
    );
    expect(screen.queryByText("Church tithe")).toBeNull();
  },
);
it("keeps allocations out of the split and shows only the manor's receipts", async () => {
  const send = vi.spyOn(api, "postSheetAction").mockResolvedValue({ ok: true });
  const data = sample();
  data.supplyPlan = {
    version: 3,
    partners: [],
    commodities: {
      lines: [
        {
          good: "wool",
          location: data.name,
          available: 81,
          committed: 19,
          reserve: 0,
        },
      ],
      entries: [],
      routes: [],
      chats: [],
    },
  } as unknown as HoldingRecord["supplyPlan"];
  data.monthlyAccounts = {
    expenses: [],
    available: [],
    next: {
      date: "March",
      silverSp: 90,
      carrySp: 0,
      costs: [],
      priorCp: 0,
      dueCp: 0,
      paidCp: 0,
      unpaidCp: 0,
      sales: [
        { label: "Raw wool · manor sales", cp: 150 },
        { label: "Raw wool · 10% of residents’ sales", cp: 20 },
      ],
    },
  };
  render(<CommodityStores data={data} refresh={vi.fn()} />);
  expect(screen.getByText("100 lb")).toBeTruthy();
  expect(screen.getByText("15 sp")).toBeTruthy();
  const input = screen.getByLabelText("Raw wool stockpile percentage");
  const save = screen.getByRole("button", { name: "Save Raw wool split" });
  fireEvent.change(input, { target: { value: "110" } });
  expect((save as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(input, { target: { value: "25" } });
  expect(screen.getByText(/keep 21 lb and offer 60 lb/)).toBeTruthy();
  fireEvent.click(save);
  await waitFor(() =>
    expect(send).toHaveBeenCalledWith(
      "world.order",
      expect.objectContaining({
        order: expect.objectContaining({
          action: "stockPolicy",
          lot: { good: "wool" },
          keep: { percent: 25 },
        }),
      }),
    ),
  );
});
it("10.10a shows the physical weight needed for a project before committing graded ore", async () => {
  const send = vi.spyOn(api, "postSheetAction").mockResolvedValue({ ok: true });
  const data = sample();
  const lot = { good: "gold", mine: "mine", grade: 50 } as const;
  data.supplyPlan = {
    version: 3,
    partners: [],
    commodities: {
      lines: [
        {
          ...lot,
          location: "Mine · 4.4",
          available: 20,
          reserve: "all",
          committed: 0,
        },
      ],
      entries: [],
      routes: [],
      chats: [],
    },
  } as unknown as HoldingRecord["supplyPlan"];
  const refresh = vi.fn();
  render(<CommodityStores data={data} refresh={refresh} />);
  fireEvent.click(screen.getByText(/Manage .*Mine · 4.4/));
  fireEvent.change(screen.getByLabelText("Action"), {
    target: { value: "allocate" },
  });
  const amount = screen.getByLabelText(/Required at 100%/);
  fireEvent.change(amount, { target: { value: "11" } });
  fireEvent.change(screen.getByLabelText("Request for the DM"), {
    target: { value: "Gild the altar" },
  });
  expect(
    (
      screen.getByRole("button", {
        name: "Commit goods for review",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  fireEvent.change(amount, { target: { value: "10" } });
  expect(screen.getByText(/20 lb .*50% .*required/)).toBeTruthy();
  fireEvent.click(
    screen.getByRole("button", { name: "Commit goods for review" }),
  );
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(send).toHaveBeenCalledWith(
    "world.order",
    expect.objectContaining({
      order: expect.objectContaining({
        lot,
        action: "allocateStock",
        amount: 20,
        projectLb: 10,
      }),
    }),
  );
});
it("10.10 previews net income and allows only an active lord to change a mine crew", async () => {
  const send = vi.spyOn(api, "postSheetAction").mockResolvedValue({ ok: true });
  const refresh = vi.fn();
  const accounts: HoldingRecord["monthlyAccounts"] = {
    next: {
      date: "Next month",
      silverSp: 0,
      carrySp: 0,
      costs: [],
      priorCp: 0,
      dueCp: 0,
      paidCp: 0,
      unpaidCp: 0,
      mines: [
        {
          id: "pit",
          cell: "4.4",
          deposit: { mineral: "gold", grade: 73 },
          commissionPercent: 10,
          commissionCp: 0,
          longHaul: true,
          miners: 0,
          opening: [],
          stock: [],
          sales: [],
          extractedLb: 0,
          grossCp: 0,
          freightCp: 0,
          wagesCp: 0,
          engineerCp: 0,
          maintenanceCp: 0,
          netCp: 0,
        },
      ],
    },
    crewEstimates: { pit: [0, 1230] },
    expenses: [],
    available: [],
  };
  const panel = (dm = false, heldAt?: number) => (
    <HoldingAccounts
      data={{
        ...sample(dm),
        heldAt,
        monthlyAccounts: accounts,
        workforce: { available: 1 } as HoldingRecord["workforce"],
      }}
      refresh={refresh}
    />
  );
  const { rerender } = render(panel(true));
  expect(screen.getByText(/Gold.*73%.*Exceptional/)).toBeTruthy();
  expect(screen.queryByText("Ore reserve")).toBeNull();
  expect(screen.queryByText("Hire engineer and start mine")).toBeNull();
  rerender(panel(false, 1));
  expect(screen.queryByText("Ore reserve")).toBeNull();
  expect(screen.queryByText("Hire engineer and start mine")).toBeNull();
  expect(screen.getByText("On hold")).toBeTruthy();
  rerender(panel());
  const input = screen.getByLabelText(/Miners at 4.4/);
  expect(screen.getByText(/Merchant commission · 10%/)).toBeTruthy();
  expect(screen.getByText(/guarded caravans/)).toBeTruthy();
  expect(screen.getByText("Stopped")).toBeTruthy();
  expect(screen.getByText(/Hire an engineer-miner to start/)).toBeTruthy();
  fireEvent.change(input, { target: { value: "2" } });
  fireEvent.click(screen.getByText("Hire engineer and start mine"));
  expect(send).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: "1" } });
  expect(screen.getByText(/Projected net.*123 sp/)).toBeTruthy();
  expect(screen.getByText(/150 gp.month until dismissed/)).toBeTruthy();
  fireEvent.click(screen.getByText("Hire engineer and start mine"));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(send).toHaveBeenCalledWith(
    "world.order",
    expect.objectContaining({
      order: { op: "miners", id: "pit", miners: 1, hire: "standard" },
    }),
  );
  const mine = accounts.next.mines![0];
  mine.engineer = "standard";
  mine.engineerCp = 30000;
  mine.miners = 1;
  rerender(panel());
  expect(screen.getByText("Operating")).toBeTruthy();
  fireEvent.click(screen.getByText("Stop extraction"));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
  expect(send).toHaveBeenLastCalledWith(
    "world.order",
    expect.objectContaining({ order: { op: "miners", id: "pit", miners: 0 } }),
  );
  mine.miners = 0;
  rerender(panel());
  expect(screen.getByText("Stopped")).toBeTruthy();
  expect(screen.getByText(/retained.*150 gp.month/)).toBeTruthy();
  expect(screen.getByText("Restart extraction")).toBeTruthy();
  fireEvent.click(screen.getByText("Dismiss engineer"));
  expect(send).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByText("Confirm dismissal"));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(3));
  expect(send).toHaveBeenLastCalledWith(
    "world.order",
    expect.objectContaining({
      order: { op: "engineer", id: "pit", action: "dismiss" },
    }),
  );
  mine.engineer = undefined;
  mine.engineerCp = 0;
  rerender(panel());
  fireEvent.click(screen.getByText("Attract a dwarven engineer"));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(4));
  expect(send).toHaveBeenLastCalledWith(
    "world.order",
    expect.objectContaining({
      order: { op: "engineer", id: "pit", action: "attract" },
    }),
  );
  mine.recruiting = "job";
  rerender(panel());
  expect(screen.getByText(/Awaiting DM ruling/)).toBeTruthy();
  expect(screen.queryByText("Attract a dwarven engineer")).toBeNull();
  mine.recruiting = undefined;
  mine.dwarfAvailable = true;
  accounts.dwarvenEstimates = { pit: [0, -52000] };
  rerender(panel());
  fireEvent.change(screen.getByLabelText("Engineer"), {
    target: { value: "dwarven" },
  });
  expect(screen.getByText(/20% output.*300 gp.month/)).toBeTruthy();
  expect(screen.getByText(/Projected net.*-5,200 sp/)).toBeTruthy();
  expect(send).toHaveBeenCalledTimes(4);
  fireEvent.click(screen.getByText("Hire engineer and start mine"));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(5));
  expect(send).toHaveBeenLastCalledWith(
    "world.order",
    expect.objectContaining({
      order: { op: "miners", id: "pit", miners: 1, hire: "dwarven" },
    }),
  );
  fireEvent.click(screen.getByLabelText("Sell surplus on long-haul routes"));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(6));
  expect(send).toHaveBeenLastCalledWith(
    "world.order",
    expect.objectContaining({
      order: { op: "mineFreight", id: "pit", longHaul: false },
    }),
  );
  const deposit = { mineral: "gold" as const, grade: 50 };
  mine.deposit = deposit;
  mine.opening = [{ ...deposit, lb: 14 }];
  rerender(panel());
  const policy = () => screen.getByLabelText(/Gold · 50% quality/);
  const select = (value: string) =>
    fireEvent.change(policy(), { target: { value } });
  select("project");
  const pounds = screen.getByLabelText("Required at 100% (lb)");
  fireEvent.change(pounds, { target: { value: "10" } });
  expect(
    screen.getByText(
      /20 lb of ore supplies 10 lb at 100% quality.*6 lb still needed/,
    ),
  ).toBeTruthy();
  fireEvent.click(screen.getByText("Save reserve"));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(7));
  const order = { op: "oreReserve", id: "pit", ...deposit };
  expect(send).toHaveBeenLastCalledWith(
    "world.order",
    expect.objectContaining({ order: { ...order, lb: 10, basis: "project" } }),
  );
  mine.reserves = [{ ...deposit, lb: 20, projectLb: 10 }];
  mine.stock = [{ ...deposit, lb: 20 }];
  rerender(panel());
  expect(screen.getByText("14 lb Gold (50%) · 7 lb at 100%")).toBeTruthy();
  expect(screen.getByText("20 lb Gold (50%) · 10 lb at 100%")).toBeTruthy();
  expect(screen.queryByText("Save reserve")).toBeNull();
  select("weight");
  const weight = screen.getByLabelText("Ore to keep (lb)");
  fireEvent.change(weight, { target: { value: "1.1" } });
  fireEvent.click(screen.getByText("Save reserve"));
  expect(send).toHaveBeenCalledTimes(7);
  fireEvent.change(weight, { target: { value: "1.2" } });
  fireEvent.click(screen.getByText("Save reserve"));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(8));
  expect(send).toHaveBeenLastCalledWith(
    "world.order",
    expect.objectContaining({ order: { ...order, lb: 1.2 } }),
  );
  select("all");
  fireEvent.click(screen.getByText("Save reserve"));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(9));
  expect(send).toHaveBeenLastCalledWith(
    "world.order",
    expect.objectContaining({ order: { ...order, lb: "all" } }),
  );
  select("sell");
  fireEvent.click(screen.getByText("Release reserve"));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(10));
  expect(send).toHaveBeenLastCalledWith(
    "world.order",
    expect.objectContaining({ order: { ...order, lb: 0 } }),
  );
});
it("10.9 shows debt to both roles and only lets an active owner station personnel", async () => {
  const send = vi.spyOn(api, "postSheetAction").mockResolvedValue({ ok: true });
  const last = {
    date: "First month",
    silverSp: 3,
    carrySp: 0.1,
    costs: [],
    priorCp: 0,
    dueCp: 50,
    paidCp: 30,
    unpaidCp: 20,
  };
  const accounts: HoldingRecord["monthlyAccounts"] = {
    last,
    next: { ...last, date: "Next month", priorCp: 20 },
    expenses: [],
    available: [{ id: "guard", name: "Watch", frequency: "monthly", cp: 7600 }],
  };
  const refresh = vi.fn();
  const panel = (dm = false, heldAt?: number) => (
    <HoldingAccounts
      data={{
        ...sample(dm),
        name: "Alder Wood",
        heldAt,
        monthlyAccounts: accounts,
      }}
      refresh={refresh}
    />
  );
  const { rerender } = render(panel(true));
  expect(screen.getByText(/2 sp carried forward/)).toBeTruthy();
  expect(screen.queryByText("Add monthly bill")).toBeNull();
  rerender(panel(false, 1));
  expect(screen.queryByText("Station here")).toBeNull();
  rerender(panel());
  expect(screen.getByText(/2 sp carried forward/)).toBeTruthy();
  expect(screen.queryByText("Station here")).toBeNull();
  rerender(
    <Station
      data={{ ...sample(), name: "Alder Wood", monthlyAccounts: accounts }}
      refresh={refresh}
    />,
  );
  fireEvent.change(screen.getByLabelText(/Station at Alder Wood/), {
    target: { value: "guard" },
  });
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Station here"));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(send).toHaveBeenCalledWith(
    "world.order",
    expect.objectContaining({
      territoryId: "holding",
      order: { op: "upkeep", action: "station", retainerId: "guard" },
    }),
  );
});
it("previews a lower farm share in the figures and physical delivery and only saves by request", async () => {
  const send = vi.spyOn(api, "postSheetAction").mockResolvedValue({ ok: true });
  const refresh = vi.fn();
  const base = sample();
  const rentRoll = [rentRow("4.4", 600, 120)];
  const data = {
    ...base,
    parcels: [
      {
        key: "4.4",
        work: [],
        count: { taxable: 120, residents: 600, changes: [] },
      },
    ],
    workforce: workforce(600, 600, 120, false, 0, 0),
    rentRoll,
    taxRateSp: 7,
    capacity: { ...base.capacity!, fields },
    harvest: {
      ...base.harvest!,
      ...forecast({
        ...input,
        residents: 600,
        dues: { taxable: 120, rateSp: 7, roll: rentRoll },
      }),
    },
  };
  const view = (heldAt?: number) => (
    <IncomeSummary
      data={{ ...data, heldAt }}
      fields={fields}
      rateSp={7}
      workforce={data.workforce}
      refresh={refresh}
    />
  );
  const { container, rerender } = render(view());
  const summary = () =>
    container.querySelector(".territory-income-grid")!.textContent;
  const initial = summary();
  expect(initial).toContain("504.031 sp");
  expect(screen.getByText(/Village · 60% base silver/)).toBeTruthy();
  expect(screen.getByText(/Farms pay the difference in silver/)).toBeTruthy();
  expect(screen.getByText(/Farm rent · 336 sp/)).toBeTruthy();
  expect(screen.getByText("10 sp/lb")).toBeTruthy();
  expect(screen.getByText("6.5 sp/lb")).toBeTruthy();
  expect(screen.getByText("19,359 food units")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Farm share"), {
    target: { value: "5" },
  });
  expect(summary()).not.toEqual(initial);
  expect(summary()).toContain("504.031 sp");
  expect(screen.getByText("9,679 food units")).toBeTruthy();
  expect(screen.queryByText("19,359 food units")).toBeNull();
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Save farm share"));
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(send).toHaveBeenCalledWith(
    "world.order",
    expect.objectContaining({
      territoryId: "holding",
      revision: 3,
      order: { op: "rent", share: 5, today: 1, harvest: 31 },
    }),
  );
  rerender(view(123));
  expect(
    (screen.getByLabelText("Farm share") as HTMLSelectElement).disabled,
  ).toBe(true);
  expect(summary()).toEqual(initial);
});
it("keeps a held owner's forecast readable without setup controls or spending", () => {
  render(<HarvestPanel data={{ ...sample(), heldAt: 0 }} refresh={vi.fn()} />);
  expect(screen.getByText(/On hold · Pending approval/)).toBeTruthy();
  expect(screen.getByText("Food details")).toBeTruthy();
  expect(
    screen.queryByText(
      /Attract settlers|Activate holding|Existing improvements/,
    ),
  ).toBeNull();
});
it("lets the DM place completed work at a chosen parcel and confirm activation", async () => {
  const send = vi.spyOn(api, "postSheetAction").mockResolvedValue({ ok: true });
  const refresh = vi.fn();
  const data = {
    ...sample(true),
    heldAt: 1000,
    parcels: [
      { key: "4.4", work: [] },
      { key: "5.4", work: [] },
    ],
  };
  const { rerender } = render(<HarvestPanel data={data} refresh={refresh} />);
  fireEvent.change(screen.getByLabelText("Subhex"), {
    target: { value: "5.4" },
  });
  fireEvent.change(screen.getByLabelText("Completed improvement"), {
    target: { value: "inn" },
  });
  fireEvent.click(screen.getByText("Place improvement · 5.4"));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(send).toHaveBeenLastCalledWith(
    "world.order",
    expect.objectContaining({
      revision: 3,
      order: { op: "placeImprovement", cell: "5.4", kind: "inn" },
    }),
  );
  fireEvent.click(screen.getByText("Activate holding"));
  expect(send).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("Confirm activation"));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
  expect(send).toHaveBeenLastCalledWith(
    "world.order",
    expect.objectContaining({ order: { op: "setup", pending: false } }),
  );
  rerender(<HarvestPanel data={sample(true)} refresh={refresh} />);
  expect(screen.queryByText("Existing improvements")).toBeNull();
  fireEvent.click(screen.getByText("Put on hold"));
  fireEvent.click(screen.getByText("Confirm hold"));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(3));
  expect(send).toHaveBeenLastCalledWith(
    "world.order",
    expect.objectContaining({ order: { op: "setup", pending: true } }),
  );
});
it("allows a DM to set persistent clerical help without resetting the buffer", async () => {
  const send = vi.spyOn(api, "postSheetAction").mockResolvedValue({ ok: true });
  const refresh = vi.fn();
  render(<HarvestPanel data={sample(true)} refresh={refresh} />);
  fireEvent.click(screen.getByText("Adjust forecast"));
  fireEvent.change(screen.getByLabelText(/Harvest help/), {
    target: { value: "clerical" },
  });
  fireEvent.click(screen.getByText("Save forecast"));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(send).toHaveBeenCalledWith(
    "world.order",
    expect.objectContaining({
      order: {
        op: "forecast",
        soil: "common",
        help: "clerical",
        today: 1,
        harvest: 31,
      },
    }),
  );
});
it("requires review before authorizing real spending and shows the last actual result", async () => {
  const send = vi.spyOn(api, "postSheetAction").mockResolvedValue({ ok: true });
  const data = sample();
  data.harvest!.lastMonth = {
    date: "Spring 30",
    residents: 103,
    missing: 90,
    departures: 3,
    growth: 0,
    paid: 0,
    bonus: 0,
    delivered: 600,
    closing: 400,
    skipped: "Food ran short.",
  };
  render(<HarvestPanel data={data} refresh={vi.fn()} />);
  expect(screen.getByText(/3 left for lack/)).toBeTruthy();
  expect(screen.getByText(/600 food units delivered/)).toBeTruthy();
  expect(screen.getByText(/No charge/)).toBeTruthy();
  fireEvent.click(screen.getByText(/Attract settlers ·/));
  fireEvent.change(screen.getByLabelText(/Monthly budget/), {
    target: { value: "50" },
  });
  fireEvent.change(screen.getByLabelText(/Duration/), {
    target: { value: "3" },
  });
  fireEvent.click(screen.getByText("Review paid order"));
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Edit budget"));
  fireEvent.change(screen.getByLabelText(/Monthly budget/), {
    target: { value: "25" },
  });
  fireEvent.click(screen.getByText("Review paid order"));
  fireEvent.click(screen.getByText("Confirm monthly spending"));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  expect(send).toHaveBeenCalledWith(
    "world.order",
    expect.objectContaining({
      order: {
        op: "attract",
        authorize: true,
        budget: { gp: 25, months: 3 },
        today: 1,
        harvest: 31,
      },
    }),
  );
});
it("previews an owner's budget and duration with no DM controls, and allows stopping early", async () => {
  const send = vi.spyOn(api, "postSheetAction").mockResolvedValue({ ok: true });
  const refresh = vi.fn();
  const data = sample();
  const { rerender } = render(<HarvestPanel data={data} refresh={refresh} />);
  expect(screen.queryByText("Adjust forecast")).toBeNull();
  fireEvent.click(screen.getByText(/Attract settlers/));
  fireEvent.change(screen.getByLabelText(/Monthly budget/), {
    target: { value: "100" },
  });
  fireEvent.change(screen.getByLabelText(/Duration/), {
    target: { value: "3" },
  });
  expect(screen.getByText("+50%")).toBeTruthy();
  expect(screen.getByText("300 gp")).toBeTruthy();
  fireEvent.click(screen.getByText("Save preview"));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(send).toHaveBeenCalledWith(
    "world.order",
    expect.objectContaining({
      order: {
        op: "attract",
        today: 1,
        harvest: 31,
        budget: { gp: 100, months: 3 },
      },
    }),
  );
  rerender(
    <HarvestPanel
      data={{
        ...data,
        harvest: {
          ...data.harvest!,
          attraction: { gp: 100, months: 3, remaining: 2 },
        },
      }}
      refresh={refresh}
    />,
  );
  fireEvent.click(screen.getByText("Stop early"));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
  expect(send).toHaveBeenLastCalledWith(
    "world.order",
    expect.objectContaining({
      order: expect.objectContaining({ op: "attract", budget: null }),
    }),
  );
});
