import { useEffect, useState } from "react";
import { apiBackend, isDemoMode } from "./app/runtime";
import { AppError } from "./app/errors";
import {
  loadAccountRoster,
  accessChangedEvent,
  watchSessionChanges,
  getSessionToken,
  clearSession,
} from "./google-sheets-api";
import { AppErrorBoundary } from "./components/AppErrorBoundary";
import { useAppController } from "./app/useAppController";
import { AppShell } from "./components/AppShell";

function Application() {
  const controller = useAppController();
  return (
    <AppShell
      key={controller.authenticated ? "session" : "entry"}
      controller={controller}
    />
  );
}

// A saved session may now have a different role or roster. Verify it before
// mounting the controller, which hydrates cached data and can resume edits.
function SessionBoundary() {
  const [status, setStatus] = useState(() =>
    apiBackend === "d1" && !isDemoMode && getSessionToken()
      ? "checking"
      : "ready",
  );
  const [generation, reset] = useState(0);
  const [sessionChange, recheck] = useState(0);
  useEffect(
    () =>
      watchSessionChanges(() => {
        reset((n) => n + 1);
        recheck((n) => n + 1);
        setStatus(getSessionToken() ? "checking" : "ready");
      }),
    [],
  );
  useEffect(() => {
    const changed = () => reset((n) => n + 1);
    window.addEventListener(accessChangedEvent, changed);
    return () => window.removeEventListener(accessChangedEvent, changed);
  }, []);
  useEffect(() => {
    if (status !== "checking") return;
    let active = true;
    const token = getSessionToken();
    // The first StrictMode effect can be torn down before verification begins.
    void Promise.resolve()
      .then(() => (active ? loadAccountRoster() : undefined))
      .then(
        () => {
          if (active) setStatus("ready");
        },
        (error) => {
          if (!active) return;
          if (
            error instanceof AppError &&
            error.code === "session" &&
            getSessionToken() === token
          ) {
            clearSession();
            setStatus("ready");
          } else setStatus("unavailable");
        },
      );
    return () => {
      active = false;
    };
  }, [status, sessionChange]);
  useEffect(() => {
    if (status !== "unavailable") return;
    const retry = () => setStatus("checking");
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [status]);
  if (status === "checking")
    return <main role="status">Checking campaign access…</main>;
  if (status === "unavailable")
    return (
      <main role="alert">
        <p>
          Could not verify campaign access. Your drafts are still on this
          device.
        </p>
        <button onClick={() => setStatus("checking")}>Try again</button>
        <button
          onClick={() => {
            clearSession();
            setStatus("ready");
          }}
        >
          Sign out
        </button>
      </main>
    );
  return <Application key={generation} />;
}

export default function App() {
  return (
    <AppErrorBoundary>
      <SessionBoundary />
    </AppErrorBoundary>
  );
}
