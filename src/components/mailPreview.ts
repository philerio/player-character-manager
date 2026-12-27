import { appStorage } from "../app/storage";

// This device's opt-in is the existence of a delivery cursor. No token, name,
// message text or permission grant is needed for an in-app preview.
const key = (actor: string) => "mail-preview:v1:" + encodeURIComponent(actor);
export function previewCursor(actor: string) {
  const value = appStorage.getItem(key(actor));
  if (
    value === null ||
    !/^\d+$/.test(value) ||
    !Number.isSafeInteger(Number(value))
  )
    return null;
  return Number(value);
}
export function setPreview(actor: string, cursor: number | null) {
  if (cursor === null) appStorage.removeItem(key(actor));
  else appStorage.setItemDurably(key(actor), String(cursor));
}
export const privateAlert = "You have new campaign mail.";
