import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import type {
  AccountOfPlace,
  LocalKnowledge,
  RegionalKnowledge,
} from "../../shared/knowledge";
import type { Place } from "../../shared/presence";
import type { AtlasHex } from "../app/worldAtlas";
import { postSheetAction } from "../google-sheets-api";
import type { PresenceModel } from "./WorldPresence";
import { RefereeDetails } from "./RefereeDetails";
import "./WorldKnowledge.css";
import { SettlementButtons } from "./SettlementButton";

type Props = {
  leaveSettlement?: () => void;
  openMap?: () => void;
  hex: AtlasHex;
  model: PresenceModel;
};
type View = { local?: LocalKnowledge; regional?: RegionalKnowledge };
export function WorldKnowledge(props: Props) {
  const { hex, model: m } = props;
  // Mount a fresh reader on every scope/visit change, even a return to the
  // same hex. Restricted text and pending forms never enter browser storage.
  return (
    <KnowledgePanel
      key={JSON.stringify([hex.hexId, m.scope, m.record?.version])}
      {...props}
    />
  );
}

function KnowledgePanel(props: Props) {
  const { model: m, hex } = props;
  const [expanded, setExpanded] = useState(!m.dm);
  return (
    <section aria-label="Map knowledge" className="world-knowledge">
      {m.dm && (
        <button
          className="sight-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Close" : "Manage"} details for {hex.id}
        </button>
      )}
      {expanded && <Reader {...props} />}
    </section>
  );
}

export function Reader({
  leaveSettlement,
  openMap,
  hex,
  model: m,
  renderLocal,
}: Props & {
  renderLocal?: (
    data: LocalKnowledge,
    reload: (message?: string) => void,
    notice: string,
  ) => React.ReactNode;
}) {
  const { dm, record, refresh } = m;
  const hexId = hex.hexId!,
    pc = record?.characterId,
    visit = record?.version;
  const present = record?.current?.hexId === hexId;
  const choose =
    dm && present && !record?.current?.cellKey && !record?.current?.siteId;
  const board = !!renderLocal;
  const [attempt, retry] = useState(0);
  const [view, show] = useState<View>();
  const [failed, fail] = useState(false);
  const [notice, setNotice] = useState("");
  const reload = (message = "") => {
    setNotice(message);
    retry((n) => n + 1);
  };
  useEffect(() => {
    let seq = 0;
    let timer: number | undefined;
    let expires: number | undefined;
    const clear = () => {
      seq++;
      clearTimeout(timer);
      clearTimeout(expires);
      show(undefined);
    };
    async function check() {
      const current = ++seq;
      clearTimeout(timer);
      clearTimeout(expires);
      if (document.hidden || !navigator.onLine) {
        clear();
        fail(!navigator.onLine);
        return;
      }
      // A stalled request must not leave a live view on screen forever.
      expires = window.setTimeout(() => {
        clear();
        fail(true);
      }, 10000);
      try {
        const [local, regional] = await Promise.all([
          dm || present
            ? postSheetAction("world.local", {
                hexId,
                ...(dm && board ? { previewDraft: true } : {}),
                ...(!dm || choose ? { characterId: pc, visit } : {}),
              })
            : undefined,
          pc && !board && (dm || !present)
            ? postSheetAction("world.knowledge", { hexId, characterId: pc })
            : undefined,
        ]);
        if (seq !== current) return;
        if (
          (local &&
            (local.hexId !== hexId ||
              (dm
                ? local.role !== "dm" ||
                  local.characterId !== (choose ? pc : undefined)
                : local.role !== "player" ||
                  local.characterId !== pc ||
                  local.visit !== visit))) ||
          (regional &&
            (regional.hexId !== hexId || regional.characterId !== pc))
        )
          throw Error("Map context changed");
        clearTimeout(expires);
        show({ local, regional });
        fail(false);
        timer = window.setTimeout(check, !dm && present ? 5000 : 30000);
      } catch {
        if (seq !== current) return;
        clear();
        fail(true);
        if (pc) void refresh();
      }
    }
    function recheck() {
      clear();
      fail(false);
      setNotice("");
      void check();
    }
    void check();
    window.addEventListener("online", recheck);
    window.addEventListener("offline", recheck);
    window.addEventListener("pagehide", clear);
    window.addEventListener("pageshow", recheck);
    document.addEventListener("visibilitychange", recheck);
    window.addEventListener("focus", check);
    return () => {
      clear();
      window.removeEventListener("online", recheck);
      window.removeEventListener("offline", recheck);
      window.removeEventListener("pagehide", clear);
      window.removeEventListener("pageshow", recheck);
      document.removeEventListener("visibilitychange", recheck);
      window.removeEventListener("focus", check);
    };
  }, [attempt, hexId, pc, visit, dm, present, choose, refresh, board]);

  if (failed)
    return (
      <p role="alert">
        Couldn’t verify map access.{" "}
        <button onClick={() => reload()}>Retry</button>
      </p>
    );
  if (!view) return <p role="status">Checking details…</p>;
  const { local, regional } = view;
  if (renderLocal)
    return local ? (
      renderLocal(local, reload, notice)
    ) : (
      <p role="alert">This map is unavailable.</p>
    );
  const observations = local?.role === "player" ? local.observed : [];
  const remembered: (AccountOfPlace & { place?: Place })[] =
    local?.role === "player" ? local.remembered : (regional?.accounts ?? []);
  function label(p: Place) {
    return p.cellKey
      ? "Subhex " + p.cellKey
      : p.siteId && p.siteId === hex.siteId
        ? hex.name
        : "Hex " + hex.id;
  }
  return (
    <>
      {local && (
        <SettlementButtons
          leave={leaveSettlement}
          local={local}
          code={hex.id}
        />
      )}
      {local?.role === "player" && openMap && (
        <div className="regional-explore">
          {!local.mapped ? (
            <Explore
              key={local.visit}
              data={local}
              code={hex.id}
              reload={reload}
            />
          ) : (
            <button className="atlas-open" onClick={openMap}>
              Explore hex
            </button>
          )}
        </div>
      )}
      {dm && (
        <details className="regional-reports" open={dm}>
          <summary>
            Local details
            {remembered.length ? " · " + remembered.length : ""}
          </summary>
          <div className="where-head">
            <h3>
              {dm ? "Local details" : present ? "In sight" : "Last known"}
            </h3>
            <button aria-label="Refresh map details" onClick={() => reload()}>
              <RefreshCw size={16} />
            </button>
          </div>
          {notice && <p role="status">{notice}</p>}
          {local?.role === "dm" && (
            <RefereeDetails
              hex={hex}
              model={m}
              facts={local.facts}
              reload={reload}
            />
          )}
          {observations.map((o) => (
            <div key={JSON.stringify(o.place)} className="sight-current">
              <strong>{label(o.place)}</strong>
              <p>{o.description}</p>
              {o.activity && (
                <p className="sight-activity">
                  <b>Now</b> · {o.activity}
                </p>
              )}
            </div>
          ))}
          {local?.role === "player" &&
            local.charted?.map((c) => (
              <p key={c.place.cellKey}>
                {label(c.place)} · {c.description}
              </p>
            ))}
          {!dm &&
            !observations.length &&
            !(
              local?.role === "player" &&
              (local.settlements?.length || local.circle)
            ) &&
            !(local?.role === "player" && local.charted?.length) &&
            present && (
              <p>
                {record?.current?.cellKey || record?.current?.siteId
                  ? "No visible details recorded here."
                  : "Your DM chooses what you can see until you have an exact position."}
              </p>
            )}
          {remembered.length > 0 ? (
            <div className="sight-history">
              {dm || present ? (
                <h3>{dm ? m.pc?.name + " · Last known" : "Last known"}</h3>
              ) : null}
              {remembered.map((a, i) => (
                <div key={i} className="sight-memory">
                  {a.place && <strong>{label(a.place)}</strong>}
                  <p>{a.description}</p>
                  <small>
                    {[a.level, a.source, a.date].filter(Boolean).join(" · ")}
                  </small>
                </div>
              ))}
            </div>
          ) : (
            !dm && !present && <p>No reports or observations for this hex.</p>
          )}
        </details>
      )}
    </>
  );
}
function Explore({
  data,
  code,
  reload,
}: {
  data: Extract<LocalKnowledge, { role: "player" }>;
  code: string;
  reload: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const [sent, setSent] = useState(false);
  async function request() {
    if (busy) return;
    setBusy(true);
    fail("");
    try {
      const result = await postSheetAction("world.explore", {
        hexId: data.hexId,
        characterId: data.characterId,
        visit: data.visit,
      });
      if (result.characterId !== data.characterId)
        throw Error("Refresh the map to check your request.");
      setSent(true);
      reload();
    } catch (e) {
      fail(
        e instanceof Error
          ? e.message
          : "Couldn’t request details. Refresh and try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="explore-request">
      <p>The DM hasn’t finalized {code} yet.</p>
      {sent || data.requested ? (
        <p role="status">Local map requested from the DM.</p>
      ) : (
        <>
          <button
            className="atlas-open"
            disabled={busy}
            onClick={() => void request()}
          >
            {busy ? "Requesting…" : "Request hex details from DM"}
          </button>
          {error && <p role="alert">{error}</p>}
        </>
      )}
    </section>
  );
}
