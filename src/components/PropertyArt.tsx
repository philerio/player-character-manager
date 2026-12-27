import { useEffect, useMemo, useState, type RefObject } from "react";
import type {
  Holding,
  PropertyMap as PropertyRecord,
} from "../../shared/legacyScouting";
import type { LocalTile } from "../app/localMap";
import { defaultLayers } from "../app/localMap";
import { postSheetAction } from "../google-sheets-api";
import { LocalArt } from "./LocalArt";
export function indexRecords(data: PropertyRecord) {
  const cells = new Map<string, LocalTile>();
  for (const key of data.cells)
    cells.set(key, { history: [], scouted: data.scouted.includes(key) });
  for (const record of data.memories)
    cells.get(record.cellKey)?.history.push(record);
  return cells;
}
export function usePropertyRecord(
  {
    territoryId,
    characterId,
    hexId,
  }: Pick<Holding, "territoryId" | "characterId" | "hexId">,
  preview?: RefObject<HTMLButtonElement | null>,
) {
  // Only poll cards near the viewport. Opening a holding always does a fresh read.
  const [near, show] = useState(
    !preview || typeof IntersectionObserver === "undefined",
  );
  useEffect(() => {
    if (!preview?.current || typeof IntersectionObserver === "undefined")
      return;
    const observer = new IntersectionObserver(
      ([entry]) => show(entry.isIntersecting),
      { rootMargin: "500px 0px" },
    );
    observer.observe(preview.current);
    return () => observer.disconnect();
  }, [preview]);
  const [data, set] = useState<PropertyRecord>();
  const [error, warn] = useState("");
  const [revision, check] = useState(0);
  const [loading, load] = useState(true);

  const refresh = () => check((n) => n + 1);
  useEffect(() => {
    if (!near) {
      set(undefined);
      return;
    }
    let live = true,
      request = 0;
    let expires: number | undefined;
    function close(reason: string) {
      set(undefined);
      warn(reason);

      load(false);
    }
    function read() {
      const attempt = ++request;
      clearTimeout(expires);
      if (document.hidden || !navigator.onLine) {
        close("Reconnect to verify control of this property.");
        return;
      }
      load(true);
      expires = window.setTimeout(() => {
        request++;
        close("Property access timed out. Refresh to verify control.");
      }, 10000);
      postSheetAction("world.property", { characterId, territoryId, hexId })
        .then((r) => {
          if (!live || request !== attempt) return;
          clearTimeout(expires);
          if (
            r.characterId !== characterId ||
            r.territoryId !== territoryId ||
            r.hexId !== hexId ||
            !r.cells.length
          ) {
            close("Property access has changed.");
            return;
          }
          set(r);
          warn("");
          load(false);
        })
        .catch(() => {
          if (live && request === attempt) {
            clearTimeout(expires);
            close(
              "Couldn’t verify this holding. Check your connection and the active character.",
            );
          }
        });
    }
    read();
    const timer = window.setInterval(() => {
      if (!document.hidden) read();
    }, 15000);
    window.addEventListener("focus", read);
    window.addEventListener("offline", read);
    window.addEventListener("online", read);
    document.addEventListener("visibilitychange", read);
    return () => {
      live = false;
      clearTimeout(expires);
      clearInterval(timer);
      window.removeEventListener("focus", read);
      window.removeEventListener("online", read);
      window.removeEventListener("offline", read);
      document.removeEventListener("visibilitychange", read);
    };
  }, [territoryId, characterId, hexId, revision, near]);
  return { data, loading, error, refresh };
}
const previewLayers = {
  ...defaultLayers,
  coordinates: false,
  control: false,
  work: false,
};
export function PropertyArt({ data }: { data: PropertyRecord }) {
  const cells = useMemo(() => indexRecords(data), [data]);
  return (
    <span className="estate-preview" aria-hidden>
      <LocalArt
        id={data.code}
        cells={cells}
        layers={previewLayers}
        detailed={false}
        example={false}
      />
    </span>
  );
}
