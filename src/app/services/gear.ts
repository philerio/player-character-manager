import { useCallback, useEffect, useRef, useState } from "react";
import { postSheetAction } from "../../google-sheets-api";
import {
  type GearBook,
  type GearChange,
  validateHoldings,
} from "../../../shared/gear";
import { captureSession, checkCharacter } from "./campaign";
import { errorMessage } from "../errors";

// Keep the inventory revision separate from sheet autosaves. A phone can
// lose a response after a write. Reuse that command on an identical retry.
export function useGear(characterId: string) {
  const [book, setBook] = useState<GearBook>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const sequence = useRef(0);
  const pending = useRef<{ key: string; id: string } | null>(null);
  const active = useRef(false);
  const request = useCallback(
    async (change?: GearChange, expectedRevision = 0) => {
      if (active.current) return false;
      active.current = true;
      const current = ++sequence.current;
      const session = captureSession();
      setBusy(true);
      setError("");
      try {
        let result: GearBook;
        if (change) {
          const key = JSON.stringify([characterId, expectedRevision, change]);
          if (pending.current?.key !== key)
            pending.current = { key, id: crypto.randomUUID() };
          result = await postSheetAction("gear.change", {
            characterId,
            change,
            expectedRevision,
            commandId: pending.current.id,
          });
        } else result = await postSheetAction("gear.read", { characterId });
        if (sequence.current !== current) return false;
        session.check();
        checkCharacter(characterId, result);
        validateHoldings(result.items);
        pending.current = null;
        setBook(result);
        return true;
      } catch (ex) {
        if (sequence.current === current)
          setError(
            errorMessage(
              ex,
              "Could not confirm inventory. Refresh and check before trying again.",
            ),
          );
        return false;
      } finally {
        if (sequence.current === current) {
          active.current = false;
          setBusy(false);
        }
      }
    },
    [characterId],
  );
  useEffect(() => {
    setBook(undefined);
    void request();
    return () => {
      sequence.current++;
      active.current = false;
      pending.current = null;
    };
  }, [request]);
  return {
    book: book?.characterId === characterId ? book : undefined,
    error,
    busy,
    refresh: () => request(),
    save: (change: GearChange) => request(change, book?.revision),
  };
}
