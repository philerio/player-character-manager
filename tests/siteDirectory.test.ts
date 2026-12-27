import { expect, it } from "vitest";
import { siteProblem, type DirectorySite } from "../shared/siteDirectory";
import {
  cellSites,
  changedKeys,
  mapRecord,
  type MapDraft,
} from "../shared/mapEditor";
import { placeSite } from "../src/app/sitePlacement";
import { chartedSite } from "../shared/knowledge";

const site: DirectorySite = {
  id: "place/1",
  hexId: "F5",
  name: "East Ridge",
  kind: "Village",
  cellKey: "4.4",
  version: 1,
  notes: "Referee only",
};
const original: MapDraft = {
  cells: {
    "4.4": {
      terrain: "Pine forest",
      drawing: 4261,
      landmark: "Village",
      siteName: site.name,
      sites: [{ landmark: "Tower", siteName: "North", ruled: true }],
      notes: "map notes",
    },
  },
};

it("requires only a name, type and regional hex for the directory", () => {
  const basic = { name: "Quiet", kind: "Camp", hexId: "damocles/F5" };
  expect(siteProblem(basic)).toBeUndefined();
  for (const patch of [
    { cellKey: "1" },
    { origin: "guessed" },
    { name: " " },
    { kind: "" },
    { effectiveDate: " " },
    { activity: "unexpected" },
  ])
    expect(siteProblem({ ...basic, ...patch })).toBeTruthy();
  expect(() => placeSite(original, { ...site, cellKey: undefined })).toThrow();
});

it("registers a matching imported symbol without duplicating it or changing a sighting", () => {
  const linked = placeSite(original, site);
  const cell = linked.cells["4.4"];
  expect(cell.directoryId).toBe(site.id);
  expect(changedKeys(original, linked)).toEqual(["4.4"]);
  expect(mapRecord(cell)).toEqual(mapRecord(original.cells["4.4"]));
  expect(placeSite(original, site, 0)).toEqual(linked);
  expect(placeSite(linked, site)).toEqual(linked);
  expect(() => placeSite(original, site, 1)).toThrow();
  expect(original.cells["4.4"].directoryId).toBeUndefined();
});

it("keeps new places private and independent, including additional sites", () => {
  const draft = placeSite(original, {
    ...site,
    name: "Old Road",
    kind: "Keep",
  });
  const cell = draft.cells["4.4"];
  expect(cellSites(cell)).toHaveLength(3);
  const record = mapRecord(cell);
  expect(JSON.stringify(record)).not.toMatch(/place\/1|Referee only/);
  const chart = chartedSite(
    { hexId: site.hexId, cellKey: "4.4" },
    record.discovery,
    true,
  );
  expect(chart?.siteCount).toBe(2);
  expect(chart?.description).not.toContain("Old Road");
  const renamed = placeSite(draft, {
    ...site,
    name: "Watch Hall",
    kind: "Keep",
  });
  expect(cellSites(renamed.cells["4.4"])[2]).toMatchObject({
    access: "private",
    siteName: "Watch Hall",
    directoryId: site.id,
  });
});

it("relocates just the linked place and leaves terrain, roads, fields, rivers and neighbors intact", () => {
  const draft = placeSite(original, site);
  const moved = placeSite(draft, { ...site, cellKey: "5.4" });
  expect(moved.cells["4.4"]).toMatchObject({
    terrain: "Pine forest",
    drawing: 4261,
    landmark: "Tower",
    siteName: "North",
    notes: "map notes",
    ruled: true,
  });
  expect(moved.cells["4.4"].directoryId).toBeUndefined();
  expect(moved.cells["5.4"]).toMatchObject({
    landmark: "Village",
    access: "private",
    directoryId: site.id,
  });
  expect(moved.cells["5.4"].notes).toBeUndefined();
  expect(mapRecord(moved.cells["5.4"]).description).toBe("");
  expect(changedKeys(draft, moved)).toEqual(["4.4", "5.4"]);
});
