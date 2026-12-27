import { useEffect, useState } from "react";
import { getAccessRevision } from "../google-sheets-api";
import { deferredViews } from "./deferredViews";

const Panel = deferredViews(
  "private check",
  () => import("./LoyaltyPanel"),
).view(
  (m) => m.default,
  (p) => p.close(),
);

export function LoyaltyButton({
  characterId,
  retainerId,
  disabled,
  className = "secondary-action",
}: {
  characterId: string;
  retainerId?: string;
  disabled: boolean;
  className?: string;
}) {
  const [opened, setOpened] = useState<string>();
  const scope = JSON.stringify([getAccessRevision(), characterId, retainerId]);
  useEffect(() => {
    if (disabled || opened !== scope) setOpened(undefined);
  }, [disabled, opened, scope]);
  return (
    <>
      <button
        type="button"
        className={className}
        disabled={disabled}
        onClick={() => setOpened(scope)}
      >
        Loyalty
      </button>
      {!disabled && opened === scope && (
        <Panel
          characterId={characterId}
          retainerId={retainerId}
          close={() => setOpened(undefined)}
        />
      )}
    </>
  );
}
