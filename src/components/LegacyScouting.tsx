import { useState, useEffect, useRef } from "react";
import { postSheetAction } from "../google-sheets-api";
import {
  surveyCount,
  type LegacyAudit,
  type LegacyTerritory,
  type LegacyRecord,
  type OldReport,
} from "../../shared/legacyScouting";
import {
  eligible,
  readHistory,
  reportIdentity,
  reportKit,
  type Evidence,
  type ReviewFile,
  type DraftSummary,
} from "../app/legacyScouting";
import { landmarks, terrains } from "../../shared/knowledge";
import { unsafeSummary } from "../../shared/scoutSigns";
import type { AtlasHex } from "../app/worldAtlas";
import "./LegacyScouting.css";
import { LandDesk } from "./LandOrders";
import HoldingRegister from "./HoldingRegister";

const message = (error: unknown) =>
  error instanceof Error
    ? error.message
    : "Refresh the inventory and try again.";

export default function LegacyScouting({
  hexes,
  close,
}: {
  hexes: AtlasHex[];
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [data, set] = useState<LegacyAudit>();
  const [error, warn] = useState("");
  const [revision, reload] = useState(0);
  const [choice, choose] = useState("");
  const [notice, tell] = useState("");
  const [busy, lock] = useState(false);
  const [projects, showProjects] = useState(false);
  const [register, showRegister] = useState(false);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    let active = true;
    warn("");
    postSheetAction("world.legacy", {})
      .then((d) => {
        if (active) set(d);
      })
      .catch((e) => {
        if (active) {
          set(undefined);
          warn(message(e));
        }
      })
      .finally(() => {
        if (active) lock(false);
      });
    return () => {
      active = false;
    };
  }, [revision]);
  async function save(operation: () => Promise<unknown>, success: string) {
    if (busy) return;
    lock(true);
    warn("");
    tell("");
    try {
      await operation();
      tell(success);
      reload((n) => n + 1);
    } catch (e) {
      warn(message(e));
      lock(false);
    }
  }
  const t =
    data?.territories.find((t) => t.territoryId === choice) ??
    data?.territories[0];
  const orphaned =
    data?.rows.filter((r) => r.issue === "Unknown territory") ?? [];
  const flagged = new Set(
    data?.rows.filter((r) => r.issue).map((r) => r.territoryId),
  );
  const needsReview = (holding: LegacyTerritory) =>
    !!holding.problem ||
    !!holding.tradeRequests ||
    !!holding.materialRequests ||
    flagged.has(holding.territoryId);
  return (
    <dialog
      className="legacy-review"
      ref={dialog}
      aria-labelledby="legacy-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <header>
        <h2 id="legacy-title">Territories & scouting</h2>
        <button
          disabled={busy}
          onClick={() => {
            lock(true);
            set(undefined);
            tell("");
            reload((n) => n + 1);
          }}
        >
          Refresh
        </button>
        <button disabled={busy} onClick={close}>
          Close
        </button>
      </header>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!data && !error && <p>Checking territories and reports…</p>}
      {data && (
        <>
          <p>
            Holdings to check · {data.territories.filter(needsReview).length} of{" "}
            {data.territories.length} · Scouting missions{" "}
            {data.rows.filter((r) => r.kind === "scouting").length}
          </p>
          {orphaned.length > 0 && (
            <details>
              <summary>{orphaned.length} records without a territory</summary>
              {orphaned.map((r) => (
                <p key={r.kind + r.id}>
                  {r.kind} · {r.id} · {r.characterId} · {r.original}
                </p>
              ))}
            </details>
          )}
          {t ? (
            <>
              <label>
                Holding and character
                <select
                  disabled={busy}
                  value={t.territoryId}
                  onChange={(e) => {
                    choose(e.target.value);
                    tell("");
                    warn("");
                  }}
                >
                  {data.territories.map((o) => (
                    <option key={o.territoryId} value={o.territoryId}>
                      {o.name} · {o.npc ? "NPC management" : o.character}{" "}
                      {o.tradeRequests
                        ? " · Trade (" + o.tradeRequests + ")"
                        : needsReview(o) && !o.materialRequests
                          ? " · Check"
                          : ""}
                      {o.materialRequests
                        ? " · Materials (" + o.materialRequests + ")"
                        : ""}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="holding-open"
                type="button"
                onClick={() => showRegister(true)}
              >
                Holding record
                {t.materialRequests
                  ? " · Review materials (" + t.materialRequests + ")"
                  : ""}
                {t.tradeRequests
                  ? " · Review trade (" + t.tradeRequests + ")"
                  : ""}
              </button>
              {register && (
                <HoldingRegister
                  key={t.territoryId}
                  holdings={data.territories}
                  territoryId={t.territoryId}
                  close={() => {
                    showRegister(false);
                    reload((n) => n + 1);
                  }}
                />
              )}
              {t.controlled && t.hexId && (
                <>
                  <button
                    className="secondary-action"
                    onClick={() => showProjects(true)}
                  >
                    Land projects
                  </button>
                  {projects && (
                    <LandDesk
                      key={t.territoryId}
                      address={{
                        territoryId: t.territoryId,
                        characterId: t.characterId,
                        hexId: t.hexId,
                      }}
                      close={() => showProjects(false)}
                    />
                  )}
                </>
              )}
              <HoldingReview
                key={JSON.stringify([
                  data.campaignId,
                  t.territoryId,
                  t.characterId,
                  t.hexId,
                ])}
                campaign={data.campaignId}
                hexes={hexes}
                t={t}
                rows={data.rows.filter((r) => r.territoryId === t.territoryId)}
                busy={busy}
                save={save}
              />
            </>
          ) : (
            <p>No territories are recorded yet.</p>
          )}
        </>
      )}
    </dialog>
  );
}
type Save = (
  operation: () => Promise<unknown>,
  success: string,
) => Promise<void>;
function HoldingReview({
  campaign,
  hexes,
  t,
  rows,
  busy,
  save,
}: {
  campaign: string;
  hexes: AtlasHex[];
  t: LegacyTerritory;
  rows: LegacyRecord[];
  busy: boolean;
  save: Save;
}) {
  const code = hexes.find((h) => h.hexId === (t.hexId ?? t.candidate))?.id;
  const [search, find] = useState(code ?? "");
  const [review, confirmLink] = useState(false);
  const [file, setFile] = useState<ReviewFile>();
  const [problem, warn] = useState("");
  const [picked, pick] = useState("");
  const [filter, show] = useState("All");
  const target = hexes.find((h) => h.id === search.trim().toUpperCase());
  const counts = surveyCount(rows);
  const open = rows.filter((r) => eligible(t, r));
  const editing = open.find((r) => r.id === picked);
  const evidenceFor = (r: LegacyRecord) =>
    file?.matches.get(JSON.stringify(reportIdentity(t, r)));
  const [expanded, expand] = useState(false);
  async function upload(f: File) {
    setFile(undefined);
    warn("");
    pick("");
    try {
      if (f.size > 1024 * 1024 || !code)
        throw Error("Choose a file of 1 MB or less for a linked holding.");
      const result = readHistory(
        await f.text(),
        /\.md$/i.test(f.name),
        campaign,
        t,
        code,
        rows,
      );
      setFile(result);
    } catch (e) {
      warn(message(e));
    }
  }
  function download() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(reportKit(campaign, t, code!, rows), null, 2)], {
        type: "application/json",
      }),
    );
    const a = document.createElement("a");
    a.download = code + "-scouting.json";
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const states = [
    "All",
    "Check",
    "Opened",
    "Reviewed",
    "Snapshot",
    "Pending",
    "Failed",
    "Card",
    "Order",
    "Other",
  ];
  const filtered = rows.filter(
    (r) =>
      filter === "All" || (filter === "Check" ? !!r.issue : r.state === filter),
  );
  return (
    <>
      <p className="legacy-note">
        {t.hexId
          ? "Damocles / " +
            code +
            " · " +
            (t.npc
              ? "NPC management · " + t.cellCount + " subhexes"
              : t.controlled
                ? (t.cellCount ?? 61) + " controlled subhexes"
                : "Check authority")
          : "Unlinked · Old label " + (t.label || "unknown")}{" "}
        · Cards {t.cards} · Missions {t.missions}
        {t.problem && (
          <>
            <br />
            <b>{t.problem}</b>
          </>
        )}
      </p>
      {t.canLink && (
        <div className="legacy-link">
          <label>
            Damocles hex code
            <input
              value={search}
              maxLength={12}
              placeholder="M4"
              onChange={(e) => {
                find(e.target.value);
                confirmLink(false);
              }}
            />
          </label>
          {!review ? (
            <button
              disabled={!target?.hexId || busy}
              onClick={() => confirmLink(true)}
            >
              Review link
            </button>
          ) : (
            <>
              <p>
                Link {t.name} to {target?.id} permanently. {t.character} will
                control all 61 subhexes. Previously scouted locations visible
                when present ·{" "}
                {
                  new Set(
                    rows.filter((r) => r.awaitingLink).map((r) => r.cellKey),
                  ).size
                }
                . This leaves fog, orders and unopened reports intact.
              </p>
              <button
                disabled={busy}
                onClick={() =>
                  save(
                    () =>
                      postSheetAction("world.linkTerritory", {
                        territoryId: t.territoryId,
                        characterId: t.characterId,
                        hexId: target!.hexId!,
                        label: t.label,
                      }),
                    "Holding linked. No reports were opened.",
                  )
                }
              >
                Link to {target?.id}
              </button>
              <button disabled={busy} onClick={() => confirmLink(false)}>
                Cancel
              </button>
            </>
          )}
        </div>
      )}
      <h3>Scouting history</h3>
      <div className="legacy-counts">
        {[
          [
            counts.surveyed,
            counts.surveyed === 1 ? "scouted location" : "scouted locations",
          ],
          [
            counts.repeated,
            counts.repeated === 1 ? "repeat success" : "repeat successes",
          ],
          [counts.pending, "unopened"],
          [counts.failed, "failed"],
          [counts.manual, counts.manual === 1 ? "DM reveal" : "DM reveals"],
          [counts.issues, "to check"],
        ].map(([n, label]) => (
          <span key={label}>
            <b>{n}</b> {label}
          </span>
        ))}
      </div>
      <p>
        Previously visible cards · {counts.visible}, including any default
        center and DM reveals. Only opened successes count as scouting. This
        review leaves the original records intact.
      </p>
      {open.length > 0 && (
        <>
          <h3>
            {open.length} opened {open.length === 1 ? "report" : "reports"}{" "}
            without a snapshot
          </h3>
          <p>
            Write what {t.character} learned at the time. Today’s map may have
            changed. Saving adds a dated memory without sending mail.
          </p>
          <details className="legacy-file">
            <summary>Campaign Bot drafts and private histories</summary>
            <p>
              Give the kit to your assistant offline and load the completed JSON
              here. A territory history in Markdown can supply supporting
              evidence. Only matching records appear. Review each summary
              yourself.
            </p>
            <button onClick={download}>Download report kit</button>
            <label>
              Load drafts or evidence
              <input
                type="file"
                disabled={busy}
                accept=".json,.md"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void upload(f);
                  e.target.value = "";
                }}
              />
            </label>
            {problem && <p role="alert">{problem}</p>}
            {file && (
              <p>
                {open.filter(evidenceFor).length} matched · {file.unmatched}{" "}
                skipped. Save each reviewed memory separately.
              </p>
            )}
          </details>
          <label>
            Opened mission
            <select
              value={editing?.id ?? ""}
              disabled={busy}
              onChange={(e) => pick(e.target.value)}
            >
              <option value="">Choose a report…</option>
              {open.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.cellKey} · {r.opened} · {r.id}
                  {evidenceFor(r) ? " · Matched" : ""}
                </option>
              ))}
            </select>
          </label>
          {editing && (
            <SummaryForm
              key={JSON.stringify(reportIdentity(t, editing))}
              t={t}
              row={editing}
              evidence={evidenceFor(editing)}
              busy={busy}
              save={save}
            />
          )}
        </>
      )}
      <details
        className="legacy-records"
        onToggle={(e) => expand(e.currentTarget.open)}
      >
        <summary>Original records and exceptions ({rows.length})</summary>
        <p>
          {t.name} · {t.territoryId} · {t.character} · {t.characterId}
        </p>
        <label>
          Show
          <select value={filter} onChange={(e) => show(e.target.value)}>
            {states.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        {expanded &&
          filtered.map((r) => (
            <article key={r.kind + r.id}>
              <strong>
                {r.original || "No coordinate"}
                {r.cellKey && r.cellKey !== r.original
                  ? " → " + r.cellKey
                  : ""}{" "}
                · {r.state} {r.center ? " · Default center" : ""}
                {r.manual ? " · DM reveal" : ""}
              </strong>
              <div>
                {r.kind} · {r.id} · {r.characterId} · {r.status}{" "}
                {r.previouslyVisible ? " · Previously visible" : ""}
              </div>
              <small>
                Updated {r.updated || "unknown"}
                {r.completed ? " · Completed " + r.completed : ""}
                {r.opened ? " · Opened " + r.opened : ""}
              </small>
              {r.issue && <p>{r.issue}</p>}
              {r.reviewed && <p>{r.reviewed}</p>}
            </article>
          ))}
      </details>
    </>
  );
}

function SummaryForm({
  t,
  row,
  evidence,
  busy,
  save,
}: {
  t: LegacyTerritory;
  row: LegacyRecord;
  evidence?: Evidence;
  busy: boolean;
  save: Save;
}) {
  const [draft, set] = useState<DraftSummary>(
    evidence?.draft ?? { description: "", date: "", source: "" },
  );
  const [preview, review] = useState(false);
  const patch = (values: Partial<DraftSummary>) => {
    set({ ...draft, ...values });
    review(false);
  };
  const blocked = unsafeSummary(draft);
  const payload: OldReport = { ...reportIdentity(t, row), ...draft };
  return (
    <section className="legacy-form">
      {evidence?.citation && <p>DM evidence only · {evidence.citation}</p>}
      <label>
        Player summary
        <textarea
          maxLength={500}
          value={draft.description}
          onChange={(e) => patch({ description: e.target.value })}
        />
      </label>
      {blocked && (
        <p role="alert">
          Keep exact numbers out of scouting. Describe a dungeon as ruins. Use
          Reveal discovery for investigated details.
        </p>
      )}
      <div className="legacy-pair">
        <label>
          Campaign date
          <input
            maxLength={60}
            value={draft.date}
            onChange={(e) => patch({ date: e.target.value })}
          />
        </label>
        <label>
          Player-visible source
          <input
            maxLength={80}
            value={draft.source}
            onChange={(e) => patch({ source: e.target.value })}
          />
        </label>
        <label>
          Terrain
          <select
            value={draft.terrain ?? ""}
            onChange={(e) =>
              patch({
                terrain: (e.target.value || undefined) as OldReport["terrain"],
              })
            }
          >
            <option value="">Unknown</option>
            {terrains.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          Symbol
          <select
            value={draft.landmark ?? ""}
            onChange={(e) =>
              patch({
                landmark: (e.target.value ||
                  undefined) as OldReport["landmark"],
              })
            }
          >
            <option value="">None</option>
            {landmarks
              .filter((s) => s !== "Dungeon")
              .map((s) => (
                <option key={s}>{s}</option>
              ))}
          </select>
        </label>
      </div>
      {!preview ? (
        <button
          disabled={
            blocked ||
            !draft.description.trim() ||
            !draft.source.trim() ||
            !draft.date.trim()
          }
          onClick={() => review(true)}
        >
          Preview memory
        </button>
      ) : (
        <>
          <p>
            <b>
              {t.character} · {row.cellKey} · {draft.date} · {draft.source}
            </b>
            <br />
            {draft.description}
            <br />
            {[draft.terrain, draft.landmark].filter(Boolean).join(" · ")}
          </p>
          <button
            disabled={busy}
            onClick={() =>
              save(
                () => postSheetAction("world.legacyReport", payload),
                "Dated memory saved. No message sent.",
              )
            }
          >
            Save memory for {t.character}
          </button>
        </>
      )}
    </section>
  );
}
