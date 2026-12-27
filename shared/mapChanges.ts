import {
  addresses,
  fields,
  removeSite,
  siteFields,
  stronghold,
  validDraft,
  type MapCell,
  type MapDraft,
} from "./mapEditor";
import { landmarks, terrains } from "./knowledge";
import { grid, pitch, line } from "./mapGrid";

// Independent, repeatable changes to an existing map. Never accepts actor,
// audience, publication, private note, reference or raw drawing fields.
const format = "campaign-map/v1";
const keys = [
  "terrain",
  "landmark",
  "siteName",
  "ruled",
  "inhabitants",
  "fields",
  "description",
  "activity",
  "observable",
];
function strict(
  o: unknown,
  allowed: string[],
): asserts o is Record<string, unknown> {
  if (
    !o ||
    Array.isArray(o) ||
    typeof o !== "object" ||
    Object.keys(o).some((k) => !allowed.includes(k))
  )
    throw Error("Unexpected map fields. Check the map kit format.");
}
export function mapChanges(value: unknown, base: MapDraft, hexId: string) {
  strict(value, ["format", "hexId", "cells", "paths"]);
  if (value.format !== format || value.hexId !== hexId)
    throw Error("Use a " + format + " file for " + hexId + ".");
  const edits = value.cells ?? {},
    paths = value.paths ?? [];
  strict(edits, addresses);
  if (!Array.isArray(paths) || paths.length > 312)
    throw Error("Check the map paths.");
  let draft = { ...base, cells: { ...base.cells } };
  const touched = new Set<string>();
  for (const [key, change] of Object.entries(edits)) {
    strict(change, keys);
    const prev = draft.cells[key] ?? {};
    let next: MapCell = { ...prev };
    if (
      prev.directoryId &&
      "siteName" in change &&
      change.siteName !== prev.siteName &&
      (!("landmark" in change) || change.landmark === prev.landmark)
    )
      throw Error("Use Edit place to rename the linked symbol at " + key + ".");
    if ("landmark" in change && change.landmark !== prev.landmark) {
      next =
        change.landmark === null
          ? removeSite(prev)
          : {
              ...prev,
              ...siteFields([]),
              sites: prev.sites,
              proposed: undefined,
              suggestion: undefined,
            };
      if (change.landmark !== null) {
        if (!landmarks.some((l) => l === change.landmark))
          throw Error("Invalid landmark at " + key);
        next.landmark = change.landmark as MapCell["landmark"];
        if (stronghold(next.landmark)) next.ruled = false;
      }
    }
    for (const [field, value] of Object.entries(change)) {
      if (field === "landmark") continue;
      if (field === "fields") {
        if (typeof value !== "boolean")
          throw Error("Set fields to true or false at " + key);
        next.drawing = ((next.drawing ?? 0) & ~fields) | (value ? fields : 0);
      } else {
        if (value === null && ["observable", "ruled"].includes(field))
          throw Error("Use true or false at " + key);
        Object.assign(next, { [field]: value ?? undefined });
      }
    }
    if (
      (next.siteName && !next.landmark) ||
      (next.ruled !== undefined && !stronghold(next.landmark)) ||
      !validDraft({ cells: { [key]: next } })
    )
      throw Error(
        "Invalid details at " +
          key +
          ". Check the site, terrain and field types.",
      );
    if (
      "terrain" in change &&
      next.terrain &&
      next.issue &&
      (next.issue.startsWith("Choose terrain for") ||
        next.issue.startsWith("Missing row")) &&
      !next.issue.includes("site type")
    )
      next.issue = undefined;
    draft.cells[key] = next;
    touched.add(key);
  }
  for (const path of paths) {
    strict(path, ["from", "to", "kind", "present"]);
    const start = grid.find((c) => c.key === path.from),
      end = grid.find((c) => c.key === path.to);
    if (
      !start ||
      !end ||
      (path.kind !== "road" && path.kind !== "river") ||
      typeof path.present !== "boolean" ||
      Math.abs(Math.hypot(start.x - end.x, start.y - end.y) - pitch) > 0.01
    )
      throw Error("Each road or river must connect adjacent subhexes.");
    const changed = line(draft, start.key, end, path.kind === "road")!;
    const old = draft.cells[start.key]?.drawing ?? 0;
    const target = changed.cells[start.key].drawing ?? 0;
    const adding = target > old;
    if (adding === path.present) draft = changed;
    touched.add(start.key);
    touched.add(end.key);
  }
  if (!touched.size || !validDraft(draft))
    throw Error("Supply at least one valid edit within the map size limit.");
  return { draft, count: touched.size, ignored: [] as string[] };
}
export function mapKit(hexId: string, draft: MapDraft) {
  const cells = Object.fromEntries(
    grid.map(({ key }) => {
      const c = draft.cells[key] ?? {};
      return [
        key,
        {
          terrain: c.terrain ?? null,
          landmark: c.landmark ?? null,
          siteName: c.siteName ?? null,
          sites: c.sites?.map(({ landmark, siteName, access, ruled }) => ({
            landmark,
            siteName,
            access,
            ruled,
          })),
          access: c.access,
          ruled: c.ruled,
          fields: !!((c.drawing ?? 0) & fields),
          observable: !!c.observable,
        },
      ];
    }),
  );
  const paths = [];
  for (const a of grid)
    for (const b of grid) {
      if (
        a.key >= b.key ||
        Math.abs(Math.hypot(a.x - b.x, a.y - b.y) - pitch) > 0.01
      )
        continue;
      const dir =
        (Math.round((Math.atan2(b.y - a.y, b.x - a.x) * 3) / Math.PI) + 6) % 6;
      for (const [kind, shift] of [
        ["road", 0],
        ["river", 6],
      ] as const)
        if ((draft.cells[a.key]?.drawing ?? 0) & (1 << (dir + shift)))
          paths.push({ from: a.key, to: b.key, kind, present: true });
    }
  return {
    instructions: [
      "Use the supplied map image and workbook. Return only a JSON object like outputExample for this hex. Use just changed fields, never the entire kit. Extra sites and discovery overrides are context only. Edit those in the workbook or the editor.",
      "Use exact x.y address strings. Set landmark to null to remove only the site, inhabitants to null to clear a scout entry, fields to false to remove crops. Paths connect adjacent coordinates. Set present to false to remove a segment.",
      "Visible description and activity are seen on an observable exact visit. Inhabitants go to successful scouts, never put private notes, statistics, reactions or secrets in those fields.",
      "Villages, towns and cities appear on the local map. Set ruled=true only for a known ruler of a Castle, Tower, Keep or Fort. Leave uncertain sites for DM review. Do not infer hidden text.",
    ],
    terrains,
    landmarks,
    allowedFields: keys,
    existing: { hexId, cells, paths },
    outputExample: {
      format,
      hexId,
      cells: {
        "4.4": {
          landmark: "Camp",
          siteName: "Ford camp",
          inhabitants: "Bandits",
        },
      },
      paths: [{ kind: "road", from: "4.4", to: "3.4", present: true }],
    },
  };
}
