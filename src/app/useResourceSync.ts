import { useRef, useState, type RefObject } from "react";
import { AppError, errorMessage, type SyncProgress } from "./errors";
import { captureSession, type Progress } from "./services/campaign";

type Selection = {
  selectedCharacterIdRef: RefObject<string>;
  characterLoadRequestRef?: RefObject<number>;
};

export function currentSelection(context: Selection, characterId: string) {
  const { selectedCharacterIdRef, characterLoadRequestRef } = context;
  const generation = characterLoadRequestRef?.current;
  const session = captureSession();
  return () =>
    selectedCharacterIdRef.current === characterId &&
    characterLoadRequestRef?.current === generation &&
    session.current();
}

// Services own the work. Only the originating selection can display results.
export function useResourceSync(getContext: () => Selection) {
  const [progress, setProgress] = useState<SyncProgress | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(0);
  async function run(
    characterId: string,
    work: (active: () => boolean, report: Progress) => Promise<void>,
  ) {
    const active = currentSelection(getContext(), characterId);
    if (!active())
      throw new AppError("cancelled", "The character selection changed.");
    pending.current++;
    setSyncing(true);
    setError("");
    setProgress(null);
    try {
      await work(active, (value) => {
        if (active()) setProgress(value);
      });
    } catch (reason) {
      if (active()) setError(errorMessage(reason));
      throw reason;
    } finally {
      if (--pending.current === 0) setSyncing(false);
    }
  }
  return { progress, syncing, setSyncing, error, setError, run };
}
