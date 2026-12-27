import { type TerritoryWorkbookRow } from "../google-sheets-api";
import { legacyLocalKey } from "../../shared/geography";
import { populationTotals } from "../../shared/population";

function territoryWorkbookNumber(value: unknown) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }

  const text = String(value ?? "")
    .trim()
    .replace(/,/g, "");

  if (!text) return 0;
  const numeric = Number(text);
  return Number.isFinite(numeric) ? numeric : 0;
}

export async function readTerritoryWorkbook(
  file: File,
): Promise<TerritoryWorkbookRow[]> {
  const XLSX = await import("xlsx");
  const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
  const sheetName =
    workbook.SheetNames.find(
      (name) => name.trim().toLowerCase() === "inhabitants",
    ) || workbook.SheetNames[0];
  const sheet = sheetName ? workbook.Sheets[sheetName] : undefined;
  if (!sheet)
    throw new Error("The workbook does not contain an Inhabitants sheet.");
  const records = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: "",
    raw: false,
  });
  const requiredHeaders = [
    "Hex",
    "Terrain",
    "Inhabitants",
    "Dungeon?",
    "Settlement?",
    "Settlement Name",
    "Settlement Inhabitants?",
    "Potential Hostile Encounter Population",
    "Hex Population Values",
    "Reaction",
    "DM Only Information",
  ];
  const headers = Object.keys(records[0] || {});
  const missing = requiredHeaders.filter((header) => !headers.includes(header));
  if (missing.length)
    throw new Error(`The hex workbook is missing: ${missing.join(", ")}.`);
  const {
    populationCount,
    workbookDraft,
    workbookFields,
    workbookMonsterSite,
  } = await import("./mapImport");
  const tabRows = (name: string) => {
    const key = workbook.SheetNames.find(
      (n) => n.trim().toLowerCase() === name,
    );
    if (!key) return [];
    return XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[key], {
      header: 1,
      raw: true,
      defval: "",
      blankrows: false,
    });
  };
  // Reuse World site matching even though the older cards display one symbol.
  const population = tabRows("population");
  const sites = tabRows("sites");
  // Even summary-only imports must not register monsters as taxpayers.
  const kindIndex = sites[0]?.findIndex(
    (h) => String(h).trim().toLowerCase() === "point of interest",
  );
  const detail =
    population.length > 1 ||
    records.some(
      (r) =>
        workbookMonsterSite(r["Settlement?"]) ||
        workbookMonsterSite(r["Point of Interest"]),
    ) ||
    sites.some((row) => workbookMonsterSite(row[kindIndex]))
      ? workbookDraft(
          XLSX.utils.sheet_to_json<unknown[]>(sheet, {
            header: 1,
            raw: true,
            defval: "",
          }),
          { cells: {} },
          sites,
          false,
          population,
        ).draft
      : undefined;
  const rows = records
    .filter((record) => String(record.Hex || "").trim())
    .map((record) => {
      const hexValue = String(record.Hex || "").trim();
      const groups =
        detail?.cells[legacyLocalKey(hexValue) ?? ""]?.populationGroups;
      const totals = groups && populationTotals(groups);
      const total =
        totals?.hexPopulation ??
        populationCount(
          String(record["Hex Population Values"] ?? "").trim(),
          "Hex Population Values",
          hexValue,
          !headers.includes("Taxable Population"),
        );
      const taxable =
        totals?.taxablePopulation ??
        populationCount(
          String(record["Taxable Population"] ?? "").trim(),
          "Taxable Population",
          hexValue,
        );
      if (total !== undefined && taxable !== undefined && taxable > total)
        throw Error(
          hexValue +
            " · Taxable Population cannot exceed the total population.",
        );
      return {
        hexNumber: /^\d+$/.test(hexValue) ? `${hexValue}.0` : hexValue,
        terrain: String(record.Terrain || "").trim(),
        establishedFields: workbookFields(
          String(record.Fields ?? ""),
          String(record.Terrain ?? ""),
          hexValue,
        ),
        inhabitants: String(record.Inhabitants || "").trim(),
        dungeon: String(record["Dungeon?"] || "").trim(),
        settlement: String(record["Settlement?"] || "").trim(),
        settlementName: String(record["Settlement Name"] || "").trim(),
        details: String(record["Settlement Inhabitants?"] || "").trim(),
        potentialHostileEncounterPopulation:
          totals?.hostiles ??
          Math.max(
            0,
            Math.floor(
              territoryWorkbookNumber(
                record["Potential Hostile Encounter Population"],
              ),
            ),
          ),
        reaction: String(record.Reaction || "").trim(),
        hexPopulationValue: total ?? null,
        taxablePopulation: taxable,
        populationGroups: groups,
        dmOnlyInformation: String(record["DM Only Information"] || "").trim(),
      };
    });
  if (rows.length !== 61)
    throw new Error(
      `The hex workbook must contain exactly 61 populated hex rows; this file contains ${rows.length}.`,
    );
  if (
    new Set(rows.map((row) => row.hexNumber.toLowerCase())).size !== rows.length
  )
    throw new Error("The hex workbook contains duplicate Hex values.");
  return rows;
}
