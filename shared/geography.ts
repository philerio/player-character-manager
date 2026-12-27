// All geographic IDs are relative to the campaign, including exported references.
export type SharedHex = {
  hexId: string;
  code: string;
  column: number;
  halfRow: number;
  siteId: string | null;
  caption: string | null;
};
export type SharedAtlas = {
  campaignId: string;
  worldId: string;
  regionId: string;
  hexes: SharedHex[];
};

export const localRowWidths = [5, 6, 7, 8, 9, 8, 7, 6, 5] as const;
const firstColumn = [2, 1, 1, 0, 0, 0, 1, 1, 2] as const;
export function localKey(row: number, slot: number) {
  if (
    !Number.isInteger(row) ||
    row < 0 ||
    row >= localRowWidths.length ||
    !Number.isInteger(slot) ||
    slot < 0 ||
    slot >= localRowWidths[row]
  )
    return undefined;
  return firstColumn[row] + slot + "." + row;
}

// Coordinates are addresses, never decimal numbers. Only the legacy adapter
// accepts an integer in place of the printed zero row.
export function localPosition(key: string) {
  if (!/^[0-8]\.[0-8]$/.test(key)) return undefined;
  const row = Number(key[2]),
    column = Number(key[0]),
    slot = column - firstColumn[row];
  if (localKey(row, slot) !== key) return undefined;
  return { column, row, slot };
}
export function legacyLocalKey(value: string) {
  const raw = value.trim(),
    key = /^[0-8]$/.test(raw) ? raw + ".0" : raw;
  return localPosition(key) ? key : undefined;
}
