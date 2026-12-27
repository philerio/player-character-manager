import {
  chartedSite,
  separateSprite,
  hasPassage,
  type Discovery,
  type MapSymbols,
} from "../shared/knowledge";
import type { Row } from "./ruleContext";
import { publicDrawing, routeStops } from "../shared/routes";

// Keep migration 0052's base vocabulary. The immutable discovery JSON
// distinguishes each newer type from a legacy hill, depression or forest.
export function terrainColumns(
  terrain: MapSymbols["terrain"],
  discovery: Discovery | null,
) {
  const landform =
    terrain === "Mountains" || terrain === "Valley" ? terrain : undefined;
  const pine = terrain === "Pine forest";
  const details =
    discovery || pine || landform
      ? {
          ...discovery,
          mode: discovery?.mode ?? ("visit" as const),
          forestType: pine ? ("pine" as const) : undefined,
          landform,
        }
      : null;
  return {
    terrain: pine
      ? "Forest"
      : terrain === "Mountains"
        ? "Hills"
        : terrain === "Valley"
          ? "Depression"
          : terrain,
    discovery: details,
  };
}

// The observation triggers also take a snapshot for a settlement passed on
// the road. Such a snapshot grants the label alone, never the full cell.
export function storedFact<
  T extends MapSymbols & { observable: boolean; discovery: Discovery },
>(fact: T) {
  const columns = terrainColumns(fact.terrain, fact.discovery);
  return {
    ...fact,
    terrain: columns.terrain,
    landmark: separateSprite(fact.landmark) ? undefined : fact.landmark,
    discovery: {
      ...columns.discovery!,
      sprite: separateSprite(fact.landmark) ? fact.landmark : undefined,
    },
    observable: fact.observable || hasPassage(fact.discovery),
  };
}

export function readFact(row: Row) {
  const discovery: Discovery | undefined = row.discovery
    ? JSON.parse(row.discovery)
    : undefined;
  let terrain = row.terrain;
  if (terrain === "Forest" && discovery?.forestType === "pine")
    terrain = "Pine forest";
  if (terrain === "Hills" && discovery?.landform === "Mountains")
    terrain = "Mountains";
  if (terrain === "Depression" && discovery?.landform === "Valley")
    terrain = "Valley";
  return {
    ...row,
    landmark: row.landmark ?? discovery?.sprite,
    discovery,
    terrain,
    observable:
      !!row.observable && (!hasPassage(discovery) || !!discovery?.fullSight),
  } as Row;
}

// Used for BOTH live observation and local / remote memories. Only
// explicitly granted reports or full sightings can supply terrain and paths.
export function playerSighting(row: Row): Row {
  const fact = readFact(row);
  if (fact.discovery?.ways) {
    fact.drawing = publicDrawing(fact.drawing, fact.discovery.ways);
    fact.stops = routeStops(fact.discovery.ways).filter(
      (kind) => fact.drawing & (kind === "Road" ? 63 : 4032),
    );
  }
  if (!hasPassage(fact.discovery)) return fact;
  const label = chartedSite(
    { hexId: row.hex_id, cellKey: row.cell_key },
    fact.discovery,
    true,
  );
  if (fact.discovery.fullSight)
    return {
      ...fact,
      passageLabel: label,
      description: [fact.description, label?.description]
        .filter(Boolean)
        .join(" / "),
    };
  return {
    cell_key: row.cell_key,
    saved_ms: row.saved_ms,
    zone: row.zone,
    description: label?.description ?? "",
    landmark: label?.landmark,
    siteCount: label?.siteCount,
    activity: "",
    passage: true,
  };
}
