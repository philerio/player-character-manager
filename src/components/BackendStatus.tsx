import { useEffect, useRef, useState, type ReactNode } from "react";
import { loadBackendStatus } from "../google-sheets-api";
import { apiBackend, isDemoMode } from "../app/runtime";
import { AppError } from "../app/errors";
import type { BackendStatus as Status } from "../../shared/backendStatus";
import { deferredViews } from "./deferredViews";
import "./BackendStatus.css";

const Results = deferredViews(
  "backend results",
  () => import("./BackendResults"),
).view((m) => m.Results);

export function BackendStatus({ children }: { children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef(0);
  async function refresh() {
    const current = ++generation.current;
    setBusy(true);
    setError("");
    try {
      const next = await loadBackendStatus();
      if (current === generation.current) setStatus(next);
    } catch (e) {
      if (current !== generation.current) return;
      if (e instanceof AppError && ["permission", "session"].includes(e.code)) {
        setStatus(null);
        setError("DM access could not be verified. Sign in again to continue.");
      } else
        setError(
          "Could not check campaign services. Check your connection and try again.",
        );
    } finally {
      if (current === generation.current) setBusy(false);
    }
  }
  useEffect(() => {
    if (open) void refresh();
    else {
      setStatus(null);
      setError("");
      setBusy(false);
    }
    return () => {
      generation.current++;
    };
  }, [open]);
  if (apiBackend !== "d1" || isDemoMode) return null;
  return (
    <details
      className="data-diagnostics backend-status"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        {children ? "Backend status and device saves" : "Backend status"}
      </summary>
      {open && (
        <div aria-busy={busy}>
          {busy && <p role="status">Checking campaign services…</p>}
          {error && (
            <p role="alert">
              {error}
              {status ? " Showing the previous check below." : ""}
            </p>
          )}
          {status ? (
            <Results
              status={status}
              busy={busy}
              current={!error}
              refresh={refresh}
            >
              {status.schema.ready && !error && children}
            </Results>
          ) : (
            !busy && (
              <button
                type="button"
                className="secondary-action"
                onClick={() => void refresh()}
              >
                Refresh backend status
              </button>
            )
          )}
        </div>
      )}
    </details>
  );
}
