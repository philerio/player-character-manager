import { useEffect, useState } from "react";
import type { DmDecision } from "../../shared/decisions";
import type { LocalOrder } from "../../shared/knowledge";
import { postSheetAction } from "../google-sheets-api";
import { RevealForm } from "./RevealDiscovery";
import "./WorldKnowledge.css";

export function ScoutReview({
  item,
  disabled,
  done,
}: {
  item: Extract<DmDecision, { kind: "scout" }>;
  disabled: boolean;
  done: (message?: string) => void;
}) {
  const { hexId, cellKey, characterId, orderId, playerId, name, owner, code } =
    item;
  const [ready, set] = useState<LocalOrder>();
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  useEffect(() => {
    let active = true;
    postSheetAction("world.local", { hexId })
      .then((r) => {
        if (!active) return;
        const order =
          r.role === "dm" &&
          r.hexId === hexId &&
          r.orders?.find(
            (o: LocalOrder) =>
              o.id === orderId &&
              o.characterId === characterId &&
              o.cellKey === cellKey &&
              o.status === "review",
          );
        if (!order) throw Error();
        set(order);
      })
      .catch(() => {
        if (active)
          warn("Could not verify this order. Reopen it from the queue.");
      });
    return () => {
      active = false;
    };
  }, [hexId, orderId, characterId, cellKey]);
  async function dismiss() {
    wait(true);
    try {
      await postSheetAction("world.scout", {
        characterId,
        hexId,
        cellKey,
        orderId,
        operation: "end",
      });
      done("Scouting closed without a discovery.");
    } catch {
      warn("Could not close this order. Check the queue and try again.");
      wait(false);
    }
  }
  return (
    <div className="world-knowledge local-orders">
      {error && <p role="alert">{error}</p>}
      {!ready && !error && <p role="status">Checking published details…</p>}
      {ready && (
        <fieldset disabled={disabled || busy}>
          <RevealForm
            order={ready}
            at={cellKey}
            hex={{ hexId, id: code }}
            model={{
              pcs: [{ characterId, name, playerId }],
              owners: new Map([[playerId, owner]]),
            }}
            reload={done}
            close={() => done()}
            dismiss={dismiss}
          />
        </fieldset>
      )}
    </div>
  );
}
