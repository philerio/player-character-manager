import { useState } from "react";
import type { ResaleRates } from "../../shared/resale";
import { postSheetAction } from "../google-sheets-api";
import { errorMessage } from "../app/errors";
import "./Hospitality.css";

export function ResaleSettings({ exchange = false }: { exchange?: boolean }) {
  const label = exchange ? "Exchange fee" : "Resale rate";
  const [rates, set] = useState<ResaleRates>(),
    [message, report] = useState(""),
    [busy, wait] = useState(false);
  async function update(save: boolean) {
    if (busy) return;
    wait(true);
    report("");
    try {
      const result =
        save && rates
          ? await postSheetAction(
              exchange ? "world.exchangeSave" : "world.resaleSave",
              {
                expectedVersion: rates.version,
                percent: rates.percent,
              },
            )
          : await postSheetAction(
              exchange ? "world.exchangeRate" : "world.resaleRates",
              {},
            );
      set(result);
      if (save) report(label + " saved. Open offers must be refreshed.");
    } catch (e) {
      report(errorMessage(e));
    } finally {
      wait(false);
    }
  }
  return (
    <details
      className="hospitality-settings resale-settings"
      onToggle={(e) => {
        if (e.currentTarget.open && !rates && !busy) void update(false);
      }}
    >
      <summary>{exchange ? "Moneychangers" : "Equipment resale"}</summary>
      {exchange ? (
        <p>
          All moneychangers deduct this fee on exchanges, account transfers and
          withdrawals, rounded up to a whole copper. Deposits are free.
        </p>
      ) : (
        <p>
          Provisioners and smiths pay this share of the catalogue price for
          ordinary gear they stock. Set 0% to stop automatic sales.
        </p>
      )}
      {rates && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void update(true);
          }}
        >
          <div>
            <label>
              {label} (%)
              <input
                required
                type="number"
                min="0"
                max={exchange ? 99 : 100}
                step="1"
                disabled={busy}
                value={Number.isNaN(rates.percent) ? "" : rates.percent}
                onChange={(e) =>
                  set({ ...rates, percent: e.target.valueAsNumber })
                }
              />
            </label>
          </div>
          <button disabled={busy}>Save {label.toLowerCase()}</button>
        </form>
      )}
      {message && (
        <p role="status">
          {message}{" "}
          <button disabled={busy} onClick={() => void update(false)}>
            Reload
          </button>
        </p>
      )}
    </details>
  );
}
