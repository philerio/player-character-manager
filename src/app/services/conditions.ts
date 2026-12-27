import { useCallback, useEffect, useRef, useState } from "react";
import {
  nextBoundary,
  type ConditionBook,
  type ConditionChange,
} from "../../../shared/conditions";
import { captureSession, checkCharacter } from "./campaign";
import { postSheetAction } from "../../google-sheets-api";
import { errorMessage } from "../errors";

// The server supplies time. Browser timers only ask for another snapshot.
// Neither a sleeping tab nor a cleared cache can extend the stored interval.
export function useConditions(
  characterId: string,
  sheetRevision: number,
  reload?: () => void,
) {
  const [book, set] = useState<ConditionBook>();
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const token = useRef(0),
    writing = useRef(false);
  const pending = useRef<{ id: string; key: string } | null>(null);
  const request = useCallback(
    async (change?: ConditionChange, revision = 0) => {
      if (writing.current) return false;
      const epoch = ++token.current,
        session = captureSession();
      if (change) {
        writing.current = true;
        wait(true);
      }
      try {
        let result: ConditionBook;
        if (change) {
          const payload = {
            characterId,
            sheetRevision,
            expectedRevision: revision,
            change,
          };
          const key = JSON.stringify(payload);
          if (pending.current?.key !== key)
            pending.current = { key, id: crypto.randomUUID() };
          result = await postSheetAction("conditions.change", {
            ...payload,
            commandId: pending.current.id,
          });
        } else
          result = await postSheetAction("conditions.read", { characterId });
        if (token.current !== epoch) return false;
        session.check();
        checkCharacter(characterId, result);
        set(result);
        fail("");
        pending.current = null;
        return result.sheetRevision === sheetRevision;
      } catch (e) {
        if (token.current === epoch) {
          if (!change) set(undefined);
          fail(
            errorMessage(
              e,
              "Cannot verify conditions. Refresh before trying again.",
            ),
          );
        }
        return false;
      } finally {
        if (change && token.current === epoch) {
          wait(false);
          writing.current = false;
        }
      }
    },
    [characterId, sheetRevision],
  );
  useEffect(() => {
    void request();
    const focus = () => {
      if (!document.hidden) void request();
    };
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", focus);
    const poll = setInterval(focus, 30000);
    return () => {
      token.current++;
      writing.current = false;
      pending.current = null;
      clearInterval(poll);
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", focus);
    };
  }, [request]);
  const current =
    book?.characterId === characterId && book.sheetRevision === sheetRevision
      ? book
      : undefined;
  useEffect(() => {
    if (!current) return;
    const next = nextBoundary(current.entries, current.now);
    if (!Number.isFinite(next) || next - current.now > 30000) return;
    const timer = setTimeout(() => void request(), next - current.now + 10);
    return () => clearTimeout(timer);
  }, [request, current]);
  return {
    book: current,
    busy,
    error,
    stale: !!book && !current,
    refresh: () => request(),
    save: async (change: ConditionChange) => {
      if (!current) return false;
      const confirmed = await request(change, current.revision);
      if (confirmed) reload?.();
      return confirmed;
    },
  };
}
