import { useState } from "react";
import { deferredViews } from "./deferredViews";
import type { MapDraft } from "../../shared/mapEditor";
import type { Incoming } from "../../shared/routes";
export type RouteContext = {
  hexId?: string;
  cellKey?: string;
  draft?: MapDraft;
  incoming?: Incoming[];
  apply?: (map: MapDraft) => void;
  refresh?: () => void;
};
const Editor = deferredViews(
  "route editor",
  () => import("./RouteEditor"),
).view(
  (m) => m.default,
  (p) => p.close(),
);
export function RouteButton(props: RouteContext) {
  const [open, show] = useState(false);
  return (
    <>
      <button
        type="button"
        className="secondary-action"
        onClick={() => show(true)}
      >
        {props.hexId ? "Routes" : "Routes & crossings"}
      </button>
      {open && <Editor {...props} close={() => show(false)} />}
    </>
  );
}
