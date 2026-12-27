import { useState, useEffect, useRef } from "react";
import type { ResourceName } from "../app/services/campaign";
import { errorMessage } from "../app/errors";
import { inspectDraft, type DraftReview } from "../app/services/review";
import { downloadWorkingCopy } from "../app/workingCopy";
export function ReviewDialog({
  name,
  id,
  close,
  apply,
  recheck,
  saveApproved,
}: {
  name: ResourceName;
  id: string;
  close: () => void;
  apply: (result: Awaited<ReturnType<DraftReview["accept"]>>) => void;
  saveApproved?: (name: ResourceName) => Promise<void>;
  recheck?: (name: ResourceName) => Promise<void>;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const [comparison, setComparison] = useState<DraftReview>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [generation, refresh] = useState(0);
  useEffect(() => {
    const dialog = box.current;
    if (dialog?.showModal) dialog.showModal();
    else dialog?.setAttribute("open", "");
    return () => dialog?.close?.();
  }, []);
  useEffect(() => {
    let active = true;
    setError("");
    setComparison(undefined);
    void Promise.resolve().then(async () => {
      if (!active) return;
      try {
        const view = await inspectDraft(name, id, () => active);
        if (active) setComparison(view);
      } catch (e) {
        if (active) setError(errorMessage(e));
      }
    });
    return () => {
      active = false;
    };
  }, [name, id, generation]);
  async function approve() {
    if (!comparison?.approve || busy || !saveApproved) return;
    setBusy(true);
    try {
      await comparison.approve();
      await saveApproved(name);
      close();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }
  async function retry() {
    if (!comparison?.retry || busy || !recheck) return;
    setBusy(true);
    try {
      await comparison.retry();
      await recheck(name);
      close();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }
  async function accept() {
    if (!comparison || busy) return;
    setBusy(true);
    try {
      const patch = await comparison.accept();
      apply(patch);
      close();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={box}
      aria-labelledby="review-heading"
      className="save-review"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <h2 id="review-heading">
        Review {name === "retainers" ? "hirelings and forces" : name}
      </h2>
      <p>
        Using the campaign copy replaces the pending edits shown here on this
        device. It leaves the database unchanged.
      </p>
      {error ? (
        <p role="alert">{error}</p>
      ) : !comparison ? (
        <p role="status">Loading the campaign copy…</p>
      ) : (
        comparison.differences.map((item, i) => (
          <section key={i}>
            <h3>{item.label}</h3>
            <div className="review-pair">
              <div>
                <strong>On this device</strong>
                <p>{item.local}</p>
              </div>
              <div>
                <strong>In the campaign</strong>
                <p>{item.campaign}</p>
              </div>
            </div>
          </section>
        ))
      )}
      {comparison?.retry && recheck && !error && (
        <p>
          An earlier creation has no matching record in this view. Retrying
          sends the original request with its original ID.
        </p>
      )}
      {comparison?.approve && !error && (
        <p>
          These edits were waiting for manual publication. Enabling automatic
          saves will submit this section's pending changes for the character,
          including any deletions or map reveals.
        </p>
      )}
      <footer>
        <button className="primary-button" disabled={busy} onClick={close}>
          Keep working copy
        </button>
        {comparison?.approve && saveApproved && !error && (
          <button
            className="secondary-action"
            disabled={busy}
            onClick={() => void approve()}
          >
            Enable automatic saves for these edits
          </button>
        )}
        {comparison?.retry && recheck && !error && (
          <button
            className="secondary-action"
            disabled={busy}
            onClick={() => void retry()}
          >
            Retry original save
          </button>
        )}
        <button
          className="secondary-action"
          disabled={busy}
          onClick={downloadWorkingCopy}
        >
          Download working copy
        </button>
        {error ? (
          <button
            className="secondary-action"
            onClick={() => refresh((n) => n + 1)}
          >
            Compare again
          </button>
        ) : (
          <button
            className="secondary-action"
            disabled={!comparison || busy}
            onClick={() => void accept()}
          >
            {busy ? "Checking changes…" : "Use campaign copy"}
          </button>
        )}
      </footer>
    </dialog>
  );
}
