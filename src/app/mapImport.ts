import { legacyLocalKey } from "../../shared/geography";
import {
  groupSiteProblem,
  groupKey,
  sameGroups,
  populationKinds,
  populationName,
  populationTotals,
  validGroups,
  type PopulationGroup,
} from "../../shared/population";
import { grid } from "./localGrid";
import { line, patchCell } from "./mapPainting";
import {
  boundaries,
  emptyNetwork,
  setStop,
  legs,
  type Stop,
} from "../../shared/routes";
import {
  terrains,
  landmarks,
  monsterSite,
  siteMode,
  siteLabel,
  type Site,
} from "../../shared/knowledge";
import {
  addresses,
  fields,
  cellSites,
  siteFields,
  stronghold,
  populationLabel,
  validPopulation,
  validDraft,
  type MapDraft,
  type MapCell,
  type EditorSite,
} from "../../shared/mapEditor";

const privateColumns = [
  "wildlife",
  "inhabitants",
  "dungeon?",
  "settlement?",
  "settlement name",
  "settlement inhabitants?",
  "potential hostile encounter population",
  "hex population values",
  "reaction",
  "dm only information",
];
const norm = (s: unknown) =>
  String(s ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
const positive = (v: string) => v && !/^(?:no|none|false|0|-|n\/a)$/i.test(v);
const alias: Record<string, string> = {
  plains: "Plain",
  hill: "Hills",
  mountain: "Mountains",
  valleys: "Valley",
  woods: "Forest",
  woodland: "Forest",
  pine: "Pine forest",
  pines: "Pine forest",
  conifers: "Pine forest",
  "pine woods": "Pine forest",
  "coniferous forest": "Pine forest",
  sea: "Ocean",
  swamp: "Marsh",
  lake: "Pond",
  spring: "Pond",
  badlands: "Rough",
  "valley scrub": "Scrub",
  "forest hills": "Forest",
  grassland: "Plain",
  farmland: "Plain",
};
type Value = (key: string) => string;
const optional = [
  "taxable population",
  "fields",
  "roads to",
  "rivers to",
  "ruled stronghold",
  "point of interest",
  "point of interest name",
  "point of interest discovery",
  "point of interest ruled",
  "settlement discovery",
  "settlement ruled",
  "dungeon name",
  "dungeon discovery",
  "dungeon contents",
  "discovery",
];
function table(
  rows: unknown[][],
  required: string[],
  allowed: string[],
  tab: string,
) {
  const start = rows.findIndex((row) =>
    required.every((name) => row.map(norm).includes(name)),
  );
  if (start < 0)
    throw Error(
      "Include " +
        required
          .map((name) =>
            name === "point of interest"
              ? "Point of Interest"
              : name[0].toUpperCase() + name.slice(1),
          )
          .join(" and ") +
        " columns on the " +
        tab +
        " sheet.",
    );
  const names = rows[start].map(norm);
  const known = names.filter((n) => allowed.includes(n));
  if (new Set(known).size !== known.length)
    throw Error(
      "Remove duplicate column headings on " + tab + " before importing.",
    );
  return {
    names,
    header: rows[start],
    entries: rows.slice(start + 1).flatMap((row, i) => {
      if (!row.some((x) => norm(x))) return [];
      const val: Value = (k) =>
        allowed.includes(k) ? String(row[names.indexOf(k)] ?? "").trim() : "";
      return [
        {
          val,
          key: legacyLocalKey(val("hex")),
          where: tab + " row " + (i + start + 2),
        },
      ];
    }),
  };
}
function answer(raw: string, name: string, where: string) {
  if (!raw) return;
  if (/^(yes|true|1|y)$/i.test(raw)) return true;
  if (/^(no|false|0|n|none|-|n\/a)$/i.test(raw)) return false;
  throw Error(where + " · Choose Yes or No for " + name + ".");
}
export function workbookFields(raw: string, terrain: string, where: string) {
  return (
    answer(raw.trim(), "Fields", where) ??
    (norm(terrain).replace(/ road$/, "") === "farmland" ? true : undefined)
  );
}
const siteAliases = new Map<string, Site["landmark"]>([
  ["campsite", "Camp"],
  ["merchant caravan", "Caravan"],
  ["fair", "Local Fair"],
  ["nest", "Monster Nest"],
  ["monster nests", "Monster Nest"],
  ["monster communities", "Monster Community"],
  ["druid grove", "Druid Circle"],
  ["druid circles", "Druid Circle"],
  ["halfling shire", "Shire"],
  ["storehouse", "Warehouse"],
  ["windmill", "Mill"],
  ["blacksmith", "Smithy"],
]);
export function workbookMonsterSite(raw: unknown) {
  return monsterSite(kindOf(norm(raw)));
}
function kindOf(raw: string) {
  const kind = norm(raw)
    .split("(")[0]
    .trim()
    .replace(/^single[- ]/, "");
  return landmarks.find((l) => norm(l) === kind) ?? siteAliases.get(kind);
}
function siteAccess(raw: string, where: string): Site["access"] {
  switch (norm(raw)) {
    case "":
    case "automatic":
      return undefined;
    case "scouting":
      return "scout";
    case "dm reveal only":
      return "private";
    default:
      throw Error(
        where +
          " · Choose Automatic, Scouting or DM reveal only for Discovery.",
      );
  }
}
function readSites(
  val: Value,
  where: string,
  extra: boolean,
  legacyName = false,
) {
  const type = extra ? "" : val("settlement?");
  const town = kindOf(type);
  const point = val("point of interest");
  const target = kindOf(point);
  const dungeon = extra ? "" : val("dungeon?");
  const dungeonFlag = /^(?:yes|true|1|y|dungeon)$/i.test(dungeon);
  const name = (key: string) => {
    const raw = val(key);
    if (raw.length > 120)
      throw Error(where + " · Use a site name of at most 120 characters.");
    return positive(raw) ? raw : undefined;
  };
  const settlementName = name("settlement name");
  const pointName = name(extra ? "site name" : "point of interest name");
  const dungeonName = name("dungeon name");
  if (point && !target)
    throw Error(where + " · Choose a listed point of interest.");
  if (
    !target &&
    (extra ||
      pointName ||
      val("point of interest discovery") ||
      val("point of interest ruled"))
  )
    throw Error(where + " · Enter a point of interest for this site.");
  if (!town && (val("settlement discovery") || val("settlement ruled")))
    throw Error(
      where + " · Choose a listed type in Settlement? for these settings.",
    );
  const siteNotes = val(extra ? "dm notes" : "dungeon contents") || undefined;
  if (siteNotes && siteNotes.length > 3000)
    throw Error(
      where + " · Use at most 3,000 characters for private site notes.",
    );
  if (!extra && (dungeonName || val("dungeon discovery") || siteNotes)) {
    if (!dungeonFlag)
      throw Error(
        where +
          " · Choose Yes under Dungeon? for the dungeon name, contents or discovery setting.",
      );
    if (target === "Dungeon" || town === "Dungeon")
      throw Error(
        where + " · Enter the dungeon once. Use Sites for another dungeon.",
      );
  }

  // Earlier sheets shared one rule and ruler flag. Only the corresponding
  // site may inherit them, even when several places occupy the same row.
  const legacyRule = val("discovery");
  const ruled = answer(val("ruled stronghold"), "Ruled Stronghold", where);
  if (ruled && !stronghold(town) && !stronghold(target))
    throw Error(where + " · Check the ruler and stronghold type.");
  const items: EditorSite[] = [];
  const add = (
    landmark: Site["landmark"],
    siteName: string | undefined,
    source: string,
    ruler: boolean | undefined,
    rule: string,
  ) => {
    const keep = stronghold(landmark);
    if (ruler && (!keep || /abandoned|deserted|ruined/i.test(source)))
      throw Error(where + " · Check the ruler and stronghold type.");
    const restricted =
      ![
        "Dwelling",
        "Thorp",
        "Hamlet",
        "Shire",
        "Druid Circle",
        "Monster Nest",
        "Monster Community",
        "Village",
        "Town",
        "City",
        "Camp",
      ].includes(landmark) && !keep;
    items.push({
      landmark,
      siteName,
      ...(extra && siteNotes ? { siteNotes } : {}),
      ruled: keep ? !!ruler : undefined,
      access: siteAccess(rule, where) ?? (restricted ? "scout" : undefined),
    });
  };
  // A former city or occupant in parentheses is never a new public site.
  const useOldName = legacyName && !town && !!target;
  const uncertain =
    (positive(type) && !town) || (settlementName && !town && !useOldName);
  const proposed =
    town && /\(/.test(type) && !stronghold(town) ? town : undefined;
  if (town && !proposed)
    add(
      town,
      settlementName,
      type,
      answer(val("settlement ruled"), "Settlement Ruled", where) ??
        (stronghold(town) && ruled),
      val("settlement discovery") || (!target ? legacyRule : ""),
    );
  if (target)
    add(
      target,
      pointName ?? (useOldName ? settlementName : undefined),
      point,
      answer(
        val("point of interest ruled"),
        "Point of Interest Ruled",
        where,
      ) ??
        (!stronghold(town) && ruled),
      val("point of interest discovery") || legacyRule,
    );
  if (positive(dungeon) && !items.some((s) => s.landmark === "Dungeon")) {
    if (dungeonFlag)
      items.push({
        landmark: "Dungeon",
        siteName: dungeonName,
        ...(siteNotes ? { siteNotes } : {}),
        access:
          siteAccess(
            val("dungeon discovery") || (!target && !town ? legacyRule : ""),
            where,
          ) ?? "private",
      });
    else
      return {
        items,
        issue: "Review the dungeon entry and site type.",
        proposed: "Dungeon" as const,
      };
  }
  if (!items.length && !proposed && !uncertain && siteAccess(legacyRule, where))
    throw Error(where + " · Choose a site for Discovery.");
  return {
    items,
    issue: uncertain ? "Review the proposed site type." : undefined,
    proposed,
  };
}

export function populationCount(
  value: string,
  field: string,
  where: string,
  legacy = false,
) {
  if (!value) return;
  if (/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(value)) {
    const count = Number(value.replaceAll(",", ""));
    if (Number.isSafeInteger(count)) return count;
  }
  // Original workbooks sometimes include descriptive text. Keep it private
  // as written rather than inferring a count from part of the description.
  if (legacy) return;
  throw Error(
    where +
      " · Use a whole number of zero or more for " +
      field +
      " or leave it blank.",
  );
}

type Edit = { label: string; apply: (draft: MapDraft) => MapDraft };
function readPopulation(
  rows: unknown[][],
  seen: Set<string>,
  duplicates: Set<string>,
) {
  const groups = new Map<string, PopulationGroup[]>();
  if (!rows.length) return groups;
  const headers = ["hex", "site name", "group", "type", "count"];
  const sheet = table(rows, headers, [...headers, "reaction"], "Population");
  const keys = new Set<string>();
  for (const { key, where, val } of sheet.entries) {
    if (!key || !seen.has(key) || duplicates.has(key))
      throw Error(where + " · Use a coordinate with one Inhabitants row.");
    const siteName = val("site name") || undefined;
    const group = val("group") || undefined;
    const kind = populationKinds.find(
      (k) => populationName(k) === populationName(val("type")),
    );
    if (!kind) throw Error(where + " · Choose a Type from the dropdown.");
    const count = populationCount(val("count"), "Count", where);
    if (count === undefined)
      throw Error(where + " · Enter a Count for this group.");
    const reaction = val("reaction");
    const row = {
      siteName,
      group,
      kind,
      count,
      ...(reaction ? { reaction } : {}),
    };
    const id = key + groupKey(row);
    if (keys.has(id))
      throw Error(
        where +
          " · Duplicate group at " +
          key +
          ". Give different groups of the same type at one site distinct names.",
      );
    keys.add(id);
    if (!validGroups([row]))
      throw Error(
        where +
          " · Provide a site name or group of up to 120 characters and check the count.",
      );
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  for (const [key, list] of groups)
    if (!validGroups(list))
      throw Error(
        "Population · Check the number of groups and total counts at " +
          key +
          ".",
      );
  return groups;
}
export function workbookDraft(
  rows: unknown[][],
  base: MapDraft,
  extraRows: unknown[][] = [],
  protect = false,
  populationRows: unknown[][] = [],
) {
  const main = table(
    rows,
    ["hex", "terrain"],
    ["hex", "terrain", ...privateColumns, ...optional],
    "Inhabitants",
  );
  const extras = new Map<string, EditorSite[]>();
  const ignored: string[] = [];
  const duplicates = new Set<string>(),
    seen = new Set<string>();
  for (const { key, val, where } of main.entries) {
    if (!key) {
      ignored.push(
        where + " · " + (val("hex").slice(0, 18) || "no coordinate"),
      );
      continue;
    }
    if (seen.has(key)) duplicates.add(key);
    seen.add(key);
  }
  if (!seen.size)
    throw Error("No valid subhexes. Use printed addresses such as 4.4.");
  const groups = readPopulation(populationRows, seen, duplicates);
  if (extraRows.length) {
    const sites = table(
      extraRows,
      ["hex", "point of interest"],
      [
        "hex",
        "point of interest",
        "site name",
        "dm notes",
        "ruled stronghold",
        "discovery",
      ],
      "Sites",
    );
    for (const { where, key, val } of sites.entries) {
      if (!key || !seen.has(key) || duplicates.has(key))
        throw Error(where + " · Use a coordinate with one Inhabitants row.");
      const list = extras.get(key) ?? [];
      list.push(...readSites(val, where, true).items);
      extras.set(key, list);
    }
  }
  // Blank cells on a previously edited map may be deliberate erasures.
  // Compare individual layers and both ends of each path as one choice.
  const reimport = protect || !!Object.keys(base.cells).length;
  const edits: Edit[] = [];
  let safe: MapDraft = { ...base, cells: { ...base.cells } };
  const apply = (label: string, fn: Edit["apply"]) => {
    if (reimport) edits.push({ label, apply: fn });
    else safe = fn(safe);
  };
  const routes = new Set<string>();
  const stops: Stop[] = [];
  // Report linked site and count conflicts together, before staging any changes.
  const populationProblems: string[] = [];
  for (const key of addresses) {
    if (!seen.has(key) || duplicates.has(key))
      safe = patchCell(safe, key, {
        issue: duplicates.has(key)
          ? "Duplicate coordinate. Neither row was used."
          : "Missing row. Review or paint this cell.",
      });
  }
  for (const { key, val, where } of main.entries) {
    if (!key || duplicates.has(key)) continue;
    const prior = base.cells[key] ?? {};
    const change = (label: string, patch: Partial<MapCell>) =>
      apply(key + " · " + label, (d) => patchCell(d, key, patch));
    const terrain = norm(val("terrain")).replace(/ road$/, "");
    const type = terrains.find(
      (t) => norm(t) === terrain || t === alias[terrain],
    );
    const total = populationCount(
      val("hex population values"),
      "Hex Population Values",
      where,
      !main.names.includes("taxable population"),
    );
    const taxable = populationCount(
      val("taxable population"),
      "Taxable Population",
      where,
    );
    // Detailed rows are a full breakdown for this coordinate. Summary
    // columns can corroborate them but are never added to them.
    const breakdown = groups.get(key);
    const sums = breakdown && populationTotals(breakdown);
    if (sums) {
      const hostile = populationCount(
        val("potential hostile encounter population"),
        "Potential Hostile Encounter Population",
        where,
      );
      const differences: string[] = [];
      const compare = (
        label: string,
        summary: number | undefined,
        detail: number,
      ) => {
        if (summary !== undefined && summary !== detail)
          differences.push(label + " " + summary + " vs " + detail);
      };
      compare("hostiles", hostile, sums.hostiles);
      compare("residents", total, sums.hexPopulation);
      compare("taxable", taxable, sums.taxablePopulation);
      if (differences.length)
        populationProblems.push(
          where +
            " · " +
            key +
            " · Counts disagree with Population (" +
            differences.join(", ") +
            "). Check the breakdown or clear the summary counts.",
        );
    }
    const census = {
      hexPopulation: sums?.hexPopulation ?? total ?? prior.hexPopulation,
      taxablePopulation:
        sums?.taxablePopulation ?? taxable ?? prior.taxablePopulation,
      populationGroups: breakdown ?? prior.populationGroups,
    };
    if (
      !breakdown &&
      prior.populationGroups &&
      (census.hexPopulation !== prior.hexPopulation ||
        census.taxablePopulation !== prior.taxablePopulation)
    )
      throw Error(
        where +
          " · Update the Population rows for " +
          key +
          " or switch to totals in the editor first.",
      );
    if (!validPopulation(census.hexPopulation, census.taxablePopulation))
      throw Error(
        where +
          " · Taxable Population cannot exceed the total population. Check both counts at " +
          key +
          ". Blank cells keep saved counts.",
      );
    if (
      census.hexPopulation !== prior.hexPopulation ||
      census.taxablePopulation !== prior.taxablePopulation ||
      !sameGroups(census.populationGroups, prior.populationGroups)
    )
      change(
        "DM population · " +
          populationLabel(prior) +
          " → " +
          populationLabel(census) +
          (breakdown
            ? " · " +
              breakdown
                .map((g) =>
                  [g.siteName, g.group, g.kind, g.count, g.reaction]
                    .filter((v) => v !== undefined)
                    .join(" "),
                )
                .join(", ")
            : ""),
        census,
      );
    const details = privateColumns
      .filter(
        (k) => val(k) && (k !== "hex population values" || total === undefined),
      )
      .map((k) => String(main.header[main.names.indexOf(k)]) + " · " + val(k));
    if (norm(val("terrain")) !== norm(type))
      details.unshift("Terrain · " + val("terrain"));
    const imported = details.join("\n");
    if (imported.length > 4000)
      throw Error("Shorten the private details at " + key + " and try again.");
    const inhabitants = val("inhabitants");
    if (positive(inhabitants) && inhabitants.length > 300)
      throw Error("Shorten Inhabitants at " + key + " to 300 characters.");
    const { items, issue, proposed } = readSites(
      val,
      where,
      false,
      !main.names.includes("point of interest name"),
    );
    items.push(...(extras.get(key) ?? []));
    const problem = groupSiteProblem(breakdown, items, taxable);
    if (problem) {
      const name = val("settlement name");
      const matches = (site: { siteName?: string }) =>
        populationName(site.siteName) === populationName(name);
      const missingType =
        positive(name) &&
        !kindOf(val("settlement?")) &&
        breakdown?.some(matches) &&
        !items.some(matches);
      populationProblems.push(
        where +
          " · " +
          key +
          " · " +
          (missingType
            ? "Choose a type under “Settlement?” for “" +
              name +
              "” to link its Population rows."
            : problem),
      );
    }
    const problems = [
      type
        ? undefined
        : "Choose terrain for " +
          (terrain.slice(0, 60) || "a blank value") +
          ".",
      issue,
    ].filter(Boolean);
    if (!reimport) safe = patchCell(safe, key, { observable: false });
    if (problems.length)
      safe = patchCell(safe, key, { issue: problems.join(" ") });
    // An older importer could leave a terrain warning on a saved draft.
    // Clear it only when the DM accepts the replacement, keeping site warnings.
    if (type && type !== prior.terrain)
      change("Terrain · " + (prior.terrain ?? "Unmapped") + " → " + type, {
        terrain: type,
        ...(prior.issue?.startsWith("Choose terrain for")
          ? {
              issue:
                issue ?? prior.issue.match(/Review the .+site type\.$/)?.[0],
            }
          : {}),
      });
    if (imported && imported !== prior.imported)
      change(
        "Private worksheet details · " +
          (prior.imported || "None") +
          " → " +
          imported,
        { imported },
      );
    if (positive(inhabitants) && inhabitants !== prior.inhabitants)
      change(
        "Inhabitants · " + (prior.inhabitants || "None") + " → " + inhabitants,
        { inhabitants },
      );
    if (issue || proposed) {
      const suggestion = [
        val("settlement?"),
        val("settlement name"),
        val("dungeon?"),
      ]
        .filter(positive)
        .join(" · ")
        .slice(0, 240);
      if (suggestion !== prior.suggestion || proposed !== prior.proposed)
        change("Private proposal · " + suggestion, { suggestion, proposed });
    }
    const merged = cellSites(prior);
    const incoming = new Set<string>();
    for (const site of items) {
      const id = (s: Site) => s.landmark + " / " + norm(s.siteName);
      if (incoming.has(id(site)))
        throw Error(
          key +
            " · Duplicate " +
            siteLabel(site) +
            ". Give each site a different name.",
        );
      incoming.add(id(site));
      let i = merged.findIndex((s) => id(s) === id(site));
      if (
        i < 0 &&
        monsterSite(site.landmark) &&
        !items.some((s) => s.landmark === "Dungeon") &&
        items.filter((s) => monsterSite(s.landmark)).length === 1 &&
        merged.filter((s) => s.landmark === "Dungeon").length === 1
      )
        i = merged.findIndex(
          (s) =>
            s.landmark === "Dungeon" &&
            !s.siteName &&
            !s.directoryId &&
            !s.siteNotes,
        );
      // A new symbol for a uniquely named place is one reviewable change.
      // Keep ambiguous sites and directory links separate.
      if (i < 0 && site.siteName) {
        const named = (s: Site) => norm(s.siteName) === norm(site.siteName);
        if (
          items.filter(named).length === 1 &&
          merged.filter(named).length === 1
        )
          i = merged.findIndex((s) => named(s) && !s.directoryId);
      }
      // Upgrading an old workbook can give an existing symbol its first
      // name. Offer a single edit only for a one-to-one, unlinked match.
      if (i < 0 && site.siteName) {
        const sameKind = (s: Site) => s.landmark === site.landmark;
        if (
          items.filter(sameKind).length === 1 &&
          merged.filter(sameKind).length === 1
        )
          i = merged.findIndex(
            (s) => sameKind(s) && !s.siteName && !s.directoryId,
          );
      }
      const before = merged[i];
      if (before?.directoryId) site.directoryId = before.directoryId;
      site.siteNotes ??= before?.siteNotes;
      if (
        before &&
        before.landmark === site.landmark &&
        before.siteNotes === site.siteNotes &&
        before.siteName === site.siteName &&
        before.ruled === site.ruled &&
        before.access === site.access
      )
        continue;
      if (i < 0) merged.push(site);
      else merged[i] = site;
      if (merged.length > 62) throw Error("Too many sites at " + key + ".");
      const describe = (s: Site) =>
        siteLabel(s) + " (" + siteMode(s) + (s.ruled ? ", ruled" : "") + ")";
      apply(
        key +
          " · " +
          (before ? describe(before) + " → " : "Add site · ") +
          describe(site) +
          (before?.siteNotes !== site.siteNotes
            ? " · Private site notes · " + site.siteNotes
            : ""),
        (d) => {
          const updated = cellSites(d.cells[key]);
          if (i < 0) updated.push(site);
          else updated[i] = site;
          return patchCell(d, key, siteFields(updated));
        },
      );
    }
    const crop = workbookFields(val("fields"), terrain, where);
    if (crop !== undefined && !!((prior.drawing ?? 0) & fields) !== crop)
      apply(key + (crop ? " · Add fields" : " · Remove fields"), (d) =>
        patchCell(d, key, {
          drawing:
            ((d.cells[key]?.drawing ?? 0) & ~fields) | (crop ? fields : 0),
        }),
      );
    for (const route of ["roads to", "rivers to"]) {
      if (!val(route)) continue;
      const road = route === "roads to";
      for (const raw of val(route).split(/[,;\n]/)) {
        if (norm(raw) === "stop") {
          const kind = road ? "Road" : "River";
          if (
            !boundaries(key).length ||
            base.network?.exits.some((x) => x.at === key && x.kind === kind)
          )
            throw Error(
              where +
                " · Stop requires a border subhex without a defined " +
                kind.toLowerCase() +
                " exit.",
            );
          stops.push({ at: key, kind });
          continue;
        }
        const to = legacyLocalKey(raw.trim());
        const end = grid.find((c) => c.key === to);
        const path = end && line(base, key, end, road, true);
        if (!end || !path || !seen.has(end.key) || duplicates.has(end.key))
          throw Error(
            where +
              " · " +
              key +
              " · " +
              route +
              " " +
              (raw.trim() || "?") +
              " must join adjacent, unique subhexes.",
          );
        const name =
          (road ? "Road" : "River") + " · " + [key, end.key].sort().join(" ↔ ");
        if (routes.has(name)) continue;
        routes.add(name);
        if (
          [key, end.key].some(
            (k) => path.cells[k].drawing !== base.cells[k]?.drawing,
          )
        )
          apply(name, (d) => line(d, key, end, road, true)!);
      }
    }
  }
  if (populationProblems.length) throw Error(populationProblems.join("\n"));
  // Resolve after all rows. A segment may be declared only by its neighbor.
  for (const { at, kind } of stops) {
    if (base.network?.stops?.some((x) => x.at === at && x.kind === kind))
      continue;
    apply(at + " · Stop " + kind.toLowerCase() + " here", (d) => {
      if (!legs(d, at).some((l) => l.kind === kind)) {
        if (reimport) return d;
        throw Error(
          at + " · Stop requires a " + kind.toLowerCase() + " segment.",
        );
      }
      return {
        ...d,
        network: setStop(d.network ?? emptyNetwork(), at, kind, true),
      };
    });
  }
  const resolve = (selection: ReadonlySet<number>) =>
    edits.reduce((d, e, i) => (selection.has(i) ? e.apply(d) : d), safe);
  if (!validDraft(safe))
    throw Error(
      "Check the map size and text. Use a smaller reference or shorter notes.",
    );
  return {
    draft: safe,
    ignored,
    count: seen.size,
    conflicts: edits.map((e) => e.label),
    resolve,
  };
}

export async function importWorkbook(
  file: File,
  base: MapDraft,
  protect = false,
) {
  if (!/\.xlsx$/i.test(file.name) || file.size > 5 * 1024 * 1024)
    throw Error("Choose an .xlsx workbook up to 5 MB.");
  const xlsx = await import("xlsx");
  const buffer = await file.arrayBuffer();
  if (new Uint8Array(buffer)[0] !== 80 || new Uint8Array(buffer)[1] !== 75)
    throw Error("This file is not an Excel workbook.");
  let book;
  try {
    book = xlsx.read(buffer, {
      type: "array",
      cellFormula: false,
      cellHTML: false,
    });
  } catch {
    throw Error(
      "Could not read this workbook. Export an unprotected .xlsx file and try again.",
    );
  }
  const tab =
    book.SheetNames.find((n) => norm(n) === "inhabitants") ??
    book.SheetNames[0];
  if (["sites", "instructions", "example", "population"].includes(norm(tab)))
    throw Error("Choose a workbook with an Inhabitants sheet.");
  function values(sheet: import("xlsx").WorkSheet) {
    if (!sheet?.["!ref"]) throw Error("The workbook has no populated sheet.");
    // Google Sheets exports can declare 1,000 formatted rows with just 61
    // records. Bound the conversion by actual values, never truncate a row.
    const end = { r: 0, c: 0 };
    for (const key of Object.keys(sheet)) {
      if (key.startsWith("!") || !norm(sheet[key]?.v)) continue;
      const { r, c } = xlsx.utils.decode_cell(key);
      if (r > 1023 || c > 63)
        throw Error(
          "Keep the populated cells within the first 1,024 rows and 64 columns.",
        );
      end.r = Math.max(end.r, r);
      end.c = Math.max(end.c, c);
    }
    return xlsx.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      range: { s: { r: 0, c: 0 }, e: end },
      raw: true,
      defval: "",
    });
  }
  const extra = book.SheetNames.find((n) => norm(n) === "sites");
  const population = book.SheetNames.find((n) => norm(n) === "population");
  return workbookDraft(
    values(book.Sheets[tab]),
    base,
    extra ? values(book.Sheets[extra]) : [],
    protect,
    population ? values(book.Sheets[population]) : [],
  );
}

// Store only a bounded raster reference. Never ship it with player data.
export async function importReference(file: File) {
  if (
    !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
    file.size > 10 * 1024 * 1024
  )
    throw Error("Choose a PNG, JPEG or WebP up to 10 MB.");
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    for (const size of [1800, 1300, 950, 700]) {
      const ratio = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
      canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
      canvas
        .getContext("2d")!
        .drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const url = canvas.toDataURL("image/webp", 0.91);
      if (url.startsWith("data:image/webp;") && url.length <= 560000)
        return url;
    }
    throw Error("Use a smaller image or a browser with WebP support.");
  } finally {
    bitmap.close();
  }
}
