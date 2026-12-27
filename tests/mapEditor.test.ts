import { it, expect } from "vitest";
import {
  addresses,
  issues,
  validDraft,
  changedKeys,
  fields,
  type MapDraft,
} from "../shared/mapEditor";
import { workbookDraft } from "../src/app/mapImport";
import { eraseCell, painted, line } from "../src/app/mapPainting";
import { grid } from "../src/app/localGrid";
import { mapChanges } from "../src/app/mapChanges";
import { mapRecord } from "../shared/mapEditor";

it("08.7a removes only a camp without touching terrain or roads", () => {
  const hexId = "damocles/M4",
    format = "campaign-map/v1";
  const initial = {
    cells: {
      "4.4": {
        terrain: "Forest",
        drawing: 4096,
        notes: "DM only",
        observable: true,
        inhabitants: "Wolves",
      },
    },
  } as const;
  const patch = {
    format,
    hexId,
    cells: { "4.4": { landmark: "Camp", siteName: "Bandits" } },
    paths: ["road", "river"].map((kind) => ({
      kind,
      from: "4.4",
      to: "3.4",
      present: true,
    })),
  };
  const next = mapChanges(patch, initial, hexId).draft;
  expect(next.cells["4.4"].drawing).toBeGreaterThan(4096);
  expect(mapChanges(patch, next, hexId).draft).toEqual(next);
  const removed = mapChanges(
    { hexId, format, cells: { "4.4": { landmark: null } } },
    next,
    hexId,
  ).draft;
  expect(removed.cells["4.4"]).toMatchObject({
    ...initial.cells["4.4"],
    drawing: next.cells["4.4"].drawing,
  });
  expect(removed.cells["4.4"].landmark).toBeUndefined();
  expect(removed.cells["4.4"].siteName).toBeUndefined();
  expect(removed.cells["3.4"]).toEqual(next.cells["3.4"]);
  for (const bad of [
    { hexId: "damocles/F5" },
    { publish: true },
    { cells: { "0.0": {} } },
    { cells: { "4.4": { notes: "replace" } } },
    { paths: [{ kind: "river", from: "4.4", to: "2.0", present: true }] },
  ])
    expect(() => mapChanges({ ...patch, ...bad }, initial, hexId)).toThrow();
});
it("08.7a identifies public settlement classes without treating ruined cities as active ones", () => {
  const rows = [
    [
      "Hex",
      "Terrain",
      "Settlement?",
      "Settlement Name",
      "Inhabitants",
      "DM Only Information",
    ],
    ["2.0", "Plain", "ruins (city)", "Oath", "none", "secret"],
    ["3.0", "Plain", "village", "Appleford", "Wolves", "secret"],
    ["4.0", "Plain", "tower (deserted)", "East", "none", "secret"],
    ["5.0", "Plain", "hamlet", "North", "none", "secret"],
  ];
  const cells = workbookDraft(rows, blank).draft.cells;
  expect(cells["2.0"].proposed).toBe("Ruins");
  expect(cells["2.0"].landmark).toBeUndefined();
  expect(mapRecord(cells["3.0"]).discovery).toMatchObject({
    mode: "mapped",
    siteName: "Appleford",
    inhabitants: "Wolves",
  });
  expect(mapRecord(cells["4.0"]).discovery.mode).toBe("hidden");
  expect(mapRecord(cells["5.0"]).discovery.mode).toBe("passage");
  expect(mapRecord(cells["5.0"]).landmark).toBeUndefined();
  expect(JSON.stringify(Object.values(cells).map(mapRecord))).not.toMatch(
    /secret/,
  );
});

const blank = { cells: {} };
it("erases an entire subhex, including both halves of all connected routes", () => {
  const center = grid.find((c) => c.key === "4.4")!;
  let draft: MapDraft = {
    reference: "retained",
    cells: {
      "4.4": {
        terrain: "Pine forest",
        landmark: "Village",
        drawing: fields,
        notes: "private",
        imported: "sheet",
        inhabitants: "Deer",
        siteName: "Hill",
        activity: "Trade",
        observable: true,
      },
      "3.4": { terrain: "Hills", drawing: fields | 8 | 512, notes: "Keep" },
    },
  };
  for (const neighbor of grid) {
    for (const road of [true, false])
      draft = line(draft, center.key, neighbor, road) ?? draft;
  }
  const before = structuredClone(draft);
  expect(draft.cells["4.4"].drawing).toBe(8191);
  const erased = eraseCell(draft, center);
  expect(erased.cells[center.key]).toBeUndefined();
  expect(erased.cells["3.4"]).toEqual({
    terrain: "Hills",
    drawing: fields | 8 | 512,
    notes: "Keep",
  });
  expect(Object.values(erased.cells).filter((c) => c.drawing)).toHaveLength(1);
  expect(erased.reference).toBe("retained");
  expect(draft).toEqual(before);
});

it("defaults workbook terrain to fog, showing only a passing settlement at the exact position", () => {
  const rows = [
    ["Hex", "Terrain", "Settlement?", "Settlement Name"],
    ["4.4", "Pine Forest Road", "hamlet", "Stone End"],
    ["3.4", "forest", "thorp", "Another"],
    ["2.0", "badlands", "village", "West"],
    ["5.0", "Valley Scrub"],
    ["6.0", "Spring"],
    ["1.1", "Forest Hills"],
  ];
  const { draft } = workbookDraft(rows, blank);
  expect(draft.cells["4.4"]).toMatchObject({
    terrain: "Pine forest",
    observable: false,
  });
  expect(draft.cells["4.4"].imported).toContain("Pine Forest Road");
  expect(rows.slice(1).map(([key]) => draft.cells[key].terrain)).toEqual([
    "Pine forest",
    "Forest",
    "Rough",
    "Scrub",
    "Pond",
    "Forest",
  ]);
  const visit = {
    present: true,
    characterId: "pc",
    hexId: "M4",
    here: "4.4",
    allowed: ["4.4"],
    memories: [],
    scouted: [],
  };
  const view = painted(draft, visit.hexId, visit);
  expect(view.size).toBe(2);
  expect(view.get("4.4")?.charted?.description).toBe("Hamlet · Stone End");
  expect(view.get("4.4")?.current).toBeUndefined();
  expect(view.get("2.0")?.charted?.terrain).toBeUndefined();
  expect(view.get("3.4")).toBeUndefined();
});
const headers = [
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
];
const entries = addresses.map((key) => [
  Number(key),
  "plain",
  "DM population",
  "no",
  "no",
  "",
  "",
  "0",
  "1",
  "hostile",
  "hidden",
]);
const base = {
  cells: {
    "4.4": {
      terrain: "Hills",
      notes: "My own note",
      landmark: "Tower",
      drawing: fields,
      observable: true,
    },
  },
} as const;

it("08.7 imports the 61 printed coordinates, preserves manual layers, and supports a second upload", () => {
  const rows = [headers, ...entries];
  const result = workbookDraft(rows, base);
  expect(result.draft).toEqual(base);
  const first = {
    count: result.count,
    draft: result.resolve(new Set(result.conflicts.keys())),
  };
  expect(workbookDraft(rows, first.draft).conflicts).toEqual([]);
  expect(issues(first.draft)).toEqual([]);
  expect(first.count).toBe(61);
  expect(first.draft.cells["4.4"]).toMatchObject({
    ...base.cells["4.4"],
    terrain: "Plain",
  });
  expect(first.draft.cells["2.0"].imported).toContain("DM population");
  expect(
    changedKeys(first.draft, workbookDraft(rows, first.draft).draft),
  ).toEqual([]);
  expect(
    changedKeys(
      first.draft,
      workbookDraft(
        [["Hex", "Terrain"], ...entries.map((r) => r.slice(0, 2))],
        first.draft,
      ).draft,
    ),
  ).toEqual([]);
});
it("08.7 reports missing, invalid and duplicate addresses even with the right total", () => {
  const r = workbookDraft(
    [
      headers,
      [2, "Ocean"],
      ["2.0", "Forest"],
      ["0.0", "Pond"],
      ["4.4", "bogus"],
      ...entries.slice(4).filter((e) => e[0] !== 4.4),
    ],
    base,
  );
  expect(r.ignored).toHaveLength(1);
  expect(r.draft.cells["2.0"].terrain).toBeUndefined();
  expect(r.draft.cells["4.4"].terrain).toBe("Hills");
  expect(issues(r.draft)).toEqual(["2.0", "3.0", "4.0", "5.0", "4.4"]);
  expect(() => workbookDraft([["Hex", "Terrain", "terrain"]], blank)).toThrow(
    /duplicate/i,
  );
  expect(() => workbookDraft([["Hex"], [2]], blank)).toThrow(/Terrain/);
});
it("08.7 distinguishes a private proposal, a hidden site, terrain, activity and memory", () => {
  const result = workbookDraft(
    [
      headers,
      ["4.4", "farmland", "private", "yes", "village", "Hidden village"],
      ["2.0", "Forest", "", "yes", "no"],
      ["3.4", "hills", "", "no", "strange"],
    ],
    base,
  );
  expect(
    result.conflicts.some((change) => change.includes("Hidden village")),
  ).toBe(true);
  const draft = result.resolve(
    new Set(
      result.conflicts.flatMap((label, i) =>
        label.includes("Add site · Village") ? [] : [i],
      ),
    ),
  );
  expect(draft.cells["4.4"].landmark).toBe("Tower");
  expect(draft.cells["2.0"]).toMatchObject({
    landmark: "Dungeon",
    access: "private",
  });
  expect(draft.cells["3.4"].issue).toMatch(/site/);
  const view = {
    hexId: "M4",
    characterId: "pc",
    present: true,
    allowed: ["4.4", "2.0"],
    memories: [
      {
        place: { hexId: "M4", cellKey: "3.4" },
        kind: "observation" as const,
        date: "old",
        source: "pc",
        description: "Pond",
      },
    ],
    scouted: ["5.5"],
  };
  const tiles = painted(draft, "M4", view);
  expect(tiles.get("4.4")?.current).toMatchObject({
    terrain: "Plain",
    drawing: fields,
    landmark: undefined,
  });
  expect(tiles.get("4.4")?.charted).toBeUndefined();
  const ruled = painted(
    { cells: { "4.4": { ...draft.cells["4.4"], ruled: true } } },
    "M4",
    view,
  );
  expect(ruled.get("4.4")?.charted?.landmark).toBe("Tower");
  expect(ruled.get("4.4")?.current?.landmark).toBe("Tower");
  expect(tiles.get("2.0")).toBeUndefined();
  expect(tiles.get("3.4")?.history[0].description).toBe("Pond");
  expect(tiles.get("5.5")?.scouted).toBe(true);
  expect(JSON.stringify([...tiles])).not.toMatch(
    /Hidden village|private|My own note|Hills|Dungeon/i,
  );
  expect(painted(draft, "M4", { ...view, present: false }).size).toBe(0);
});
it("08.7 draws every adjacent pair in both directions and removes only the chosen layer", () => {
  let links = 0;
  for (const c of grid)
    for (const next of grid) {
      const road = line(blank, c.key, next, true);
      if (!road) continue;
      links++;
      const river = line(road, c.key, next, false)!;
      const removed = line(river, next.key, c, true)!;
      expect(changedKeys(removed, line(blank, next.key, c, false)!)).toEqual(
        [],
      );
      expect(changedKeys(blank, line(removed, c.key, next, false)!)).toEqual(
        [],
      );
    }
  expect(links).toBe(312);
});
it("08.7 rejects malformed drafts and private image formats", () => {
  expect(
    validDraft({ cells: { "2.0": { notes: "text", terrain: "Pond" } } }),
  ).toBe(true);
  for (const invalid of [
    { cells: [] },
    { cells: { "4.9": {} } },
    { cells: { "4.4": { drawing: 9000 } } },
    { cells: {}, reference: "data:image/svg+xml,unsafe" },
  ]) {
    expect(validDraft(invalid as unknown as MapDraft)).toBe(false);
  }
});
