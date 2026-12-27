import { useEffect, useState } from "react";
import type { HoldingRecord } from "../../shared/holding";
import { postSheetAction } from "../google-sheets-api";

type Address = { territoryId: string } & (
  | { review: true; characterId?: never; hexId?: never }
  | { review?: false; characterId: string; hexId: string }
);

// A holding is live, permission-scoped data. Never carry an earlier result
// over to a different character, territory or DM view.
export function useHoldingRecord(address?: Address, orchardArea?: number) {
  const { territoryId, characterId, hexId, review } = address ?? {};
  const [data, set] = useState<HoldingRecord>();
  const [error, warn] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    warn(false);
    if (!territoryId || (!review && (!characterId || !hexId))) {
      set(undefined);
      return;
    }
    let seq = 0;
    let timeout: number;
    const hide = () => {
      seq++;
      clearTimeout(timeout);
      set(undefined);
      warn(true);
    };
    const load = async () => {
      if (!navigator.onLine || document.hidden) {
        hide();
        return;
      }
      const token = ++seq;
      clearTimeout(timeout);
      timeout = window.setTimeout(hide, 10000);
      try {
        const result =
          !review && characterId && hexId
            ? await postSheetAction("world.holding", {
                territoryId,
                characterId,
                hexId,
                ...(orchardArea != null ? { orchardArea } : {}),
              })
            : await postSheetAction("world.holdingReview", { territoryId });
        if (token !== seq) return;
        clearTimeout(timeout);
        if (
          result.territoryId !== territoryId ||
          !!review !== !!result.review ||
          (characterId &&
            (result.characterId !== characterId ||
              result.hexId !== hexId ||
              !result.controlled))
        ) {
          hide();
          return;
        }
        set(result);
        warn(false);
      } catch {
        if (token === seq) hide();
      }
    };
    void load();
    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, 15000);
    window.addEventListener("focus", load);
    window.addEventListener("offline", hide);
    window.addEventListener("online", load);
    document.addEventListener("visibilitychange", load);
    return () => {
      seq++;
      clearInterval(timer);
      clearTimeout(timeout);
      window.removeEventListener("focus", load);
      window.removeEventListener("offline", hide);
      window.removeEventListener("online", load);
      document.removeEventListener("visibilitychange", load);
    };
  }, [territoryId, characterId, hexId, review, attempt, orchardArea]);
  const current =
    data?.territoryId === territoryId &&
    (review
      ? !!data?.review
      : data?.characterId === characterId &&
        data?.hexId === hexId &&
        !data?.review);
  return {
    data: current ? data : undefined,
    error,
    refresh: () => {
      warn(false);
      retry((n) => n + 1);
    },
  };
}
