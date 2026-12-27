import { useState } from "react";
import type { HoldingRecord } from "../../shared/holding";
import { useForecastCommand } from "./HarvestPanel";
import { useHoldingRecord } from "./useHoldingRecord";
import { silver } from "../app/territoryIncome";
import { coinValueInCopper } from "../../shared/coins";
import "./TerritoryIncome.css";

export default function SeatValue({
  territoryId,
  cell,
  hexId,
}: {
  territoryId: string;
  cell: string;
  hexId: string;
}) {
  const [open, setOpen] = useState(false);
  const { data, error, refresh } = useHoldingRecord(
    open ? { territoryId, review: true } : undefined,
  );
  const ready =
    data?.hexId === hexId &&
    data.monthlyAccounts &&
    data.parcels.some((p) => p.key === cell);
  return (
    <details
      className="seat-value"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>Building value &amp; upkeep</summary>
      {open &&
        (error || (data && !ready) ? (
          <p role="alert">Refresh the map to check control.</p>
        ) : data && ready ? (
          <SeatForm
            key={JSON.stringify(data.monthlyAccounts?.seat)}
            data={data}
            cell={cell}
            refresh={refresh}
          />
        ) : (
          <p>Loading holding…</p>
        ))}
    </details>
  );
}

function SeatForm({
  data,
  cell,
  refresh,
}: {
  data: HoldingRecord;
  cell: string;
  refresh: () => void;
}) {
  const seat = data.monthlyAccounts!.seat;
  const current = seat?.cell === cell;
  const [gp, set] = useState(current ? String(seat.valueGp) : "");
  const { save, error, busy } = useForecastCommand({ data, refresh });
  const value = Number(gp);
  const valid = Number.isSafeInteger(value) && value > 0 && value <= 1e9;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) void save({ op: "seat", cell, valueGp: value });
      }}
    >
      <strong>
        {data.name} · {cell}
      </strong>
      <p>
        {current
          ? "Current ruling seat"
          : seat
            ? "This will replace the ruling seat at " + seat.cell + "."
            : "Designate this subhex as the ruling seat."}
      </p>
      <label>
        Manor or keep value (gp)
        <input
          type="number"
          min="1"
          max="1000000000"
          required
          step="1"
          inputMode="numeric"
          value={gp}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      <p>
        Monthly upkeep · 1%
        {valid &&
          " · " +
            (value / 100).toLocaleString() +
            " gp (" +
            silver(
              (value * coinValueInCopper.gp) / (100 * coinValueInCopper.sp),
            ) +
            ")"}
        {data.heldAt != null && " · On hold"}
      </p>
      <button
        className="primary-action"
        disabled={busy || !valid || (current && value === seat.valueGp)}
      >
        {current ? "Update value" : "Set ruling seat"}
      </button>
      {current && (
        <button
          className="secondary-action"
          type="button"
          disabled={busy}
          onClick={() => void save({ op: "seat", cell, valueGp: null })}
        >
          Clear ruling seat
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
