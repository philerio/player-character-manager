import { useState } from "react";
import { scoutPhase } from "../../shared/scouting";
import { campaignNow } from "../app/campaignClock";
import type {
  LocalKnowledge,
  LocalOrder,
  WorldFact,
  ScoutUnit,
} from "../../shared/knowledge";
import type { AtlasHex } from "../app/worldAtlas";
import { postSheetAction } from "../google-sheets-api";
import { RevealDiscovery } from "./RevealDiscovery";
import type { PresenceModel } from "./WorldPresence";

const unitKey = (u: ScoutUnit) =>
  JSON.stringify([u.retainerId, u.rosterGroupId, u.soldierType]);
const when = (ms: number) =>
  new Date(ms).toLocaleString(undefined, {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
export function LocalScouting({
  data,
  hex,
  at,
  model: m,
  pick,
  reload,
  fact,
}: {
  data: LocalKnowledge;
  hex: AtlasHex;
  at: string;
  model: PresenceModel;
  pick: (key: string) => void;
  reload: (message: string) => void;
  fact?: WorldFact;
}) {
  const orders = data.orders ?? [];
  const [open, show] = useState(false);
  const [personal, include] = useState(
    !orders.some((o) => o.personal && o.status !== "review"),
  );
  const [numbers, choose] = useState<Record<string, number>>({});
  const [busy, save] = useState(false);
  const [error, warn] = useState("");
  if (data.role === "dm" && !orders.length) return null;
  const groups = data.role === "player" ? (data.forces ?? []) : [];
  const allocations = groups.flatMap((g) =>
    numbers[unitKey(g)] ? [{ ...g, men: numbers[unitKey(g)] }] : [],
  );
  const selected = orders.filter((o) => o.cellKey === at);
  async function submit(order?: LocalOrder) {
    if (busy) return;
    save(true);
    warn("");
    try {
      if (order) {
        await postSheetAction("world.scout", {
          characterId: order.characterId,
          hexId: data.hexId,
          cellKey: at,
          orderId: order.id,
          operation: "end",
        });
      } else if (data.role === "player") {
        await postSheetAction("world.scout", {
          characterId: data.characterId,
          hexId: data.hexId,
          cellKey: at,
          operation: "start",
          visit: data.visit,
          personal,
          allocations,
        });
      }
      show(false);
      reload(
        order
          ? "Scouting closed. No discovery recorded."
          : "Scouts committed. Look for the report in your Inbox.",
      );
      void m.refresh();
    } catch (e) {
      warn(
        e instanceof Error
          ? e.message
          : "Could not confirm scouting. Refresh and check the order.",
      );
    } finally {
      save(false);
    }
  }
  return (
    <div className="world-knowledge local-orders">
      {orders.length > 0 && <b>Scouting in {hex.id}</b>}
      {Array.from(
        new Set(orders.filter((o) => o.cellKey !== at).map((o) => o.cellKey)),
      ).map((k) => (
        <button key={k} className="sight-add" onClick={() => pick(k)}>
          View scouts at {k}
        </button>
      ))}
      {selected.map((o) => (
        <div key={o.id}>
          <p>
            <strong>
              {(m.dm
                ? m.pcs.find((c) => c.characterId === o.characterId)
                : m.pc
              )?.name ?? "Character"}{" "}
              · {at}
            </strong>
            <br />
            {[
              o.personal ? "Scouting personally" : "",
              ...o.allocations.map(
                (a) => a.forceName + " · " + a.men + " " + a.soldierType,
              ),
            ]
              .filter(Boolean)
              .join(", ")}
          </p>
          {o.status === "review" ? (
            <p>
              Scouts returned and are available. The report for {o.searchDate}{" "}
              needs DM review.
            </p>
          ) : o.trip ? (
            <p>
              <strong>{scoutPhase(o.trip, campaignNow())}</strong> · From{" "}
              {o.trip.origin} · {o.trip.miles} mi each way
              <br />
              Search begins {when(o.trip.arrival)}
              <br />
              Expected back {when(o.trip.due)}
            </p>
          ) : (
            <p>Awaiting a DM report.</p>
          )}
          {m.dm && (
            <RevealDiscovery
              hex={hex}
              model={m}
              order={o}
              at={at}
              reload={reload}
              fact={fact}
            />
          )}
          {(m.dm ||
            (o.status !== "review" &&
              (!o.trip || campaignNow() < o.trip.due))) && (
            <button
              disabled={busy}
              className="sight-add"
              onClick={() => submit(o)}
            >
              {m.dm ? "Close without discovery" : "Recall scouts"}
            </button>
          )}
        </div>
      ))}
      {data.role === "player" &&
        !selected.length &&
        (open ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <fieldset className="discovery-form" disabled={busy}>
              <legend>Scout {at}</legend>
              <p>
                Allow 1–3 campaign days to search, plus travel both ways at the
                slowest scout’s pace. Scouts return to their starting point.
                Recalling them releases everyone immediately without a report.
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={personal}
                  onChange={(e) => include(e.target.checked)}
                />
                Include {m.pc?.name ?? "my character"}
              </label>
              {groups.length > 0 && <p>Assign troops in groups of ten.</p>}
              {groups.map((g) => {
                const k = unitKey(g);
                return (
                  <label key={k}>
                    {g.forceName} · {g.soldierType} ({g.men} available)
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      step={10}
                      max={g.men}
                      placeholder="0"
                      value={numbers[k] || ""}
                      onChange={(e) =>
                        choose({ ...numbers, [k]: Number(e.target.value) })
                      }
                    />
                  </label>
                );
              })}
              <button
                className="atlas-open"
                disabled={!personal && !allocations.length}
              >
                Send scouts
              </button>
              <button type="button" onClick={() => show(false)}>
                Cancel
              </button>
            </fieldset>
          </form>
        ) : (
          <button className="sight-add" onClick={() => show(true)}>
            Scout this subhex
          </button>
        ))}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
