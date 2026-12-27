import { MapCharacters, markerGroups } from "../src/components/MapCharacters";
import { regionHexes } from "../src/app/worldAtlas";
import { it, expect } from "vitest";
import { render } from "@testing-library/react";
import {
  PartySprite,
  partyFigure,
  partyFacing,
  localFacing,
} from "../src/components/PartySprite";

it("groups the eleven PHB classes into their supplied frames", () => {
  for (const [role, classes] of Object.entries({
    fighter: ["Fighter", "Ranger", "Paladin"],
    mage: ["Magic-User", "Illusionist"],
    thief: ["Thief", "Assassin"],
    cleric: ["Cleric"],
    druid: ["Druid"],
    monk: ["Monk"],
    bard: ["Bard"],
  })) {
    for (const c of classes) expect(partyFigure(c)).toBe(role);
  }
  expect(partyFigure("Other")).toBeUndefined();
});
it.each(["bard", "cleric"] as const)(
  "uses the thief's walk and front idle animations for the %s strip",
  (figure) => {
    const draw = (facing?: "left" | "right") => (
      <svg>
        <PartySprite figure={figure} facing={facing} />
        <PartySprite figure="thief" facing={facing} />
        <PartySprite figure="druid" />
      </svg>
    );
    const { container, rerender } = render(draw());
    for (const facing of ["left", undefined, "right", undefined] as const) {
      rerender(draw(facing));
      const [image, thief, druid] = container.querySelectorAll("image");
      expect(image.getAttribute("href")).toContain(figure + ".png");
      expect(image.getAttribute("class")).toBe(thief.getAttribute("class"));
      expect(thief.getAttribute("y")).toBe("-64");
      expect(image.getAttribute("width")).toBe("256");
      expect(image.getAttribute("height")).toBe("32");
      expect(image.getAttribute("y")).toBe("0");
      expect(image.classList.contains("party-" + (facing ?? "idle"))).toBe(
        true,
      );
      expect(druid.getAttribute("href")).toContain("party-six.png");
      expect(druid.getAttribute("y")).toBe("-128");
    }
  },
);
it("uses the current leg and stops walking during pauses and before departure", () => {
  const moving = {
    started: 1,
    asOf: 2,
    state: "walking" as const,
    miles: 54,
    covered: 10,
  };
  expect(partyFacing(moving, [4, 2, 5])).toBe("left");
  expect(partyFacing(moving, [4, 4, 4], [2, 1, 2])).toBe("north");
  expect(partyFacing({ ...moving, covered: 28 }, [4, 4, 4], [2, 1, 2])).toBe(
    "south",
  );
  expect(partyFacing({ ...moving, state: "paused" }, [4, 4], [1, 2])).toBe(
    "idle",
  );
  expect(partyFacing({ ...moving, covered: 29 }, [4, 2, 5])).toBe("right");
  expect(partyFacing({ ...moving, state: "paused" }, [1, 2])).toBe("idle");
  expect(partyFacing({ ...moving, started: 3 }, [1, 2])).toBe("idle");
  expect(partyFacing({ ...moving, covered: 54 }, [1, 2])).toBe("idle");
  expect(
    localFacing({
      ...moving,
      path: ["4.4", "3.4"],
      roads: [],
      revision: 1,
      nights: 0,
      lodging: [],
    }),
  ).toBe("left");
});
it("uses the supplied north and south frames in class order", () => {
  const figures = [
    "fighter",
    "mage",
    "thief",
    "cleric",
    "druid",
    "monk",
    "bard",
  ] as const;
  const draw = (facing: "north" | "south") => (
    <svg>
      {figures.map((figure) => (
        <PartySprite figure={figure} facing={facing} key={figure} />
      ))}
    </svg>
  );
  const { container, rerender } = render(draw("north"));
  for (const f of ["north", "south"] as const) {
    rerender(draw(f));
    expect(container.querySelectorAll("image")).toHaveLength(7);
    container.querySelectorAll("image").forEach((image, i) => {
      expect(image.getAttribute("href")).toContain("vertical-walk.png");
      expect(image.getAttribute("width")).toBe("192");
      expect(image.getAttribute("height")).toBe("224");
      expect(image.getAttribute("y")).toBe(String(-32 * i));
      expect(image.classList.contains("party-" + f)).toBe(true);
    });
  }
});
it("keeps co-located DM sprites distinct and leaves vague positions off the local grid", () => {
  const pc = {
    characterId: "a",
    hexId: "damocles/M4",
    name: "A",
    class: "Bard",
    cellKey: "4.4",
  };
  const list = [
    pc,
    { ...pc, characterId: "b", name: "B", class: "Fighter" },
    { ...pc, characterId: "c", name: "C", cellKey: undefined },
  ];
  const { container } = render(
    <MapCharacters
      map="local"
      positions={list}
      hexes={[]}
      width={900}
      height={800}
      scale={1}
    />,
  );
  expect(container.querySelectorAll("[data-map-character]")).toHaveLength(2);
  const shapes = Array.from(
    container.querySelectorAll("[data-map-character]"),
  ).map((g) => g.getAttribute("transform"));
  expect(new Set(shapes).size).toBe(2);
  expect(markerGroups(list, regionHexes, "world")[0]).toHaveLength(3);
  const trip = {
    ...pc,
    transit: {
      local: true,
      from: "4.4",
      to: "3.4",
      fraction: 0.5,
      state: "walking" as const,
    },
  };
  expect(markerGroups([trip], [], "local")[0][0]).toMatchObject({
    facing: "left",
    x: 400,
  });
  expect(
    markerGroups(
      [
        {
          ...trip,
          transit: { ...trip.transit, from: "M4", to: "M3", local: false },
        },
      ],
      regionHexes,
      "region",
    )[0][0].facing,
  ).toBe("north");
});

it.each(["Ride", "Drive", "Sail"] as const)(
  "draws %s and restores the walker after detaching",
  (mode) => {
    const sprite = (travel?: typeof mode) => (
      <svg>
        <PartySprite
          figure={partyFigure("Magic-User", travel)!}
          facing="left"
        />
      </svg>
    );
    const { container, rerender } = render(sprite(mode));
    expect(
      container
        .querySelector('[data-travel="' + mode + '"]')
        ?.getAttribute("data-figure"),
    ).toBe("mage");
    const image = container.querySelector("image")!;
    expect(image.getAttribute("href")).toContain("travel.png");
    expect(image.getAttribute("y")).toBe(
      String(-32 * (mode === "Ride" ? 1 : mode === "Drive" ? 8 : 14)),
    );
    expect(image.getAttribute("class")).toContain("party-left");
    rerender(
      <svg>
        <PartySprite figure={partyFigure("Magic-User", mode)!} facing="north" />
      </svg>,
    );
    expect(container.querySelector("image")?.getAttribute("href")).toContain(
      "travel-vertical.png",
    );
    rerender(sprite());
    expect(container.querySelector("[data-travel]")).toBeNull();
    expect(container.querySelector(".party-left")).toBeTruthy();
  },
);
