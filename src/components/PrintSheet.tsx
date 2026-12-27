import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { printSnapshot, type Snapshot } from "../app/services/sheetPrint";
import { captureSession } from "../app/services/campaign";
import { errorMessage } from "../app/errors";
import { PrintableRecord } from "./PrintableRecord";
import type { GearBook } from "../../shared/gear";
import type { ConditionBook } from "../../shared/conditions";
import "./PrintSheet.css";

type Props = {
  sheet: Snapshot["sheet"];
  displayedGear: GearBook;
  displayedConditions: ConditionBook;
  portrait?: string;
  close: () => void;
};
export function PrintSheet({
  sheet,
  portrait,
  displayedGear,
  displayedConditions,
  close,
}: Props) {
  const [version, refresh] = useState(0);
  const [snapshot, set] = useState<Snapshot>();
  const [charts, include] = useState(false);
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [session] = useState(captureSession);
  const panel = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  // A body-level preview is independent of the sidebar, scroll containers
  // and hidden sheets. Keep keyboard navigation inside the preview.
  useLayoutEffect(() => {
    const root = document.getElementById("root");
    const prev = document.activeElement;
    const inert = root?.inert;
    if (root) root.inert = true;
    first.current?.focus({ preventScroll: true });
    return () => {
      if (root) root.inert = !!inert;
      if (prev instanceof HTMLElement) prev.focus({ preventScroll: true });
    };
  }, []);
  const current = useRef({ sheet, displayedGear, displayedConditions });
  current.current = { sheet, displayedGear, displayedConditions };
  useEffect(() => {
    const view = current.current;
    let live = true;
    fail("");
    set(undefined);
    void printSnapshot(view.sheet, view.displayedGear, view.displayedConditions)
      .then((data) => {
        if (live && session.current()) set(data);
      })
      .catch((e) => {
        if (live) fail(errorMessage(e));
      });
    return () => {
      live = false;
    };
  }, [session, version]);
  const print = async () => {
    if (!snapshot || busy) return;
    wait(true);
    try {
      const latest = await printSnapshot(
        snapshot.sheet,
        snapshot.gear,
        snapshot.conditions,
      );
      if (
        latest.magicRevision !== snapshot.magicRevision ||
        latest.trainingRevision !== snapshot.trainingRevision
      )
        throw Error(
          "This preview is out of date. Refresh it to review the changes.",
        );
      const img = panel.current?.querySelector("img");
      if (img?.decode) await img.decode().catch(() => undefined);
      session.check();
      if (panel.current) window.print();
    } catch (e) {
      fail(errorMessage(e));
      set(undefined);
    } finally {
      wait(false);
    }
  };
  return createPortal(
    <div
      className="sheet-printer"
      ref={panel}
      role="dialog"
      aria-modal="true"
      aria-label="Print preview"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "p") {
          e.preventDefault();
          void print();
          return;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          close();
        }
        if (e.key === "Tab") {
          const focus = panel.current?.querySelectorAll<HTMLElement>(
            "button:enabled,input:enabled",
          );
          if (!focus?.length) return;
          const last = focus[focus.length - 1];
          if (e.shiftKey && document.activeElement === focus[0]) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            focus[0].focus();
          }
        }
      }}
    >
      <div className="print-toolbar">
        <button ref={first} type="button" onClick={close}>
          Back to sheet
        </button>
        <label>
          <input
            type="checkbox"
            checked={charts}
            disabled={busy}
            onChange={(e) => include(e.target.checked)}
          />{" "}
          Add combat charts on a separate page
        </label>
        <button
          type="button"
          disabled={!snapshot || busy}
          onClick={() => void print()}
        >
          {busy ? "Checking…" : "Print / Save PDF"}
        </button>
      </div>
      {error ? (
        <div className="print-feedback" role="alert">
          {error}{" "}
          <button type="button" onClick={() => refresh((n) => n + 1)}>
            Refresh preview
          </button>
        </div>
      ) : !snapshot ? (
        <p className="print-feedback" role="status">
          Checking saved records…
        </p>
      ) : (
        <>
          <p className="print-feedback">
            Private DM notes and unsaved edits are excluded.
          </p>
          <PrintableRecord
            data={snapshot}
            portrait={portrait}
            charts={charts}
          />
        </>
      )}
    </div>,
    document.body,
  );
}
