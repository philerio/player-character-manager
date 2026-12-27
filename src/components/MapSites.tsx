import { useLayoutEffect, useRef, useState } from "react";
import { SiteIcon } from "./SiteIcon";
import {
  landmarks,
  siteMode,
  stronghold,
  type Site,
} from "../../shared/knowledge";
import {
  cellSites,
  siteFields,
  type MapCell,
  type EditorSite,
} from "../../shared/mapEditor";
import { PlaceButton, type PlaceContext } from "./PlaceButton";

export type SiteFocus = {
  cell: string;
  site?: Pick<Site, "siteName" | "landmark"> & { index: number };
};

export function MapSites({
  focus,
  context,
  cell,
  update,
  moving,
  move,
}: {
  focus?: SiteFocus["site"];
  context: PlaceContext;
  cell: MapCell;
  update: (change: Partial<MapCell>, removed?: boolean) => void;
  moving: boolean;
  move: () => void;
}) {
  const sites = cellSites(cell);
  const panel = useRef<HTMLDivElement>(null);
  const [index, pick] = useState(() => {
    if (!focus) return 0;
    const same = (s?: EditorSite) =>
      s?.landmark === focus.landmark &&
      (s.siteName?.trim() || "") === (focus.siteName?.trim() || "");
    return same(sites[focus.index]) ? focus.index : sites.findIndex(same);
  });
  const selected = index >= sites.length ? 0 : index;
  useLayoutEffect(() => {
    if (!focus) return;
    const el = panel.current;
    if (!el) return;
    el.scrollIntoView({ block: "start" });
    el.focus({ preventScroll: true });
  }, []);
  function replace(i: number, value?: EditorSite) {
    const next = [...sites];
    if (value) next[i] = value;
    else next.splice(i, 1);
    pick(value ? i : Math.max(0, i - 1));
    update(siteFields(next), !value);
  }
  function picker(i: number, title: string) {
    return (
      <label>
        {title}
        <select
          disabled={!!sites[i]?.directoryId}
          value={sites[i]?.landmark ?? ""}
          onChange={(e) => {
            const landmark = e.target.value as Site["landmark"];
            replace(
              i,
              landmark
                ? {
                    ...sites[i],
                    landmark,
                    ruled: stronghold(landmark) ? false : undefined,
                  }
                : undefined,
            );
          }}
        >
          <option value="">
            {i === sites.length && i > 0 ? "Choose another site…" : "None"}
          </option>
          {landmarks.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <>
      <PlaceButton {...context} />
      <div className="cart-sites" tabIndex={-1} ref={panel}>
        {selected < 0 && (
          <p role="status">
            This site changed in the draft. Select a site to edit.
          </p>
        )}
        {(sites.length > 1 || selected < 0) && (
          <>
            <strong>
              Sites in {context.cellKey} · {sites.length}
            </strong>
            {sites.map((site, i) => (
              <button
                key={i}
                type="button"
                className="cart-site-choice"
                aria-pressed={i === selected}
                onClick={() => pick(i)}
              >
                <SiteIcon landmark={site.landmark} />
                <span>
                  {site.siteName || site.landmark}
                  <small>
                    {[site.siteName && site.landmark, i === 0 && "Map symbol"]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </span>
              </button>
            ))}
          </>
        )}
        {sites.map(
          (site, i) =>
            i === selected && (
              <div key={i} className={i ? "cart-card" : undefined}>
                {picker(i, i ? "Additional landmark" : "Landmark")}
                {i === 0 ? (
                  site.directoryId ? null : (
                    <button onClick={move}>
                      {moving ? "Cancel move" : "Move symbol"}
                    </button>
                  )
                ) : (
                  <button
                    onClick={() => {
                      update(
                        siteFields([site, ...sites.filter((_, j) => i !== j)]),
                      );
                      pick(0);
                    }}
                  >
                    Use as map symbol
                  </button>
                )}
                <label>
                  Site name
                  <input
                    value={site.siteName ?? ""}
                    readOnly={!!site.directoryId}
                    maxLength={120}
                    onChange={(e) =>
                      replace(i, { ...site, siteName: e.target.value })
                    }
                  />
                </label>
                <label>
                  {site.landmark === "Dungeon"
                    ? "Dungeon contents"
                    : "Site notes"}{" "}
                  · DM only
                  <textarea
                    rows={3}
                    maxLength={3000}
                    value={site.siteNotes ?? ""}
                    onChange={(e) =>
                      replace(i, {
                        ...site,
                        siteNotes: e.target.value || undefined,
                      })
                    }
                  />
                </label>
                <PlaceButton {...context} marker={site} index={i} />
                {site.directoryId && (
                  <button
                    type="button"
                    onClick={() =>
                      replace(i, { ...site, directoryId: undefined })
                    }
                  >
                    Unlink symbol
                  </button>
                )}
                {stronghold(site.landmark) && (
                  <label className="cart-check">
                    <input
                      type="checkbox"
                      checked={!!site.ruled}
                      onChange={(e) =>
                        replace(i, { ...site, ruled: e.target.checked })
                      }
                    />{" "}
                    Has a ruler
                  </label>
                )}
                <label>
                  Discovery
                  <select
                    value={site.access ?? ""}
                    onChange={(e) =>
                      replace(i, {
                        ...site,
                        access: (e.target.value || undefined) as Site["access"],
                      })
                    }
                  >
                    <option value="">Automatic</option>
                    <option value="scout">Scouting</option>
                    <option value="private">DM reveal only</option>
                  </select>
                </label>
                <p>
                  {
                    {
                      mapped: "Visible on the local map.",
                      passage:
                        "Only the name and symbol appear when a character enters this subhex.",
                      scout:
                        site.landmark === "Dungeon"
                          ? "Scouting here waits for your decision. You can also reveal the dungeon manually."
                          : "Scouting or your reveal shows this site.",
                      hidden: "Hidden until scouted or revealed by you.",
                      private:
                        site.landmark === "Dungeon"
                          ? "Scouting here waits for your decision. This dungeon stays hidden unless you explicitly reveal it."
                          : "Only you can reveal this site.",
                      visit: i
                        ? "Only you can reveal this additional site."
                        : "Shown only with sight or your reveal.",
                    }[siteMode(site, i === 0 && cell.observable)]
                  }
                </p>
                <button onClick={() => replace(i)}>Remove site only</button>
              </div>
            ),
        )}
        {sites.length < 62 &&
          picker(sites.length, sites.length ? "Add another site" : "Landmark")}
      </div>
    </>
  );
}
