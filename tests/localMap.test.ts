import { it, expect } from "vitest";
import {
  grid,
  cellAt,
  landBoundary,
  localSize,
  variants,
  radius,
} from "../src/app/localGrid";
import {
  appearance,
  indexLocal,
  positionIn,
  defaultLayers,
} from "../src/app/localMap";
import { example } from "../src/app/localExample";
import { localPosition } from "../shared/geography";
import { indexWork, workLabel } from "../src/app/mapWork";
import type { MapWork } from "../shared/land";
it("08.14 groups only controlled work with a real progress value and removes finished symbols", () => {
  const piece: MapWork = {
    cell: "4.4",
    kind: "clear",
    progress: 45,
    area: 20,
    status: "active",
  };
  const done: MapWork = { ...piece, status: "done", progress: 100 };
  const rows: MapWork[] = [
    done,
    { ...piece, status: "paused" },
    { ...piece, status: "review", progress: 100 },
    piece,
    { ...piece, status: "requested" },
    { ...piece, status: "cancelled" },
    { ...piece, status: "denied" },
    { ...piece, cell: "2.0" },
    { ...piece, cell: "0.0" },
  ];
  const index = indexWork(rows, new Set(["4.4", "0.0"]));
  expect(index.size).toBe(1);
  const cell = index.get("4.4")!;
  expect(cell.jobs.map((p) => p.status)).toEqual([
    "active",
    "review",
    "paused",
    "requested",
  ]);
  expect(cell.jobs[0].progress).toBe(45);
  expect(workLabel(cell)).toBe("4 projects · 20% cleared");
  expect(indexWork([done, { ...done, area: 80 }]).size).toBe(0);
  expect(indexWork([{ ...done, kind: "prospect" }]).size).toBe(0);
  expect(indexWork([]).size).toBe(0);
});
it("08.12 outlines adjoining parcels once and follows the scalloped edges", () => {
  const sides = (keys: string[]) =>
    landBoundary(new Set(keys)).split("M").length - 1;
  expect(sides([])).toBe(0);
  expect(sides(["4.4"])).toBe(6);
  expect(sides(["4.4", "5.4"])).toBe(10);
  expect(sides(grid.map((c) => c.key))).toBe(54);
});
it("08.12 lets owners separate roads, rivers, terrain and sites without granting new evidence", () => {
  const tile = {
    history: [
      {
        source: "Patrol",
        kind: "scouting" as const,
        date: "Spring",
        description: "Bridge",
        terrain: "Forest" as const,
        landmark: "Keep" as const,
        drawing: 4096 + 65,
        crossing: "Bridge" as const,
        arrows: [
          { kind: "Road" as const, direction: "N" as const },
          { kind: "River" as const, direction: "S" as const },
        ],
      },
    ],
  };
  expect(appearance(tile, { ...defaultLayers, roads: false })).toMatchObject({
    drawing: 4160,
    arrows: [{ kind: "River" }],
    crossing: undefined,
  });
  expect(appearance(tile, { ...defaultLayers, rivers: false })).toMatchObject({
    drawing: 4097,
    arrows: [{ kind: "Road" }],
  });
  expect(
    appearance(tile, { ...defaultLayers, terrain: false, sites: false }),
  ).toMatchObject({
    drawing: 65,
    terrain: undefined,
    landmark: undefined,
    crossing: "Bridge",
  });
  expect(appearance(tile, { ...defaultLayers, history: false })).toMatchObject({
    drawing: undefined,
    arrows: [],
    terrain: undefined,
    landmark: undefined,
  });
});
it("selects the 61 original addresses and rejects the corners, scallops and outside", () => {
  expect(grid).toHaveLength(61);
  expect(new Set(grid.map((c) => c.key)).size).toBe(61);
  for (const c of grid) {
    expect(cellAt(c)).toBe(c);
    expect(localPosition(c.key)).toMatchObject({ row: c.row, slot: c.slot });
    for (const a of [0, 1, 2, 3, 4, 5]) {
      expect(
        cellAt({
          x: c.x + Math.sin((a * Math.PI) / 3) * radius * 0.99,
          y: c.y - Math.cos((a * Math.PI) / 3) * radius * 0.99,
        }),
      ).toBe(c);
    }
  }
  const { width, height } = localSize;
  for (const x of [-1, 0, 100, 201, width - 201, width - 1, width + 1])
    for (const y of [0, 2, height - 2, height])
      expect(cellAt({ x, y })).toBeUndefined();
  expect(cellAt({ x: 0, y: height / 2 })?.key).toBe("0.4");
  expect(cellAt({ x: width, y: height / 2 })?.key).toBe("8.4");
  expect(cellAt({ x: width / 2, y: height / 2 })?.key).toBe("4.4");
});
it("uses four reproducible variants without adjacent duplicates", () => {
  const set = variants("M4");
  expect(set).toEqual(variants("M4"));
  expect(set).not.toEqual(variants("F5"));
  expect(new Set(set.values()).size).toBe(4);
  for (const a of grid)
    for (const b of grid)
      if (a !== b && Math.hypot(a.x - b.x, a.y - b.y) < 101)
        expect(set.get(a.key)).not.toBe(set.get(b.key));
  expect(example().get("4.4")?.current?.landmark).toBe("Keep");
  for (const key of ["2.4", "3.4", "4.1"])
    expect(example().get(key)?.current?.terrain).toBe("Pond");
});
it("keeps historical markers separate from live and unlocated information", () => {
  const hexId = "A",
    place = { hexId, cellKey: "3.2" },
    site = { hexId, siteId: "A" };
  const current = {
    place,
    description: "Hidden path",
    activity: "Busy",
    terrain: "Plain" as const,
  };
  const history = {
    place,
    description: "Trees",
    source: "Scout",
    date: "Then",
    kind: "report" as const,
    terrain: "Forest" as const,
  };
  const layers = {
    terrain: true,
    sites: true,
    history: true,
    coordinates: true,
  };
  const cells = indexLocal({
    role: "player",
    characterId: "x",
    hexId,
    visit: 1,
    observed: [current, { ...current, place: site }],
    remembered: [
      history,
      { ...history, place: { hexId } },
      { ...history, place: { hexId, cellKey: "4.2" } },
    ],
    scouted: ["2.5"],
  });
  expect(cells.size).toBe(3);
  expect(appearance(cells.get("3.2"), layers)).toMatchObject({
    terrain: "Plain",
    dated: false,
  });
  expect(appearance(cells.get("4.2"), layers)).toMatchObject({
    terrain: "Forest",
    dated: true,
  });
  expect(
    appearance(cells.get("4.2"), { ...layers, history: false }).terrain,
  ).toBeUndefined();
  expect(appearance(cells.get("2.5"), layers)).toMatchObject({
    scouted: true,
    terrain: undefined,
  });
  expect(positionIn("B", place)).toBeUndefined();
  expect(positionIn(hexId, site)).toBeUndefined();
  const passed = {
    history: [
      {
        ...history,
        kind: "observation" as const,
        landmark: "Thorp" as const,
        terrain: undefined,
      },
      { ...history, drawing: 1 },
    ],
  };
  expect(appearance(passed, layers)).toMatchObject({
    landmark: "Thorp",
    terrain: "Forest",
    drawing: 1,
    dated: true,
  });
  expect(
    appearance(passed, { ...layers, history: false }).terrain,
  ).toBeUndefined();
  const note = { ...history, description: "hex", terrain: undefined };
  expect(appearance({ history: [note, history] }, layers)).toMatchObject({
    terrain: "Forest",
    note: false,
  });
  expect(appearance({ history: [note] }, layers)).toMatchObject({
    terrain: undefined,
    note: true,
  });
  const partial = {
    history: [
      {
        ...history,
        terrain: undefined,
        level: "Located" as const,
        description: "A new trail",
        drawing: 1,
      },
      { ...history, landmark: "Tower" as const, level: "Visited" as const },
    ],
  };
  expect(appearance(partial, layers)).toMatchObject({
    terrain: "Forest",
    drawing: 1,
    landmark: "Tower",
    dated: true,
  });
  expect(appearance(partial, { ...layers, history: false })).toMatchObject({
    terrain: undefined,
    drawing: undefined,
    landmark: undefined,
  });
});
