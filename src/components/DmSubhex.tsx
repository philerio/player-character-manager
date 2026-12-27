import { useEffect, useState } from "react";
import { LockKeyhole, Pencil } from "lucide-react";
import {
  siteMode,
  type LocalKnowledge,
  type WorldFact,
} from "../../shared/knowledge";
import { cellSites, type MapCell, type MapDraft } from "../../shared/mapEditor";
import { populationName, type PopulationGroup } from "../../shared/population";
import { revealChoices } from "../../shared/disclosures";
import { postSheetAction } from "../google-sheets-api";
import { SiteIcon } from "./SiteIcon";
import type { SiteFocus } from "./MapSites";
import { RevealForm } from "./RevealDiscovery";
import type { PresenceModel } from "./WorldPresence";
import type { AtlasHex } from "../app/worldAtlas";

const modes = {
  mapped: "On the map",
  passage: "On passage",
  scout: "Scouting or DM reveal",
  hidden: "Scouting or DM reveal",
  private: "DM reveal only",
  visit: "On sight or DM reveal",
};

function Groups({ groups }: { groups: PopulationGroup[] }) {
  return groups.map((g, i) => (
    <div className="dm-group" key={i}>
      <div>
        <b>{g.group || g.siteName}</b>
        <small>
          {[g.kind === "Hostiles" ? "Potential hostiles" : g.kind, g.reaction]
            .filter(Boolean)
            .join(" · ")}
        </small>
      </div>
      <strong>{g.count.toLocaleString()}</strong>
    </div>
  ));
}

// Workbook notes and unlinked groups describe the surrounding subhex.
// Never infer a dungeon's occupants from other creatures sharing its coordinate.
function Surroundings({
  cell,
  groups,
}: {
  cell: MapCell;
  groups: PopulationGroup[];
}) {
  const rows = cell.imported?.split("\n") ?? [];
  const read = (key: string) =>
    rows
      .find((line) => line.toLowerCase().startsWith(key + " · "))
      ?.slice(key.length + 3);
  const inhabitants = cell.inhabitants || read("inhabitants");
  const wildlife = read("wildlife");
  const reaction = read("reaction");
  const hostiles =
    !cell.populationGroups && read("potential hostile encounter population");
  const residents = !cell.populationGroups && cell.hexPopulation;
  const note = read("dm only information");
  if (
    !groups.length &&
    !inhabitants &&
    !reaction &&
    !hostiles &&
    !cell.activity &&
    !cell.description &&
    !cell.notes &&
    !cell.imported &&
    typeof residents !== "number"
  )
    return null;
  return (
    <div className="dm-context">
      <h3>
        <LockKeyhole size={15} />
        Subhex details · DM only
      </h3>
      <Groups groups={groups} />
      {cell.description && (
        <p>
          <b>Visible description</b> · {cell.description}
        </p>
      )}
      {cell.activity && (
        <p>
          <b>Activity</b> · {cell.activity}
        </p>
      )}
      {typeof residents === "number" && (
        <p>
          <b>Residents</b> · {residents.toLocaleString()}
        </p>
      )}
      {hostiles && (
        <p>
          <b>Potential hostiles</b> · {hostiles}
        </p>
      )}
      {inhabitants && inhabitants !== wildlife && (
        <p>
          <b>Inhabitants</b> · {inhabitants}
        </p>
      )}
      {wildlife && (
        <p>
          <b>Wildlife</b> · {wildlife}
        </p>
      )}
      {reaction && (
        <p>
          <b>Reaction</b> · {reaction}
        </p>
      )}
      {note && <p>{note}</p>}
      {cell.notes && <p>{cell.notes}</p>}
      {cell.imported && (
        <details>
          <summary>Workbook details</summary>
          <p>{cell.imported}</p>
        </details>
      )}
    </div>
  );
}

export function DmSubhex({
  data,
  at,
  hex,
  edit,
  fact,
  model,
  recipient,
  reload,
}: {
  data: Extract<LocalKnowledge, { role: "dm" }>;
  at: string;
  hex: AtlasHex;
  edit: (target: SiteFocus) => void;
  fact?: WorldFact;
  model: PresenceModel;
  recipient?: string;
  reload: (message: string) => void;
}) {
  // Use the DM-only editor endpoint. Do not add any private fields to world.local.
  const [map, show] = useState<MapDraft>();
  const [error, fail] = useState(false);
  const [attempt, retry] = useState(0);
  const draft = !!data.draftCells;
  const version = Math.max(0, ...data.facts.map((f) => f.version));
  useEffect(() => {
    let current = true;
    show(undefined);
    fail(false);
    postSheetAction("world.editor", { hexId: data.hexId })
      .then((w) => {
        if (!current) return;
        if (w.hexId !== data.hexId || (draft && !w.draft)) {
          fail(true);
          return;
        }
        show(draft ? w.draft : w.published);
      })
      .catch(() => {
        if (current) fail(true);
      });
    return () => {
      current = false;
    };
  }, [data.hexId, version, draft, attempt]);
  const cell = map?.cells[at] ?? {};
  const markers = cellSites(cell);
  const available = revealChoices(at, fact).sites;
  const sites = draft ? markers : available;
  const groups = cell.populationGroups ?? [];
  const [reveal, choose] = useState<{ key: string; index: number }>();
  useEffect(() => choose(undefined), [at]);
  const matches = (g: PopulationGroup) =>
    sites.findIndex(
      (s) =>
        !!g.siteName &&
        populationName(s.siteName) === populationName(g.siteName),
    );
  return (
    <>
      {error && (
        <p role="alert">
          Couldn’t open DM notes.{" "}
          <button onClick={() => retry((n) => n + 1)}>Retry</button>
        </p>
      )}
      {sites.map((s, i) => {
        const marker = markers[i];
        const same =
          marker?.landmark === s.landmark &&
          populationName(marker.siteName) === populationName(s.siteName);
        const mode =
          !draft && i === 0 && fact?.discovery?.landmark
            ? fact.discovery.mode
            : siteMode(
                s,
                i === 0 && (draft ? cell.observable : fact?.observable),
              );
        const dungeon = s.landmark === "Dungeon";
        const linked = groups.filter((g) => matches(g) === i);
        const name = s.siteName || s.landmark;
        return (
          <section className="dm-site" key={at + i}>
            <button
              className="dm-site-edit"
              type="button"
              aria-label={"Edit " + name}
              onClick={() =>
                edit({
                  cell: at,
                  site: {
                    index: i,
                    landmark: s.landmark,
                    siteName: s.siteName,
                  },
                })
              }
            >
              <SiteIcon landmark={s.landmark} />
              <span>
                <strong>{name}</strong>
                <small>
                  {[
                    s.siteName && s.landmark,
                    dungeon && mode !== "private"
                      ? "Scouting needs DM approval"
                      : modes[mode],
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </span>
              <Pencil size={15} />
            </button>
            <Groups groups={linked} />
            {same && marker.siteNotes && (
              <p>
                <b>{dungeon ? "Dungeon contents" : "Site notes"} · DM only</b>
                <br />
                {marker.siteNotes}
              </p>
            )}
            {dungeon && same && !marker.siteNotes && !linked.length && (
              <p className="dm-empty">No dungeon contents recorded.</p>
            )}
            {fact && !draft && (
              <button
                className="dm-site-reveal"
                onClick={() => choose({ key: at, index: i })}
                disabled={reveal?.key === at}
              >
                Reveal {name}…
              </button>
            )}
          </section>
        );
      })}
      {fact && !draft && reveal?.key === at && (
        <div className="world-knowledge" ref={scrollToForm}>
          <RevealForm
            at={at}
            initialSite={reveal.index}
            fact={fact}
            model={model}
            hex={hex}
            recipient={recipient}
            reload={reload}
            close={() => choose(undefined)}
          />
        </div>
      )}
      {map && (
        <Surroundings
          cell={cell}
          groups={groups.filter((g) => matches(g) < 0)}
        />
      )}
    </>
  );
}

function scrollToForm(el: HTMLDivElement | null) {
  el?.scrollIntoView({ block: "start" });
}
