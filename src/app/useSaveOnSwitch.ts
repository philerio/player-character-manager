import { useEffect, useRef, useState, type RefObject } from "react";
import {
  loadSharedRosterCache,
  loadTabSyncRevisions,
} from "../google-sheets-api";
import { apiBackend, isDemoMode } from "./runtime";
import { hasStorageFailure } from "./storage";
import { loadAcceptedTabSyncRevisions } from "./syncStorage";
import { captureSession, type ResourceName } from "./services/campaign";
import { hasPendingChanges, resources } from "./services/resources";

type Departure = {
  session: ReturnType<typeof captureSession>;
  names: ResourceName[];
  previous: Promise<void> | null;
  saving?: Promise<void>;
};

// A selection change can cancel the debounce. Finish only the edits from the
// previous selection, in the same authorized session, without touching the new
// character's React state. On a quick return, wait for the pending write first.
export function useSaveOnSwitch(
  selected: () => string,
  lock: RefObject<Promise<void> | null>,
  authenticated: boolean,
) {
  const pending = useRef(new Map<string, Departure>());
  const [attention, notify] = useState<string[]>([]);
  const active = useRef(selected);
  active.current = selected;

  function report() {
    notify(
      [...pending.current]
        .filter(([, item]) => item.session.current() && !item.saving)
        .map(([id]) => id),
    );
  }
  function flush(id: string, item: Departure) {
    if (item.saving) return;
    const current = () =>
      pending.current.get(id) === item &&
      item.session.current() &&
      active.current() !== id;
    const send = async () => {
      await item.previous;
      if (!current() || !navigator.onLine || hasStorageFailure()) return;
      const roster = loadSharedRosterCache();
      if (!roster?.characters.some((c) => c.characterId === id)) return;
      const revisions = await loadTabSyncRevisions(id);
      if (!current()) return;
      const accepted = loadAcceptedTabSyncRevisions(id);
      for (const name of item.names) {
        if (!current() || !navigator.onLine || hasStorageFailure()) return;
        if (
          !hasPendingChanges(name, id) ||
          resources[name].draft(id)?.autoSave !== true
        )
          continue;
        try {
          const { reconcileDraft } = await import("./services/recovery");
          if (!current()) return;
          const checked = await reconcileDraft(
            name,
            id,
            revisions[name] !== accepted[name],
            current,
          );
          if (
            current() &&
            checked?.pending &&
            !checked.conflict &&
            resources[name].draft(id)?.autoSave === true
          )
            await resources[name].sync(id);
        } catch {
          // Failed and uncertain saves stay in the original character's draft.
        }
      }
    };
    item.saving = send()
      .catch(() => {})
      .finally(() => {
        if (pending.current.get(id) !== item) return;
        item.saving = undefined;
        if (
          !current() ||
          !item.names.some((name) => hasPendingChanges(name, id))
        )
          pending.current.delete(id);
        report();
      });
  }
  useEffect(() => {
    const queue = pending.current;
    if (!authenticated) {
      queue.clear();
      notify([]);
      return;
    }
    const reconnect = () => {
      for (const [id, item] of queue) flush(id, item);
    };
    window.addEventListener("online", reconnect);
    return () => {
      window.removeEventListener("online", reconnect);
      queue.clear();
    };
  }, [authenticated]);

  function leave(
    id: string,
    session: Departure["session"],
    names: ResourceName[],
  ) {
    if (
      apiBackend !== "d1" ||
      isDemoMode ||
      !session.current() ||
      active.current() === id ||
      !active.current()
    )
      return;
    const queued = names.filter(
      (name) =>
        hasPendingChanges(name, id) &&
        resources[name].draft(id)?.autoSave === true,
    );
    if (!queued.length) return;
    const item = { session, names: queued, previous: lock.current };
    pending.current.set(id, item);
    flush(id, item);
  }
  function enter(id: string) {
    const prior = pending.current.get(id);
    if (!prior) return;
    pending.current.delete(id);
    report();
    return prior.saving;
  }
  return { leave, enter, attention };
}
