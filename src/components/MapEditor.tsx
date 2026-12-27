import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { canonicalJSON } from "../../shared/records.mjs";
import workbookGuide from "../../docs/Inhabitants-for-Grok-Bot.md?url";
import { defaultMix, fieldsPerCell } from "../../shared/capacity";
import { captureSession } from "../app/services/campaign";
import {
  Undo2,
  Redo2,
  Eye,
  ArrowLeft,
  Upload,
  Check,
  LockKeyhole,
  Paintbrush,
  Eraser,
  MousePointer2,
} from "lucide-react";
import {
  fields,
  cellSites,
  siteFields,
  addresses,
  removeSite,
  stronghold,
  discovery,
  changedKeys,
  issues,
  sight,
  featureName,
  validPopulation,
  populationLabel,
  validDraft,
  type MapDraft,
  type MapCell,
  type Workspace,
  type SightPreview,
} from "../../shared/mapEditor";
import { terrains, siteLabel, discoverySites } from "../../shared/knowledge";
import { MapSites, type SiteFocus } from "./MapSites";
import { PopulationGroups } from "./PopulationGroups";
import { groupSiteProblem } from "../../shared/population";
import { RouteButton } from "./RouteButton";
import { wayFacts } from "../../shared/routes";
import { cellAt, grid, localSize, type Cell } from "../app/localGrid";
import { eraseCell, line, painted, patchCell } from "../app/mapPainting";
import type { AtlasHex } from "../app/worldAtlas";
import { postSheetAction } from "../google-sheets-api";
import { AtlasViewport } from "./AtlasViewport";
import { LocalArt } from "./LocalArt";
import type { PresenceModel } from "./WorldPresence";
import terrainSheet from "../assets/world/local/terrain-1.webp";
import groves from "../assets/world/groves.webp";
import valleys from "../assets/world/valleys.webp";
import peaks from "../assets/world/mountains.webp";
import { isForest } from "../app/terrainArt";
import "./LocalViewer.css";
import "./MapEditor.css";

type Props = {
  hex: AtlasHex;
  initialImport?: boolean;
  focus?: SiteFocus;
  model: PresenceModel;
  done: () => void;
  mapExit: React.RefObject<((leave: () => void) => void) | null>;
};
type Mode = "edit" | "import" | "preview" | "review" | "discard";
type Brush =
  "Select" | "Eraser" | "Fields" | "Road" | "River" | (typeof terrains)[number];
const label = (c?: MapCell) => {
  const s = sight(c);
  return (
    [
      s.terrain,
      s.landmark,
      featureName(s.drawing),
      c?.siteName,
      ...(c?.sites ?? []).map(siteLabel),
      c?.description?.trim(),
      c?.activity?.trim(),
    ]
      .filter(Boolean)
      .filter((x, i, a) => a.indexOf(x) === i)
      .join(" · ") || "Unmapped"
  );
};
const reviewLabel = (cell?: MapCell) =>
  cell?.hexPopulation !== undefined || cell?.taxablePopulation !== undefined
    ? label(cell) + " · DM population · " + populationLabel(cell)
    : label(cell);

const message = (e: unknown) =>
  e instanceof Error
    ? e.message
    : "Could not complete this action. Please try again.";

function PopulationEditor({
  cell,
  update,
}: {
  cell: MapCell;
  update: (counts: Partial<MapCell>) => void;
}) {
  const [error, warn] = useState("");
  if (cell.populationGroups) {
    const problem = groupSiteProblem(cell.populationGroups, cellSites(cell));
    return (
      <details
        className="cart-card cart-population"
        open={problem ? true : undefined}
      >
        <summary>DM population · {populationLabel(cell)}</summary>
        {problem && <p role="alert">{problem}</p>}
        <PopulationGroups groups={cell.populationGroups} />
        <p>
          Only taxable and tax-exempt residents count toward the census.
          Reimport the Population tab to update groups.
        </p>
        <button
          type="button"
          onClick={() => update({ populationGroups: undefined })}
        >
          Remove group details and keep census totals
        </button>
      </details>
    );
  }
  const problem = groupSiteProblem(
    undefined,
    cellSites(cell),
    cell.taxablePopulation,
  );
  return (
    <details
      className="cart-card cart-population"
      open={problem ? true : undefined}
    >
      <summary>DM population · {populationLabel(cell)}</summary>
      {problem && <p role="alert">{problem}</p>}
      <p>
        Count taxable and tax-exempt residents. Exclude hostiles, travelers and
        creatures. Leave unknown counts blank. Enter 0 for none.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const values = new FormData(e.currentTarget);
          const count = (field: string) =>
            values.get(field) === "" ? undefined : Number(values.get(field));
          const hexPopulation = count("total");
          const taxablePopulation = count("taxable");
          const blocked = groupSiteProblem(
            undefined,
            cellSites(cell),
            taxablePopulation,
          );
          if (blocked) {
            warn(blocked);
            return;
          }
          if (!validPopulation(hexPopulation, taxablePopulation)) {
            warn(
              "Use whole numbers of zero or more. Taxable population cannot exceed the total.",
            );
            return;
          }
          warn("");
          if (
            hexPopulation !== cell.hexPopulation ||
            taxablePopulation !== cell.taxablePopulation
          )
            update({ hexPopulation, taxablePopulation });
          e.currentTarget.closest("details")?.removeAttribute("open");
        }}
      >
        <label>
          Hex population
          <input
            name="total"
            type="number"
            min="0"
            step="1"
            inputMode="numeric"
            placeholder="Unknown"
            defaultValue={cell.hexPopulation}
          />
        </label>
        <label>
          Taxable population
          <input
            name="taxable"
            type="number"
            min="0"
            step="1"
            inputMode="numeric"
            placeholder="Unknown"
            defaultValue={cell.taxablePopulation}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button type="submit">Apply counts</button>
      </form>
    </details>
  );
}

function DraftFields({ draft }: { draft: MapDraft }) {
  const farms = addresses.filter((key) => {
    const cell = draft.cells[key];
    return (
      (cell?.drawing ?? 0) & fields &&
      cell.terrain &&
      cell.terrain !== "Ocean" &&
      cell.terrain !== "Pond"
    );
  });
  if (!farms.length) return null;
  return (
    <details className="cart-farms">
      <summary>
        Established farmland · {farms.length}{" "}
        {farms.length === 1 ? "subhex" : "subhexes"}
      </summary>
      <p>{farms.join(", ")}</p>
      <p>
        Each full subhex holds {fieldsPerCell} fields. New farms start at{" "}
        {defaultMix.cereal}% cereal, {defaultMix.cotton}% cotton and{" "}
        {defaultMix.pasture}% pasture. Saved crop plans stay in place.
      </p>
      <p>
        To change the mix, select the subhex on the territory map and open
        Improvements and crops.
      </p>
    </details>
  );
}
function DraftSites({ draft }: { draft: MapDraft }) {
  const places = addresses.flatMap((key) =>
    discoverySites(discovery(draft.cells[key] ?? {})).map((site) => ({
      key,
      site,
    })),
  );
  if (!places.length) return null;
  return (
    <details className="cart-places">
      <summary>
        {places.length} {places.length === 1 ? "site" : "sites"} on the draft
        map
      </summary>
      <div className="cart-conflicts">
        {places.map(({ key, site }, i) => (
          <p key={i}>
            <strong>
              {key} · {siteLabel(site)}
            </strong>
            <br />
            {
              {
                mapped: "On the local map",
                passage: "On passage through this subhex",
                scout: "Scouting or DM reveal",
                hidden: "Scouting or DM reveal",
                private: "DM reveal only",
                visit: "On sight or DM reveal",
              }[site.mode]
            }
          </p>
        ))}
      </div>
    </details>
  );
}

export default function MapEditor(props: Props) {
  const [data, setData] = useState<Workspace>();
  const [error, warn] = useState("");
  const [attempt, load] = useState(0);
  useEffect(() => {
    let current = true;
    setData(undefined);
    warn("");
    postSheetAction("world.editor", { hexId: props.hex.hexId! })
      .then((w) => {
        if (current) setData(w);
      })
      .catch((e) => {
        if (current) warn(message(e));
      });
    return () => {
      current = false;
    };
  }, [props.hex.hexId, attempt]);
  return data ? (
    <Editor {...props} initial={data} refresh={() => load((n) => n + 1)} />
  ) : (
    <div className="editor-wait">
      <button onClick={props.done}>Back to map</button>
      {error ? (
        <p role="alert">
          {error} <button onClick={() => load((n) => n + 1)}>Retry</button>
        </p>
      ) : (
        <p role="status">Opening private draft…</p>
      )}
    </div>
  );
}

function Editor({
  hex,
  model,
  mapExit,
  initialImport,
  focus,
  initial,
  done,
  refresh,
}: Props & { initial: Workspace; refresh: () => void }) {
  const { hexId, published } = initial;
  const [session] = useState(captureSession);
  const [draft, setDraft] = useState(initial.draft ?? published);
  const [saved, mark] = useState(draft);
  const version = useRef(initial.version);
  const [hasDraft, stored] = useState(!!initial.draft);
  const [busy, work] = useState(false);
  const [saving, status] = useState(false);
  const [error, warn] = useState("");
  const [notice, tell] = useState("");
  const [mode, modeTo] = useState<Mode>(initialImport ? "import" : "edit");
  const [active, select] = useState(focus?.cell ?? "4.4");
  const [tool, brush] = useState<Brush>("Select");
  const [anchor, from] = useState("");
  const [moving, moveMarker] = useState("");
  const [cam, move] = useState({
    x: localSize.width / 2,
    y: localSize.height / 2,
    zoom: 1,
  });
  const [opacity, fade] = useState(0);
  const [original, compare] = useState(false);
  const [stale, rebase] = useState(initial.stale);
  const [query, search] = useState("");
  const [pc, choose] = useState("");
  const [sightline, look] = useState<SightPreview>();
  const [upload, stage] = useState<{
    draft: MapDraft;
    count: number;
    ignored: string[];
    conflicts?: string[];
    resolve?: (selection: ReadonlySet<number>) => MapDraft;
  }>();
  const [selectedChanges, selectChanges] = useState<Set<number>>(new Set());
  const [undo, setUndo] = useState<MapDraft[]>([]);
  const [redo, setRedo] = useState<MapDraft[]>([]);
  const holder = useRef<HTMLElement>(null);
  const warning = useRef<HTMLDivElement>(null);
  const pending = useRef<Promise<void> | null>(null);
  const latest = useRef(draft),
    last = useRef(saved),
    mounted = useRef(true);
  const dirty = draft !== saved;
  const preview = mode === "preview";
  const view = original ? published : (upload?.draft ?? draft);
  const conflicts = upload?.conflicts ?? [];
  const pendingKeys = upload ? changedKeys(draft, upload.draft) : [];
  function chooseChanges(next: Set<number>) {
    if (!upload?.resolve) return;
    stage({ ...upload, draft: upload.resolve(next) });
    selectChanges(next);
  }
  const cells = useMemo(
    () =>
      painted(
        view,
        hexId,
        preview
          ? (sightline ?? {
              characterId: "",
              hexId,
              present: false,
              allowed: [],
              memories: [],
              scouted: [],
            })
          : undefined,
      ),
    [view, hexId, preview, sightline],
  );
  const selected = cells.get(active);
  const current = draft.cells[active] ?? {};
  const flags = issues(view);
  const proposals = addresses.filter((k) => view.cells[k]?.suggestion);
  const changed = changedKeys(published, draft);
  const match = query.trim().toLowerCase();
  const matches = match
    ? model.pcs
        .filter((p) =>
          [p.name, model.owners.get(p.playerId)].some((x) =>
            x?.toLowerCase().includes(match),
          ),
        )
        .slice(0, 8)
    : [];
  const selectedPc = model.pcs.find((p) => p.characterId === pc);
  const networkChanged =
    JSON.stringify(draft.network) !== JSON.stringify(published.network);
  const ready = !!(
    changed.length ||
    draft.reference !== published.reference ||
    networkChanged
  );
  const editing = mode === "edit" && !original;
  const latestSave = useRef<() => Promise<void>>(async () => {});
  async function save() {
    if (stale) return;
    if (pending.current) await pending.current;
    if (pending.current) return pending.current;
    const value = latest.current;
    if (value === last.current) return;
    session.check();
    if (!navigator.onLine)
      throw Error("Offline. Keep this draft open and retry when connected.");
    if (!validDraft(value))
      throw Error(
        "Draft too large or invalid. Shorten notes or remove the reference.",
      );
    if (mounted.current) status(true);
    const expectedVersion = version.current;
    const job = postSheetAction("world.editor.change", {
      hexId,
      base: initial.base,
      expectedVersion,
      operation: "save",
      draft: value,
    })
      .catch(async (error) => {
        // If the response was lost, read back the exact save before queuing
        // more work. Never rebase onto someone else's newer edits.
        if (!session.current() || !navigator.onLine) throw error;
        const current = await postSheetAction("world.editor", { hexId }).catch(
          () => undefined,
        );
        if (
          current?.hexId === hexId &&
          current.version === expectedVersion + 1 &&
          current.base === initial.base &&
          !current.stale &&
          current.draft &&
          canonicalJSON(current.draft) === canonicalJSON(value)
        )
          return current;
        throw error;
      })
      .then((r) => {
        if (r.hexId !== hexId || r.version !== expectedVersion + 1)
          throw Error("Couldn’t verify the draft version. Retry the save.");
        version.current = r.version;
        last.current = value;
        if (mounted.current) {
          mark(value);
          stored(true);
        }
      })
      .finally(() => {
        pending.current = null;
        if (mounted.current) status(false);
      });
    pending.current = job;
    return job;
  }
  latestSave.current = save;
  useEffect(() => {
    mounted.current = true;
    function alert(e: BeforeUnloadEvent) {
      if (latest.current !== last.current) {
        e.preventDefault();
        e.returnValue = true;
      }
    }
    window.addEventListener("beforeunload", alert);
    return () => {
      mounted.current = false;
      window.removeEventListener("beforeunload", alert);
      void latestSave.current().catch(() => {});
    };
  }, []);
  useEffect(() => {
    if (!dirty || stale || error || busy) return;
    const id = setTimeout(() => {
      void latestSave.current().catch((e) => warn(message(e)));
    }, 950);
    return () => clearTimeout(id);
  }, [draft, dirty, stale, busy, error]);
  async function task(fn: () => Promise<void>) {
    if (busy) return;
    work(true);
    warn("");
    tell("");
    try {
      await fn();
    } catch (e) {
      warn(message(e));
    } finally {
      work(false);
    }
  }
  function set(next: MapDraft) {
    latest.current = next;
    setDraft(next);
    warn("");
    tell("");
  }
  function change(next: MapDraft) {
    if (!validDraft(next)) {
      warn("Draft too large. Shorten the notes or use a smaller image.");
      return;
    }
    setUndo((s) => [...s.slice(-39), draft]);
    setRedo([]);
    set(next);
  }
  function patch(diff: Partial<MapCell>) {
    change(patchCell(draft, active, diff));
  }
  function switchTo(next: Mode) {
    moveMarker("");
    modeTo(next);
    from("");
    compare(false);
    brush("Select");
    warn("");
    tell("");
    stage(undefined);
    look(undefined);
    choose("");
    search("");
    if (holder.current) holder.current.scrollTop = 0;
  }
  function paint(c: Cell) {
    if (busy) return;
    if (editing && moving) {
      if (c.key === moving) {
        moveMarker("");
        tell("");
        return;
      }
      const source = draft.cells[moving];
      if (!source?.landmark || source.directoryId) {
        moveMarker("");
        tell("Use Edit place to change a linked symbol’s subhex.");
        return;
      }
      const dest = draft.cells[c.key];
      if (dest?.landmark || dest?.proposed) {
        tell(
          "That position already has a landmark or suggestion. Choose a free cell.",
        );
        return;
      }
      change(
        patchCell(patchCell(draft, moving, removeSite(source)), c.key, {
          siteName: source.siteName,
          siteNotes: source.siteNotes,
          access: source.access,
          ruled: source.ruled,
          landmark: source.landmark,
          observable: false,
        }),
      );
      moveMarker("");
      select(c.key);
      tell(
        "Symbol moved. Its discovery rules follow it. Descriptions stay with their cells.",
      );
      return;
    }
    select(c.key);
    tell("");
    if (!editing || tool === "Select") return;
    if (tool === "Road" || tool === "River") {
      if (!anchor || anchor === c.key) {
        from(anchor ? "" : c.key);
        return;
      }
      const path = line(draft, anchor, c, tool === "Road");
      if (!path) {
        tell("Choose a neighboring cell. A new line now starts here.");
        from(c.key);
        return;
      }
      change(path);
      from(c.key);
      return;
    }
    if (tool === "Eraser") {
      change(eraseCell(draft, c));
      return;
    }
    const before = draft.cells[c.key] ?? {};
    if (tool === "Fields")
      change(
        patchCell(draft, c.key, { drawing: (before.drawing ?? 0) ^ fields }),
      );
    else
      change(
        patchCell(draft, c.key, {
          terrain: tool,
          issue: before.issue?.includes("site type")
            ? "Review the proposed site type."
            : undefined,
        }),
      );
  }
  function setBrush(b: Brush) {
    brush(b);
    from("");
    tell("");
    moveMarker("");
  }
  function locate(k: string) {
    select(k);
    setBrush("Select");
    if (holder.current) holder.current.scrollTop = 0;
  }
  function showCharacter(id: string) {
    choose(id);
    look(undefined);
    search("");
    if (!id) return;
    void task(async () => {
      const result = await postSheetAction("world.editor.preview", {
        characterId: id,
        hexId,
      });
      look(result);
      if (result.here) select(result.here);
    });
  }
  function commit(operation: "publish" | "discard") {
    void task(async () => {
      if (operation === "publish") {
        if (stale || flags.length || !ready)
          throw Error("Check the draft before publishing.");
        await save();
      } else if (pending.current) await pending.current;
      await postSheetAction("world.editor.change", {
        hexId,
        operation,
        expectedVersion: version.current,
        base: initial.base,
      });
      last.current = latest.current;
      done();
    });
  }
  function file(f: File | undefined, image: boolean, overlay = false) {
    if (!f) return;
    void task(async () => {
      if (!image) {
        stage(undefined);
        selectChanges(new Set());
      }
      if (overlay) {
        if (f.size > 256000)
          throw Error("Choose a map changes file up to 256 KB.");
        const { mapChanges } = await import("../app/mapChanges");
        stage(mapChanges(JSON.parse(await f.text()), draft, hexId));
        return;
      }
      const mod = await import("../app/mapImport");
      if (image) {
        const reference = await mod.importReference(f);
        change({ ...draft, reference });
        fade(0.6);
      } else
        stage(
          await mod.importWorkbook(
            f,
            draft,
            !!initial.base || !!initial.draft || undo.length > 0,
          ),
        );
    });
  }
  const leave = (next: () => void) =>
    void task(async () => {
      if (stale && dirty)
        throw Error("Compare the newer map before leaving this unsaved draft.");
      await save();
      if (mounted.current && latest.current === last.current) next();
    });
  const close = () => leave(done);
  useLayoutEffect(() => {
    // A phone user may be several screens below the save status.
    if (error && !busy) warning.current?.scrollIntoView({ block: "nearest" });
  }, [error, busy]);
  useLayoutEffect(() => {
    if (!dirty && !saving && !busy) return;
    mapExit.current = leave;
    return () => {
      mapExit.current = null;
    };
  });
  const layers = {
    coordinates: true,
    history: true,
    terrain: true,
    sites: true,
  };
  const brushText =
    tool === "Select"
      ? "Select a subhex to edit its details."
      : tool === "Road" || tool === "River"
        ? anchor
          ? "Continue from " +
            anchor +
            ". Tap it to stop. Retrace a segment to erase."
          : "Tap two adjacent subhexes to start a line."
        : tool === "Fields"
          ? "Tap to add or remove fields."
          : tool === "Eraser"
            ? "Tap to clear the entire subhex, including routes, sites, fields and private details. Undo restores it."
            : "Tap subhexes to paint " + tool.toLowerCase() + ".";
  return (
    <div className="cartographer">
      <div className="cart-head">
        <button
          disabled={busy}
          onClick={mode === "edit" ? close : () => switchTo("edit")}
        >
          <ArrowLeft size={16} />
          {mode === "edit"
            ? "Back to map"
            : upload
              ? "Cancel import"
              : "Edit draft"}
        </button>
        <strong>
          {hex.id} ·{" "}
          {preview
            ? "Player preview"
            : original
              ? "Published map"
              : upload
                ? "Import preview"
                : "DM draft"}
        </strong>
        <span className="cart-save" role="status">
          {saving
            ? "Saving…"
            : dirty
              ? "Unsaved changes"
              : stale
                ? "Map changed"
                : hasDraft
                  ? initial.botDraft && version.current === initial.version
                    ? "Draft saved by AI Assistant"
                    : "Draft saved"
                  : "No pending changes"}
        </span>
        {!preview && !upload && mode !== "discard" && (
          <div className="cart-actions">
            {mode === "edit" && (
              <>
                <button
                  title="Undo"
                  aria-label="Undo"
                  disabled={!undo.length || busy || original}
                  onClick={() => {
                    setRedo([draft, ...redo]);
                    setUndo(undo.slice(0, -1));
                    set(undo.at(-1)!);
                  }}
                >
                  <Undo2 size={17} />
                </button>
                <button
                  title="Redo"
                  aria-label="Redo"
                  disabled={!redo.length || busy || original}
                  onClick={() => {
                    setUndo([...undo, draft]);
                    setRedo(redo.slice(1));
                    set(redo[0]);
                  }}
                >
                  <Redo2 size={17} />
                </button>
                <button disabled={busy} onClick={() => switchTo("import")}>
                  <Upload size={15} /> Import
                </button>
              </>
            )}
            <button disabled={busy} onClick={() => switchTo("preview")}>
              <Eye size={16} /> Preview
            </button>
            {mode !== "review" && (
              <button
                className="cart-primary"
                disabled={busy}
                onClick={() => switchTo("review")}
              >
                Review &amp; publish
              </button>
            )}
          </div>
        )}
      </div>
      {error && (
        <div className="cart-message" role="alert" ref={warning}>
          {error}{" "}
          {dirty && !stale && (
            <button disabled={busy || saving} onClick={() => void task(save)}>
              Retry save
            </button>
          )}
          <button
            onClick={() => {
              if (
                !dirty ||
                confirm("Reload the saved draft and lose unsaved changes?")
              ) {
                last.current = latest.current;
                refresh();
              }
            }}
          >
            Reload editor
          </button>
        </div>
      )}
      {stale && !preview && (
        <div className="cart-message" role="alert">
          Published details changed during this draft. Compare the changes
          before saving.{" "}
          <button onClick={() => switchTo("review")}>Compare</button>
        </div>
      )}
      <div className="atlas-layout cart-layout">
        <div className="local-map" data-zoomed={cam.zoom > 1}>
          <AtlasViewport
            map="region"
            hexes={[]}
            view={cam}
            update={move}
            inspect={() => {}}
            openRegion={close}
            local={{
              ...localSize,
              label: hex.id + " editor",
              select: (p) => {
                const c = cellAt(p);
                if (c) paint(c);
              },
              find: () => document.getElementById("cart-key")?.focus(),
              art: (
                <LocalArt
                  id={hex.id}
                  cells={cells}
                  layers={layers}
                  active={active}
                  example={false}
                  here={preview ? sightline?.here : undefined}
                  reference={
                    !preview && !original && opacity > 0
                      ? draft.reference
                      : undefined
                  }
                  opacity={opacity}
                  flagged={!preview && !original ? flags : undefined}
                  proposed={!preview && !original ? proposals : undefined}
                />
              ),
            }}
          />
          <div className="local-title">
            <b>{hex.id}</b>
            <span>
              {preview
                ? "Player view"
                : original
                  ? "Published"
                  : upload
                    ? "Import preview"
                    : "3 mi per hex"}
            </span>
          </div>
          {moving && (
            <button className="cart-move" onClick={() => moveMarker("")}>
              Tap destination for {draft.cells[moving]?.landmark} · Cancel
            </button>
          )}
        </div>
        <aside className="cart-panel" ref={holder} aria-label="Map editor">
          {notice && <p role="status">{notice}</p>}
          {mode === "edit" && (
            <>
              <div className="cart-bar">
                <button
                  disabled={busy || !dirty || stale}
                  onClick={() => void task(save)}
                >
                  <Check size={16} />
                  Save draft
                </button>
                <button
                  disabled={busy || !hasDraft}
                  onClick={() => switchTo("discard")}
                >
                  Discard
                </button>
              </div>
              {!original && (
                <>
                  <div className="brush-grid" aria-label="Terrain">
                    {terrains.map((t, i) => (
                      <button
                        key={t}
                        aria-pressed={tool === t}
                        onClick={() => setBrush(t)}
                      >
                        {isForest(t) || t === "Mountains" || t === "Valley" ? (
                          <span
                            style={{
                              backgroundImage:
                                "url(" +
                                (t === "Mountains"
                                  ? peaks
                                  : t === "Valley"
                                    ? valleys
                                    : groves) +
                                ")",
                              backgroundSize:
                                t === "Mountains" ? "200% auto" : "400% auto",
                              backgroundPosition:
                                t === "Pine forest" ? "0% 84%" : "0% 16%",
                            }}
                          />
                        ) : (
                          <span
                            style={{
                              backgroundImage: "url(" + terrainSheet + ")",
                              backgroundPosition:
                                (i % 3) * 50 +
                                "% " +
                                Math.floor(i / 3) * 50 +
                                "%",
                            }}
                          />
                        )}
                        {t}
                      </button>
                    ))}
                  </div>
                  <div className="cart-tools">
                    {(
                      ["Select", "Eraser", "Fields", "Road", "River"] as const
                    ).map((t) => (
                      <button
                        key={t}
                        aria-pressed={tool === t}
                        onClick={() => setBrush(t)}
                      >
                        {t === "Select" ? (
                          <MousePointer2 size={15} />
                        ) : t === "Eraser" ? (
                          <Eraser size={15} />
                        ) : null}
                        {t}
                      </button>
                    ))}
                  </div>
                  <p className="cart-hint">{brushText}</p>
                  {terrains.some((t) => t === tool) && (
                    <button
                      className="cart-fill"
                      onClick={() => {
                        const cells = { ...draft.cells };
                        for (const key of addresses)
                          if (!cells[key]?.terrain)
                            cells[key] = {
                              ...cells[key],
                              terrain: tool as MapCell["terrain"],
                              issue: cells[key]?.issue?.includes("site type")
                                ? cells[key]?.issue
                                : undefined,
                            };
                        change({ ...draft, cells });
                      }}
                    >
                      <Paintbrush size={15} /> Fill unpainted cells with {tool}
                    </button>
                  )}
                  {flags.length > 0 && (
                    <button
                      className="cart-attention"
                      onClick={() => locate(flags[0])}
                    >
                      {flags.length} to check · Go to {flags[0]}
                    </button>
                  )}
                </>
              )}
            </>
          )}

          {mode === "import" && (
            <>
              <h2>Import into {hex.id}</h2>
              <p>
                Choose a type for each place. Use <strong>Sites</strong> for
                extra places in a subhex. Give druid circles, monster
                communities and nests their own symbols. Use Dungeon Contents
                for private dungeon notes and Wildlife for incidental animals.
              </p>
              <p>
                Use <strong>Population</strong> for separate communities. Match
                each site by Hex and Site Name. Enter one row per group and
                leave H, I and L blank for that subhex. A group can be a
                potential threat and still react neutrally. Monsters are never
                taxable.
              </p>
              <p>
                Roads and rivers ending in a border subhex continue to the edge.
                Add <strong>Stop</strong> in Roads To or Rivers To to end that
                route inside the subhex instead.
              </p>
              <a
                className="cart-template"
                href={import.meta.env.BASE_URL + "Inhabitants.xlsx"}
                download="Inhabitants.xlsx"
              >
                Download Inhabitants Template
              </a>
              <div>
                <a
                  className="cart-template"
                  href={workbookGuide}
                  download="Campaign Bot - Inhabitants.md"
                >
                  Download Campaign Bot instructions
                </a>
              </div>
              <label>
                Inhabitants workbook
                <input
                  type="file"
                  accept=".xlsx"
                  disabled={busy}
                  onChange={(e) => {
                    file(e.target.files?.[0], false);
                    e.target.value = "";
                  }}
                />
              </label>
              <details className="cart-card">
                <summary>Map Bot or other assistant</summary>
                <p>
                  Download a map kit to give your assistant alongside the map
                  image and workbook. It includes hidden sites and terrain. No
                  file is sent automatically.
                </p>
                <button
                  disabled={busy}
                  onClick={() =>
                    void task(async () => {
                      const { downloadKit } = await import("../app/mapChanges");
                      downloadKit(hexId, draft);
                    })
                  }
                >
                  Download map kit
                </button>
                <label>
                  Map changes
                  <input
                    type="file"
                    accept=".json"
                    disabled={busy || !!upload}
                    onChange={(e) => {
                      file(e.target.files?.[0], false, true);
                      e.target.value = "";
                    }}
                  />
                </label>
              </details>
              {upload && (
                <div className="cart-card">
                  <strong>
                    {upload.count} addressed cells ·{" "}
                    {issues(upload.draft).length} to check
                  </strong>
                  <p>
                    {pendingKeys.length}{" "}
                    {pendingKeys.length === 1 ? "cell" : "cells"} would change.
                    Review the draft before publishing. Raw notes and proposals
                    stay private.
                  </p>
                  {conflicts.length > 0 && (
                    <>
                      <p>
                        <strong>
                          {conflicts.length}{" "}
                          {conflicts.length === 1
                            ? "difference"
                            : "differences"}
                        </strong>{" "}
                        · Keep existing work unless checked. The map previews
                        your choices.
                      </p>
                      <label className="cart-check">
                        <input
                          type="checkbox"
                          checked={selectedChanges.size === conflicts.length}
                          onChange={(e) =>
                            chooseChanges(
                              new Set(
                                e.target.checked
                                  ? conflicts.map((_, i) => i)
                                  : [],
                              ),
                            )
                          }
                        />
                        Use all workbook changes
                      </label>
                      <div
                        className="cart-conflicts"
                        aria-label="Workbook differences"
                      >
                        {conflicts.map((text, i) => (
                          <label className="cart-check" key={i}>
                            <input
                              type="checkbox"
                              checked={selectedChanges.has(i)}
                              onChange={(e) => {
                                const next = new Set(selectedChanges);
                                if (e.target.checked) next.add(i);
                                else next.delete(i);
                                chooseChanges(next);
                              }}
                            />
                            <span>{text}</span>
                          </label>
                        ))}
                      </div>
                      <p>
                        {selectedChanges.size} selected ·{" "}
                        {conflicts.length - selectedChanges.size} kept as is
                      </p>
                    </>
                  )}
                  <DraftSites draft={upload.draft} />
                  <DraftFields draft={upload.draft} />
                  {Object.values(upload.draft.cells).some(
                    (c) => c.populationGroups,
                  ) && (
                    <details>
                      <summary>Check population by site · DM only</summary>
                      {addresses.map((k) => {
                        const cell = upload.draft.cells[k];
                        if (!cell?.populationGroups) return null;
                        return (
                          <div key={k}>
                            <strong>
                              {k} · {populationLabel(cell)}
                            </strong>
                            <PopulationGroups groups={cell.populationGroups} />
                            {groupSiteProblem(
                              cell.populationGroups,
                              cellSites(cell),
                            )}
                          </div>
                        );
                      })}
                    </details>
                  )}
                  <details>
                    <summary>Inspect changes</summary>
                    {pendingKeys.map((k) => (
                      <p key={k}>
                        {k} · {reviewLabel(draft.cells[k])} →{" "}
                        {reviewLabel(upload.draft.cells[k])}
                        {upload.draft.cells[k]?.inhabitants &&
                          " · Scouts see " + upload.draft.cells[k].inhabitants}
                      </p>
                    ))}
                  </details>
                  {upload.ignored.length > 0 && (
                    <details open>
                      <summary>
                        {upload.ignored.length} invalid rows will be skipped
                      </summary>
                      {upload.ignored.map((t) => (
                        <div key={t}>{t}</div>
                      ))}
                    </details>
                  )}
                  <button
                    className="cart-primary"
                    disabled={busy || !pendingKeys.length}
                    onClick={() => {
                      const next = {
                        ...upload.draft,
                        reference: draft.reference,
                      };
                      if (!validDraft(next)) {
                        warn(
                          "Check the map size and text. Try removing the image or shortening private notes.",
                        );
                        return;
                      }
                      change(next);
                      switchTo("edit");
                      locate(issues(upload.draft)[0] ?? active);
                    }}
                  >
                    Apply to draft
                  </button>
                  <button disabled={busy} onClick={() => stage(undefined)}>
                    Cancel import
                  </button>
                </div>
              )}
              <label>
                Reference image
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  disabled={busy}
                  onChange={(e) => {
                    file(e.target.files?.[0], true);
                    e.target.value = "";
                  }}
                />
              </label>
              {draft.reference && (
                <button
                  onClick={() => {
                    change({ ...draft, reference: undefined });
                    fade(0);
                  }}
                >
                  Remove reference
                </button>
              )}
              <p>
                Use a tightly cropped grid image. The saved copy is scaled to
                fit the hex. The original stays on your device.
              </p>
            </>
          )}
          {draft.reference &&
            !original &&
            (mode === "edit" || mode === "import") && (
              <label>
                Reference opacity · {Math.round(opacity * 100)}%
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={opacity}
                  onChange={(e) => fade(+e.target.value)}
                />
              </label>
            )}
          {preview && (
            <>
              <h2>View as a character</h2>
              <label>
                Find character or player
                <input
                  type="search"
                  autoComplete="off"
                  placeholder="Start typing a name"
                  disabled={busy}
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
              </label>
              {matches.map((p) => (
                <button
                  className="cart-result"
                  key={p.characterId}
                  disabled={busy}
                  onClick={() => showCharacter(p.characterId)}
                >
                  {p.name} · {model.owners.get(p.playerId)}
                </button>
              ))}
              {match && !matches.length && <p>No characters found.</p>}
              {selectedPc && (
                <div className="cart-card">
                  <strong>{selectedPc.name}</strong>
                  {sightline ? (
                    <p>
                      {sightline.present
                        ? "Draft with current sight and remembered details."
                        : "Away or traveling. This character cannot open the local map."}
                    </p>
                  ) : (
                    <p>Checking location…</p>
                  )}
                  <button disabled={busy} onClick={() => showCharacter(pc)}>
                    Refresh preview
                  </button>
                </div>
              )}
              {!pc && (
                <p>
                  Choose a PC to see what the draft would show at their current
                  location. No movement or discovery is recorded.
                </p>
              )}
            </>
          )}
          {mode === "review" && (
            <>
              <h2>Review {hex.id}</h2>
              <p>
                Publishing makes terrain available for scouting and DM reveals.
                Players still have fog. To share terrain, use Reveal discovery
                after publishing.
              </p>
              {networkChanged && (
                <p>
                  Route details changed · {draft.network?.routes.length ?? 0}{" "}
                  named routes · {draft.network?.exits.length ?? 0} exits ·{" "}
                  {draft.network?.crossings.length ?? 0} crossings
                </p>
              )}
              <p>
                {changed.length} changed{" "}
                {changed.length === 1 ? "cell" : "cells"} ·{" "}
                {changed.filter((k) => sight(draft.cells[k]).observable).length}{" "}
                marked observable
              </p>
              <button
                aria-pressed={original}
                onClick={() => compare(!original)}
              >
                {original ? "Show draft" : "Compare with published map"}
              </button>
              {draft.reference !== published.reference && (
                <p>Private reference changed.</p>
              )}
              {flags.length > 0 && (
                <p role="alert">
                  Resolve {flags.length} flagged cells before publishing.
                </p>
              )}
              {stale ? (
                <button
                  className="cart-primary"
                  onClick={() => {
                    if (
                      confirm(
                        "Keep this draft over the current map? Check every difference before publishing.",
                      )
                    ) {
                      rebase(false);
                      last.current = published;
                      mark(published);
                      set({ ...draft });
                      switchTo("edit");
                    }
                  }}
                >
                  Keep draft against latest map
                </button>
              ) : (
                <>
                  <p>
                    {
                      addresses
                        .flatMap((k) =>
                          discoverySites(discovery(draft.cells[k] ?? {})),
                        )
                        .filter((s) => s.mode === "mapped").length
                    }{" "}
                    sites will appear on the local map.{" "}
                    {
                      addresses.filter((k) => draft.cells[k]?.inhabitants)
                        .length
                    }{" "}
                    subhexes have inhabitants for scouts. Characters in sight
                    may observe updated details immediately. Private notes,
                    reference images and proposed sites stay hidden.
                  </p>
                  <button
                    className="cart-primary"
                    disabled={!ready || busy || !!flags.length || original}
                    onClick={() => commit("publish")}
                  >
                    Publish {hex.id}
                  </button>
                  {!ready && <p>Nothing has changed since publication.</p>}
                </>
              )}
              <div className="cart-list">
                {Array.from(new Set([...flags, ...changed])).map((k) => (
                  <button
                    key={k}
                    onClick={() => {
                      switchTo("edit");
                      locate(k);
                    }}
                  >
                    <b>
                      {k}
                      {flags.includes(k) ? " · Check" : ""}
                    </b>
                    <span>
                      {reviewLabel(published.cells[k])} →{" "}
                      {reviewLabel(draft.cells[k])}
                    </span>
                    {networkChanged &&
                      wayFacts(draft, k).map((w, i) => (
                        <small key={i}>
                          {w.label}
                          {w.destination
                            ? " → " +
                              model.hexes?.find(
                                (h) => h.hexId === w.destination,
                              )?.id
                            : ""}
                          {w.arrival && " / " + w.arrival}
                          {w.secret ? " · DM only" : ""}
                        </small>
                      ))}
                    <small>
                      {discovery(draft.cells[k] ?? {}).mode === "mapped"
                        ? "Site on map"
                        : discovery(draft.cells[k] ?? {}).mode === "passage"
                          ? "Settlement on passage"
                          : discovery(draft.cells[k] ?? {}).mode === "scout"
                            ? "Site found by scouts"
                            : draft.cells[k]?.observable
                              ? "Observable"
                              : "DM only"}
                      {draft.cells[k]?.inhabitants &&
                        " · Scouts see " + draft.cells[k].inhabitants}
                      {draft.cells[k]?.suggestion ? " · Proposed site" : ""}
                    </small>
                  </button>
                ))}
              </div>
            </>
          )}
          {mode === "discard" && (
            <>
              <h2>Discard draft for {hex.id}?</h2>
              <p>
                This removes the shared DM draft, including unpublished notes
                and changes to the reference. The published map stays in place.
              </p>
              <button
                className="cart-primary"
                disabled={busy}
                onClick={() => commit("discard")}
              >
                Discard saved draft
              </button>
            </>
          )}
          {(editing || preview) && (
            <>
              <div className="cart-selection">
                <select
                  id="cart-key"
                  aria-label="Edit subhex"
                  value={active}
                  onChange={(e) => locate(e.target.value)}
                >
                  {addresses.map((k) => (
                    <option key={k} value={k}>
                      Subhex {k}
                    </option>
                  ))}
                </select>
                <span>
                  {preview
                    ? selected?.current
                      ? "In sight"
                      : selected?.charted
                        ? "On the map"
                        : selected?.history.length
                          ? "Last known"
                          : selected?.scouted
                            ? "Scouted"
                            : "Unknown"
                    : discovery(current).mode === "mapped"
                      ? "On the map"
                      : discovery(current).mode === "passage"
                        ? "On passage"
                        : current.observable
                          ? "Observable"
                          : "DM only"}
                </span>
              </div>
              {preview ? (
                <div className="cart-read">
                  {selected?.charted && <p>{selected.charted.description}</p>}
                  {selected?.current && (
                    <>
                      <strong>{label(selected.current)}</strong>
                      <p>{selected.current.activity}</p>
                    </>
                  )}
                  {selected?.history.map((h) => (
                    <p key={h.kind}>
                      {h.description} · {h.date} · {h.source}
                    </p>
                  ))}
                </div>
              ) : (
                <>
                  {flags.includes(active) && (
                    <div role="alert" className="cart-card">
                      {current.issue ||
                        groupSiteProblem(
                          current.populationGroups,
                          cellSites(current),
                          current.taxablePopulation,
                        ) ||
                        "Add terrain, a landmark or a description before enabling activity or sight."}
                      {current.issue && (
                        <button onClick={() => patch({ issue: undefined })}>
                          Accept current cell
                        </button>
                      )}
                    </div>
                  )}
                  <p>{label(current)}</p>
                  <RouteButton
                    hexId={hexId}
                    cellKey={active}
                    draft={draft}
                    incoming={initial.incoming}
                    apply={(next) => {
                      setBrush("Select");
                      change(next);
                      tell("Route changes applied to private draft.");
                    }}
                  />
                  {wayFacts(draft, active).map((w, i) => (
                    <p key={i}>
                      {w.label}
                      {w.destination
                        ? " → " +
                          model.hexes?.find((h) => h.hexId === w.destination)
                            ?.id
                        : ""}
                      {w.arrival && " / " + w.arrival}
                      {w.secret ? " · DM only" : ""}
                    </p>
                  ))}
                  <MapSites
                    key={active}
                    focus={focus?.cell === active ? focus.site : undefined}
                    context={{
                      hexId,
                      importSheet: () => switchTo("import"),
                      cellKey: active,
                      draft,
                      apply: (next) => {
                        moveMarker("");
                        change(next);
                        tell("Place linked in the private draft.");
                      },
                    }}
                    cell={current}
                    moving={!!moving}
                    move={() => {
                      setBrush("Select");
                      if (!moving) {
                        moveMarker(active);
                        holder.current?.previousElementSibling?.scrollIntoView({
                          block: "nearest",
                        });
                      }
                    }}
                    update={(change, removed) => {
                      moveMarker("");
                      patch(change);
                      if (removed)
                        tell(
                          "Site removed. Check the separate inhabitants and description fields.",
                        );
                    }}
                  />
                  {current.suggestion && (
                    <div className="cart-card">
                      <b>Private proposal</b>
                      <p>{current.suggestion}</p>
                      {current.proposed && cellSites(current).length < 62 && (
                        <button
                          onClick={() =>
                            patch({
                              ...siteFields([
                                ...cellSites(current),
                                {
                                  landmark: current.proposed!,
                                  ruled: stronghold(current.proposed)
                                    ? false
                                    : undefined,
                                },
                              ]),
                              proposed: undefined,
                              suggestion: undefined,
                              observable: false,
                            })
                          }
                        >
                          Use {current.proposed} in draft
                        </button>
                      )}
                      <button
                        onClick={() =>
                          patch({ proposed: undefined, suggestion: undefined })
                        }
                      >
                        Dismiss proposal
                      </button>
                    </div>
                  )}
                  <label>
                    Inhabitants reported by scouts
                    <input
                      maxLength={300}
                      value={current.inhabitants ?? ""}
                      onChange={(e) => patch({ inhabitants: e.target.value })}
                    />
                  </label>
                  <label>
                    Visible description
                    <textarea
                      name="description"
                      rows={2}
                      maxLength={500}
                      placeholder="Optional name or description"
                      value={current.description ?? ""}
                      onChange={(e) => patch({ description: e.target.value })}
                    />
                  </label>
                  <label>
                    Current activity
                    <input
                      maxLength={240}
                      value={current.activity ?? ""}
                      onChange={(e) => patch({ activity: e.target.value })}
                    />
                  </label>
                  <label className="cart-check">
                    <input
                      type="checkbox"
                      checked={!!current.observable}
                      onChange={(e) => patch({ observable: e.target.checked })}
                    />{" "}
                    Observable at this position
                  </label>
                  <p>
                    Leave unchecked for fog of war. Checking this reveals
                    terrain, routes, description and activity on an exact visit.
                  </p>
                  <PopulationEditor
                    key={[
                      active,
                      current.hexPopulation,
                      current.taxablePopulation,
                    ].join("/")}
                    cell={current}
                    update={patch}
                  />
                  <label>
                    <LockKeyhole size={14} /> DM notes
                    <textarea
                      rows={2}
                      maxLength={3000}
                      value={current.notes ?? ""}
                      onChange={(e) => patch({ notes: e.target.value })}
                    />
                  </label>
                  {current.imported && (
                    <details className="cart-card">
                      <summary>Private workbook details</summary>
                      <p>{current.imported}</p>
                    </details>
                  )}
                </>
              )}
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
