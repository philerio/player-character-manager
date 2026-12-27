import { type TerritoryWorkbookRow } from "../google-sheets-api";

export function localCalendarDate() {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function fileToDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () =>
      reject(new Error("Could not read the selected image."));
    reader.readAsDataURL(file);
  });
}

// The wallet shares the date helper. Load the map parser only during import.
export async function readTerritoryWorkbook(
  file: File,
): Promise<TerritoryWorkbookRow[]> {
  const parser = await import("./territoryWorkbook");
  return parser.readTerritoryWorkbook(file);
}
