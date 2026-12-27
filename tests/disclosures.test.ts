import { expect, it } from "vitest";
import {
  composeDiscovery,
  scoutFindings,
  discoveryNotice,
  travelKnown,
  type RevealSelection,
} from "../shared/disclosures";
import type { WorldFact } from "../shared/knowledge";

const source: WorldFact = {
  place: { hexId: "damocles/F5", cellKey: "4.0" },
  observable: false,
  description: "DM context",
  activity: "Hidden guards",
  terrain: "Forest",
  version: 7,
  discovery: {
    mode: "private",
    landmark: "Cave",
    siteName: "Secret shrine",
    inhabitants: "Hidden wolves",
    sites: [
      {
        landmark: "Tower",
        siteName: "Marble Watch",
        access: "private",
        directoryId: "private-identifier",
      },
    ],
    ways: [
      {
        label: "Road N",
        exit: { kind: "Road", direction: "N" },
        destination: "damocles/F4",
        arrival: "4.8",
      },
      { label: "Ferry", crossing: "Ferry", secret: true },
    ],
  },
};
const selection: RevealSelection = {
  version: 7,
  level: "Located",
  sites: [1],
  ways: [],
  destinations: [],
  terrain: false,
  fields: false,
  inhabitants: false,
  note: "",
};
const compose = (changes: Partial<RevealSelection>) =>
  composeDiscovery({ ...selection, ...changes }, "4.0", source, () => "F4");
it("08.11 limits a scouting report while allowing a later explicit table reveal", () => {
  const fact: WorldFact = {
    ...source,
    discovery: {
      mode: "scout",
      landmark: "Dungeon",
      siteName: "Iron Maze",
      inhabitants: "32 goblins, nest below the western door",
    },
  };
  const chosen = { ...selection, sites: [0], inhabitants: true };
  const automatic = composeDiscovery(chosen, "4.0", fact, () => "F4", true);
  expect(automatic?.description).toBe("Ruins · Goblins · Signs of a lair");
  expect(automatic?.art?.landmark).toBe("Ruins");
  expect(JSON.stringify(automatic)).not.toMatch(/Dungeon|Maze|32|western/);
  const findings = scoutFindings("4.0", fact);
  const veto = composeDiscovery(findings, "4.0", fact, () => "F4", true);
  expect(veto?.description).toBe("Forest · Goblins · Signs of a lair");
  expect(veto?.disclosure.sites).toEqual([]);
  expect(veto?.art?.landmark).toBeUndefined();
  const reveal = { ...chosen, revealedDungeons: [0] };
  const approved = composeDiscovery(reveal, "4.0", fact, () => "F4", true);
  expect(approved?.description).toBe(
    "Dungeon · Iron Maze · Goblins · Signs of a lair",
  );
  expect(approved?.art?.landmark).toBe("Dungeon");
  expect(
    composeDiscovery({ ...reveal, sites: [] }, "4.0", fact, () => "F4", true),
  ).toBeUndefined();
  expect(
    composeDiscovery(
      { ...reveal, revealedDungeons: [0, 0] },
      "4.0",
      fact,
      () => "F4",
      true,
    ),
  ).toBeUndefined();
  expect(
    composeDiscovery(
      { ...selection, revealedDungeons: [1] },
      "4.0",
      source,
      () => "F4",
      true,
    ),
  ).toBeUndefined();
  const investigated = composeDiscovery(chosen, "4.0", fact, () => "F4");
  expect(investigated?.description).toContain("Dungeon · Iron Maze");
  expect(investigated?.description).toContain("32 goblins");
});
it("08.10 shares a single secondary site without its directory fields, neighbors or live status", () => {
  const result = compose({});
  expect(result?.description).toBe("Tower · Marble Watch");
  expect(result?.art?.landmark).toBe("Tower");
  expect(result?.disclosure).toEqual({
    level: "Located",
    sites: ["Tower · Marble Watch"],
  });
  expect(JSON.stringify(result)).not.toMatch(
    /private|Hidden|Cave|Secret|Forest|Ferry|F4|4\.8/,
  );
  expect(compose({ sites: [0, 1] })?.disclosure.sites).toHaveLength(2);
});
it("08.10 separates directions, destinations and crossings and rejects stale or inconsistent selections", () => {
  expect(compose({ ways: [0] })?.description).toBe(
    "Tower · Marble Watch · Road N",
  );
  const linked = compose({ ways: [0], destinations: [0] });
  expect(linked?.description).toContain("→ F4");
  expect(JSON.stringify(linked)).not.toMatch(/Ferry|4\.8/);
  expect(compose({ ways: [1] })?.art?.crossing).toBe("Ferry");
  for (const invalid of [
    { version: 6 },
    { sites: [1, 1] },
    { sites: [2] },
    { destinations: [0] },
    { ways: [1], destinations: [1] },
    { fields: true },
  ])
    expect(compose(invalid)).toBeUndefined();
});
it("08.10 limits rumors to the regional hex and reserves named travel for visited or surveyed sites", () => {
  const rumor = { level: "Rumored" as const };
  expect(compose(rumor)?.art).toBeUndefined();
  for (const extra of [{ terrain: true }, { inhabitants: true }, { ways: [0] }])
    expect(compose({ ...rumor, ...extra })).toBeUndefined();
  const mail = discoveryNotice(
    "Rumored",
    "F5",
    "4.0",
    compose(rumor)!.description,
    "At the table",
    "14 Highsummer",
  );
  expect(mail).toEqual({
    subject: "Discovery · Rumored · F5",
    body: "Tower · Marble Watch\n\nAt the table · 14 Highsummer",
  });
  expect([
    travelKnown("Rumored"),
    travelKnown("Located"),
    travelKnown("Visited"),
    travelKnown("Surveyed"),
  ]).toEqual([false, false, true, true]);
});
