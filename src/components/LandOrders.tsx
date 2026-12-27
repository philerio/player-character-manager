import { describeDeposit } from "../../shared/mining";
import { MineStatus } from "./MineAccounts";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  areaUnits,
  asFields,
  fieldsPerCell,
  type OrchardPolicy,
  defaultOrchardPolicy,
  orchardPolicies,
} from "../../shared/capacity";
import { PlantingPreview } from "./OrchardPlan";
import {
  ArrowLeft,
  ChevronRight,
  X,
  Plus,
  Minus,
  Trees,
  Hammer,
  Pickaxe,
  Wheat,
  Castle,
  ScrollText,
} from "lucide-react";
import { postSheetAction } from "../google-sheets-api";
import { timeLockMessage } from "../../shared/availability";
import { deadlineLabel } from "../../shared/worldClock";
import { terrains, type ScoutUnit } from "../../shared/knowledge";
import type { PropertyMap } from "../../shared/legacyScouting";
import {
  availableArea,
  parcelWork,
  catalog,
  categories,
  crewSize,
  defaultWorkRates,
  remainingWork,
  scalesWithArea,
  workBudget,
  workDay,
  workDuration,
  type LandBoard,
  type WorkRates,
  restriction,
  serviceLabel,
  staffed,
  statusLabel,
  usesSpace,
  type ProjectKind,
  type LandAddress,
  type Project,
  type Effects,
  type LandCommand,
  type Service,
} from "../../shared/land";
import "./LandOrders.css";

type Order = LandCommand["order"];
type Send = (o: Order) => void;
const ongoing = (p: Project) =>
  !["done", "denied", "cancelled"].includes(p.status);
const signed = (n: number) => (n > 0 ? "+" + n : String(n));
const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "Check the property and try again.";
function address({ characterId, territoryId, hexId }: LandAddress) {
  return { characterId, territoryId, hexId };
}
function confirmation(order: Order) {
  switch (order.op) {
    case "create":
      return order.kind === "custom"
        ? "Request sent. Follow the discussion here or in Active chats."
        : "Order received. Work has started.";
    case "complete":
      return "Completion confirmed and notice sent.";
    case "rates":
      return "Work times saved for new orders.";
    case "duration":
      return order.workerDays === null
        ? "Manual progress enabled."
        : "Project duration updated.";
    case "pause":
      return "Work paused. Crew released.";
    case "resume":
      return "Work resumed.";
    case "cancel":
      return "Order cancelled.";
    default:
      return "Saved.";
  }
}
export function useOrder(
  data: PropertyMap | undefined,
  after: (msg: string) => void,
) {
  const [busy, lock] = useState(false),
    [error, warn] = useState("");
  const last = useRef<{ key: string; id: string } | undefined>(undefined),
    running = useRef(false);
  async function send(order: Order) {
    if (!data || running.current) return;
    const payload = { ...address(data), revision: data.land.revision, order };
    const key = JSON.stringify(payload);
    if (last.current?.key !== key)
      last.current = { key, id: crypto.randomUUID() };
    running.current = true;
    lock(true);
    warn("");
    try {
      await postSheetAction("world.order", {
        ...payload,
        commandId: last.current.id,
      });
      last.current = undefined;
      if (
        (order.op === "create" && order.kind === "custom") ||
        order.op === "cancel"
      )
        window.dispatchEvent(new Event("pcm-chat-refresh"));
      after(confirmation(order));
    } catch (e) {
      warn(errorText(e));
    } finally {
      running.current = false;
      lock(false);
    }
  }
  return { send, busy, error, clear: () => warn("") };
}
function Dialog({
  title,
  children,
  close,
  busy,
  error,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  busy: boolean;
  error: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      className="land-dialog"
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button aria-label="Close land orders" disabled={busy} onClick={close}>
          <X size={20} />
        </button>
      </header>
      <fieldset disabled={busy}>{children}</fieldset>
      {error && (
        <p className="land-error" role="alert">
          {error}
        </p>
      )}
      {busy && <p role="status">Saving…</p>}
    </dialog>
  );
}
function Results({ effects: e }: { effects?: Effects }) {
  return e ? (
    <ul className="land-effects">
      {[e.military, e.economy].map(
        (m, i) =>
          m && (
            <li key={i}>
              {m.label} {signed(m.value)}
              {m.percent ? "%" : ""}
            </li>
          ),
      )}
      {e.treasury && (
        <li>
          Treasury {signed(e.treasury.delta)} {e.treasury.coin}
        </li>
      )}
      {e.troops && (
        <li>
          {e.troops.type} {signed(e.troops.delta)}
        </li>
      )}
    </ul>
  ) : null;
}
function workDate(board: LandBoard, at: number) {
  return deadlineLabel(board.calendar, at);
}
function span(ms: number) {
  const minutes = Math.ceil(ms / 60000);
  const days = Math.floor(minutes / 1440),
    hours = Math.floor((minutes % 1440) / 60);
  return (
    [
      days ? days + "d" : "",
      hours ? hours + "h" : "",
      minutes % 60 ? (minutes % 60) + "m" : "",
    ]
      .filter(Boolean)
      .join(" ") || "0m"
  );
}
function useOrderUpdates(data: PropertyMap | undefined, refresh: () => void) {
  useEffect(() => {
    const update = (event: Event) => {
      if (
        data?.land.projects.some(
          (p) =>
            p.id === (event as CustomEvent<string>).detail &&
            p.discussion &&
            p.status === "requested",
        )
      )
        refresh();
    };
    window.addEventListener("pcm-order-updated", update);
    return () => window.removeEventListener("pcm-order-updated", update);
  }, [data, refresh]);
}
function Discussion({ p, characterId }: { p: Project; characterId: string }) {
  if (!p.discussion) return null;
  return (
    <div className="land-progress">
      <b>
        {p.status === "done"
          ? "Written ruling"
          : p.status === "requested"
            ? "Pending ruling"
            : "Cancelled"}
      </b>
      <blockquote>{p.request}</blockquote>
      {p.result && <p>{p.result}</p>}
      <button
        type="button"
        className="land-link"
        onClick={() =>
          window.dispatchEvent(
            new CustomEvent("pcm-open-chat", {
              detail: { characterId, thread: p.discussion },
            }),
          )
        }
      >
        {p.status === "done" ? "View ruling" : "Open discussion"}
      </button>
    </div>
  );
}
function Progress({ p, board: b }: { p: Project; board: LandBoard }) {
  const meter = staffed(p) || p.status === "review" || p.status === "paused";
  const due =
    p.status === "active" && b.heldAt == null ? p.timer?.due : undefined;
  return (
    <div className="land-progress">
      <div>
        <b>{statusLabel[p.status]}</b>
        {meter && <span>{p.progress}%</span>}
      </div>
      {meter && <progress max="100" value={p.progress} />}
      <small>
        {[
          p.area === 100
            ? "Whole subhex"
            : p.area && scalesWithArea(p.kind)
              ? p.area + "% of subhex"
              : "",
          staffed(p) && p.workers
            ? p.workers + (p.workers === 1 ? " laborer" : " laborers")
            : "",
          ...(staffed(p)
            ? p.allocations.map((a) => a.men + " " + a.forceName)
            : []),
        ]
          .filter(Boolean)
          .join(" · ")}
      </small>
      {due ? (
        <small>Ready for review {workDate(b, due)}</small>
      ) : p.status === "review" ? (
        <small>Crew released. The DM will confirm the result.</small>
      ) : p.status === "paused" ? (
        <small>Crew released. Land reserved.</small>
      ) : p.status === "active" ? (
        <small>DM records progress manually.</small>
      ) : null}
      <details className="land-dates">
        <summary>Order details</summary>
        {p.request && !b.chance && <p>{p.request}</p>}
        <small>
          {p.started === p.opened
            ? "Issued, received and started"
            : "Issued and received"}{" "}
          {workDate(b, p.opened)}
        </small>
        {p.started && p.started !== p.opened && (
          <small>Started {workDate(b, p.started)}</small>
        )}
        {p.readyAt && <small>Ready for review {workDate(b, p.readyAt)}</small>}
        {p.closedAt && (
          <small>
            {statusLabel[p.status]} {workDate(b, p.closedAt)}
          </small>
        )}
        {p.timer && (
          <small>{p.timer.total / workDay} worker-days in total</small>
        )}
      </details>
      {p.result && <p>{p.result}</p>}
      {p.reason && <p>{p.reason}</p>}
      <Results effects={p.effects} />
    </div>
  );
}

function Crew({
  data,
  p,
  workers,
  change,
  units,
  assign,
}: {
  data: PropertyMap;
  p?: Project;
  workers: number;
  change: (n: number) => void;
  units: ScoutUnit[];
  assign: (u: ScoutUnit[]) => void;
}) {
  const b = data.land;
  const available = freeLabor(b, p?.id);
  return (
    <section>
      <div className="crew-selector">
        <div>
          <b>Workers</b>
          <small>
            {Math.max(0, available - workers).toLocaleString()} of{" "}
            {available.toLocaleString()} remaining
          </small>
        </div>
        <div className="crew-stepper">
          <button
            type="button"
            aria-label="Remove worker"
            disabled={workers <= 0}
            onClick={() => change(workers - 1)}
          >
            <Minus size={17} />
          </button>
          <input
            name="workers"
            aria-label="Workers"
            inputMode="numeric"
            type="number"
            min={0}
            max={Math.max(0, available)}
            value={workers || ""}
            placeholder="0"
            onChange={(e) => change(Number(e.target.value))}
          />
          <button
            type="button"
            aria-label="Add worker"
            disabled={workers >= available}
            onClick={() => change(workers + 1)}
          >
            <Plus size={17} />
          </button>
        </div>
      </div>
      {!!b.forces.length && (
        <details>
          <summary>Assign soldiers</summary>
          {b.forces.flatMap((f) =>
            f.groups.map((g, i) => {
              const key = (a: ScoutUnit) =>
                a.retainerId === f.id &&
                a.rosterGroupId === g.group &&
                a.soldierType === g.type;
              const max =
                g.free +
                (p && staffed(p) ? (p.allocations.find(key)?.men ?? 0) : 0);
              return (
                <label key={f.id + i}>
                  {f.name} · {g.type}
                  <small>
                    {serviceLabel[f.service]} · {max} available in squads of ten
                  </small>
                  <input
                    type="number"
                    disabled={!max}
                    min={0}
                    max={max}
                    step={10}
                    placeholder="0"
                    value={units.find(key)?.men ?? ""}
                    onChange={(e) => {
                      const other = units.filter((a) => !key(a)),
                        men = Number(e.target.value);
                      if (men)
                        other.push({
                          retainerId: f.id,
                          rosterGroupId: g.group,
                          forceName: f.name,
                          soldierType: g.type,
                          men,
                        });
                      assign(other);
                    }}
                  />
                </label>
              );
            }),
          )}
        </details>
      )}
      {available <= 0 &&
        !b.forces.some((f) => f.groups.some((g) => g.free)) && (
          <p>
            No free crew recorded. You can send a specific request to the DM.
          </p>
        )}
    </section>
  );
}
function freeLabor(b: LandBoard, except?: string) {
  return Math.max(
    0,
    b.labor -
      b.reserved -
      b.projects
        .filter((j) => staffed(j) && j.id !== except)
        .reduce((n, j) => n + j.workers, 0),
  );
}

function WorkIcon({ kind }: { kind: ProjectKind }) {
  const Icon =
    kind === "custom"
      ? ScrollText
      : kind === "mine" || kind === "prospect"
        ? Pickaxe
        : kind === "timber" || kind === "clear" || kind === "scrub"
          ? Trees
          : scalesWithArea(kind)
            ? Wheat
            : Hammer;
  return <Icon size={18} aria-hidden />;
}
function AvailableOrders({
  data,
  cell,
  choose,
}: {
  data: PropertyMap;
  cell: string;
  choose: (kind: ProjectKind) => void;
}) {
  const ground = data.memories.find(
    (m) => m.cellKey === cell && m.terrain,
  )?.terrain;
  const occupied = parcelWork(data.land, cell);
  const blocked = (k: ProjectKind) =>
    restriction(
      k,
      ground,
      occupied,
      data.land.farms.includes(cell),
      data.land.mappedFields?.includes(cell),
    );
  const work = [...categories["Land and farming"], ...categories.Minerals];
  const structures = categories.Construction;
  const builds = structures.filter((k) => !blocked(k));
  const choice = (k: ProjectKind) => (
    <button
      type="button"
      key={k}
      className="land-choice"
      onClick={() => choose(k)}
    >
      <WorkIcon kind={k} />
      {k === "custom" ? "Request other work" : catalog[k]}{" "}
      <ChevronRight size={17} aria-hidden />
    </button>
  );
  return (
    <section className="land-options" aria-label={"Orders for hex " + cell}>
      <header>
        <h3>Available orders</h3>
        <span>{freeLabor(data.land).toLocaleString()} workers free</span>
      </header>
      {data.land.mappedFields?.includes(cell) && (
        <p className="land-prerequisite">
          Established farmland · {fieldsPerCell} fields
        </p>
      )}
      {work.filter((k) => !blocked(k)).map(choice)}
      {builds.length > 0 && (
        <details className="land-build">
          <summary>
            <Castle size={18} aria-hidden />
            Build structure <ChevronRight size={17} aria-hidden />
          </summary>
          {builds.map(choice)}
        </details>
      )}
      {choice("custom")}
      {blocked("field") === "Clear more ground first." && (
        <p className="land-prerequisite">
          Clear ground first for fields, pasture and orchards.
        </p>
      )}
      <details className="land-requirements">
        <summary>All orders and requirements</summary>
        {Object.entries(categories).map(([group, keys]) => (
          <section key={group}>
            <h4>{group}</h4>
            {keys.map((k) => {
              const reason = blocked(k);
              return reason ? (
                <div className="land-reason" key={k}>
                  <span>{catalog[k]}</span>
                  <small>{reason}</small>
                </div>
              ) : (
                choice(k)
              );
            })}
          </section>
        ))}
      </details>
    </section>
  );
}

function OrderForm({
  kind,
  data,
  cell,
  project: p,
  send,
}: {
  data: PropertyMap;
  cell: string;
  project?: Project;
  kind: ProjectKind;
  send: Send;
}) {
  const occupied = parcelWork(data.land, cell),
    ground = data.memories.find(
      (m) => m.cellKey === cell && m.terrain,
    )?.terrain;
  const [workers, change] = useState(
      p?.workers ??
        (kind === "custom" ? 0 : Math.min(50, freeLabor(data.land))),
    ),
    [units, assign] = useState<ScoutUnit[]>(p?.allocations ?? []);
  const available = availableArea(kind, ground, occupied);
  const [policy, choosePolicy] = useState<OrchardPolicy>(defaultOrchardPolicy);
  const [area] = useState(() =>
    scalesWithArea(kind) || kind === "timber"
      ? available
      : Math.min(10, available),
  );
  const [review, confirm] = useState<{
    revision: number;
    rates: number;
    request: string;
    title: string;
  }>();
  const stale =
    review &&
    (review.revision !== data.land.revision ||
      review.rates !== data.land.rateVersion);
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const pane = heading.current?.closest<HTMLElement>(".property-info");
    if (pane) {
      pane.scrollTop = 0;
      if (window.matchMedia("(max-width:800px)").matches)
        pane.closest(".property-layout")?.scrollIntoView({ block: "start" });
    }
    heading.current?.focus({ preventScroll: true });
  }, [!!review]);
  const custom = kind === "custom";
  const people = crewSize(workers, units);
  const budget = p
    ? p.timer
      ? remainingWork(p.timer, data.land.asOf)
      : 0
    : kind === "custom"
      ? 0
      : workBudget(data.land.rates, kind, area);
  const duration =
    budget > 0 &&
    Number.isSafeInteger(budget) &&
    Number.isSafeInteger(people) &&
    people > 0 &&
    (p ||
      !usesSpace(kind) ||
      (Number.isInteger(area) &&
        area > 0 &&
        area <= availableArea(kind, ground, occupied)))
      ? workDuration(budget, people)
      : 0;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!review) {
          const fields = new FormData(e.currentTarget);
          confirm({
            revision: data.land.revision,
            rates: data.land.rateVersion,
            title: String(fields.get("title") ?? ""),
            request: String(fields.get("request") ?? ""),
          });
          return;
        }
        if (stale) return;
        if (p)
          return send({ op: "crew", id: p.id, workers, allocations: units });
        send({
          op: "create",
          rateVersion: data.land.rateVersion,
          kind,
          cell,
          area: usesSpace(kind) ? area : 0,
          ...(kind === "orchard" ? { orchardPolicy: policy } : {}),
          title: review.title,
          request: review.request,
          workers,
          allocations: units,
        });
      }}
    >
      <h3 ref={heading} tabIndex={-1} className="land-entry-title">
        {review
          ? "Confirm order"
          : p
            ? "Manage crew"
            : custom
              ? "Request other work"
              : catalog[kind]}
      </h3>
      {review && (
        <>
          <p className="order-confirm">
            <WorkIcon kind={kind} />
            <strong>{p?.title || review.title || catalog[kind]}</strong>
            {!p && ["field", "pasture", "orchard"].includes(kind) && (
              <span>{asFields(areaUnits(area))} fields</span>
            )}
          </p>
          {!custom && (
            <div className="order-stat">
              <span>Workers</span>
              <b>{workers}</b>
            </div>
          )}
          {units.map((u, i) => (
            <div key={i} className="order-stat">
              <span>
                {u.forceName} · {u.soldierType}
              </span>
              <b>{u.men}</b>
            </div>
          ))}
          {kind === "orchard" && !p && <p>{orchardPolicies[policy]}</p>}
          {review.request && <p className="order-text">{review.request}</p>}
        </>
      )}
      <div hidden={!!review}>
        {!p && custom && (
          <label>
            Project name
            <input name="title" maxLength={80} required />
          </label>
        )}
        {!p &&
          ["field", "pasture", "orchard"].includes(kind) &&
          Number.isInteger(area) &&
          area > 0 &&
          area <= availableArea(kind, ground, occupied) && (
            <p>
              {asFields(areaUnits(area))} fields across{" "}
              {area === 100 ? "this subhex" : "the remaining available land"}
            </p>
          )}
        {!p &&
          kind === "orchard" &&
          Number.isInteger(area) &&
          area > 0 &&
          area <= available && (
            <PlantingPreview
              address={address(data)}
              area={area}
              policy={policy}
              choose={choosePolicy}
            />
          )}
        {!p && kind === "prospect" && (
          <p>
            One attempt counts when the DM confirms completion. A subhex can be
            surveyed up to three times.
          </p>
        )}
        {(!custom || p) && (
          <Crew {...{ data, p, workers, change, units, assign }} />
        )}
        {!p && (
          <details open={custom || undefined} className="order-instructions">
            <summary>{custom ? "Project details" : "Add instructions"}</summary>
            <label>
              {custom
                ? "What would you like the DM to consider?"
                : "Instructions (optional)"}
              <textarea
                name="request"
                rows={3}
                required={custom}
                maxLength={1000}
              />
            </label>
          </details>
        )}
      </div>
      {duration > 0 && (
        <div className="order-stat">
          <span>Duration</span>
          <b>
            {duration % workDay === 0
              ? duration / workDay + (duration === workDay ? " day" : " days")
              : span(duration)}
          </b>
        </div>
      )}
      {review && duration > 0 && (
        <p>
          Ready for review around{" "}
          {workDate(data.land, data.land.asOf + duration)}.
        </p>
      )}
      {review && (
        <p>
          {custom && !p
            ? "The DM will discuss this request with you. Record costs and sheet changes yourself."
            : p
              ? "The new crew takes over immediately."
              : "Work starts immediately. The DM confirms completion."}
        </p>
      )}
      {stale && (
        <p role="alert">
          The holding changed. Edit and review this order again.
        </p>
      )}
      <button
        className="land-primary"
        disabled={
          stale ||
          ((!custom || p !== undefined) && !workers && !units.length) ||
          (!p && usesSpace(kind) && area > available)
        }
      >
        {!review
          ? "Review order"
          : p
            ? p.status === "paused"
              ? "Reassign and resume"
              : "Save crew"
            : custom
              ? "Send request"
              : "Submit order"}
      </button>
      {review && (
        <button
          className="land-link edit-order"
          type="button"
          onClick={() => confirm(undefined)}
        >
          Edit
        </button>
      )}
    </form>
  );
}
export function LandPanel({
  data,
  cell,
  refresh,
}: {
  data: PropertyMap;
  cell: string;
  refresh: () => void;
}) {
  const [editing, edit] = useState<string>(),
    [msg, tell] = useState("");
  const [cancel, ask] = useState<string>();
  const [kind, choose] = useState<ProjectKind>();
  const { send, busy, error, clear } = useOrder(data, (m) => {
    tell(m);
    choose(undefined);
    edit(undefined);
    ask(undefined);
    refresh();
  });
  useOrderUpdates(data, refresh);
  const work = data.land.projects.filter((p) => p.cell === cell),
    current = work.filter(ongoing),
    past = work.filter((p) => !ongoing(p));
  const crew = current.find(
    (p) => p.id === editing && (p.status === "active" || p.status === "paused"),
  );
  const lock = data.land.heldAt != null || data.land.timeLock;
  useEffect(() => {
    if (lock) {
      choose(undefined);
      edit(undefined);
      ask(undefined);
      tell("");
    }
  }, [lock]);
  const doneSurveys = past.filter(
    (p) => p.kind === "prospect" && p.status === "done",
  );
  const vein = doneSurveys.find((p) => p.vein);
  const mine = past.find((p) => p.kind === "mine" && p.status === "done");
  const panel = useRef<HTMLElement>(null);
  const finishedEditing = useRef(false);
  useLayoutEffect(() => {
    if (finishedEditing.current && !crew && !kind) {
      const root = panel.current;
      const pane = root?.closest<HTMLElement>(".property-info, .local-sheet");
      if (root && pane) {
        pane.scrollTop = 0;
        root.focus({ preventScroll: true });
      }
    }
    finishedEditing.current = !!(crew || kind);
  }, [!!crew, kind]);
  if (!data.cells.includes(cell)) return null;
  const back = () => {
    edit(undefined);
    choose(undefined);
    ask(undefined);
    clear();
  };
  const selected = crew?.kind ?? kind;
  if (!lock && selected)
    return (
      <section className="land-panel land-entry">
        <fieldset disabled={busy}>
          <button className="land-link" type="button" onClick={back}>
            <ArrowLeft size={16} /> Available orders
          </button>
          <OrderForm
            data={data}
            cell={cell}
            project={crew}
            kind={selected}
            send={send}
          />
        </fieldset>
        {error && (
          <p role="alert" className="land-error">
            {error}
          </p>
        )}
        {busy && <p role="status">Saving…</p>}
      </section>
    );
  return (
    <section className="land-panel" ref={panel} tabIndex={-1}>
      {mine && (
        <p>
          <b>Mine</b>{" "}
          <MineStatus
            held={data.land.heldAt != null}
            report={mine.mining?.engineer ? mine.mining : undefined}
          />{" "}
          {data.land.heldAt == null &&
            (!mine.mining?.engineer
              ? "Hire an engineer-miner in Monthly accounts."
              : mine.mining.miners
                ? mine.mining.miners + " miners"
                : "Engineer retained on payroll. Restart or dismiss in Monthly accounts.")}
        </p>
      )}
      {doneSurveys.length > 0 && (
        <p>
          {vein
            ? vein.deposit
              ? describeDeposit(vein.deposit)
              : "Known ore vein"
            : doneSurveys.length + " of 3 ore surveys completed"}
        </p>
      )}
      {lock && (
        <p role="status">
          {lock === true
            ? "On hold until the DM finishes setup."
            : timeLockMessage(lock)}
        </p>
      )}
      {msg && <small role="status">{msg}</small>}
      {!editing && error && <p role="alert">{error}</p>}
      {current.map((p) => (
        <article key={p.id}>
          <h3>{p.title}</h3>
          {p.discussion ? (
            <Discussion p={p} characterId={data.characterId} />
          ) : (
            <Progress p={p} board={data.land} />
          )}
          {!lock && p.status !== "review" && (
            <div className="land-row">
              {p.status === "active" && (
                <>
                  <button onClick={() => edit(p.id)} disabled={busy}>
                    Manage crew
                  </button>
                  <button
                    onClick={() => send({ op: "pause", id: p.id })}
                    disabled={busy}
                  >
                    Pause
                  </button>
                </>
              )}
              {p.status === "paused" && (
                <>
                  <button
                    disabled={busy}
                    onClick={() => send({ op: "resume", id: p.id })}
                  >
                    Resume
                  </button>
                  <button disabled={busy} onClick={() => edit(p.id)}>
                    Manage crew
                  </button>
                </>
              )}
              <button disabled={busy} onClick={() => ask(p.id)}>
                Cancel
              </button>
            </div>
          )}
          {!lock && cancel === p.id && (
            <div className="land-row">
              {p.discussion
                ? "Cancel this order and end its discussion?"
                : "Release the crew and end this order?"}
              <button
                onClick={() => send({ op: "cancel", id: p.id })}
                disabled={busy}
              >
                Yes, cancel
              </button>
              <button onClick={() => ask(undefined)}>Keep</button>
            </div>
          )}
        </article>
      ))}
      {!lock && (
        <fieldset disabled={busy}>
          <AvailableOrders
            data={data}
            cell={cell}
            choose={(k) => {
              back();
              tell("");
              choose(k);
            }}
          />
        </fieldset>
      )}
      {past.length > 0 && (
        <details>
          <summary>Project history ({past.length})</summary>
          {past.map((p) => (
            <article key={p.id}>
              <strong>{p.title}</strong>
              {p.discussion ? (
                <Discussion p={p} characterId={data.characterId} />
              ) : (
                <Progress p={p} board={data.land} />
              )}
            </article>
          ))}
        </details>
      )}
    </section>
  );
}
function Review({
  data,
  p,
  send,
}: {
  data: PropertyMap;
  p: Project;
  send: Send;
}) {
  const [note, write] = useState(p.note ?? ""),
    [reason, reply] = useState("");
  const [preview, show] = useState<Order>();
  const b = data.land;
  function review(form: HTMLFormElement) {
    const fields = new FormData(form),
      value = (name: string) => String(fields.get(name) ?? "");
    const effects: Effects = {};
    for (const key of ["military", "economy"] as const) {
      if (value(key + "Value"))
        effects[key] = {
          label: value(key),
          value: Number(value(key + "Value")),
          percent: value(key + "Unit") === "%",
        };
    }
    const delta = Number(value("coins"));
    if (delta && b.treasuryRevision !== undefined)
      effects.treasury = {
        coin: value("coin") as "gp",
        delta,
        revision: b.treasuryRevision,
      };
    const men = Number(value("troops"));
    if (men) {
      const [i, j] = value("group").split(":").map(Number);
      const force = b.forces[i],
        g = force.groups[j];
      effects.troops = {
        force: force.id,
        index: j,
        before: g.men,
        type: g.type,
        delta: men,
      };
    }
    show({
      op: "complete",
      id: p.id,
      reason,
      note,
      effects,
      setting: b.setting!,
    });
  }
  const [progress, set] = useState(p.progress);
  if (p.discussion)
    return (
      <section>
        <h3>
          {p.cell} · {p.title}
        </h3>
        <Discussion p={p} characterId={data.characterId} />
        <p>
          Write your ruling in the discussion. The player records any costs and
          changes manually.
        </p>
      </section>
    );
  return (
    <section>
      <h3>
        {p.cell} · {p.title}
      </h3>
      {p.request && <blockquote>{p.request}</blockquote>}
      <Progress p={p} board={data.land} />
      {p.roll !== undefined && (
        <p>
          Private roll · {p.roll} against {p.chance}%
        </p>
      )}
      <div hidden={!!preview}>
        <label>
          Private DM note
          <textarea
            maxLength={2000}
            rows={2}
            value={note}
            onChange={(e) => write(e.target.value)}
          />
        </label>
        <button
          className="land-link"
          disabled={note === (p.note ?? "")}
          onClick={() => send({ op: "note", id: p.id, note })}
        >
          Save note only
        </button>
        {b.heldAt != null && (
          <p>
            Timed work and project decisions are paused. Activate the holding in
            its holding record to resume.
          </p>
        )}
        {b.heldAt == null && (staffed(p) || p.status === "review") && (
          <div className="land-controls">
            <label>
              Progress (%)
              <input
                type="number"
                min={0}
                max={100}
                value={Number.isNaN(progress) ? "" : progress}
                onChange={(e) => set(e.target.valueAsNumber)}
              />
            </label>
            <button
              className="land-link"
              disabled={!Number.isInteger(progress) || progress === p.progress}
              onClick={() => send({ op: "progress", id: p.id, progress, note })}
            >
              Save progress
            </button>
            <small>
              {p.status === "review"
                ? "Lowering progress pauses the work until a crew is assigned again."
                : "At 100% the crew is free. Review the result before notifying the player."}
            </small>
          </div>
        )}
        {b.heldAt == null && (staffed(p) || p.status === "paused") && (
          <ProjectDuration p={p} send={send} />
        )}
        {b.heldAt == null &&
          (p.status === "requested" || p.status === "review") && (
            <>
              <label>
                Message to player
                <textarea
                  rows={2}
                  placeholder="Reason or instructions"
                  maxLength={500}
                  value={reason}
                  onChange={(e) => reply(e.target.value)}
                />
              </label>
              {p.status === "requested" ? (
                <div className="land-row">
                  <button
                    className="land-primary"
                    onClick={() =>
                      show({ op: "approve", id: p.id, reason, note })
                    }
                  >
                    Approve request
                  </button>
                  <button
                    disabled={!reason.trim()}
                    onClick={() => show({ op: "deny", id: p.id, reason, note })}
                  >
                    Deny with reason
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    review(e.currentTarget);
                  }}
                >
                  <details className="land-effects-form">
                    <summary>Optional adjustments</summary>
                    <p>
                      Modifiers stay on this project for future rules. Coin and
                      troop changes apply immediately on confirmation.
                    </p>
                    {(["military", "economy"] as const).map((key) => (
                      <div className="land-modifier" key={key}>
                        <label>
                          {key === "military" ? "Military" : "Economy"}
                          <input
                            name={key}
                            placeholder={
                              key === "military" ? "Defense" : "Farm output"
                            }
                            maxLength={70}
                          />
                        </label>
                        <label>
                          Change
                          <input
                            type="number"
                            name={key + "Value"}
                            placeholder="±"
                          />
                        </label>
                        <label>
                          Units
                          <select name={key + "Unit"}>
                            <option>Points</option>
                            <option>%</option>
                          </select>
                        </label>
                      </div>
                    ))}
                    {b.treasuryRevision !== undefined && (
                      <div className="land-modifier">
                        <label>
                          Treasury change
                          <input
                            name="coins"
                            type="number"
                            placeholder="± coins"
                          />
                        </label>
                        <label>
                          Coin
                          <select name="coin">
                            {["gp", "pp", "sp", "cp"].map((c) => (
                              <option key={c}>{c}</option>
                            ))}
                          </select>
                        </label>
                      </div>
                    )}
                    {b.forces.some((f) => f.groups.length > 0) && (
                      <div className="land-modifier">
                        <label>
                          Existing force
                          <select name="group">
                            {b.forces.flatMap((f, i) =>
                              f.groups.map((g, j) => (
                                <option key={i + ":" + j} value={i + ":" + j}>
                                  {f.name} · {g.type} ({g.men})
                                </option>
                              )),
                            )}
                          </select>
                        </label>
                        <label>
                          Troops
                          <input
                            type="number"
                            name="troops"
                            placeholder="± men"
                          />
                        </label>
                      </div>
                    )}
                  </details>
                  <button className="land-primary" disabled={progress !== 100}>
                    Review completion
                  </button>
                </form>
              )}
            </>
          )}
      </div>
      {preview &&
        (preview.op === "approve" ||
          preview.op === "deny" ||
          preview.op === "complete") && (
          <section className="land-confirm">
            <h3>
              {preview.op === "complete"
                ? "Confirm completion"
                : preview.op === "deny"
                  ? "Deny request"
                  : "Approve request"}
            </h3>
            <p>
              {data.name} · {p.cell} · {p.title}
            </p>
            {reason && <blockquote>{reason}</blockquote>}
            {preview.op === "complete" && (
              <>
                {p.kind === "prospect" && (
                  <p>
                    This counts as one survey. A successful terrain check rolls
                    1d12 for the mineral and 1d100 for its permanent quality.
                  </p>
                )}
                <Results effects={preview.effects} />
                {preview.effects.treasury && data.balance && (
                  <p>
                    Balance after posting ·{" "}
                    {data.balance[preview.effects.treasury.coin] +
                      preview.effects.treasury.delta}{" "}
                    {preview.effects.treasury.coin}
                  </p>
                )}
                {preview.effects.troops && (
                  <p>
                    {
                      b.forces.find(
                        (f) => f.id === preview.effects.troops?.force,
                      )?.name
                    }{" "}
                    ·{" "}
                    {preview.effects.troops.before +
                      preview.effects.troops.delta}{" "}
                    soldiers in this group afterward
                  </p>
                )}
              </>
            )}
            <p>
              The player receives the outcome in their Inbox. DM notes remain
              private.
            </p>
            <div className="land-row">
              <button className="land-primary" onClick={() => send(preview)}>
                Confirm and notify
              </button>
              <button onClick={() => show(undefined)}>Edit</button>
            </div>
          </section>
        )}
    </section>
  );
}
function ProjectDuration({ p, send }: { p: Project; send: Send }) {
  const [days, setDays] = useState(
    p.timer ? String(p.timer.total / workDay) : "",
  );
  const people = crewSize(p.workers, p.allocations);
  const left = (Number(days) * workDay * (100 - p.progress)) / 100;
  return (
    <details>
      <summary>
        {p.timer ? "Adjust duration" : "Set automatic duration"}
      </summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send({ op: "duration", id: p.id, workerDays: Number(days) });
        }}
      >
        <label>
          Worker-days for the entire project
          <input
            name="workerDays"
            type="number"
            min="0.01"
            step="0.01"
            max="100000"
            required
            value={days}
            onChange={(e) => setDays(e.target.value)}
          />
        </label>
        <small>
          Progress is preserved.{" "}
          {people
            ? "Each laborer or soldier contributes one worker-day per day."
            : "A custom project with no crew advances by one worker-day per day."}
        </small>
        {left > 0 && (
          <p>
            About {span(workDuration(left, people))}{" "}
            {p.status === "paused"
              ? "after resuming with the same crew"
              : "remaining"}
            .
          </p>
        )}
        <div className="land-row">
          <button className="land-link">Set duration</button>
          {p.timer && (
            <button
              type="button"
              className="land-link"
              onClick={() =>
                send({ op: "duration", id: p.id, workerDays: null })
              }
            >
              Use manual progress
            </button>
          )}
        </div>
      </form>
    </details>
  );
}
function DurationDefaults({ b, send }: { b: LandBoard; send: Send }) {
  const [rates, change] = useState(b.rates);
  const kinds = Object.keys(defaultWorkRates) as (keyof WorkRates)[];
  return (
    <details>
      <summary>Default work times · DM only</summary>
      <p>
        Worker-days for new orders across the campaign. Ten workers complete 30
        worker-days in three days. Existing projects keep their schedules.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send({ op: "rates", rates, rateVersion: b.rateVersion });
        }}
      >
        {[true, false].map((scaled) => (
          <section key={String(scaled)}>
            <h3>{scaled ? "Per full subhex" : "Per project"}</h3>
            {scaled && <small>Ordering 20% takes one fifth of the work.</small>}
            <div className="land-odds">
              {kinds
                .filter((k) => scalesWithArea(k) === scaled)
                .map((k) => (
                  <label key={k}>
                    {catalog[k]}
                    <input
                      type="number"
                      name={k}
                      required
                      min={1}
                      max={100000}
                      value={rates[k] || ""}
                      onChange={(e) =>
                        change({ ...rates, [k]: Number(e.target.value) })
                      }
                    />
                  </label>
                ))}
            </div>
          </section>
        ))}
        <div className="land-row">
          <button className="land-link">Save work times</button>
          <button
            type="button"
            className="land-link"
            onClick={() => change(defaultWorkRates)}
          >
            Use suggested values
          </button>
        </div>
      </form>
    </details>
  );
}
function LandRules({ data, send }: { data: PropertyMap; send: Send }) {
  const b = data.land;
  return (
    <>
      <DurationDefaults b={b} send={send} />
      <details>
        <summary>Prospecting chances · DM only</summary>
        <p>
          Each three-mile subhex allows up to three surveys. A successful survey
          ends the search and rolls once for mineral and quality. Defaults are
          10% for lowlands, 40% for hills and 80% for mountains. All other dry
          land counts as lowlands. Open water is ineligible.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const chance = Object.fromEntries(
              terrains.map((t) => [t, Number(form.get(t))]),
            ) as NonNullable<typeof b.chance>;
            send({ op: "chances", chance, setting: b.setting! });
          }}
        >
          <div className="land-odds">
            {terrains.map((t) => (
              <label key={t}>
                {t} (%)
                <input
                  name={t}
                  type="number"
                  required
                  min={0}
                  max={100}
                  defaultValue={b.chance?.[t]}
                />
              </label>
            ))}
          </div>
          <button className="land-link">Save survey chances</button>
        </form>
      </details>
      {b.census && (
        <details>
          <summary>Population and labor</summary>
          <p>
            Known territory records · {b.census.known} residents. Published map
            total · {b.census.published ?? "Unknown"}. The map total is private
            and may include people outside the owner’s control.
          </p>
          <p>
            One laborer per two taxable residents. Use Holding record to review
            counts. Leave this limit blank to follow known residents.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const value = new FormData(e.currentTarget).get("residents");
              send({
                op: "population",
                residents: value === "" ? null : Number(value),
              });
            }}
          >
            <label>
              Controlled residents limit
              <input
                name="residents"
                type="number"
                min={0}
                defaultValue={b.census.controlled}
              />
            </label>
            <button className="land-link">Save controlled population</button>
          </form>
        </details>
      )}
      <details>
        <summary>Forces and upkeep</summary>
        <p>
          Paid pledged soldiers use the mercenary rate. Upkeep is recorded for
          the force. It does not debit the treasury.
        </p>
        {!b.forces.length && (
          <p>No fighting forces recorded for this character.</p>
        )}
        {b.forces.map((f) => (
          <form
            key={f.id}
            onSubmit={(e) => {
              e.preventDefault();
              send({
                op: "terms",
                force: f.id,
                service: String(
                  new FormData(e.currentTarget).get("service"),
                ) as Service,
              });
            }}
          >
            <label>
              {f.name} · {f.monthly} gp/month
              <select
                name="service"
                disabled={f.cleric}
                defaultValue={f.service}
              >
                {Object.entries(serviceLabel).map(([key, v]) => (
                  <option key={key} value={key}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            {f.cleric ? (
              <small>Cleric fighting force</small>
            ) : (
              <button className="land-link">Save service terms</button>
            )}
          </form>
        ))}
      </details>
    </>
  );
}
export function LandDesk({
  address: target,
  initial,
  close,
  disabled = false,
}: {
  address: LandAddress;
  initial?: string;
  close: (message?: string) => void;
  disabled?: boolean;
}) {
  const [data, put] = useState<PropertyMap>(),
    [message, tell] = useState(""),
    [failure, fail] = useState("");
  const [choice, pick] = useState(initial),
    [version, load] = useState(0);
  const { characterId, territoryId, hexId } = target;
  useOrderUpdates(data, () => load((x) => x + 1));
  const { busy, error, send } = useOrder(data, (msg) => {
    tell(msg);
    put(undefined);
    load((x) => x + 1);
    window.dispatchEvent(new Event("pcm-decisions-changed"));
  });
  useEffect(() => {
    let live = true;
    fail("");
    postSheetAction("world.property", { characterId, territoryId, hexId }).then(
      (res) => {
        if (
          live &&
          res.characterId === characterId &&
          res.territoryId === territoryId &&
          res.hexId === hexId &&
          res.land.chance
        )
          put(res);
      },
      (e) => {
        if (live) fail(errorText(e));
      },
    );
    return () => {
      live = false;
    };
  }, [characterId, territoryId, hexId, version]);
  const work = data?.land.projects ?? [];
  const p = choice
    ? work.find((p) => p.id === choice)
    : (work.find(ongoing) ?? work[0]);
  return (
    <Dialog
      title="Land projects"
      close={() => close(message)}
      busy={busy}
      error={failure || error}
    >
      {message && <p role="status">{message}</p>}
      {disabled ? (
        <p>Return to the queue and check the latest decision.</p>
      ) : data ? (
        <fieldset key={version}>
          <p>
            {data.name} · {data.code} · {data.land.labor} laborers before
            assignments
          </p>
          {work.length > 0 ? (
            <label>
              Project
              <select
                value={p?.id ?? ""}
                onChange={(e) => {
                  pick(e.target.value);
                  tell("");
                }}
              >
                {!p && <option value="">Select a project</option>}
                {work.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.cell} · {x.title} ·{" "}
                    {x.discussion && x.status === "requested"
                      ? "Pending ruling"
                      : statusLabel[x.status]}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p>No projects recorded.</p>
          )}
          {p && <Review key={p.id} p={p} data={data} send={send} />}
          <LandRules data={data} send={send} />
        </fieldset>
      ) : (
        !failure && <p>Loading projects…</p>
      )}
      {(failure || error) && (
        <button
          className="land-link"
          onClick={() => {
            put(undefined);
            load((x) => x + 1);
          }}
        >
          Refresh holding
        </button>
      )}
    </Dialog>
  );
}
