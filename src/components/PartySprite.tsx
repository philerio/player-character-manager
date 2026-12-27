import type { WalkStatus } from "../../shared/journey";
import { grid } from "../../shared/mapGrid";
import { canonicalCharacterClass } from "../../shared/characterClasses";
import bard from "../assets/world/bard.png";
import cleric from "../assets/world/cleric.png";
import sheet from "../assets/world/party-six.png";
import vertical from "../assets/world/vertical-walk.png";
import "./PartySprite.css";
import type { MapTravelMode } from "../../shared/presence";
import travel from "../assets/world/travel.png";
import travelVertical from "../assets/world/travel-vertical.png";

const rows = ["fighter", "mage", "thief", "cleric", "druid", "monk"] as const;
const strips = { bard, cleric };
type Walker = (typeof rows)[number] | "bard";
export type Figure = Walker | { mode: MapTravelMode; rider: Walker };
export type Facing = "idle" | "left" | "right" | "north" | "south";
export function legFacing(dx: number, dy: number): Facing {
  if (dx !== 0) return dx < 0 ? "left" : "right";
  return dy < 0 ? "north" : dy > 0 ? "south" : "idle";
}
export function partyFigure(
  characterClass?: string,
  mode?: MapTravelMode,
): Figure | undefined {
  const rider = walkingFigure(characterClass);
  return mode ? { mode, rider: rider ?? "fighter" } : rider;
}
function walkingFigure(characterClass?: string): Walker | undefined {
  switch (canonicalCharacterClass(characterClass ?? "")) {
    case "Fighter":
    case "Paladin":
    case "Ranger":
      return "fighter";
    case "Magic-User":
    case "Illusionist":
      return "mage";
    case "Thief":
    case "Assassin":
      return "thief";
    case "Cleric":
      return "cleric";
    case "Druid":
      return "druid";
    case "Bard":
      return "bard";
    case "Monk":
      return "monk";
  }
}
// Use only the current leg. A loop or a reversed leg need not face
// the same way as the final destination. Stationary stops face forward.
export function partyFacing(
  walk: Pick<
    WalkStatus,
    "started" | "asOf" | "state" | "miles" | "covered" | "voyage" | "arrival"
  >,
  xs: number[],
  ys?: number[],
): Facing {
  if (
    walk.voyage ||
    xs.length < 2 ||
    walk.state !== "walking" ||
    walk.started > walk.asOf ||
    walk.covered >= walk.miles ||
    (walk.arrival != null && walk.arrival <= walk.asOf)
  )
    return "idle";
  const step = Math.max(
    0,
    Math.min(
      xs.length - 2,
      Math.floor((walk.covered / walk.miles) * (xs.length - 1)),
    ),
  );
  const dx = xs[step + 1] - xs[step];
  return legFacing(dx, ys ? ys[step + 1] - ys[step] : 0);
}
export function localFacing(walk?: WalkStatus) {
  if (!walk || walk.voyage || walk.path.length < 2) return;
  const cells = walk.path.map((key) => grid.find((c) => c.key === key));
  if (cells.every((c) => c !== undefined))
    return partyFacing(
      walk,
      cells.map((c) => c.x),
      cells.map((c) => c.y),
    );
}
// The party sheet anchors feet at (16,30) in a 32-pixel frame.
// The surrounding SVG owns map positioning. Only the artwork cycles.
export function PartySprite({
  figure,
  facing = "idle",
  size = 48,
}: {
  figure: Figure;
  facing?: Facing;
  size?: number;
}) {
  const rider = typeof figure === "string" ? figure : figure.rider;
  const mode = typeof figure === "string" ? undefined : figure.mode;
  const singleRow = rider === "bard" || rider === "cleric";
  const verticalWalk = facing === "north" || facing === "south";
  const role = rider === "bard" ? 6 : rows.indexOf(rider);
  // Travel strips use the walking animation, with 7 riders, 7 drivers and a ship.
  const row = mode === "Sail" ? 14 : mode === "Drive" ? 7 + role : role;
  const art = mode
    ? verticalWalk
      ? travelVertical
      : travel
    : verticalWalk
      ? vertical
      : singleRow
        ? strips[rider]
        : sheet;
  return (
    <g
      aria-hidden="true"
      pointerEvents="none"
      data-figure={rider}
      data-travel={mode}
      data-facing={facing}
      transform={"scale(" + size / 32 + ")"}
    >
      {mode !== "Sail" && (
        <ellipse
          cy="0"
          rx="10"
          ry="3"
          fill="#381508"
          stroke="#fff1b6"
          strokeWidth="1.2"
        />
      )}
      <svg
        x="-16"
        y="-30"
        width="32"
        height="32"
        viewBox="0 0 32 32"
        overflow="hidden"
      >
        <image
          href={art}
          width={verticalWalk ? 192 : 256}
          height={mode ? 480 : verticalWalk ? 224 : singleRow ? 32 : 192}
          y={!mode && !verticalWalk && singleRow ? 0 : -32 * row}
          className={"party-frame party-" + facing}
        />
      </svg>
    </g>
  );
}
