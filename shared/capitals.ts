// Printed Damocles county capitals. Public labels and artwork can both
// change without reclassifying a market. Only call for a named capital.
const largeCities = new Set([
  "B1", // Porcity
  "A2", // Varum
  "Z17", // Stauple
  "AA14", // Charm
  "AA6", // Roses
  "AB3", // Winterfell
]);
const keeps = new Set(["K9", "O8", "X11"]); // Kingswatch, Saker Keep, Swordbreak Keep

export function capitalKind(code: string) {
  if (code === "I5" || code === "AA10") return "Capital city"; // Damocles, Beryll
  if (code === "F1") return "Small city"; // Seameet
  if (code === "R1") return "Medium city"; // Everwinter
  if (largeCities.has(code)) return "Large city";
  return keeps.has(code) ? "Keep" : "Town";
}

// Demand equivalents never enter the census. The spare food is measured
// after feeding the county and garrison, in people fed for a standard year.
const markets = {
  Keep: { demand: 2500, surplus: 500, loads: 1, civilian: 0.5 },
  Town: { demand: 2500, surplus: 1000, loads: 2, civilian: 1 },
  "Small city": { demand: 10000, surplus: 2000, loads: 4, civilian: 1 },
  "Medium city": { demand: 15000, surplus: 3000, loads: 6, civilian: 1 },
  "Large city": { demand: 25000, surplus: 5000, loads: 10, civilian: 1 },
  "Capital city": { demand: 60000, surplus: 12000, loads: 24, civilian: 1 },
};
export function capitalMarket(code: string) {
  return markets[capitalKind(code)];
}
