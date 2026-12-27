import { useState } from "react";
import type { MapDraft } from "../../shared/mapEditor";
import type { Site } from "../../shared/knowledge";
import { deferredViews } from "./deferredViews";

export type PlaceContext = {
  hexId?: string;
  importSheet?: (id: string) => void;
  cellKey?: string;
  draft?: MapDraft;
  apply?: (draft: MapDraft) => void;
  refresh?: () => void;
  marker?: Site;
  index?: number;
};
const Directory = deferredViews(
  "place directory",
  () => import("./PlaceDirectory"),
).view(
  (m) => m.default,
  (p) => p.close(),
);

export function PlaceButton(props: PlaceContext) {
  const [open, show] = useState(false);
  return (
    <>
      <button
        type="button"
        className="secondary-action"
        onClick={() => show(true)}
      >
        {props.marker
          ? props.marker.directoryId
            ? "Edit place"
            : "Register place"
          : props.hexId
            ? "Places"
            : "Settlements & places"}
      </button>
      {open && <Directory {...props} close={() => show(false)} />}
    </>
  );
}
