import { localKey, localPosition, localRowWidths } from "./geography";
import {
  groupSiteProblem,
  sameGroups,
  populationTotals,
  validGroups,
  type PopulationGroup,
} from "./population";
import {
  networkProblem,
  publicDrawing,
  wayFacts,
  type Network,
  type Incoming,
} from "./routes";
import {
  landmarks,
  siteMode,
  type Site,
  terrains,
  type MapSymbols,
  type Discovery,
  type LocalKnowledge,
} from "./knowledge";

export { stronghold } from "./knowledge";
export const addresses = localRowWidths.flatMap((n, row) =>
  Array.from({ length: n }, (_, slot) => localKey(row, slot)!),
);
// Editor-only information. Discovery and sight always project public fields explicitly.
export type EditorSite = Site & { siteNotes?: string };
export type MapCell = MapSymbols & {
  directoryId?: string;
  siteName?: string;
  siteNotes?: string;
  sites?: EditorSite[];
  access?: Site["access"];
  ruled?: boolean;
  inhabitants?: string;
  description?: string;
  activity?: string;
  observable?: boolean;
  // DM census figures. Missing counts are unknown, including on older maps.
  hexPopulation?: number;
  taxablePopulation?: number;
  populationGroups?: PopulationGroup[];
  notes?: string;
  imported?: string;
  suggestion?: string;
  proposed?: MapSymbols["landmark"];
  issue?: string;
};
export type MapDraft = {
  cells: Record<string, MapCell>;
  reference?: string;
  network?: Network;
};
export type Workspace = {
  botDraft?: true;
  incoming?: Incoming[];
  hexId: string;
  version: number;
  base: number;
  published: MapDraft;
  draft?: MapDraft;
  stale: boolean;
};
export type MapChange = {
  hexId: string;
  expectedVersion: number;
  base: number;
  operation: "save" | "publish" | "discard";
  draft?: MapDraft;
};
export type SightPreview = {
  characterId: string;
  hexId: string;
  present: boolean;
  here?: string;
  allowed: string[];
  memories: Extract<LocalKnowledge, { role: "player" }>["remembered"];
  scouted: string[];
};

export const fields = 4096;
export function cellSites(c: MapCell = {}): EditorSite[] {
  const {
    landmark,
    siteName,
    siteNotes,
    ruled,
    access,
    directoryId,
    sites = [],
  } = c;
  return landmark
    ? [{ landmark, siteName, siteNotes, ruled, access, directoryId }, ...sites]
    : sites;
}
export function siteFields([first, ...rest]: EditorSite[]): Partial<MapCell> {
  return {
    landmark: first?.landmark,
    directoryId: first?.directoryId,
    siteName: first?.siteName,
    siteNotes: first?.siteNotes,
    ruled: first?.ruled,
    access: first?.access,
    sites: rest.length ? rest : undefined,
  };
}
export function discovery(c: MapCell): Discovery {
  const landmark = c.landmark;
  return {
    mode: siteMode(c, c.observable),
    access: c.access,
    sites: c.sites?.length
      ? c.sites.map(({ landmark, siteName, ruled, access }) => ({
          landmark,
          siteName: siteName?.trim() || undefined,
          ruled,
          access,
        }))
      : undefined,
    forestType: c.terrain === "Pine forest" ? "pine" : undefined,
    landmark,
    siteName: landmark ? c.siteName?.trim() || undefined : undefined,
    inhabitants: c.inhabitants?.trim() || undefined,
  };
}
// Keep the ordinary destination sight separate from discoveries. The raw
// workbook, proposals and DM annotations never enter either payload.
export function mapRecord(c: MapCell = {}) {
  const d = discovery(c);
  const visible = d.mode === "visit" || d.mode === "mapped";
  const seen = sight({ ...c, landmark: visible ? c.landmark : undefined });
  if (d.sites && seen.observable) d.fullSight = true;
  return { ...seen, discovery: d };
}
export function removeSite(c: MapCell): MapCell {
  return {
    ...c,
    ...siteFields(c.sites ?? []),
    suggestion: undefined,
    proposed: undefined,
  };
}
// Keep the original drawing for the editor and for subsequent DM reports.
// The generated observation text must also respect secret segments.
export function recordAt(draft: MapDraft, key: string) {
  const c = draft.cells[key] ?? {};
  const ways = wayFacts(draft, key);
  const record = mapRecord({ ...c, drawing: publicDrawing(c.drawing, ways) });
  if (ways.length) record.discovery.ways = ways;
  record.drawing = c.drawing || 0;
  return record;
}
export function featureName(drawing = 0) {
  return [
    drawing & fields ? "Fields" : "",
    drawing & 63 ? "Road" : "",
    drawing & 4032 ? "River" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
// DM annotations, unresolved proposals and images never enter a sighting.
export function sight(c: MapCell = {}) {
  const description =
    c.description?.trim() ||
    [c.landmark, c.landmark && c.siteName, c.terrain, featureName(c.drawing)]
      .filter(Boolean)
      .join(" · ");
  return {
    terrain: c.terrain,
    landmark: c.landmark,
    drawing: c.drawing || 0,
    description,
    activity: c.activity?.trim() || "",
    observable: !!description && !!c.observable,
  };
}
export function sameCell(a: MapCell = {}, b: MapCell = {}) {
  return (
    a.hexPopulation === b.hexPopulation &&
    a.taxablePopulation === b.taxablePopulation &&
    sameGroups(a.populationGroups, b.populationGroups) &&
    JSON.stringify(cellSites(a).map((s) => [s.directoryId, s.siteNotes])) ===
      JSON.stringify(cellSites(b).map((s) => [s.directoryId, s.siteNotes])) &&
    JSON.stringify(mapRecord(a)) === JSON.stringify(mapRecord(b)) &&
    ["notes", "imported", "suggestion", "proposed", "issue"].every(
      (k) => (a[k as keyof MapCell] || "") === (b[k as keyof MapCell] || ""),
    )
  );
}
export function changedKeys(before: MapDraft, after: MapDraft) {
  return addresses.filter(
    (k) =>
      !sameCell(before.cells[k], after.cells[k]) ||
      (before.network !== after.network &&
        JSON.stringify(wayFacts(before, k)) !==
          JSON.stringify(wayFacts(after, k))),
  );
}

export function issues(draft: MapDraft) {
  return addresses.filter((key) => {
    const c = draft.cells[key];
    return (
      c &&
      (c.issue ||
        groupSiteProblem(
          c.populationGroups,
          cellSites(c),
          c.taxablePopulation,
        ) ||
        (!sight(c).description && (c.activity?.trim() || c.observable)))
    );
  });
}

export function validPopulation(total: unknown, taxable: unknown) {
  const count = (v: unknown): v is number =>
    typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
  return (
    (total === undefined || count(total)) &&
    (taxable === undefined || count(taxable)) &&
    (total === undefined || taxable === undefined || taxable <= total)
  );
}

export function populationLabel(c: MapCell) {
  return (
    (c.hexPopulation?.toLocaleString() ?? "Unknown") +
    " total · " +
    (c.taxablePopulation?.toLocaleString() ?? "Unknown") +
    " taxable"
  );
}

// Reject unknown data, including illegal addresses and accidental columns.
export function validDraft(value: unknown): value is MapDraft {
  const obj = (v: unknown): v is Record<string, unknown> =>
    !!v && typeof v === "object" && !Array.isArray(v);
  if (
    !obj(value) ||
    !obj(value.cells) ||
    Object.keys(value).some(
      (k) => k !== "cells" && k !== "reference" && k !== "network",
    )
  )
    return false;
  const image = value.reference;
  if (
    image !== undefined &&
    (typeof image !== "string" ||
      image.length > 560000 ||
      !/^data:image\/webp;base64,UklGR[A-Za-z0-9+/]+={0,2}$/.test(image))
  )
    return false;
  if (new TextEncoder().encode(JSON.stringify(value)).length > 800000)
    return false;
  const lengths: Record<string, number> = {
    siteName: 120,
    inhabitants: 300,
    description: 500,
    activity: 240,
    notes: 3000,
    imported: 4000,
    suggestion: 240,
    issue: 200,
  };
  const directoryId = (v: unknown) =>
    typeof v === "string" && !!v.trim() && v.length <= 160 && !v.includes("\0");
  const siteNotes = (v: unknown) =>
    typeof v === "string" && v.length <= 3000 && !v.includes("\0");
  const validSite = (s: unknown) =>
    obj(s) &&
    landmarks.some((l) => s.landmark === l) &&
    Object.entries(s).every(
      ([k, v]) =>
        v === undefined ||
        k === "landmark" ||
        (k === "directoryId" && directoryId(v)) ||
        (k === "siteNotes" && siteNotes(v)) ||
        (k === "siteName" &&
          typeof v === "string" &&
          v.length <= 120 &&
          !v.includes("\u0000")) ||
        (k === "ruled" && typeof v === "boolean") ||
        (k === "access" && (v === "private" || v === "scout")),
    );
  return (
    Object.entries(value.cells).every(
      ([key, cell]) =>
        !!localPosition(key) &&
        obj(cell) &&
        validPopulation(cell.hexPopulation, cell.taxablePopulation) &&
        Object.entries(cell).every(([field, v]) => {
          if (v === undefined) return true;
          if (field === "hexPopulation" || field === "taxablePopulation")
            return true;
          if (field === "populationGroups") {
            if (!validGroups(v)) return false;
            const totals = populationTotals(v);
            return (
              cell.hexPopulation === totals.hexPopulation &&
              cell.taxablePopulation === totals.taxablePopulation
            );
          }
          if (field === "directoryId") return !!cell.landmark && directoryId(v);
          if (field === "siteNotes") return !!cell.landmark && siteNotes(v);
          if (field === "sites")
            return (
              !!cell.landmark &&
              Array.isArray(v) &&
              v.length <= 61 &&
              v.every(validSite)
            );
          if (field === "access")
            return !!cell.landmark && (v === "private" || v === "scout");
          if (field === "drawing")
            return (
              typeof v === "number" &&
              Number.isInteger(v) &&
              v >= 0 &&
              v <= 8191
            );
          if (field === "observable" || field === "ruled")
            return typeof v === "boolean";
          if (typeof v !== "string" || v.includes("\u0000")) return false;
          if (field === "terrain") return terrains.some((t) => t === v);
          if (field === "landmark" || field === "proposed")
            return landmarks.some((t) => t === v);
          return Object.hasOwn(lengths, field) && v.length <= lengths[field];
        }),
    ) && !networkProblem(value as MapDraft)
  );
}
