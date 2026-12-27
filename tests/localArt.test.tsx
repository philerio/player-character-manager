import { render } from "@testing-library/react";
import { it, expect } from "vitest";
import { landmarks, terrains, type MapSymbols } from "../shared/knowledge";
import { siteFrame } from "../src/components/SiteIcon";
import { fields } from "../shared/mapEditor";
import { grid, radius } from "../src/app/localGrid";
import { LocalArt } from "../src/components/LocalArt";

const layers = { sites: true, terrain: true, coordinates: true, history: true };
it("assigns a different image or atlas frame to every location type", () => {
  const frames = landmarks.map(siteFrame);
  expect(new Set(frames.map((frame) => JSON.stringify(frame))).size).toBe(
    landmarks.length,
  );
  for (const { viewBox } of frames)
    if (viewBox)
      expect(viewBox).toMatch(/^(0|192|384|576) (0|192|384|576) 192 192$/);
});
function plate(symbols: MapSymbols[], visible = layers) {
  const cells = new Map(
    symbols.map((symbols, i) => {
      const key = grid[i].key;
      return [
        key,
        {
          history: [],
          current: {
            place: { hexId: "test", cellKey: key },
            description: "",
            activity: "",
            ...symbols,
          },
        },
      ];
    }),
  );
  return (
    <LocalArt
      cells={cells}
      id="test"
      example={false}
      active="4.4"
      layers={visible}
    />
  );
}

it("covers every point of each forest hex, including the woodland clearings", () => {
  const { container } = render(
    plate(
      grid.map((_, i) => ({
        terrain: i % 2 ? "Pine forest" : "Forest",
        landmark: i % 4 < 2 ? "Village" : undefined,
      })),
    ),
  );
  const scenes = container.querySelectorAll("[data-grove]");
  expect(scenes).toHaveLength(grid.length);
  for (const el of scenes) {
    const left = Number(el.getAttribute("x"));
    const top = Number(el.getAttribute("y"));
    const right = left + Number(el.getAttribute("width"));
    const bottom = top + Number(el.getAttribute("height"));
    expect(left).toBeLessThanOrEqual(-50);
    expect(right).toBeGreaterThanOrEqual(50);
    expect(top).toBeLessThanOrEqual(-radius);
    expect(bottom).toBeGreaterThanOrEqual(radius);
    expect(el.getAttribute("preserveAspectRatio")).toBe("none");
  }
});

it("restores the same ground, fields and tree variants when a site is removed or hidden", () => {
  const bare = terrains.map((terrain) => ({
    terrain,
    drawing: terrain === "Plain" ? fields : undefined,
  }));
  const sites = bare.map((row) => ({ ...row, landmark: "Castle" as const }));
  const { container, rerender } = render(plate(bare));
  const original = container.innerHTML;
  expect(container.querySelector("[data-plot]")).toBeTruthy();
  rerender(plate(sites));
  expect(container.querySelector("[data-plot]")).toBeTruthy();
  expect(container.querySelectorAll("[data-landmark]")).toHaveLength(
    terrains.length,
  );
  expect(
    container.querySelectorAll(
      'use[href$="clearings"],use[href$="forestSites"],use[href$="valleys"]',
    ),
  ).toHaveLength(terrains.length);
  expect(
    container.querySelectorAll("[data-grove][data-clearing]"),
  ).toHaveLength(2);
  rerender(plate(sites, { ...layers, sites: false }));
  expect(container.innerHTML).toBe(original);
  rerender(plate(bare));
  expect(container.innerHTML).toBe(original);
});

it("09.8a covers the entire hex with four variations and opens mountain basins only for visible sites", () => {
  const frames = (terrain: "Valley" | "Mountains", site = false) =>
    grid.map(() => ({
      terrain,
      landmark: site ? ("Keep" as const) : undefined,
    }));
  const { container, rerender } = render(plate(frames("Mountains")));
  function check(sheet: string) {
    const tiles = Array.from(
      container.querySelectorAll('use[href$="' + sheet + '"]'),
    ).map((el) => el.parentElement!);
    expect(tiles).toHaveLength(61);
    const views = new Set(tiles.map((t) => t.getAttribute("viewBox")));
    expect(views.size).toBe(4);
    for (const tile of tiles) {
      expect(Number(tile.getAttribute("width"))).toBeGreaterThanOrEqual(100);
      expect(Number(tile.getAttribute("height"))).toBeGreaterThanOrEqual(
        radius * 2,
      );
    }
    return views;
  }
  const peaks = check("peaks");
  rerender(plate(frames("Mountains", true)));
  const basins = check("valleys");
  rerender(plate(frames("Mountains", true), { ...layers, sites: false }));
  expect(check("peaks")).toEqual(peaks);
  rerender(plate(frames("Valley")));
  expect(check("valleys")).not.toEqual(basins);
});

it("shows the three building sprites and grain rows without replacing the stone tower", () => {
  const { container } = render(
    plate(
      (["Travel inn", "Barracks", "Watchtower", "Tower"] as const).map(
        (landmark) => ({ landmark, terrain: "Plain", drawing: fields }),
      ),
    ),
  );
  for (const [kind, file] of [
    ["Travel inn", "inn"],
    ["Barracks", "barracks"],
    ["Watchtower", "watchtower"],
  ]) {
    expect(
      container
        .querySelector('[data-landmark="' + kind + '"] image')
        ?.getAttribute("href"),
    ).toContain(file + ".png");
  }
  expect(container.querySelector('[data-landmark="Tower"] use')).toBeTruthy();
  expect(container.querySelector('image[href*="grain-rows.png"]')).toBeTruthy();
});
it("never hints at the underlying terrain of a known settlement under fog", () => {
  const hidden = { ...layers, terrain: false };
  const { container, rerender } = render(plate([{ landmark: "Village" }]));
  const underFog = container.innerHTML;
  expect(container.querySelector("[data-landmark]")).toBeTruthy();
  expect(
    container.querySelector(
      "[data-grove],use[href$='clearings'],use[href$='forestSites']",
    ),
  ).toBeNull();
  for (const terrain of terrains) {
    rerender(plate([{ terrain, landmark: "Village" }], hidden));
    expect(container.innerHTML).toBe(underFog);
  }
});
