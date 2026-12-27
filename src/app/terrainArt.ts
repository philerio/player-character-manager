import { terrains } from "../../shared/knowledge";

export const frameSize = 192;
export const peakSize = 240;
export function peaksFrame(variant: number) {
  return { x: (variant % 2) * peakSize, y: Math.floor(variant / 2) * peakSize };
}
export function isForest(terrain?: string) {
  return terrain === "Forest" || terrain === "Pine forest";
}

// The two woodland sheets share a layout. Keep the species and the
// coordinate's variant when a visible building opens up the canopy.
export function groveFrame(pine: boolean, variant: number) {
  return { x: variant * frameSize, y: pine ? frameSize : 0 };
}

export function groundFrame(
  terrain: (typeof terrains)[number],
  variant: number,
  site: boolean,
  farm: boolean,
) {
  if (terrain === "Mountains" || terrain === "Valley") {
    const peaks = terrain === "Mountains" && !site && !farm;
    const origin = peaks
      ? peaksFrame(variant)
      : { x: variant * frameSize, y: terrain === "Valley" ? 0 : frameSize };
    // Trim the atlas seams and cover the entire point-up hex. Valleys
    // already have an open floor. High peaks need a basin for a landmark.
    return {
      sheet: peaks ? "peaks" : "valleys",
      x: origin.x + 3,
      y: origin.y + 3,
      size: (peaks ? peakSize : frameSize) - 6,
      width: 104,
      height: 120,
    };
  }
  if (isForest(terrain)) {
    return {
      sheet: site || farm ? "forestSites" : "groves",
      ...groveFrame(terrain === "Pine forest", variant),
      size: frameSize,
      width: 104,
      height: 120,
    };
  }
  const tile = terrains.indexOf(terrain);
  const size = site ? frameSize : 300;
  return {
    sheet: site ? "clearings" : "v" + variant,
    x: (tile % 3) * size,
    y: Math.floor(tile / 3) * size,
    size,
    width: site ? 119 : 126,
    height: site ? 119 : 126,
  };
}
