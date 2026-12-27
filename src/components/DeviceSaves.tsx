import { useEffect, useReducer } from "react";
import { getDraftScope } from "../google-sheets-api";
import { appStorage, hasStorageFailure } from "../app/storage";
import { journalDraftPresent } from "../app/journalStorage";
import { retainerDraftPresent } from "../app/retainerStorage";
import { territoryKeys } from "../app/territoryStorage";
import { pendingCharacterIds, pendingSaveEvent } from "../app/d1Commands";
import type { CommandTarget } from "../app/services/commandCenter";
import { PendingSaves } from "./Recovery";

// Check only this device, actor and currently accessible PCs, on demand.
export function DeviceSaves({
  actor,
  rows,
  resume,
}: {
  actor: string;
  rows: CommandTarget[];
  resume: (id: string) => void;
}) {
  const [, refresh] = useReducer((n) => n + 1, 0);
  useEffect(() => {
    window.addEventListener(pendingSaveEvent, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(pendingSaveEvent, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);
  if (!actor || getDraftScope() !== actor || hasStorageFailure())
    return <p role="alert">Cannot verify saved work on this device.</p>;
  const pending = pendingCharacterIds(actor);
  const items = rows
    .filter((r) => r.actorId === actor)
    .map(({ characterId: id, name, owner }) => {
      const sections = [
        journalDraftPresent(id) && "Journal",
        retainerDraftPresent(id) && "Hirelings",
        territoryKeys(id).some((k) => appStorage.getItem(k) !== null) &&
          "Territories",
      ].filter(Boolean);
      if (!sections.length && !pending.has(id)) return null;
      return (
        <div key={id}>
          <h3>
            {name} · {owner}
          </h3>
          {pending.has(id) && <PendingSaves actor={actor} id={id} />}
          {!!sections.length && (
            <>
              <p>
                Drafts in {sections.join(", ")}. Review this record’s saved work
                and any conflicts. Eligible automatic saves can resume.
              </p>
              <button
                type="button"
                className="secondary-action"
                onClick={() => resume(id)}
              >
                Resume {name}
              </button>
            </>
          )}
        </div>
      );
    })
    .filter(Boolean);
  return items.length ? (
    <>{items}</>
  ) : (
    <p>
      No pending commands or drafts for accessible characters on this device.
    </p>
  );
}
