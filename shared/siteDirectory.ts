import { localPosition } from "./geography";
import { landmarks, stronghold, type Site } from "./knowledge";
import { panoramaProblem, type Panorama } from "./settlement";

export const settlements = [...landmarks.slice(0, 6), "Shire" as const];
export const canHost = (kind: string) =>
  kind === "Settlement" ||
  settlements.some((k) => k === kind) ||
  stronghold(kind);
export const interests = landmarks.filter((k) => !settlements.includes(k));
export const kinds = [...landmarks, "Settlement"] as const;
export type SiteDetails = {
  panorama?: Panorama;
  hexId: string;
  cellKey?: string;
  name: string;
  kind: (typeof kinds)[number];
  origin?: "existing" | "new";
  effectiveDate?: string;
  notes?: string;
};
export type ServiceNpc = {
  serviceId: string;
  npcId: string;
  name: string;
  automatic: boolean;
  profile: import("./settlement").Proprietor;
};
export type DirectorySite = SiteDetails & {
  serviceNpcs?: ServiceNpc[];
  hasPanorama?: boolean;
  id: string;
  version: number;
  caption?: string;
  savedMs?: number;
};
export type SiteSearch = {
  query?: string;
  hexId?: string;
  siteId?: string;
  offset?: number;
  unplaced?: boolean;
};
export type SaveSite = {
  siteId?: string;
  expectedVersion: number;
  commandId: string;
  details: SiteDetails;
};

export const directoryPageSize = 25;
export function siteProblem(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return "Check the place details.";
  const s = value as SiteDetails;
  if (
    Object.keys(s).some(
      (k) =>
        ![
          "hexId",
          "cellKey",
          "name",
          "kind",
          "origin",
          "effectiveDate",
          "panorama",
          "notes",
        ].includes(k),
    )
  )
    return "Unknown place field.";
  const text = (t: unknown, max: number) =>
    typeof t === "string" && t.length <= max && !t.includes("\0");
  if (!text(s.name, 120) || !s.name.trim())
    return "Enter a place name of up to 120 characters.";
  if (!kinds.includes(s.kind))
    return "Choose a settlement or point of interest type.";
  if (!text(s.hexId, 120) || !s.hexId.trim()) return "Choose a regional hex.";
  if (
    s.cellKey !== undefined &&
    (typeof s.cellKey !== "string" || !localPosition(s.cellKey))
  )
    return "Choose a printed subhex or leave it unknown.";
  if (s.origin !== undefined && s.origin !== "new" && s.origin !== "existing")
    return "Choose how this place came to be recorded.";
  if (
    s.effectiveDate !== undefined &&
    (!text(s.effectiveDate, 60) || !s.effectiveDate.trim())
  )
    return "Enter an effective campaign date of up to 60 characters.";
  if (s.notes !== undefined && !text(s.notes, 3000))
    return "Keep DM notes within 3,000 characters.";
  if (s.panorama !== undefined) {
    if (!canHost(s.kind))
      return "Choose a settlement or stronghold for a panorama.";
    return panoramaProblem(s.panorama);
  }
}
export function matchesMarker(s: SiteDetails, key: string, marker: Site) {
  return (
    s.cellKey === key &&
    s.kind === marker.landmark &&
    s.name === marker.siteName?.trim()
  );
}
