import { useState } from "react";
import { Swords } from "lucide-react";
import type {
  ControlPreview,
  ControlEffect,
  ControlPlan,
} from "../../shared/control";
import type { CoinBalances, CoinType } from "../../shared/coins";
import type { HoldingRecord } from "../../shared/holding";
import {
  existingImprovements,
  improvementName,
  type ProjectKind,
} from "../../shared/land";
import { postSheetAction } from "../google-sheets-api";
import "./ControlPanel.css";

const units: CoinType[] = ["pp", "gp", "sp", "cp"];
const sum = (money: CoinBalances) =>
  units
    .filter((c) => money[c])
    .map((c) => money[c].toLocaleString() + " " + c)
    .join(" · ") || "None";
const toggle = (values: string[], id: string) =>
  values.includes(id) ? values.filter((k) => k !== id) : [...values, id];
function Consequences({ effect: e }: { effect: ControlEffect }) {
  return (
    <div className="control-effect">
      <strong>{e.summary}</strong>
      <p>{e.cells.length === 61 ? "All 61 subhexes" : e.cells.join(", ")}</p>
      {e.destroyed.length > 0 && <p>Destroy · {e.destroyed.join(", ")}</p>}
      {e.cancelled.length > 0 && <p>Cancel · {e.cancelled.join(", ")}</p>}
      {(e.workers > 0 || e.soldiers > 0) && (
        <p>
          Released · {e.workers} workers and {e.soldiers} soldiers
        </p>
      )}
      {!!e.residents && (
        <p>
          {e.residents.toLocaleString()} recorded residents stay with the land.
        </p>
      )}
      {e.support && (
        <p>
          People fed by the original holding · {e.support[0]} → {e.support[1]}
        </p>
      )}
      <dl>
        <dt>Former owner’s purse</dt>
        <dd>{sum(e.take)}</dd>
        <dt>Removed from play</dt>
        <dd>{sum(e.remove)}</dd>
        <dt>Left in treasury</dt>
        <dd>{sum(e.left)}</dd>
      </dl>
      <p>Private reason · {e.reason}</p>
      {e.message ? (
        <p>
          Inbox for {e.recipient} · {e.message}
        </p>
      ) : (
        <p>No player message.</p>
      )}
    </div>
  );
}
export function ControlPanel({
  data,
  refresh,
}: {
  data: HoldingRecord;
  refresh: () => void;
}) {
  const { territoryId, npc } = data;
  const keys = data.parcels.map((p) => p.key);
  const initial: ControlPlan = {
    mode: npc ? "place" : "raid",
    target: npc ? "" : "npc",
    cells: [],
    destroy: [],
    kind: "field",
  };
  const [plan, set] = useState(initial);
  const [options, show] = useState<ControlPreview>();
  const [review, preview] = useState<ControlPreview & { commandId: string }>();
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const [done, tell] = useState("");
  const { mode, cells = [], destroy = [] } = plan;
  const whole = mode === "transfer" && cells.length === keys.length;
  const balance = data.treasury?.balance;
  const edit = (v: ControlPlan) => {
    set({ ...plan, ...v });
    preview(undefined);
    warn("");
    tell("");
  };
  async function run(op: "load" | "review" | "confirm") {
    if (busy) return;
    wait(true);
    warn("");
    try {
      if (op === "confirm" && review) {
        const { stamp, commandId } = review;
        await postSheetAction("world.control", {
          territoryId,
          plan,
          commandId,
          stamp,
        });
        preview(undefined);
        set(initial);
        tell("Saved. The holding record is refreshing.");
        refresh();
      }
      const reply = await postSheetAction("world.controlPreview", {
        territoryId,
        plan: op === "review" ? plan : {},
      });
      show(reply);
      if (op === "review")
        preview({ ...reply, commandId: crypto.randomUUID() });
    } catch (e) {
      warn(
        e instanceof Error ? e.message : "Refresh the holding and try again.",
      );
    } finally {
      wait(false);
    }
  }
  const available = options?.items.filter((i) => cells.includes(i.cell)) ?? [];
  function select(c: string[]) {
    edit({
      cells: c,
      destroy: destroy.filter((id) =>
        options?.items.some((i) => i.id === id && c.includes(i.cell)),
      ),
      take: undefined,
      remove: undefined,
    });
  }
  return (
    <details
      className="control-panel"
      onToggle={(e) => {
        if (e.currentTarget.open && !options) void run("load");
      }}
    >
      <summary>
        <Swords size={17} /> Raids &amp; control
        {npc ? " · NPC improvements" : ""}
      </summary>
      {done && <p role="status">{done}</p>}
      {options && (
        <fieldset disabled={busy}>
          {review?.effect ? (
            <>
              <h3>Review consequences</h3>
              <Consequences effect={review.effect} />
              <div className="control-row">
                <button type="button" onClick={() => preview(undefined)}>
                  Edit
                </button>
                <button
                  type="button"
                  className="commit"
                  onClick={() => void run("confirm")}
                >
                  {mode === "raid"
                    ? "Confirm raid"
                    : mode === "place"
                      ? "Place improvement"
                      : "Confirm transfer"}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="control-row">
                {(["raid", "transfer", ...(npc ? ["place"] : [])] as const).map(
                  (key) => (
                    <button
                      type="button"
                      key={key}
                      aria-pressed={mode === key}
                      onClick={() =>
                        edit({
                          ...initial,
                          mode: key as ControlPlan["mode"],
                          take: undefined,
                          remove: undefined,
                          message: "",
                        })
                      }
                    >
                      {key === "transfer"
                        ? "Change control"
                        : key === "raid"
                          ? "Raid"
                          : "Place improvement"}
                    </button>
                  ),
                )}
              </div>
              {mode === "transfer" && (
                <label>
                  New controller
                  <select
                    value={plan.target}
                    onChange={(e) => edit({ target: e.target.value })}
                  >
                    {npc ? (
                      <option value="">Choose a character</option>
                    ) : (
                      <option value="npc">NPC management</option>
                    )}
                    {options.players.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {mode === "place" ? (
                <>
                  <div className="control-row">
                    <label>
                      Subhex
                      <select
                        value={cells[0] ?? ""}
                        onChange={(e) => select([e.target.value])}
                      >
                        <option value="">Select subhex</option>
                        {keys.map((k) => (
                          <option key={k}>{k}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Completed improvement
                      <select
                        value={plan.kind}
                        onChange={(e) =>
                          edit({ kind: e.target.value as ProjectKind })
                        }
                      >
                        {existingImprovements.map((k) => (
                          <option key={k} value={k}>
                            {improvementName(k)}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <p>Placed immediately with no cost, crew or timer.</p>
                </>
              ) : (
                <>
                  <div className="control-row">
                    <strong>
                      {cells.length} of {keys.length} selected
                    </strong>
                    <button
                      type="button"
                      onClick={() =>
                        select(cells.length === keys.length ? [] : keys)
                      }
                    >
                      {cells.length === keys.length
                        ? "Clear selection"
                        : mode === "transfer"
                          ? "Whole holding"
                          : "Select all"}
                    </button>
                  </div>
                  <div className="parcel-picker">
                    {keys.map((c) => (
                      <button
                        type="button"
                        key={c}
                        aria-pressed={cells.includes(c)}
                        onClick={() => select(toggle(cells, c))}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                  {mode === "transfer" && (
                    <p>
                      Unfinished work on captured land will be cancelled.
                      Completed improvements remain unless selected for
                      destruction.{" "}
                      {whole
                        ? "The treasury goes with the holding."
                        : "The original treasury stays with its holding."}
                    </p>
                  )}
                  {cells.length > 0 && (
                    <strong>Destroy selected improvements</strong>
                  )}
                  {cells.length > 0 && !available.length && (
                    <p>No recorded improvements or work here.</p>
                  )}
                  {available.map((w) => (
                    <label key={w.id} className="control-check">
                      <input
                        type="checkbox"
                        checked={destroy.includes(w.id)}
                        onChange={() =>
                          edit({ destroy: toggle(destroy, w.id) })
                        }
                      />
                      {w.cell} · {w.title} ·{" "}
                      {w.unfinished ? "Unfinished" : "Complete"}
                    </label>
                  ))}
                  {whole && balance && (
                    <>
                      <h3>Captured treasury</h3>
                      <p>
                        Enter exact coins. Leave both amounts at zero to keep
                        everything in the treasury.
                      </p>
                      <div className="control-coins">
                        <strong>Available</strong>
                        <strong>To purse</strong>
                        <strong>Remove from play</strong>
                        {units.map((k) => (
                          <div key={k}>
                            <span>
                              {balance[k]} {k}
                            </span>
                            {(["take", "remove"] as const).map((key) => (
                              <input
                                aria-label={
                                  (key === "take"
                                    ? "Former owner takes "
                                    : "Remove from play ") + k
                                }
                                key={key}
                                type="number"
                                min="0"
                                step="1"
                                max={balance[k]}
                                disabled={
                                  !balance[k] || (!!npc && key === "take")
                                }
                                placeholder="0"
                                value={plan[key]?.[k] ?? ""}
                                onChange={(e) =>
                                  edit({
                                    [key]: {
                                      ...plan[key],
                                      [k]:
                                        e.target.value === ""
                                          ? undefined
                                          : Number(e.target.value),
                                    },
                                  })
                                }
                              />
                            ))}
                          </div>
                        ))}
                      </div>
                      <div className="control-row">
                        <button
                          type="button"
                          onClick={() => edit({ take: {}, remove: balance })}
                        >
                          Remove all from play
                        </button>
                        <button
                          type="button"
                          onClick={() => edit({ take: {}, remove: {} })}
                        >
                          Reset split
                        </button>
                      </div>
                    </>
                  )}
                </>
              )}
              <label>
                Private reason
                <input
                  type="text"
                  value={plan.reason ?? ""}
                  maxLength={500}
                  onChange={(e) => edit({ reason: e.target.value })}
                />
              </label>
              {(!npc || mode === "transfer") && (
                <label>
                  Optional Inbox message to{" "}
                  {npc ? "the new owner" : data.character}
                  <textarea
                    value={plan.message ?? ""}
                    maxLength={2000}
                    onChange={(e) => edit({ message: e.target.value })}
                  />
                </label>
              )}
              <button
                type="button"
                className="review-control"
                onClick={() => void run("review")}
              >
                Review consequences
              </button>
            </>
          )}
        </fieldset>
      )}
      {busy && <p role="status">Checking holding…</p>}
      {error && <p role="alert">{error}</p>}
      {!options && !busy && (
        <button type="button" onClick={() => void run("load")}>
          Retry
        </button>
      )}
      {!!options?.history.length && (
        <details>
          <summary>Recent history · {data.code}</summary>
          {options.history.map((e, i) => (
            <details key={i}>
              <summary>
                {new Date(e.at).toLocaleDateString()} · {e.summary} · {e.dm}
              </summary>
              <Consequences effect={e} />
            </details>
          ))}
        </details>
      )}
    </details>
  );
}
