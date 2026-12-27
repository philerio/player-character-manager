import { ChevronRight } from "lucide-react";
import { sceneFor } from "../../shared/settlement";
import { panoramaURL } from "./settlementArt";
import { useState } from "react";
import type { LocalKnowledge } from "../../shared/knowledge";
import { deferredViews } from "./deferredViews";
const Circle = deferredViews(
  "teleportation circle",
  () => import("./CircleTravel"),
).view(
  (m) => m.CircleTravel,
  (p) => p.close(),
);
const Viewer = deferredViews("settlement", () => import("./Settlement")).view(
  (m) => m.Settlement,
  (p) => p.close(),
);

export function SettlementButtons({
  leave,
  local,
  cell,
  code,
}: {
  leave?: () => void;
  local: LocalKnowledge;
  cell?: string;
  code: string;
}) {
  const [key, choose] = useState("");
  const [circle, showCircle] = useState(false);
  if (local.role !== "player") return null;
  const options = (local.settlements ?? []).filter(
    (d) => !cell || !d.cellKey || d.cellKey === cell,
  );
  const multiple = !cell && options.length > 1;
  const door = options.find((d) => d.key === key);
  return (
    <>
      {options.length > 0 && (
        <div className={multiple ? "settlement-options" : undefined}>
          {multiple && <h2>Settlements in {code}</h2>}
          {options.map((d) => (
            <button
              key={d.key}
              type="button"
              className="atlas-open settlement-open"
              onClick={() => choose(d.key)}
            >
              {!cell && (
                <img
                  alt=""
                  src={panoramaURL(
                    d.culture ?? "Lowland",
                    d.scene ?? sceneFor(d.kind ?? "Town"),
                    local.hexId,
                  )}
                />
              )}
              <span>
                Visit {d.name}
                {multiple && (
                  <small>
                    {d.kind}
                    {d.cellKey && " · Subhex " + d.cellKey}
                  </small>
                )}
              </span>
              <ChevronRight size={18} />
            </button>
          ))}
        </div>
      )}
      {local.circle && !options.some((d) => !d.cellKey) && (
        <button
          type="button"
          className="atlas-open circle-open"
          onClick={() => showCircle(true)}
        >
          Teleportation circle · from 1,000 gp
        </button>
      )}
      {local.circle && circle && (
        <Circle
          key={local.characterId + ":" + local.visit}
          characterId={local.characterId}
          visit={local.visit}
          name={local.circle}
          hexId={local.hexId}
          back={door ? () => showCircle(false) : undefined}
          close={() => {
            showCircle(false);
            choose("");
          }}
        />
      )}
      {door && !circle && (
        <Viewer
          leave={leave}
          key={key}
          door={door}
          code={code}
          characterId={local.characterId}
          visit={local.visit}
          hexId={local.hexId}
          openCircle={
            local.circle && !door.cellKey ? () => showCircle(true) : undefined
          }
          close={() => choose("")}
        />
      )}
    </>
  );
}
