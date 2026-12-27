import {
  siteLabel,
  siteMode,
  type MapSymbols,
  type WorldFact,
} from "./knowledge";
import { wayFacts, routeArt } from "./routes";
import { fields } from "./mapEditor";
import { scoutSite, scoutInhabitants } from "./scoutSigns";

export const discoveryLevels = [
  "Rumored",
  "Located",
  "Visited",
  "Surveyed",
] as const;
export type DiscoveryLevel = (typeof discoveryLevels)[number];
export type Disclosure = { level: DiscoveryLevel; sites: string[] };
export type DiscoveryRecipient = {
  characterId: string;
  playerId: string;
  name: string;
};
export type RevealSelection = {
  level: DiscoveryLevel;
  version: number;
  sites: number[];
  // A DM may explicitly identify selected dungeons in a scouting report.
  // Without that decision a selected dungeon still appears only as ruins.
  revealedDungeons?: number[];
  ways: number[];
  destinations: number[];
  terrain: boolean;
  fields: boolean;
  inhabitants: boolean;
  note: string;
};
export type MapArea = {
  cells: { key: string; version: number }[];
  level: Exclude<DiscoveryLevel, "Rumored">;
  landmarks: boolean;
  routes: boolean;
  fields: boolean;
};
export type RevealRequest = { recipients: DiscoveryRecipient[] } & (
  | { selection: RevealSelection; area?: never }
  | { area: MapArea; selection?: never }
);
export type KnownSite = {
  label: string;
  hexId: string;
  level: DiscoveryLevel;
  date: string;
  cellKey?: string;
};
export const travelKnown = (level: DiscoveryLevel) =>
  level === "Visited" || level === "Surveyed";
export function revealChoices(at: string, fact?: WorldFact) {
  const d = fact?.discovery;
  const landmark = d?.landmark ?? fact?.landmark;
  return {
    sites: [
      ...(landmark
        ? [
            {
              landmark,
              siteName: d?.siteName,
              mode: d?.access ?? d?.mode ?? "visit",
            },
          ]
        : []),
      ...(d?.sites ?? []).map((site) => ({ ...site, mode: siteMode(site) })),
    ],
    ways:
      d?.ways ?? wayFacts({ cells: { [at]: { drawing: fact?.drawing } } }, at),
  };
}
export function scoutFindings(at: string, fact: WorldFact): RevealSelection {
  const { sites, ways } = revealChoices(at, fact);
  return {
    level: "Surveyed",
    version: fact.version,
    terrain: !!fact.terrain,
    sites: sites.flatMap((s, i) =>
      s.landmark !== "Dungeon" &&
      s.mode !== "private" &&
      (s.mode !== "visit" || s.landmark === "Ruins")
        ? [i]
        : [],
    ),
    ways: ways.flatMap((w, i) => (w.secret ? [] : [i])),
    destinations: [],
    fields: !!((fact.drawing ?? 0) & fields),
    inhabitants: !!fact.discovery?.inhabitants,
    note: "",
  };
}
function indexes(list: number[], count: number) {
  return (
    Array.isArray(list) &&
    list.length <= count &&
    new Set(list).size === list.length &&
    list.every((i) => Number.isSafeInteger(i) && i >= 0 && i < count)
  );
}
// Both preview and delivery use this projection of one published revision.
// Only selected labels reach the snapshot. Never copy an entire site or route.
export function composeDiscovery(
  s: RevealSelection,
  at: string,
  fact: WorldFact | undefined,
  destination: (id: string) => string | undefined,
  scouting = false,
) {
  const options = revealChoices(at, fact);
  const rumor = s?.level === "Rumored";
  if (
    !s ||
    !discoveryLevels.includes(s.level) ||
    s.version !== (fact?.version ?? 0) ||
    !indexes(s.sites, options.sites.length) ||
    (s.revealedDungeons !== undefined &&
      (!scouting ||
        !indexes(s.revealedDungeons, options.sites.length) ||
        s.revealedDungeons.some(
          (i) =>
            !s.sites.includes(i) || options.sites[i].landmark !== "Dungeon",
        ))) ||
    !indexes(s.ways, options.ways.length) ||
    !indexes(s.destinations, options.ways.length) ||
    typeof s.note !== "string" ||
    s.note.length > 500 ||
    s.note.includes("\0") ||
    [s.terrain, s.fields, s.inhabitants].some((b) => typeof b !== "boolean") ||
    (s.terrain && !fact?.terrain) ||
    (s.fields && !((fact?.drawing ?? 0) & fields)) ||
    (s.inhabitants && !fact?.discovery?.inhabitants) ||
    (rumor && (s.terrain || s.inhabitants || s.fields || s.ways.length)) ||
    s.destinations.some((i) => {
      const w = options.ways[i];
      return (
        !s.ways.includes(i) ||
        !w.exit ||
        !w.destination ||
        !destination(w.destination)
      );
    })
  )
    return;
  const chosen = options.sites.flatMap((site, i) =>
    s.sites.includes(i)
      ? [scouting && !s.revealedDungeons?.includes(i) ? scoutSite(site) : site]
      : [],
  );
  const sites = chosen.map(siteLabel);
  const ways = options.ways.filter((_, i) => s.ways.includes(i));
  const route = routeArt(ways);
  const art: MapSymbols | undefined = rumor
    ? undefined
    : {
        terrain: s.terrain ? fact?.terrain : undefined,
        landmark: chosen[0]?.landmark,
        ...route,
        routeReport: ways.length ? true : undefined,
        drawing: (route.drawing ?? 0) | (s.fields ? fields : 0) || undefined,
      };
  const description = [
    art?.terrain,
    ...sites,
    ...options.ways.flatMap((w, i) =>
      s.ways.includes(i)
        ? [
            w.label +
              (s.destinations.includes(i)
                ? " → " + destination(w.destination!)
                : ""),
          ]
        : [],
    ),
    s.fields && "Fields",
    s.inhabitants &&
      (scouting
        ? scoutInhabitants(fact?.discovery?.inhabitants)
        : fact?.discovery?.inhabitants),
    s.note.trim(),
  ]
    .filter(Boolean)
    .join(" · ");
  return { description, art, disclosure: { level: s.level, sites } };
}
// A map handout copies only selected layers from published terrain. Exact
// versions bind the DM preview to each tile, even for a whole-hex reveal.
export function areaDiscovery(
  area: MapArea,
  facts: WorldFact[],
  code: string,
  date: string,
) {
  if (
    !area ||
    !Array.isArray(area.cells) ||
    !area.cells.length ||
    area.cells.length > 61 ||
    !["Located", "Visited", "Surveyed"].includes(area.level) ||
    [area.landmarks, area.routes, area.fields].some(
      (v) => typeof v !== "boolean",
    )
  )
    return;
  const available = new Map(facts.map((f) => [f.place.cellKey, f]));
  const rows = [];
  for (const cell of area.cells) {
    const key = cell?.key;
    const fact = available.get(key);
    if (!key || !fact?.terrain || fact.version !== cell.version) return;
    available.delete(key);
    const options = revealChoices(key, fact);
    const report = composeDiscovery(
      {
        version: cell.version,
        level: area.level,
        terrain: true,
        sites: area.landmarks
          ? options.sites.flatMap((site, i) =>
              site.mode === "private" ? [] : [i],
            )
          : [],
        ways: area.routes
          ? options.ways.flatMap((w, i) => (w.secret ? [] : [i]))
          : [],
        fields: area.fields && !!((fact.drawing ?? 0) & fields),
        destinations: [],
        inhabitants: false,
        note: "",
      },
      key,
      fact,
      () => undefined,
      true,
    );
    if (!report || report.description.length > 500) return;
    rows.push({ key, ...report });
  }
  const description =
    code + " · " + rows.length + (rows.length === 1 ? " subhex" : " subhexes");
  const notice = {
    subject: "Map · " + area.level + " · " + description,
    body:
      rows.map((r) => r.key + " · " + r.description).join("\n") +
      "\n\nAt the table · " +
      date.trim(),
  };
  if (notice.body.length > 16000) return;
  return { rows, description, notice };
}

export function discoveryNotice(
  level: DiscoveryLevel,
  code: string,
  at: string,
  description: string,
  source: string,
  date: string,
) {
  const address = level === "Rumored" ? code : code + " · " + at;
  return {
    subject: "Discovery · " + level + " · " + address,
    body: description + "\n\n" + source + " · " + date,
  };
}
