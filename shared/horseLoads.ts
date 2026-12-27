// MM p. 53. Carried loads in coin-weight, both thresholds inclusive.
export const horseLoads = {
  "Draft horse": [4000, 8000],
  "Heavy horse": [5000, 7500],
  "Light horse": [3000, 5000],
  "Medium horse": [4000, 6500],
  Pony: [2000, 3000],
  "Wild horse": [3000, 6000],
} as const;
export function loadFactor(weight: number, limits: readonly [number, number]) {
  if (!Number.isFinite(weight) || weight < 0) return;
  return weight <= limits[0] ? 1 : weight <= limits[1] ? 0.5 : 0;
}
