import { useState } from "react";
import { deferredViews } from "./deferredViews";
import "./Advancement.css";

const Detail = deferredViews(
  "character review",
  () => import("./DecisionDetail"),
).view((m) => m.DecisionDetail);

// A record shortcut never changes the running character or opens a wallet.
export function Advancement({
  characterId,
  disabled = false,
}: {
  characterId: string;
  disabled?: boolean;
}) {
  const [open, show] = useState(false);
  return (
    <div className="dm-advancement">
      <button
        type="button"
        className="secondary-action"
        aria-expanded={open}
        onClick={() => show(!open)}
      >
        {open ? "Close review and advancement" : "Review and advancement"}
      </button>
      {open && (
        <div className="decision-queue">
          <Detail
            item={{ kind: "record", characterId }}
            disabled={disabled}
            done={() => show(false)}
          />
        </div>
      )}
    </div>
  );
}
