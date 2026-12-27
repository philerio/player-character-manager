import { useEffect, useRef, useState, useMemo } from "react";
import { postSheetAction } from "../google-sheets-api";
import { captureSession } from "../app/services/campaign";
import { errorMessage } from "../app/errors";
import { deferredViews } from "./deferredViews";
import {
  acknowledgeSave,
  pendingSaves,
  pendingSaveEvent,
} from "../app/d1Commands";
import "./Recovery.css";

export function PendingSaves({
  actor,
  id,
  summary = false,
}: {
  actor: string;
  id: string;
  summary?: boolean;
}) {
  const [revision, update] = useState(0);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  useEffect(() => {
    const refresh = () => update((x) => x + 1);
    window.addEventListener(pendingSaveEvent, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      generation.current++;
      window.removeEventListener(pendingSaveEvent, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, [actor, id]);
  const list = useMemo(() => pendingSaves(actor, id), [actor, id, revision]);
  if (!summary && !list.length && !message) return null;
  async function check(items: typeof list) {
    const current = ++generation.current;
    const session = captureSession();
    setBusy(true);
    setMessage("");
    try {
      let confirmed = 0;
      for (const { key, save } of items) {
        if (current !== generation.current) return;
        session.check();
        const { characterId, originalAction, reference, requestHash } = save;
        const result = await postSheetAction("recovery.check", {
          characterId,
          originalAction,
          reference,
          requestHash,
        });
        session.check();
        if (current !== generation.current) return;
        if (result.confirmed) {
          acknowledgeSave(key, save);
          confirmed++;
        }
      }
      if (summary)
        setMessage(
          `${confirmed} of ${items.length} confirmed. No changes were resent.`,
        );
      else if (confirmed) {
        setMessage(
          "The campaign recorded that change. Refresh to see the latest data.",
        );
      } else
        setMessage(
          "No confirmation yet. Check the campaign before retrying. This check did not send the change again.",
        );
    } catch (e) {
      if (current === generation.current && session.current())
        setMessage(
          summary
            ? "Could not finish checking. Unconfirmed saves are still on this device."
            : errorMessage(e),
        );
    } finally {
      if (current === generation.current) setBusy(false);
    }
  }
  if (summary)
    return (
      <div aria-live="polite">
        <p>
          {list.length} {list.length === 1 ? "save awaits" : "saves await"}{" "}
          confirmation on this device.
        </p>
        {!!list.length && (
          <button
            type="button"
            className="secondary-action"
            disabled={busy}
            onClick={() => void check(list)}
          >
            {busy ? "Checking saves…" : "Check pending saves"}
          </button>
        )}
        {message && <p>{message}</p>}
      </div>
    );
  return (
    <section className="save-recovery" aria-live="polite">
      {list.length > 0 && <strong>Waiting for confirmation</strong>}
      {list.map((item) => (
        <div key={item.key}>
          <span>
            {item.save.originalAction.replaceAll(".", " ")} ·{" "}
            {new Date(item.save.startedAt).toLocaleString()}
          </span>
          <button
            className="secondary-action"
            disabled={busy}
            onClick={() => void check([item])}
          >
            Check save
          </button>
        </div>
      ))}
      {message && (
        <div>
          <span>{message}</span>
          <button className="secondary-action" onClick={() => setMessage("")}>
            Dismiss
          </button>
        </div>
      )}
    </section>
  );
}

export const ReviewDialog = deferredViews(
  "draft review",
  () => import("./DraftReviewDialog"),
).view(
  (m) => m.ReviewDialog,
  (p) => p.close(),
);
