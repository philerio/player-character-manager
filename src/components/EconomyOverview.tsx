import { useEffect, useRef, useState } from "react";
import { ChevronRight, RefreshCw, X } from "lucide-react";
import { amount, type EconomyPage } from "../../shared/economy";
import { postSheetAction } from "../google-sheets-api";
import HoldingRegister from "./HoldingRegister";
import "./EconomyOverview.css";

type Filter = "all" | "issues" | "held";
export default function EconomyOverview({ close }: { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, select] = useState<string>();
  const [draft, type] = useState("");
  const [query, apply] = useState<{
    search: string;
    filter: Filter;
    page: number;
  }>({ search: "", filter: "all", page: 0 });
  const [data, set] = useState<EconomyPage>();
  const [error, warn] = useState(false);
  const [attempt, retry] = useState(0);
  const refresh = () => retry((n) => n + 1);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useEffect(() => {
    let seq = 0;
    let timeout: number;
    const hide = () => {
      seq++;
      clearTimeout(timeout);
      set(undefined);
      warn(true);
    };
    const load = async () => {
      if (document.hidden || !navigator.onLine) return hide();
      if (open) return;
      warn(false);
      set(undefined);
      const token = ++seq;
      clearTimeout(timeout);
      timeout = window.setTimeout(hide, 12000);
      try {
        const result = await postSheetAction("world.economy", query);
        if (token !== seq) return;
        clearTimeout(timeout);
        set(result);
      } catch {
        if (token === seq) hide();
      }
    };
    void load();
    document.addEventListener("visibilitychange", load);
    window.addEventListener("online", load);
    window.addEventListener("offline", hide);
    return () => {
      seq++;
      clearTimeout(timeout);
      document.removeEventListener("visibilitychange", load);
      window.removeEventListener("online", load);
      window.removeEventListener("offline", hide);
    };
  }, [attempt, query, open]);
  const filters: [Filter, string, number | undefined][] = [
    ["all", "All", data?.total],
    ["issues", "Needs attention", data?.issues],
    ["held", "On hold", data?.held],
  ];
  return (
    <>
      <dialog
        ref={ref}
        aria-label="Economy overview"
        className="economy-view"
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
      >
        <div className="economy-head">
          <div>
            <small>Player holdings</small>
            <h2>Economy overview</h2>
          </div>
          <button
            type="button"
            onClick={refresh}
            aria-label="Refresh economy"
            title="Refresh"
          >
            <RefreshCw size={18} />
          </button>
          <button
            type="button"
            onClick={close}
            aria-label="Close economy overview"
            title="Close"
          >
            <X size={22} />
          </button>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            apply({ ...query, page: 0, search: draft.trim() });
          }}
        >
          <input
            type="search"
            aria-label="Holding, character or hex"
            placeholder="Holding, character or hex"
            maxLength={100}
            value={draft}
            onChange={(e) => type(e.target.value)}
          />
          <button type="submit">Search</button>
          {query.search && (
            <button
              type="button"
              onClick={() => {
                type("");
                apply({ ...query, page: 0, search: "" });
              }}
            >
              Clear
            </button>
          )}
        </form>
        <div className="economy-filters">
          {filters.map(([value, label, count]) => (
            <button
              type="button"
              key={value}
              aria-pressed={query.filter === value}
              onClick={() => apply({ ...query, filter: value, page: 0 })}
            >
              {label} {count}
            </button>
          ))}
        </div>
        {error ? (
          <p role="alert">
            Couldn’t load the economy. Check your connection and refresh.
          </p>
        ) : !data ? (
          <p role="status">Checking player holdings…</p>
        ) : (
          <>
            <p role="status">
              {data.matches === 0
                ? data.total
                  ? "No holdings match this view."
                  : "No player holdings yet."
                : (data.matches === 1
                    ? "1 holding"
                    : data.matches + " holdings") +
                  " · Problems first. Select a holding to review or make changes."}
            </p>
            {data.rows.map((r) => (
              <button
                className="economy-row"
                type="button"
                key={r.territoryId}
                onClick={() => select(r.territoryId)}
              >
                <span className="economy-id">
                  <strong>{r.name}</strong>
                  {r.code} · {r.character}
                  {r.held && <span className="economy-held">On hold</span>}
                </span>
                <span className="economy-facts">
                  <span>
                    Treasury{" "}
                    <b>
                      {r.treasuryCp == null
                        ? "Unavailable"
                        : amount(r.treasuryCp)}
                    </b>
                  </span>
                  <span>
                    Known residents{" "}
                    <b>{r.residents?.toLocaleString() ?? "—"}</b>
                  </span>
                  <span>
                    {r.date
                      ? "Net · " + r.date
                      : r.held
                        ? "Setup"
                        : "First close pending"}{" "}
                    <b>
                      {r.netCp == null
                        ? "—"
                        : (r.netCp > 0 ? "+" : "") + amount(r.netCp)}
                    </b>
                  </span>
                </span>
                <ChevronRight size={20} aria-hidden="true" />
                {!!r.issues.length && (
                  <span className="economy-flags">{r.issues.join(" · ")}</span>
                )}
              </button>
            ))}
            {data.pages > 1 && (
              <div className="economy-pages">
                <button
                  type="button"
                  disabled={data.page === 0}
                  onClick={() => apply({ ...query, page: data.page - 1 })}
                >
                  Previous
                </button>
                <span>
                  Page {data.page + 1} of {data.pages}
                </span>
                <button
                  type="button"
                  disabled={data.page + 1 >= data.pages}
                  onClick={() => apply({ ...query, page: data.page + 1 })}
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </dialog>
      {open && (
        <div className="world-atlas">
          <HoldingRegister territoryId={open} close={() => select(undefined)} />
        </div>
      )}
    </>
  );
}
