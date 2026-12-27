import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { read, utils, write } from "xlsx";
import { importWorkbook, workbookDraft } from "../src/app/mapImport";
import { readTerritoryWorkbook } from "../src/app/workbook";
import { populationTotals } from "../shared/population";
import { grid } from "../src/app/localGrid";
import { eraseCell, line, painted } from "../src/app/mapPainting";
import {
  addresses,
  cellSites,
  changedKeys,
  fields,
  mapRecord,
  issues,
  removeSite,
  validDraft,
  type MapDraft,
} from "../shared/mapEditor";
import { chartedSite, discoverySites, terrains } from "../shared/knowledge";
import { legs } from "../shared/routes";

const header = [
  "Hex",
  "Terrain",
  "Settlement?",
  "Settlement Name",
  "Dungeon?",
  "Inhabitants",
  "Fields",
  "Roads To",
  "Rivers To",
  "Ruled Stronghold",
  "Point of Interest",
  "Discovery",
  "DM Only Information",
];
const extra = [
  "Hex",
  "Point of Interest",
  "Site Name",
  "Ruled Stronghold",
  "Discovery",
];
const rows = [
  header,
  ...addresses.map((k) =>
    k === "4.4"
      ? [
          k,
          "Forest",
          "Village",
          "Alder",
          "Yes",
          "Deer",
          "Yes",
          "3.4, 5.4",
          "4.3, 3.5",
          "",
          "Shrine",
          "DM reveal only",
          "secret",
        ]
      : k === "3.4"
        ? [k, "Plain", "", "", "", "", "", "4.4"]
        : [k, "Plain"],
  ),
];
const more = [
  extra,
  ["4.4", "Tower", "West", "Yes"],
  ["4.4", "Hamlet", "Hollow"],
  ["4.4", "Camp", "Traders"],
];
const empty = { cells: {} };
it("08.14 accepts Stop from either end of a border link and checks the segment type", () => {
  const book = (at: string, value: string) => [
    ["Hex", "Terrain", "Roads To", "Rivers To"],
    ...addresses.map((k) => [
      k,
      "Plain",
      k === at ? value : k === "1.5" ? "0.5" : "",
      k === "0.5" ? "1.5, Stop" : "",
    ]),
  ];
  const sheet = book("0.5", "Stop");
  const { draft } = workbookDraft(sheet, empty);
  expect(draft.network?.stops).toEqual([
    { at: "0.5", kind: "Road" },
    { at: "0.5", kind: "River" },
  ]);
  expect(workbookDraft(sheet, draft).draft).toEqual(draft);
  expect(workbookDraft(book("0.5", "1.5"), empty).draft.network?.stops).toEqual(
    [{ at: "0.5", kind: "River" }],
  );
  expect(() => workbookDraft(book("4.4", "Stop"), empty)).toThrow(/border/);
  expect(() => workbookDraft(book("4.0", "Stop"), empty)).toThrow(/segment/);
});
const center = grid.find((c) => c.key === "4.4")!;
describe("08.7c Inhabitants workbooks", () => {
  it("imports the downloadable Population example through both screens and keeps groups private", async () => {
    const book = read(readFileSync("public/Inhabitants.xlsx"));
    const file = () => {
      const buffer = write(book, { type: "array", bookType: "xlsx" });
      return {
        name: "Demo.xlsx",
        size: buffer.byteLength,
        arrayBuffer: async () => buffer,
      } as File;
    };
    expect(
      (await importWorkbook(file(), empty)).draft.cells["3.4"].populationGroups,
    ).toBeUndefined();
    book.Sheets.Inhabitants = book.Sheets.Example;
    book.Sheets.Population = book.Sheets["Population Example"];
    book.Sheets.Inhabitants.U2 = { t: "s", v: "Yes" };
    book.Sheets.Inhabitants.U3 = { t: "s", v: "No" };
    const { draft } = await importWorkbook(file(), empty);
    expect(draft.cells["2.7"]).toMatchObject({
      landmark: "Monster Community",
      siteName: "Willow Court",
      hexPopulation: 0,
      taxablePopulation: 0,
      populationGroups: [
        {
          group: "Water sprites",
          kind: "Hostiles",
          reaction: "Neutral",
          count: 32,
        },
      ],
    });
    expect(draft.cells["3.7"].landmark).toBe("Monster Nest");
    expect(draft.cells["2.7"].imported).toContain("Herons, frogs");
    expect(JSON.stringify(mapRecord(draft.cells["2.7"]))).not.toMatch(
      /Herons|Water sprites|Neutral/,
    );
    expect(draft.cells["2.0"].drawing! & fields).toBe(fields);
    expect((draft.cells["3.0"].drawing ?? 0) & fields).toBe(0);
    const cell = draft.cells["3.4"];
    expect(populationTotals(cell.populationGroups!)).toEqual({
      hexPopulation: 184,
      taxablePopulation: 128,
      hostiles: 20,
      travelers: 7,
      creatures: 3,
    });
    expect(cell.populationGroups).toContainEqual(
      expect.objectContaining({
        siteName: "Briar Fort",
        kind: "Hostiles",
        count: 20,
      }),
    );
    expect(JSON.stringify(mapRecord(cell))).not.toMatch(
      /Druid Circle|Bandits|populationGroups|taxablePopulation|128|184/,
    );
    expect(issues(draft)).toEqual([]);
    expect(issues({ cells: { "3.4": { ...cell, sites: undefined } } })).toEqual(
      ["3.4"],
    );
    expect(
      validDraft({ cells: { "3.4": { ...cell, hexPopulation: 204 } } }),
    ).toBe(false);
    const old = await readTerritoryWorkbook(file());
    expect(old.find((r) => r.hexNumber === "2.0")?.establishedFields).toBe(
      true,
    );
    expect(old.find((r) => r.hexNumber === "3.0")?.establishedFields).toBe(
      false,
    );
    expect(old.find((r) => r.hexNumber === "3.4")).toMatchObject({
      hexPopulationValue: 184,
      taxablePopulation: 128,
      potentialHostileEncounterPopulation: 20,
      populationGroups: cell.populationGroups,
    });
    expect(old.find((r) => r.hexNumber === "4.4")).toMatchObject({
      hexPopulationValue: 36,
      taxablePopulation: 0,
    });
    expect(
      old.find((r) => r.hexNumber === "5.4")?.taxablePopulation,
    ).toBeUndefined();
    expect(old.find((r) => r.hexNumber === "2.3")).toMatchObject({
      hexPopulationValue: null,
      potentialHostileEncounterPopulation: 6,
    });
    expect((await importWorkbook(file(), draft)).conflicts).toEqual([]);
    delete book.Sheets.Population;
    for (const column of ["I", "L"])
      book.Sheets.Inhabitants[column + "53"] = { t: "n", v: 12 };
    await expect(readTerritoryWorkbook(file())).rejects.toThrow(
      /never taxable/,
    );
  });
  it("keeps dungeon contents and extra site notes private, including when promoting a site", () => {
    const main = [
      [
        "Hex",
        "Terrain",
        "Settlement?",
        "Settlement Name",
        "Dungeon?",
        "Dungeon Name",
        "Dungeon Contents",
      ],
      [
        "4.4",
        "Forest",
        "Village",
        "Vale",
        "Yes",
        "Underhill",
        "A sleeping wyrm",
      ],
    ];
    const sites = [
      [...extra, "DM Notes"],
      ["4.4", "Druid Circle", "Old Oaks", "", "", "An acorn key"],
      ["4.4", "Monster Community", "Court"],
    ];
    const groups = [
      ["Hex", "Site Name", "Group", "Type", "Count", "Reaction"],
      ["4.4", "Vale", "Farmers", "Taxable residents", "45"],
      ["4.4", "Old Oaks", "Druids", "Tax-exempt residents", "21"],
      ["4.4", "Court", "Sprites", "Hostiles", "9", "Neutral"],
    ];
    const read = (base: MapDraft = empty) =>
      workbookDraft(main, base, sites, false, groups);
    const draft = read().draft;
    const cell = draft.cells["4.4"];
    expect(cell).toMatchObject({ hexPopulation: 66, taxablePopulation: 45 });
    expect(cellSites(cell).map((s) => s.siteNotes)).toEqual([
      undefined,
      "A sleeping wyrm",
      "An acorn key",
      undefined,
    ]);
    expect(removeSite(cell).siteNotes).toBe("A sleeping wyrm");
    expect(removeSite(removeSite(cell)).siteNotes).toBe("An acorn key");
    expect(JSON.stringify(mapRecord(cell))).not.toMatch(
      /wyrm|acorn|siteNotes|Neutral/,
    );
    expect(
      discoverySites(mapRecord(cell).discovery).map((s) => s.mode),
    ).toEqual(["mapped", "private", "private", "private"]);
    expect(read(draft).conflicts).toEqual([]);
    groups[3][5] = "Wary";
    expect(read(draft).conflicts).toHaveLength(1);
    groups[1][1] = "Court";
    expect(() => read()).toThrow(/never taxable/);
    groups[1][1] = "";
    expect(() => read()).toThrow(/never taxable/);
    groups[1][1] = "Vale";
    main[1][4] = "";
    expect(() => read()).toThrow(/Dungeon\?/);
  });
  it("reviews the replacement of a legacy unnamed dungeon with a nest without deleting documented dungeons", () => {
    const main = [
      ["Hex", "Terrain", "Settlement?", "Settlement Name"],
      ["2.7", "Pond", "Monster Nest", "Reed den"],
    ];
    const prior = {
      cells: {
        "2.7": { terrain: "Pond", landmark: "Dungeon", access: "private" },
      },
    } as const;
    const change = workbookDraft(main, prior);
    expect(change.draft.cells["2.7"].landmark).toBe("Dungeon");
    const resolve = (p: typeof change) =>
      cellSites(p.resolve(new Set(p.conflicts.map((_, i) => i))).cells["2.7"]);
    expect(resolve(change).map((s) => s.landmark)).toEqual(["Monster Nest"]);
    expect(
      resolve(
        workbookDraft(main, {
          cells: {
            "2.7": { ...prior.cells["2.7"], siteNotes: "Underground maze" },
          },
        }),
      ),
    ).toHaveLength(2);
  });
  it("matches groups to their own sites, validates totals and reviews group-only changes", () => {
    const h = [
      "Hex",
      "Terrain",
      "Settlement?",
      "Settlement Name",
      "Hex Population Values",
      "Taxable Population",
      "Potential Hostile Encounter Population",
    ];
    const main = [h, ["4.4", "Plain", "Village", "Vale", "", "", ""]];
    const sites = [
      ["Hex", "Point of Interest", "Site Name"],
      ["4.4", "Fort", "Bandit Hill"],
    ];
    const headings = ["Hex", "Site Name", "Group", "Type", "Count"];
    const rows = [
      headings,
      ["4.4", "Vale", "", "Taxable residents", "60"],
      ["4.4", "", "Druid Circle", "Tax-exempt residents", "40"],
      ["4.4", "Bandit Hill", "Bandits", "Hostiles", "20"],
    ];
    const apply = (groups: string[][], base: MapDraft = empty) =>
      workbookDraft(main, base, sites, false, groups);
    const a = apply(rows).draft;
    expect(apply([headings, ...rows.slice(1).reverse()], a).conflicts).toEqual(
      [],
    );
    expect(a.cells["4.4"]).toMatchObject({
      hexPopulation: 100,
      taxablePopulation: 60,
    });
    const change = apply([...rows, ["4.4", "", "Wolves", "Creatures", "3"]], a);
    expect(change.conflicts).toHaveLength(1);
    expect(change.draft.cells["4.4"].populationGroups).toHaveLength(3);
    expect(
      change.resolve(new Set([0])).cells["4.4"].populationGroups,
    ).toHaveLength(4);
    expect(apply([headings, rows[3]]).draft.cells["4.4"]).toMatchObject({
      hexPopulation: 0,
      taxablePopulation: 0,
    });
    for (const bad of [
      rows[1],
      ["4.4", "Unknown", "", "Hostiles", "1"],
      ["2.0", "Vale", "", "Taxable residents", "1"],
      ["4.4", "", "", "Travelers", "3"],
      ["4.4", "", "Caravan", "Travelers", ""],
      ["4.4", "", "A", "Other", "10"],
      ["4.4", "", "B", "Creatures", "2.1"],
    ])
      expect(() => apply([...rows, bad])).toThrow();
    for (const i of [4, 5, 6]) {
      main[1][i] = "200";
      expect(() => apply(rows)).toThrow(/disagree/);
      main[1][i] = "";
    }
  });
  it("reports untyped named settlements and conflicting counts in one import attempt", () => {
    const main = [
      [
        "Hex",
        "Terrain",
        "Settlement?",
        "Settlement Name",
        "Dungeon?",
        "Potential Hostile Encounter Population",
      ],
      ["2.0", "Forest", "", "Ash Grove", "Yes", ""],
      ["3.0", "Plain", "Thorp", "Brook", "", "7"],
      ["4.0", "Hills", "", "High Dale", "", ""],
    ];
    const groups = [
      ["Hex", "Site Name", "Group", "Type", "Count"],
      ["2.0", "Ash Grove", "Keepers", "Tax-exempt residents", "24"],
      ["3.0", "Brook", "Farmers", "Taxable residents", "72"],
      ["4.0", "High Dale", "Miners", "Taxable residents", "120"],
    ];
    const apply = () => workbookDraft(main, empty, [], false, groups);
    expect(apply).toThrow(
      /row 2 · 2\.0 .*Settlement\?.*Ash Grove.*\n.*row 3 · 3\.0 .*hostiles 7 vs 0.*\n.*row 4 · 4\.0 .*Settlement\?.*High Dale/,
    );
    main[1][2] = "Thorp";
    main[3][2] = "Hamlet";
    groups.push(["3.0", "", "Raiders", "Hostiles", "7"]);
    const { cells } = apply().draft;
    expect(cellSites(cells["2.0"])).toMatchObject([
      { landmark: "Thorp", siteName: "Ash Grove" },
      { landmark: "Dungeon", access: "private" },
    ]);
    expect(cells["3.0"]).toMatchObject({
      hexPopulation: 72,
      taxablePopulation: 72,
    });
    groups[3][1] = "Wrong name";
    expect(apply).toThrow(/one site named “Wrong name”/);
  });
  it("09.8a maps every dropdown label on both worksheets, including older names", () => {
    const book = read(readFileSync("public/Inhabitants.xlsx"), {
      bookFiles: true,
    }) as ReturnType<typeof read> & {
      files: Record<string, { content: Uint8Array }>;
    };
    const aliases: Record<string, string> = {
      Badlands: "Rough",
      Lake: "Pond",
      Swamp: "Marsh",
      Spring: "Pond",
      "Valley Scrub": "Scrub",
      "Forest Hills": "Forest",
    };
    const expected = [...terrains, ...Object.keys(aliases)];
    for (const id of [1, 4]) {
      const raw = Buffer.from(
        book.files["xl/worksheets/sheet" + id + ".xml"].content,
      ).toString();
      const xml = new DOMParser().parseFromString(raw, "application/xml");
      const choices = Array.from(
        xml.getElementsByTagNameNS("*", "dataValidation"),
      ).filter((el) => el.getAttribute("sqref") === "B2:B62");
      expect(choices).toHaveLength(1);
      expect(choices[0].textContent?.replaceAll('"', "").split(",")).toEqual(
        expected,
      );
    }
    const labels = [...expected, "Mountain", " Valleys ", "MOUNTAINS ROAD"];
    const importRows = [
      ["Hex", "Terrain"],
      ...addresses.map((k, i) => [k, labels[i % labels.length]]),
    ];
    const { draft } = workbookDraft(importRows, empty);
    expect(validDraft(draft)).toBe(true);
    for (const [i, key] of addresses.entries()) {
      const name = labels[i % labels.length];
      const type =
        aliases[name] ??
        (
          {
            Mountain: "Mountains",
            " Valleys ": "Valley",
            "MOUNTAINS ROAD": "Mountains",
          } as Record<string, string>
        )[name] ??
        name;
      expect(draft.cells[key].terrain).toBe(type);
      expect(draft.cells[key].issue).toBeUndefined();
    }
  });
  it("09.8a clears a superseded warning only on approval without changing roads, rivers or a site", () => {
    const base: MapDraft = {
      cells: {
        "4.4": {
          issue: "Choose terrain for mountains.",
          drawing: 65,
          landmark: "Tower",
          notes: "Hidden",
        },
      },
    };
    const r = workbookDraft(
      [
        ["Hex", "Terrain"],
        ["4.4", "Mountains"],
      ],
      base,
    );
    expect(r.draft.cells["4.4"]).toEqual(base.cells["4.4"]);
    const i = r.conflicts.findIndex((s) => s.includes("Terrain"));
    expect(i).toBeGreaterThanOrEqual(0);
    const updated = r.resolve(new Set([i])).cells["4.4"];
    expect(updated).toMatchObject({
      terrain: "Mountains",
      drawing: 65,
      landmark: "Tower",
      notes: "Hidden",
    });
    expect(updated.issue).toBeUndefined();
  });
  it("08.14 joins each of the 156 neighboring pairs from either row for roads and rivers", () => {
    // Compute the expected endpoints from the rendered positions, independently
    // of the route bits. Test one direction per workbook, including the row-0 keys.
    let count = 0;
    for (let i = 0; i < 6; i++) {
      const x = 100 * Math.cos((i * Math.PI) / 3),
        y = 100 * Math.sin((i * Math.PI) / 3);
      const rows = [["Hex", "Terrain", "Roads To", "Rivers To"]];
      const expected = new Map<string, string[]>();
      for (const a of grid) {
        const b = grid.find(
          (c) => Math.hypot(c.x - a.x - x, c.y - a.y - y) < 0.001,
        );
        rows.push([a.key, "Plain", b?.key ?? "", b?.key ?? ""]);
        if (!b) continue;
        count++;
        for (const [from, to] of [
          [a, b],
          [b, a],
        ])
          expected.set(from.key, [...(expected.get(from.key) ?? []), to.key]);
      }
      const { draft, conflicts } = workbookDraft(rows, empty);
      expect(conflicts).toEqual([]);
      for (const a of grid) {
        const links = legs(draft, a.key);
        expect(links.every((l) => l.paired)).toBe(true);
        for (const kind of ["Road", "River"])
          expect(
            links
              .filter((l) => l.kind === kind)
              .map((l) => l.to)
              .sort(),
          ).toEqual((expected.get(a.key) ?? []).sort());
      }
    }
    expect(count).toBe(312);
  });
  it("places each named example at its printed coordinate and preserves the original eleven columns", () => {
    const book = read(readFileSync("public/Inhabitants.xlsx"));
    const sheet = (name: string) =>
      utils.sheet_to_json<string[]>(book.Sheets[name], {
        header: 1,
        defval: "",
        blankrows: false,
      });
    const blank = sheet("Inhabitants"),
      example = sheet("Example");
    expect(blank[0].slice(0, 11)).toEqual([
      "Hex",
      "Terrain",
      "Inhabitants",
      "Dungeon?",
      "Settlement?",
      "Settlement Name",
      "Settlement Inhabitants?",
      "Potential Hostile Encounter Population",
      "Hex Population Values",
      "Reaction",
      "DM Only Information",
    ]);
    expect(example[0]).toEqual(blank[0]);
    expect(
      blank
        .slice(1)
        .map((row) => row[0])
        .sort(),
    ).toEqual([...addresses].sort());
    const extra = sheet("Sites");
    const initial = workbookDraft(blank, empty, extra).draft;
    expect(addresses.flatMap((k) => cellSites(initial.cells[k]))).toEqual([]);
    const { draft } = workbookDraft(example, empty, extra);
    expect(draft.cells["3.4"]).toMatchObject({
      hexPopulation: 184,
      taxablePopulation: 128,
    });
    expect(draft.cells["4.4"]).toMatchObject({
      hexPopulation: 36,
      taxablePopulation: 0,
    });
    expect(draft.cells["5.4"].hexPopulation).toBe(14);
    expect(draft.cells["5.4"].taxablePopulation).toBeUndefined();
    expect(JSON.stringify(mapRecord(draft.cells["3.4"]))).not.toMatch(
      /184|128|Population/,
    );
    const cell = draft.cells["4.4"];
    expect(discoverySites(mapRecord(cell).discovery)).toEqual([
      { landmark: "Keep", siteName: "Bracken Hall", mode: "mapped" },
      { landmark: "Shrine", siteName: "Wayside Chapel", mode: "scout" },
      { landmark: "Dungeon", siteName: "The Underkeep", mode: "private" },
    ]);
    expect(cellSites(draft.cells["2.3"])[0]).toMatchObject({
      landmark: "Cave",
      siteName: "Wolf Hollow",
    });
    expect(workbookDraft(example, draft, extra).conflicts).toEqual([]);
    const legacy = workbookDraft(
      example.map((r) => r.slice(0, 11)),
      empty,
    ).draft;
    expect(legacy.cells["3.4"].hexPopulation).toBe(184);
    expect(legacy.cells["3.4"].taxablePopulation).toBeUndefined();
    expect(cellSites(legacy.cells["4.4"]).map((s) => s.landmark)).toEqual([
      "Keep",
      "Dungeon",
    ]);
  });
  it("distinguishes zero from unknown and reviews the total and taxable counts as one choice", () => {
    const headings = [
      "Hex",
      "Terrain",
      "Hex Population Values",
      "Taxable Population",
    ];
    const counts = (total: string, taxable: string) => [
      headings,
      ["4.4", "Plain", total, taxable],
    ];
    const initial = workbookDraft(counts("1,100", ""), empty).draft;
    const update = workbookDraft(counts("", "0"), initial);
    expect(update.conflicts).toHaveLength(1);
    expect(update.draft.cells["4.4"].taxablePopulation).toBeUndefined();
    const zero = update.resolve(new Set([0]));
    expect(changedKeys(initial, zero)).toEqual(["4.4"]);
    expect(zero.cells["4.4"]).toMatchObject({
      hexPopulation: 1100,
      taxablePopulation: 0,
    });
    expect(workbookDraft(counts("", ""), zero).conflicts).toEqual([]);
    const adjusted = workbookDraft(counts("184", "128"), zero);
    expect(adjusted.conflicts).toHaveLength(1);
    const next = adjusted.resolve(new Set([0]));
    expect(next.cells["4.4"]).toMatchObject({
      hexPopulation: 184,
      taxablePopulation: 128,
    });
    expect(() => workbookDraft(counts("100", ""), next)).toThrow(
      /cannot exceed/,
    );
    for (const [total, taxable] of [
      ["1", "2"],
      ["0", "-1"],
      ["2.5", "1"],
      ["1", "1.5"],
      ["4", "unknown"],
      ["1,1", "1"],
    ])
      expect(() => workbookDraft(counts(total, taxable), empty)).toThrow(
        /Inhabitants row 2/,
      );
    const old = workbookDraft(
      [headings.slice(0, 3), ["4.4", "Forest", "about 100 people"]],
      empty,
    ).draft;
    expect(old.cells["4.4"].imported).toContain("about 100 people");
    expect(old.cells["4.4"].hexPopulation).toBeUndefined();
  });
  it("keeps each site's name, ruler and discovery setting separate during selective reimport", () => {
    const headings = [
      "Hex",
      "Terrain",
      "Settlement?",
      "Settlement Name",
      "Settlement Ruled",
      "Settlement Discovery",
      "Point of Interest",
      "Point of Interest Name",
      "Point of Interest Ruled",
      "Point of Interest Discovery",
      "Dungeon?",
      "Dungeon Name",
      "Dungeon Discovery",
    ];
    const row = [
      "4.4",
      "Forest",
      "Keep",
      "East",
      "Yes",
      "DM reveal only",
      "Keep",
      "West",
      "No",
      "Automatic",
      "Yes",
      "Hollow",
      "Scouting",
    ];
    const initial = workbookDraft([headings, row], empty).draft;
    const places = (draft: MapDraft) =>
      discoverySites(mapRecord(draft.cells["4.4"]).discovery);
    expect(places(initial).map((s) => [s.siteName, s.mode])).toEqual([
      ["East", "private"],
      ["West", "hidden"],
      ["Hollow", "scout"],
    ]);
    row[5] = "Automatic";
    row[8] = "Yes";
    row[12] = "";
    const plan = workbookDraft([headings, row], initial);
    expect(places(plan.draft)).toEqual(places(initial));
    const west = plan.conflicts.findIndex((s) => s.includes("Keep · West"));
    expect(places(plan.resolve(new Set([west]))).map((s) => s.mode)).toEqual([
      "private",
      "mapped",
      "scout",
    ]);
    expect(
      places(plan.resolve(new Set(plan.conflicts.keys()))).map((s) => s.mode),
    ).toEqual(["mapped", "mapped", "private"]);
  });
  it("offers to name an unambiguous unnamed symbol without replacing linked or multiple sites", () => {
    const base = workbookDraft(rows, empty).draft;
    const named = rows.map((r, i) => [
      ...r,
      i === 0 ? "Point of Interest Name" : r[0] === "4.4" ? "Lantern" : "",
    ]);
    const plan = workbookDraft(named, base);
    expect(plan.conflicts).toHaveLength(1);
    expect(plan.conflicts[0]).toContain(
      "Shrine (private) → Shrine · Lantern (private)",
    );
    expect(cellSites(plan.draft.cells["4.4"])[1].siteName).toBeUndefined();
    const next = plan.resolve(new Set([0]));
    expect(cellSites(next.cells["4.4"])).toHaveLength(3);
    expect(cellSites(next.cells["4.4"])[1].siteName).toBe("Lantern");
    expect(workbookDraft(named, next).conflicts).toEqual([]);
    const ambiguous = workbookDraft(named, base, [
      extra,
      ["4.4", "Shrine", "West"],
    ]);
    expect(
      ambiguous.conflicts.filter((s) => s.includes("Add site")),
    ).toHaveLength(2);
    base.cells["4.4"].sites![0].directoryId = "place/old";
    expect(workbookDraft(named, base).conflicts[0]).toContain("Add site");
  });
  it("retains the original single point name and discovery convention", () => {
    const old = [
      ["Terrain", "Hex", "Point of Interest", "Settlement Name", "Discovery"],
      ["Hills", "4.4", "Cave", "Echo Hall", "DM reveal only"],
    ];
    expect(workbookDraft(old, empty).draft.cells["4.4"]).toMatchObject({
      landmark: "Cave",
      siteName: "Echo Hall",
      access: "private",
    });
  });
  it("reports an orphaned name, invalid rule or conflicting flag with its source row", () => {
    const headings = [
      "Hex",
      "Terrain",
      "Point of Interest",
      "Point of Interest Name",
      "Point of Interest Discovery",
      "Dungeon?",
      "Dungeon Name",
      "Dungeon Discovery",
      "Settlement Discovery",
    ];
    for (const settings of [
      ["", "Shrine name"],
      ["Cave", "C".repeat(121)],
      ["Camp", "Fair", "Public"],
      ["", "", "", "No", "Vault"],
      ["Dungeon", "Tower", "", "Yes", "Vault"],
      ["", "", "", "Yes", "Vault", "Public"],
      ["", "", "", "", "", "", "Scouting"],
    ]) {
      expect(() =>
        workbookDraft([headings, ["4.4", "Plain", ...settings]], empty),
      ).toThrow(/Inhabitants row 2/);
    }
  });
  it("retains a registered place when accepting a workbook discovery change", () => {
    const base = workbookDraft(rows, empty, more).draft;
    const tower = base.cells["4.4"].sites!.find((s) => s.landmark === "Tower")!;
    tower.directoryId = "place/west";
    tower.access = "private";
    const result = workbookDraft(rows, base, more);
    const index = result.conflicts.findIndex((s) => s.includes("Tower · West"));
    expect(index).toBeGreaterThanOrEqual(0);
    const cell = result.resolve(new Set([index])).cells["4.4"];
    const linked = cell.sites!.filter(
      (s) => s.directoryId === tower.directoryId,
    );
    expect(linked).toHaveLength(1);
    expect(linked[0].access).toBeUndefined();
    expect(tower.access).toBe("private");
    expect(JSON.stringify(mapRecord(cell))).not.toContain("place/west");
  });
  it("draws the same reciprocal routes as the hand tool and never toggles a repeated link", () => {
    const { draft, conflicts } = workbookDraft(rows, empty, more);
    expect(conflicts).toEqual([]);
    let manual: MapDraft = empty;
    for (const [key, kind] of [
      ["3.4", "road"],
      ["5.4", "road"],
      ["4.3", "river"],
      ["3.5", "river"],
    ]) {
      manual = line(manual, key, center, kind === "road")!;
    }
    for (const k of addresses)
      expect(draft.cells[k].drawing ?? 0).toBe(
        (manual.cells[k]?.drawing ?? 0) | (k === "4.4" ? fields : 0),
      );
    const repeated = workbookDraft(rows, draft, more);
    expect(repeated.conflicts).toEqual([]);
    expect(changedKeys(draft, repeated.draft)).toEqual([]);
  });
  it("filters sites separately and keeps the primary symbol independent of the settlement remembered on passage", () => {
    const { draft } = workbookDraft(rows, empty, more);
    const cell = draft.cells["4.4"];
    expect(cell.sites).toHaveLength(5);
    const d = mapRecord(cell).discovery;
    expect(discoverySites(d).map((s) => s.mode)).toEqual([
      "mapped",
      "private",
      "private",
      "mapped",
      "passage",
      "scout",
    ]);
    const place = { hexId: "F5", cellKey: "4.4" };
    expect(chartedSite(place, d)).toMatchObject({
      siteCount: 2,
      description: "Village · Alder / Tower · West",
    });
    expect(chartedSite(place, d, true)).toMatchObject({
      siteCount: 3,
      description: "Village · Alder / Tower · West / Hamlet · Hollow",
    });
    const view = painted(draft, "F5", {
      characterId: "pc",
      hexId: "F5",
      present: true,
      allowed: ["4.4"],
      here: "4.4",
      memories: [],
      scouted: [],
    });
    expect(JSON.stringify([...view])).not.toMatch(
      /Shrine|Dungeon|Forest|drawing|secret|Deer|Traders/,
    );
    const remaining = removeSite(cell);
    expect(remaining).toMatchObject({
      landmark: "Shrine",
      access: "private",
      drawing: cell.drawing,
      terrain: "Forest",
    });
    expect(
      chartedSite(place, mapRecord(remaining).discovery)?.description,
    ).toBe("Tower · West");
    expect(remaining.sites).toHaveLength(4);
  });
  it("protects a cleared forest, removed camp, erased routes, notes and scouting changes until individually accepted", () => {
    const prior = workbookDraft(rows, empty, more).draft;
    const base = eraseCell(prior, center);
    base.cells["4.4"] = {
      terrain: "Plain",
      notes: "changed in play",
      inhabitants: "Boar",
    };
    const result = workbookDraft(rows, base, more);
    expect(result.draft).toEqual(base);
    const choose = (s: string) =>
      result.conflicts.findIndex((x) => x.includes(s));
    const accepted = result.resolve(
      new Set([
        choose("Tower · West"),
        choose("Road · 3.4"),
        choose("Inhabitants · Boar"),
      ]),
    );
    expect(accepted.cells["4.4"]).toMatchObject({
      landmark: "Tower",
      terrain: "Plain",
      inhabitants: "Deer",
      ruled: true,
      notes: "changed in play",
    });
    expect(accepted.cells["4.4"].sites).toBeUndefined();
    expect(accepted.cells["4.4"].drawing).toBe(8);
    expect(accepted.cells["3.4"].drawing).toBe(1);
    expect(base.cells["4.4"].drawing).toBeUndefined();
    expect(workbookDraft(rows, empty, more, true).draft).toEqual(empty);
  });
  it("rejects broken routes, conflicting site settings and malformed additional sites", () => {
    for (const bad of ["4.4", "2.0", "9.9", "3.4,wrong"])
      expect(() =>
        workbookDraft(
          [header, ["4.4", "Plain", "", "", "", "", "", bad]],
          empty,
        ),
      ).toThrow(/adjacent/);
    for (const bad of [
      ["4.4", "Village", "E", "", "unrecognized"],
      ["4.4", "Castle", "E", "sometimes"],
      ["4.4", "Village", "E", "Yes"],
      ["0.0", "Castle"],
      ["4.4", "Shrine"],
    ])
      expect(() => workbookDraft(rows, empty, [extra, bad])).toThrow();
    for (const s of [
      { landmark: "Cave", notes: "private" },
      { landmark: "Bogus" },
      { landmark: "Town", access: "mapped" },
      { landmark: "Tower", ruled: 1 },
      null,
    ])
      expect(
        validDraft({ cells: { "4.4": { landmark: "Village", sites: [s] } } }),
      ).toBe(false);
  });
});
