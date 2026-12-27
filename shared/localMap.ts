import type {
  AccountOfPlace,
  CurrentDetail,
  LocalKnowledge,
  MapSymbols,
  WorldFact,
} from "./knowledge";
import type { Place } from "./presence";

export type LocalTile = {
  charted?: CurrentDetail;
  current?: CurrentDetail;
  fact?: WorldFact;
  history: (AccountOfPlace & MapSymbols)[];
  scouted?: boolean;
};
export type LocalLayers = {
  work?: boolean;
  roads?: boolean;
  rivers?: boolean;
  control?: boolean;
  coordinates: boolean;
  sites: boolean;
  history: boolean;
  terrain: boolean;
};
export const mapLayers = {
  control: "Your land",
  work: "Land projects",
  coordinates: "Coordinates",
  terrain: "Terrain",
  roads: "Roads",
  rivers: "Rivers",
  sites: "Landmarks",
  history: "Last known & scouting",
} as const;
export const defaultLayers: LocalLayers = {
  work: true,
  coordinates: true,
  terrain: true,
  roads: true,
  rivers: true,
  sites: true,
  history: true,
  control: true,
};

// The client has only the authorized slice. A printed settlement or a
// regional report without coordinates must never be pinned to the center.
export function indexLocal(data: LocalKnowledge) {
  const cells = new Map<string, LocalTile>();
  function tile(key: string) {
    if (!cells.has(key)) cells.set(key, { history: [] });
    return cells.get(key)!;
  }
  if (data.role === "dm") {
    for (const c of data.draftCells ?? [])
      if (c.place.cellKey) tile(c.place.cellKey).current = c;
    for (const f of data.facts)
      if (f.place.cellKey) {
        const t = tile(f.place.cellKey);
        t.current = f;
        t.fact = f;
      }
  } else {
    for (const c of data.charted ?? [])
      if (c.place.cellKey) tile(c.place.cellKey).charted = c;
    for (const o of data.observed)
      if (o.place.cellKey) tile(o.place.cellKey).current = o;
    for (const h of data.remembered)
      if (h.place.cellKey) tile(h.place.cellKey).history.push(h);
    for (const key of data.scouted ?? []) tile(key).scouted = true;
  }
  return cells;
}
export function positionIn(hexId: string, position?: Place) {
  return position?.hexId === hexId ? position.cellKey : undefined;
}
export function appearance(tile: LocalTile | undefined, layers: LocalLayers) {
  const history = layers.history ? (tile?.history ?? []) : [];
  const reports = history.filter((h) => h.routeReport || h.level);
  const account = tile?.current ?? history[0];
  // A note or sighting that adds no terrain never erases known ground.
  const ground = account?.terrain
    ? account
    : (history.find((h) => h.terrain) ?? account);
  const arrows = [
    ...(tile?.current?.arrows ?? []),
    ...history.flatMap((h) => h.arrows ?? []),
  ].filter(
    (a, i, all) =>
      all.findIndex((b) => b.direction === a.direction && b.kind === a.kind) ===
      i,
  );
  const lines = reports.reduce(
    (bits, h) => bits | (h.drawing ?? 0),
    ground?.drawing ?? 0,
  );
  const roads = layers.roads ?? layers.terrain,
    rivers = layers.rivers ?? layers.terrain;
  const drawing =
    lines &
    ((roads ? 63 : 0) | (rivers ? 4032 : 0) | (layers.terrain ? 4096 : 0));
  return {
    stops: (["Road", "River"] as const).filter((kind) => {
      const mask = kind === "Road" ? 63 : 4032;
      return [tile?.current, ...history]
        .find((m) => m?.drawing && m.drawing & mask)
        ?.stops?.includes(kind);
    }),
    crossing:
      roads && rivers
        ? (tile?.current?.crossing ?? history.find((h) => h.crossing)?.crossing)
        : undefined,
    arrows: arrows.filter((a) => (a.kind === "Road" ? roads : rivers)),
    terrain: layers.terrain ? ground?.terrain : undefined,
    drawing: drawing || undefined,
    landmark: layers.sites
      ? (tile?.charted?.landmark ??
        account?.landmark ??
        (layers.history
          ? (history[0]?.routeReport || history[0]?.level
              ? history.find((h) => h.landmark)
              : history[0]
            )?.landmark
          : undefined))
      : undefined,
    dated: !!account && !tile?.current,
    note:
      !!account &&
      !ground?.terrain &&
      !tile?.charted?.landmark &&
      !account.landmark &&
      !account.drawing &&
      account.description !== "Unmapped",
    scouted: layers.history && !!tile?.scouted,
  };
}
