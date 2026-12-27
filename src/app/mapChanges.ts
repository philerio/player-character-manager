import type { MapDraft } from "../../shared/mapEditor";
import { mapKit } from "../../shared/mapChanges";
export { mapChanges } from "../../shared/mapChanges";
export function downloadKit(hexId: string, draft: MapDraft) {
  const kit = mapKit(hexId, draft);
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(kit, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = hexId.replaceAll("/", "-") + "-map-kit.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
