import { expect, it } from "vitest";
import { grid } from "../src/app/localGrid";
import { line, eraseCell, painted } from "../src/app/mapPainting";
import {
  recordAt,
  validDraft,
  changedKeys,
  type MapDraft,
} from "../shared/mapEditor";
import {
  boundaries,
  emptyNetwork,
  legs,
  outsideArm,
  setStop,
  stepFrom,
  wayFacts,
  routeArt,
  neighboring,
} from "../shared/routes";

it("08.9 respects the geometry of every printed address and reciprocal edge", () => {
  let pairs = 0;
  for (const a of grid) {
    const adjacent = grid.filter(
      (b) => Math.abs(Math.hypot(a.x - b.x, a.y - b.y) - 100) < 0.001,
    );
    expect(boundaries(a.key).length > 0).toBe(adjacent.length < 6);
    expect(
      Array.from({ length: 6 }, (_, i) => stepFrom(a.key, i))
        .filter(Boolean)
        .sort(),
    ).toEqual(adjacent.map((c) => c.key).sort());
    for (const b of adjacent) {
      const path = line({ cells: {} }, a.key, b, true)!;
      const river = line(path, a.key, b, false)!;
      expect(
        legs(river, a.key).filter((l) => l.to === b.key && l.paired),
      ).toHaveLength(2);
      expect(routeArt(wayFacts(river, b.key)).crossing).toBeUndefined();
      pairs++;
    }
  }
  expect(pairs).toBe(312);
  const f = {
    code: "F5",
    column: 5,
    halfRow: 32,
    siteId: null,
    caption: null,
    hexId: "F5",
  };
  expect(neighboring(f, { ...f, code: "G100", column: 6, halfRow: 31 })).toBe(
    "NE",
  );
  expect(
    neighboring(f, { ...f, code: "F6", column: 6, halfRow: 30 }),
  ).toBeUndefined();
});
it("08.14 extends endpoints through an outer side on all 24 rim cells without inventing branches", () => {
  let count = 0;
  for (const { key } of grid) {
    const rim = boundaries(key).length > 0;
    if (rim) count++;
    let mask = 0;
    for (let i = 0; i < 6; i++) {
      if (!stepFrom(key, i)) continue;
      mask |= 1 << i;
      const arm = outsideArm(key, 1 << i);
      if (!rim) expect(arm).toBeUndefined();
      else {
        expect(arm).toBeDefined();
        expect(stepFrom(key, arm!)).toBeUndefined();
        const straight = (i + 3) % 6;
        if (!stepFrom(key, straight)) expect(arm).toBe(straight);
      }
    }
    expect(outsideArm(key, 0)).toBeUndefined();
    expect(outsideArm(key, mask)).toBeUndefined();
  }
  expect(count).toBe(24);
  expect(outsideArm("4.0", 9)).toBeUndefined();
});

it("08.14 keeps stops separate, hides private exits and removes stops with their segments", () => {
  const at = "4.0";
  const end = grid.find((c) => c.key === "5.0")!;
  const road = line({ cells: {} }, at, end, true)!;
  const both = line(road, at, end, false)!;
  const network = setStop(emptyNetwork(), at, "Road", true);
  const stopped = { ...both, network };
  expect(validDraft(stopped)).toBe(true);
  const art = routeArt(wayFacts(stopped, at));
  expect(art.stops).toEqual(["Road"]);
  expect(art.drawing).toBe(65);
  expect(setStop(network, at, "Road", false).stops).toBeUndefined();
  expect(eraseCell(stopped, end).network?.stops ?? []).toEqual([]);
  const hidden: MapDraft = {
    ...both,
    network: {
      ...emptyNetwork(),
      exits: [
        {
          at,
          kind: "Road",
          direction: "N",
          secret: true,
          toHexId: "damocles/F4",
        },
      ],
    },
  };
  expect(routeArt(wayFacts(hidden, at).filter((w) => !w.secret))).toEqual(art);
  expect(
    validDraft({
      ...hidden,
      network: { ...hidden.network!, stops: network.stops },
    }),
  ).toBe(false);
});

const base: MapDraft = {
  cells: {
    "4.4": {
      terrain: "Forest",
      landmark: "Village",
      drawing: 4096 + 65,
      observable: true,
    },
    "5.4": { drawing: 520 },
  },
  network: {
    ...emptyNetwork(),
    routes: [
      {
        id: "one",
        name: "Hidden trail",
        kind: "Road",
        quality: "Trail",
        secret: true,
        links: ["4.4/5.4"],
      },
    ],
    crossings: [{ kind: "Ford", at: "4.4" }],
  },
};
it("08.9 strips secret lines from sight and preview while retaining the survey", () => {
  expect(validDraft(base)).toBe(true);
  const record = recordAt(base, "4.4");
  expect(record.drawing).toBe(4161);
  expect(record.description).not.toContain("Road");
  const view = painted(base, "F5", {
    characterId: "pc",
    hexId: "F5",
    present: true,
    here: "4.4",
    allowed: ["4.4"],
    memories: [],
    scouted: [],
  });
  expect(view.get("4.4")?.current?.drawing).toBe(4160);
  expect(JSON.stringify([...view])).not.toMatch(/Ford|Hidden trail|Road/);
  expect(painted(base, "F5").get("4.4")?.current?.crossing).toBe("Ford");
  expect(changedKeys({ cells: base.cells }, base)).toEqual(["4.4", "5.4"]);
});
it("08.9 keeps the road when a removed river takes its crossing away and clears both ends on erase", () => {
  const end = grid.find((g) => g.key === "5.4")!;
  const next = line(base, "4.4", end, false, false)!;
  expect(next.network?.crossings).toEqual([]);
  expect(next.cells["4.4"]).toMatchObject({
    terrain: "Forest",
    landmark: "Village",
    drawing: 4097,
  });
  expect(next.network?.routes[0].links).toHaveLength(1);
  const erased = eraseCell(base, end);
  expect(erased.network?.routes[0].links).toEqual([]);
  expect(erased.network?.crossings).toEqual([]);
  expect(base.network?.crossings).toHaveLength(1);
  expect(base.network?.routes[0].links).toHaveLength(1);
});
it("08.9 rejects false exits, repeated assignments, mismatched properties and crossings on dry land", () => {
  const n = base.network!;
  for (const invalid of [
    { exits: [{ at: "4.4", direction: "N", kind: "River" }] },
    { crossings: [{ at: "6.0", kind: "Bridge" }] },
    { routes: [{ ...n.routes[0], navigable: true }] },
    { routes: [{ ...n.routes[0], links: ["4.4/6.4"] }] },
    { routes: [...n.routes, { ...n.routes[0], id: "two" }] },
    {
      exits: [
        {
          at: "4.0",
          direction: "N",
          kind: "Road",
          toHexId: "F4",
          toKey: "4.0",
        },
      ],
    },
    { routes: [null] },
  ])
    expect(validDraft({ ...base, network: { ...n, ...invalid } })).toBe(false);
});
