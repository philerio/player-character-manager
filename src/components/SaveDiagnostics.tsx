import { useEffect, useReducer } from "react";
import { getDraftScope } from "../google-sheets-api";
import { appStorage, hasStorageFailure } from "../app/storage";
import { downloadWorkingCopy } from "../app/workingCopy";
import { retainerDraftPresent } from "../app/retainerStorage";
import { journalDraftPresent } from "../app/journalStorage";
import { territoryKeys } from "../app/territoryStorage";
import { draftEvents, type ResourceName } from "../app/services/campaign";
import { resources, needsSaveApproval } from "../app/services/resources";
import type { Resources } from "../app/useBackgroundSync";
import { PendingSaves } from "./Recovery";

const areas = [
  ["journal", "Journal", journalDraftPresent],
  ["retainers", "Personnel", retainerDraftPresent],
  [
    "territories",
    "Territories",
    (id: string) =>
      territoryKeys(id).some((key) => appStorage.getItem(key) !== null),
  ],
] as const;

export function SaveDiagnostics({
  actor,
  id,
  name,
  states,
  busy,
  review,
  recheck,
}: {
  actor: string;
  id: string;
  name: string;
  states: Resources;
  busy: boolean;
  review: (area: ResourceName) => void;
  recheck: (area: ResourceName) => Promise<void>;
}) {
  const [, refresh] = useReducer((n) => n + 1, 0);
  useEffect(() => {
    window.addEventListener("storage", refresh);
    window.addEventListener("pcm-storage-status", refresh);
    draftEvents.addEventListener("staged", refresh);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener("pcm-storage-status", refresh);
      draftEvents.removeEventListener("staged", refresh);
    };
  }, []);
  if (!id || !actor || getDraftScope() !== actor) return null;
  const checks = areas.map(([area, label, present]) => {
    const draft = resources[area].draft(id);
    const damaged = !draft && present(id);
    const pending =
      !!draft && (!("operations" in draft) || draft.operations.length > 0);
    const state = states[area];
    const problem = state.status === "error" || state.conflict;
    const description = damaged
      ? "Unreadable draft"
      : pending && needsSaveApproval(area, id)
        ? "Held for review"
        : state.conflict
          ? "Conflicting changes"
          : state.status === "error"
            ? "Check failed"
            : pending
              ? "Pending edits"
              : state.status === "loading"
                ? "Checking"
                : state.status === "cached"
                  ? "Cached copy"
                  : state.status === "idle"
                    ? "Not checked"
                    : "No pending edits";
    return { area, label, description, damaged, pending, problem };
  });
  const atRisk = checks.some((c) => c.damaged) || hasStorageFailure();
  return (
    <section>
      <h4>Device saves · {name}</h4>
      <p>Only your edits on this browser are visible here.</p>
      <dl>
        {checks.map((c) => (
          <div key={c.area} style={{ display: "contents" }}>
            <dt>{c.label}</dt>
            <dd className={c.damaged || c.problem ? "attention" : ""}>
              {c.description}
            </dd>
          </div>
        ))}
      </dl>
      <div className="check-actions">
        {checks.map(
          ({ area, label, damaged, pending, problem }) =>
            !damaged &&
            (pending || problem) && (
              <button
                key={area}
                type="button"
                className="secondary-action"
                disabled={busy}
                onClick={() => (pending ? review(area) : void recheck(area))}
              >
                {pending ? "Review" : "Recheck"} {label.toLowerCase()}
              </button>
            ),
        )}
      </div>
      {atRisk && (
        <>
          <p className="attention">
            Keep this browser open. Preserve the private working copy before
            repairing local data.
          </p>
          <button
            type="button"
            className="secondary-action"
            onClick={downloadWorkingCopy}
          >
            Download private working copy
          </button>
        </>
      )}
      <PendingSaves key={actor + ":" + id} actor={actor} id={id} summary />
    </section>
  );
}
