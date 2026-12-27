import { it, expect } from "vitest";
import {
  emptyPanorama,
  guestView,
  panoramaProblem,
  presets,
  serviceSize,
  listingName,
  sceneFor,
  type Panorama,
} from "../shared/settlement";
import { siteProblem } from "../shared/siteDirectory";
import { clericRates, clericPrompt } from "../shared/clericRates";
import { templeLimit, templeSpells } from "../shared/temple";
import { placeSite } from "../src/app/sitePlacement";
it("08.17 uses the settlement size for ordinary services even when the artwork changes", () => {
  const village = ["Provisioner", "Inn", "Tavern", "Smithy", "Stable"];
  const town = [
    ...village,
    "Armorer",
    "Weaponsmith",
    "Recruitment",
    "Training",
    "Temple",
    "Moneychanger",
    "Guildhall",
  ];
  expect(presets.Hamlet).toEqual(["Provisioner"]);
  expect(presets[serviceSize("Village", "City")]).toEqual(village);
  expect(presets[serviceSize("Town", "Village")]).toEqual(town);
  expect(presets.City).toEqual([
    ...town,
    "Magical services",
    "Library",
    "Noble residence",
  ]);
  expect(presets.Keep).toEqual(["Stable", "Smithy", "Noble residence"]);
  expect(presets.Castle).toEqual([
    "Provisioner",
    "Stable",
    "Smithy",
    "Temple",
    "Noble residence",
  ]);
  expect(
    panoramaProblem({
      ...emptyPanorama(),
      entries: presets.City.map((type) => ({ type, id: type })),
    }),
  ).toBeUndefined();
  for (const kind of ["Thorp", "Dwelling"] as const) {
    expect(presets[kind]).toEqual([]);
    const visible = guestView(
      { key: "here", name: "Cottage" },
      kind,
      {
        ...emptyPanorama(),
        open: true,
        entries: [{ id: "shop", type: "Provisioner" }],
      },
      "visitor",
    ).entries;
    expect(visible.map((x) => x.name)).toEqual(["Ask the locals"]);
    expect(visible.some((x) => x.type === "Provisioner")).toBe(false);
  }
  const both = [
    { id: "one", type: "Tavern" as const },
    { id: "two", type: "Tavern" as const },
  ];
  expect(listingName(both, both[1])).toBe("Tavern 2");
});
it("10.12i shows manual cleric fees by settlement size, independent of the panorama", () => {
  const town = templeLimit(serviceSize("Town", "City"));
  const city = templeLimit(serviceSize("City", "Town"));
  expect(town).toBe(4);
  expect(city).toBe(7);
  const local = clericRates(town);
  const all = clericRates(city);
  expect(new Set(all.map((s) => s.name)).size).toBe(35);
  expect(local.map((s) => s.name)).toContain("Neutralize Poison");
  for (const name of ["Raise Dead", "Heal", "Restoration"]) {
    expect(local.some((s) => s.name === name)).toBe(false);
    const rate = all.find((s) => s.name === name)!;
    expect(clericPrompt(rate)).toContain(rate.rate);
  }
  expect(templeSpells(["critical"], town)).toEqual([]);
  expect(templeSpells(["critical"], city)).toHaveLength(1);
});
it("10.12d validates temple-specific cures and leaves Heal for chat", () => {
  const problem = (entries: Panorama["entries"]) =>
    panoramaProblem({ ...emptyPanorama(), entries });
  expect(
    problem([
      { id: "a", type: "Temple", cures: ["light", "serious"] },
      { id: "b", type: "Temple", cures: [] },
    ]),
  ).toBeUndefined();
  expect(
    problem([{ id: "a", type: "Temple", cures: ["light", "light"] }]),
  ).toBeTruthy();
  expect(problem([{ id: "b", type: "Inn", cures: ["critical"] }])).toBeTruthy();
  expect(
    problem([{ id: "a", type: "Temple", cures: JSON.parse('["heal"]') }]),
  ).toBeTruthy();
  expect(presets.Castle).toContain("Temple");
});
it("08.17 sends a visitor only the chosen NPC name, never a hidden contact or the linked identity", () => {
  const place: Panorama = {
    ...emptyPanorama(),
    open: true,
    entries: [
      {
        id: "smith",
        type: "Smithy",
        name: "The Forge",
        description: "Tools and repairs",
        npcId: "secret-id",
        npcName: "Private alias",
        profile: {
          name: "Fay",
          age: "48",
          description: "Old scar",
          tendencies: "Secretive",
        },
      },
      {
        id: "armorer",
        type: "Armorer",
        characters: [],
        profile: { name: "Hidden" },
      },
      {
        id: "tavern",
        type: "Tavern",
        npcId: "secret-id",
        npcName: "Private alias",
        profile: { description: "Other bio" },
      },
    ],
  };
  const { entries } = guestView(
    { name: "Place", key: "x" },
    "Town",
    place,
    "pc",
  );
  expect(JSON.parse(JSON.stringify(entries))).toEqual([
    {
      id: "smith",
      type: "Smithy",
      name: "The Forge",
      description: "Tools and repairs",
      npc: "Fay",
    },
    { id: "tavern", type: "Tavern" },
    { id: "@moneychanger", type: "Moneychanger", automatic: true },
  ]);
});
const samples: Panorama = {
  ...emptyPanorama(),
  open: true,
  entries: [
    { id: "a", type: "Tavern" },
    { id: "b", type: "Tavern", closed: true },
    { id: "c", type: "Thieves’ guild", thiefOnly: false },
    { id: "d", type: "Black market", characters: ["one"] },
    {
      id: "e",
      type: "Person",
      name: "Ash",
      characters: ["one"],
      npcId: "DM reference",
    },
    { id: "f", type: "Rumor", description: "A long story", characters: [] },
    { id: "g", type: "Landmark", name: "Old mill", thiefOnly: true },
  ],
};
it("08.15 intersects selected characters, underworld restrictions and class access", () => {
  expect(panoramaProblem(samples)).toBeUndefined();
  const see = (id: string, t: boolean) =>
    guestView({ name: "Inn", key: "example" }, "Village", samples, id, t)
      .entries;
  const keys = (id: string, t: boolean) => see(id, t).map((x) => x.id);
  expect(keys("one", false)).toEqual(["a", "b", "e"]);
  expect(keys("two", false)).toEqual(["a", "b"]);
  expect(keys("one", true)).toEqual(["a", "b", "c", "d", "e", "g"]);
  expect(keys("two", true)).toEqual(["a", "b", "c", "g"]);
  expect(JSON.stringify(see("one", true))).not.toMatch(
    /characters|npcId|thiefOnly|DM reference|long story/,
  );
});
it("08.15 protects attachments, audience fields and service identities", () => {
  for (const x of [
    { open: 1 },
    { culture: "bad" },
    { map: { data: "https://example.org", safe: true } },
    { image: { data: "data:image/webp;base64,ZmFrZQ==", safe: true } },
    { entries: [samples.entries[0], samples.entries[0]] },
    { entries: [{ type: "Tavern", id: "a", characters: "pc" }] },
    { entries: [{ type: "Rumor", id: "a" }] },
    { entries: [{ type: "Sage", id: "a", hiddenText: "accidental" }] },
    { entries: [{ type: "Sage", id: "a", profile: { age: 400 } }] },
    { entries: [{ type: "Tavern", id: "a", profile: { secret: true } }] },
    {
      entries: [
        {
          type: "Person",
          id: "a",
          name: "Test",
          profile: { description: "x".repeat(1001) },
        },
      ],
    },
  ]) {
    expect(panoramaProblem({ ...samples, ...x } as Panorama)).toBeTruthy();
  }
  expect(
    siteProblem({
      hexId: "F5",
      kind: "Dungeon",
      name: "Vault",
      panorama: samples,
    }),
  ).toBeTruthy();
});
it("08.15 offers all five styles without changing placement rules on edit", () => {
  for (const k of ["Village", "Town", "City", "Keep", "Castle"] as const) {
    expect(presets[sceneFor(k)].length).toBeGreaterThan(0);
    const details = {
      name: "Home",
      kind: k,
      hexId: "F5",
      cellKey: "4.4",
      panorama: samples,
    };
    expect(siteProblem(details)).toBeUndefined();
    const site = { ...details, id: "local", version: 1 };
    const hidden = placeSite({ cells: {} }, site);
    expect(hidden.cells["4.4"].access).toBe("private");
    const draft = placeSite(
      hidden,
      site,
      undefined,
      k === "Castle" || k === "Keep" ? "ruled" : "automatic",
    );
    expect(draft.cells["4.4"].access).toBeUndefined();
    expect(hidden.cells["4.4"].access).toBe("private");
    expect(JSON.stringify(draft)).not.toMatch(/panorama|Tavern|Old mill/);
  }
});
