import { useCallback, useEffect, useRef, useState } from "react";
import { postSheetAction } from "../../google-sheets-api";
import {
  type MagicBook,
  type MagicChange,
  validateSpells,
} from "../../../shared/magic";
import { captureSession, checkCharacter } from "./campaign";
import { errorMessage } from "../errors";

// Mounted for one character and one confirmed sheet revision. Do not use
// local drafts to unlock spell slots or replay a cast across sign-ins.
export function useMagic(characterId: string, sheetRevision: number) {
  const [book, setBook] = useState<MagicBook>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const pending = useRef<{ key: string; id: string } | null>(null);
  const active = useRef(false);
  const epoch = useRef(0);
  const request = useCallback(
    async (change?: MagicChange, expectedRevision = 0) => {
      if (active.current) return false;
      const token = ++epoch.current;
      const session = captureSession();
      active.current = true;
      setBusy(true);
      setError("");
      try {
        let result: MagicBook;
        if (change) {
          const key = JSON.stringify([
            characterId,
            sheetRevision,
            expectedRevision,
            change,
          ]);
          if (pending.current?.key !== key)
            pending.current = { key, id: crypto.randomUUID() };
          result = await postSheetAction("magic.change", {
            characterId,
            sheetRevision,
            expectedRevision,
            commandId: pending.current.id,
            change,
          });
        } else result = await postSheetAction("magic.read", { characterId });
        if (epoch.current !== token) return false;
        session.check();
        checkCharacter(characterId, result);
        validateSpells(result.entries);
        setBook(result);
        pending.current = null;
        return result.sheetRevision === sheetRevision;
      } catch (e) {
        if (epoch.current === token)
          setError(
            errorMessage(
              e,
              "Could not confirm the spell record. Refresh spells before retrying.",
            ),
          );
        return false;
      } finally {
        if (epoch.current === token) {
          active.current = false;
          setBusy(false);
        }
      }
    },
    [characterId, sheetRevision],
  );
  useEffect(() => {
    void request();
    return () => {
      epoch.current++;
      active.current = false;
      pending.current = null;
    };
  }, [request]);
  return {
    book,
    busy,
    error,
    refresh: () => request(),
    save: (change: MagicChange) => request(change, book?.revision),
  };
}
