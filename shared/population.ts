import { monsterSite } from "./knowledge";

// Private worksheet groups describe one subhex at import. The running census
// keeps its own history and never reallocates growth to a named community.
export const populationKinds = [
  "Taxable residents",
  "Tax-exempt residents",
  "Hostiles",
  "Travelers",
  "Creatures",
] as const;
export type PopulationGroup = {
  reaction?: string;
  siteName?: string;
  group?: string;
  kind: (typeof populationKinds)[number];
  count: number;
};

export const populationName = (value = "") =>
  value.trim().replace(/\s+/g, " ").toLowerCase();

export const groupKey = (g: PopulationGroup) =>
  JSON.stringify([populationName(g.siteName), populationName(g.group), g.kind]);

// Spreadsheet sorting and JSON property ordering are immaterial to a census.
export function sameGroups(
  a: PopulationGroup[] = [],
  b: PopulationGroup[] = [],
) {
  if (a.length !== b.length) return false;
  const entries = (rows: PopulationGroup[]) =>
    rows
      .map((g) =>
        JSON.stringify([g.siteName, g.group, g.kind, g.count, g.reaction]),
      )
      .sort();
  const right = entries(b);
  return entries(a).every((row, i) => row === right[i]);
}

export function populationTotals(groups: PopulationGroup[]) {
  const sum = (kind: PopulationGroup["kind"]) =>
    groups.reduce((n, g) => n + (g.kind === kind ? g.count : 0), 0);
  const taxablePopulation = sum("Taxable residents");
  return {
    hexPopulation: taxablePopulation + sum("Tax-exempt residents"),
    taxablePopulation,
    hostiles: sum("Hostiles"),
    travelers: sum("Travelers"),
    creatures: sum("Creatures"),
  };
}

export function validGroups(value: unknown): value is PopulationGroup[] {
  if (!Array.isArray(value) || !value.length || value.length > 1023)
    return false;
  const seen = new Set<string>();
  for (const g of value) {
    if (
      !g ||
      typeof g !== "object" ||
      Array.isArray(g) ||
      Object.keys(g).some(
        (k) => !["siteName", "group", "kind", "count", "reaction"].includes(k),
      ) ||
      !populationKinds.includes(g.kind) ||
      !Number.isSafeInteger(g.count) ||
      g.count < 0 ||
      g.count > 100000000 ||
      (!g.siteName && !g.group) ||
      [g.siteName, g.group, g.reaction].some(
        (v) =>
          v !== undefined &&
          (typeof v !== "string" ||
            !v.trim() ||
            v.includes("\0") ||
            v.length > 120),
      )
    )
      return false;
    const id = groupKey(g);
    if (seen.has(id)) return false;
    seen.add(id);
  }
  return Object.values(populationTotals(value)).every((n) => n <= 100000000);
}

export function groupSiteProblem(
  groups: PopulationGroup[] | undefined,
  sites: { siteName?: string; landmark?: string }[],
  taxable?: number,
) {
  if (
    sites.some((s) => monsterSite(s.landmark)) &&
    ((!groups && taxable) ||
      groups?.some((g) => g.kind === "Taxable residents" && !g.siteName))
  )
    return "Monsters are never taxable. Link taxable residents to a separate named site on Population.";
  if (!groups) return;
  const names = sites.map((s) => populationName(s.siteName));
  for (const g of groups) {
    if (!g.siteName) continue;
    const name = populationName(g.siteName);
    if (
      g.kind === "Taxable residents" &&
      monsterSite(sites[names.indexOf(name)]?.landmark)
    )
      return (
        "Monsters are never taxable. Choose Hostiles or Creatures for “" +
        g.siteName +
        "” on Population."
      );
    if (
      names.indexOf(name) === -1 ||
      names.indexOf(name) !== names.lastIndexOf(name)
    )
      return (
        "Population needs one site named “" +
        g.siteName +
        "” in this subhex. Check the site name or update the Population rows."
      );
  }
}
