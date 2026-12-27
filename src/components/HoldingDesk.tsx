import { useEffect, useState, useRef } from "react";
import type { Holding } from "../../shared/legacyScouting";
import type { Launch } from "../../shared/diplomacy";
import { postSheetAction } from "../google-sheets-api";
import { useHoldingRecord } from "./useHoldingRecord";
import { Station } from "./HoldingAccounts";
import { CountyMarket } from "./CountyMarket";
import "./TerritoryIncome.css";
import "./Estates.css";

export function StationControl({ characterId }: { characterId: string }) {
  const [show, set] = useState(false);
  return (
    <details
      className="station-control"
      onToggle={(e) => set(e.currentTarget.open)}
    >
      <summary>Station personnel at a holding</summary>
      {show && <HoldingDesk characterId={characterId} station />}
    </details>
  );
}
export function HoldingDesk({
  characterId,
  initial,
  station,
}: {
  characterId: string;
  initial?: Launch["trade"];
  station?: boolean;
}) {
  const [list, set] = useState<Holding[]>();
  const [error, fail] = useState(false);
  const [attempt, retry] = useState(0);
  const [id, choose] = useState(initial?.territoryId);
  const target = useRef(initial?.agreement);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    set(undefined);
    fail(false);
    void postSheetAction("world.holdings", { characterId })
      .then((r) => {
        if (live && r.characterId === characterId)
          set(r.holdings.filter((h) => h.characterId === characterId));
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
    };
  }, [characterId, attempt]);
  const holding = list?.find((h) => id === undefined || h.territoryId === id);
  const { data, error: failed, refresh } = useHoldingRecord(holding);
  const updated = () => {
    refresh();
    window.dispatchEvent(new Event("pcm-holding-refresh"));
  };
  useEffect(() => {
    if (!data || !target.current) return;
    const item = Array.from(
      root.current?.querySelectorAll<HTMLElement>("[data-agreement]") ?? [],
    ).find((n) => n.dataset.agreement === target.current);
    if (!item) return;
    const past = item.closest("details");
    if (past) past.open = true;
    item.focus();
    item.scrollIntoView({ block: "nearest" });
    target.current = undefined;
  }, [data]);
  if (error || failed)
    return (
      <p role="alert">
        Holding unavailable.{" "}
        <button
          onClick={() => {
            retry((n) => n + 1);
            refresh();
          }}
        >
          Retry
        </button>
      </p>
    );
  if (!list) return <p role="status">Checking holdings…</p>;
  if (!list.length) return <p>No mapped holdings for this character.</p>;
  return (
    <div className="holding-desk" ref={root}>
      <label>
        Holding{" "}
        <select
          value={holding?.territoryId ?? ""}
          onChange={(e) => {
            choose(e.target.value);
            target.current = undefined;
          }}
        >
          {!holding && (
            <option disabled value="">
              Choose a holding
            </option>
          )}
          {list.map((t) => (
            <option key={t.territoryId} value={t.territoryId}>
              {t.name} · {t.code}
            </option>
          ))}
        </select>
      </label>
      {!holding ? (
        <p>That holding is no longer available.</p>
      ) : !data ? (
        <p>Loading…</p>
      ) : station ? (
        data.heldAt != null ? (
          <p>On hold for DM setup.</p>
        ) : data.monthlyAccounts ? (
          <Station key={data.territoryId} data={data} refresh={updated} />
        ) : (
          <p>Personnel unavailable.</p>
        )
      ) : data.market !== undefined && data.harvest ? (
        <CountyMarket key={data.territoryId} data={data} refresh={updated} />
      ) : (
        <p>No market is available here.</p>
      )}
    </div>
  );
}
