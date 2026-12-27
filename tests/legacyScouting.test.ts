import { expect, it } from "vitest";
import {
  reportIdentity,
  readHistory,
  reportKit,
} from "../src/app/legacyScouting";
import {
  surveyCount,
  type LegacyTerritory,
  type LegacyRecord,
} from "../shared/legacyScouting";
import { scoutSite, scoutInhabitants } from "../shared/scoutSigns";

const t: LegacyTerritory = {
  name: "Alder",
  territoryId: "estate",
  character: "Ada",
  characterId: "pc",
  label: "M4",
  hexId: "damocles/M4",
  active: true,
  controlled: true,
  canLink: false,
  missions: 3,
  cards: 1,
};
const first: LegacyRecord = {
  id: "patrol",
  kind: "scouting",
  characterId: "pc",
  territoryId: "estate",
  original: "2",
  cellKey: "2.0",
  state: "Opened",
  canReview: true,
  status: "completed",
  opened: "2025-01-02",
  completed: "2025-01-01",
  updated: "2025-01-02",
};
const rows: LegacyRecord[] = [
  first,
  { ...first, id: "repeat", state: "Snapshot" },
  { ...first, id: "pending", state: "Pending", opened: "" },
  { ...first, id: "failed", state: "Failed", status: "failed" },
  {
    ...first,
    id: "card",
    kind: "hex",
    state: "Card",
    manual: true,
    previouslyVisible: true,
  },
];
const sample = {
  ...reportIdentity(t, first),
  source: "Patrol log Feb 2",
  date: "Midwinter",
  description: "Goblin tracks among ruins",
  terrain: "Forest",
  landmark: "Ruins",
};
const load = (reports: unknown[], campaignId = "world") =>
  readHistory(
    JSON.stringify({ campaignId, reports }),
    false,
    "world",
    t,
    "M4",
    rows,
  );
const id = JSON.stringify(reportIdentity(t, first));

it("counts a subhex once while retaining independent unopened, failed and manual histories", () => {
  expect(surveyCount(rows)).toMatchObject({
    surveyed: 1,
    repeated: 1,
    pending: 1,
    failed: 1,
    manual: 1,
    visible: 1,
  });
  const kit = reportKit("world", t, "M4", [
    ...rows,
    { ...first, id: "changed", canReview: false },
    { ...first, id: "wrong", characterId: "other" },
    { ...first, id: "neighbor", territoryId: "estate2" },
  ]);
  expect(kit.reports).toHaveLength(1);
  expect(kit.reports[0]).toMatchObject({
    ...reportIdentity(t, first),
    date: "",
    description: "",
  });
  expect(kit.landmarks).not.toContain("Dungeon");
  expect(
    reportKit("world", { ...t, controlled: false }, "M4", rows).reports,
  ).toEqual([]);
});
it("accepts only the exact opened report, ignores extra fields and refuses conflicting drafts", () => {
  const other = Object.keys(reportIdentity(t, first)).map((k) => ({
    ...sample,
    [k]: "elsewhere",
  }));
  const { matches, unmatched } = load([
    ...other,
    { ...sample, mission: "pending" },
    { ...sample, dmOnly: "secret", approve: true },
  ]);
  expect(matches.size).toBe(1);
  expect(matches.get(id)?.draft?.description).toBe(sample.description);
  expect(JSON.stringify(matches.get(id))).not.toMatch(/secret|approve/);
  expect(unmatched).toBe(other.length + 1);
  expect(() => load([sample], "other")).toThrow(/campaign/);
  expect(() => load([sample, sample])).toThrow(/More than one/);
  expect(
    load([
      { ...sample, landmark: "Dungeon" },
      { ...sample, description: "13 wolves" },
      { ...sample, description: "Two orcs" },
      { ...sample, source: "Dungeon key" },
      { ...sample, date: "" },
    ]).unmatched,
  ).toBe(5);
});
it("keeps Markdown as a private citation with a strict location and PC match", () => {
  const line =
    "| E001 | patrol | Ada (pc) | Damocles / M4 / 2.0 | Success | Opened | Private log |";
  const md = [
    "# DM only",
    "## Scouting and reveals",
    line,
    line.replace("M4", "F5"),
    line.replace("Ada (pc)", "Ada"),
    line.replace("2.0", "2"),
    "## Other",
    line,
  ].join("\r\n");
  const out = readHistory(md, true, "world", t, "M4", rows);
  expect(out.unmatched).toBe(3);
  expect(out.matches.get(id)).toEqual({
    citation: "E001 · Success · Opened · Private log",
  });
});
it("retains species and a generic ruin while withholding counts, names, stat blocks and dungeon descriptions", () => {
  expect(scoutInhabitants("12 wolves, AC 7, lair beyond the bridge")).toBe(
    "Wolves · Signs of a lair",
  );
  expect(scoutInhabitants("Unknown x 5")).toBe("Signs of inhabitants");
  expect(scoutInhabitants("none")).toBeUndefined();
  expect(
    scoutSite({ landmark: "Dungeon", siteName: "Secret catacombs" }),
  ).toEqual({ landmark: "Ruins" });
});
