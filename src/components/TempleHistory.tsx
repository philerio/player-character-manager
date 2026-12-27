import { useState } from "react";
import type { TempleReceipt } from "../../shared/temple";
import { rateLabel } from "../../shared/hospitality";
import { postSheetAction } from "../google-sheets-api";
import { errorMessage } from "../app/errors";
import "./Hospitality.css";
import "./Temple.css";

export function TempleHistory() {
  const [items, set] = useState<TempleReceipt[]>(),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  async function refresh() {
    if (busy) return;
    wait(true);
    fail("");
    try {
      set((await postSheetAction("world.templeHistory", {})).donations);
    } catch (e) {
      fail(errorMessage(e));
    } finally {
      wait(false);
    }
  }
  return (
    <details
      className="hospitality-settings temple-history"
      onToggle={(e) => {
        if (e.currentTarget.open) void refresh();
      }}
    >
      <summary>Temple donations</summary>
      <p>Latest 50 donations, paid from character purses.</p>
      {error && <p role="alert">{error}</p>}
      <div className="temple-log">
        {items?.map((d, i) => (
          <div key={i} className="service-history">
            <strong>
              {d.name} · {rateLabel(d.cost)}
            </strong>
            <small>
              {d.temple} · {d.place}
              <br />
              {new Date(d.when).toLocaleString("en-US", {
                dateStyle: "medium",
                timeStyle: "short",
                timeZone: "America/New_York",
              })}{" "}
              ET
            </small>
          </div>
        ))}
        {!items?.length && !busy && !error && <p>No donations yet.</p>}
      </div>
      <button disabled={busy} onClick={() => void refresh()}>
        {busy ? "Loading…" : "Refresh"}
      </button>
    </details>
  );
}
