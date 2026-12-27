import { useEffect, useRef, useState, useLayoutEffect } from "react";
import {
  ArrowLeft,
  ChevronRight,
  Flag,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Users,
} from "lucide-react";
import type { SheetRetainer } from "../google-sheets-api";
import { stage, type Registry } from "../../shared/diplomacy";
import { forceArmorClass } from "../app/forces";
import { formatCalendarDate } from "../app/core";
import { StationControl } from "./HoldingDesk";
import { LoyaltyButton } from "./LoyaltyButton";
import { openDiplomacy } from "./openDiplomacy";
import { assignment, legLabel, useRepresentatives } from "./useRepresentatives";
import { DiplomaticMap } from "./DiplomaticMap";
import "./Hirelings.css";
type Props = {
  dataFresh?: boolean;
  playerCharacterId?: string;
  dmCharacterId?: string;
  retainers: SheetRetainer[];
  onAdd: (kind: SheetRetainer["type"]) => void;
  onEdit: (r: SheetRetainer) => void;
  onDelete: (r: SheetRetainer) => Promise<void>;
  hasUnsyncedChanges: boolean;
  syncing: boolean;
  syncError: string;
  lastSyncedAt: string;
  onRefresh: () => Promise<void>;
  targetId?: string;
};
function duty(r: SheetRetainer, book: Registry | undefined, unknown: string) {
  const force = r.type === "force",
    id = r.retainerId;
  const person = book?.envoys.find((e) => e.id === id),
    troop = book?.forces?.find((f) => f.id === id);
  const trip = assignment(book, id);
  const home = person?.home || troop?.home;
  const where = trip
    ? trip.back
      ? "To " + trip.origin
      : trip.arrival > book!.now
        ? "To " + trip.destination
        : trip.destination
    : home || person?.origin;
  const role = force
    ? r.clericFightingForce
      ? "Cleric fighting force"
      : r.landService === "pledged" || r.landService === "exempt"
        ? "Pledged soldiers"
        : "Mercenaries"
    : r.role;
  const status = trip
    ? stage(trip, book!.now)
    : person
      ? person.busy || "Available"
      : troop
        ? troop.free === 0
          ? "No free squads"
          : troop.free < Number(r.men)
            ? "Partly assigned"
            : "Available"
        : unknown;
  return { r, force, id, trip, person, troop, home, where, role, status };
}
type Row = ReturnType<typeof duty>;
export function RetainersView(props: Props) {
  const {
    playerCharacterId: pc,
    dmCharacterId,
    retainers,
    hasUnsyncedChanges: dirty,
    syncing,
    syncError,
    dataFresh = true,
    onRefresh,
    targetId,
  } = props;
  const { book, failed, refresh } = useRepresentatives(
    pc,
    JSON.stringify(retainers.map((r) => [r.retainerId, r.role, r.men, r.name])),
  );
  const [kind, choose] = useState<SheetRetainer["type"]>("individual");
  const [query, search] = useState(""),
    [role, setRole] = useState(""),
    [status, setStatus] = useState("");
  const [id, select] = useState(targetId ?? "");
  const [show, detail] = useState(!!targetId);
  const [onMap, view] = useState(false);
  const scroll = useRef(0),
    back = useRef<HTMLButtonElement>(null);
  const ready = dataFresh && !dirty && !syncing && !syncError;
  const force = kind === "force";
  const rows = retainers
    .filter((r) => r.type === kind)
    .map((r) =>
      duty(
        r,
        book,
        pc
          ? failed
            ? "Unavailable"
            : book
              ? "Unconfirmed"
              : "Checking…"
          : r.status || "On roster",
      ),
    );
  const results = rows.filter(
    (row) =>
      (!role || row.role === role) &&
      (!status || row.status === status) &&
      [
        row.r.name,
        row.role,
        row.where,
        row.trip?.recipient,
        ...(row.r.roster ?? []).map((g) => g.soldierType),
      ]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const selected = results.find((row) => row.id === id) ?? results[0];
  useEffect(() => {
    if (targetId) {
      select(targetId);
      detail(true);
      choose("individual");
      search("");
      setRole("");
      setStatus("");
    }
  }, [targetId]);
  useLayoutEffect(() => {
    if (show && back.current?.offsetWidth) {
      window.scrollTo(0, 0);
      back.current.focus({ preventScroll: true });
    }
  }, [show]);
  function reset(k: typeof kind) {
    choose(k);
    select("");
    search("");
    setRole("");
    setStatus("");
    detail(false);
    view(false);
  }
  function returnToList() {
    detail(false);
    requestAnimationFrame(() => {
      window.scrollTo(0, scroll.current);
      document
        .querySelector<HTMLButtonElement>(".household [aria-current=true]")
        ?.focus({ preventScroll: true });
    });
  }
  function filter(
    name: string,
    options: string[],
    val: string,
    update: (v: string) => void,
  ) {
    return (
      <select
        aria-label={name}
        value={val}
        onChange={(e) => update(e.target.value)}
      >
        <option value="">All {name}</option>
        {Array.from(new Set([...options, val].filter(Boolean)))
          .sort()
          .map((v) => (
            <option key={v}>{v}</option>
          ))}
      </select>
    );
  }
  return (
    <section className="household" data-detail={show && !!selected}>
      <header>
        <h1>Hirelings</h1>
        <button className="house-add" onClick={() => props.onAdd(kind)}>
          <Plus size={18} />
          {force ? "Add fighting force" : "Add retainer"}
        </button>
      </header>
      <nav aria-label="Hireling rosters">
        {(["individual", "force"] as const).map((k) => (
          <button
            key={k}
            aria-pressed={kind === k}
            onClick={() => {
              if (k !== kind) reset(k);
              else detail(false);
            }}
          >
            {k === "individual" ? "Retainers" : "Fighting forces"}{" "}
            <small>{retainers.filter((r) => r.type === k).length}</small>
          </button>
        ))}
      </nav>
      {(!ready || failed) && (
        <div
          className="house-warning"
          role={failed || syncError ? "alert" : "status"}
        >
          {syncError ||
            (failed
              ? "Couldn’t verify assignments."
              : syncing
                ? "Saving…"
                : dirty
                  ? "Waiting to sync local changes."
                  : "Checking the saved roster…")}
          <button
            disabled={syncing}
            onClick={() => {
              refresh();
              void onRefresh().catch(() => {});
            }}
          >
            <RefreshCw size={16} />
            {dirty ? "Review changes" : "Refresh"}
          </button>
        </div>
      )}
      <div className="house-columns">
        <div className="house-list">
          <div className="house-search">
            <label>
              <Search size={19} />
              <input
                aria-label="Search roster"
                type="search"
                placeholder={force ? "Search forces…" : "Search retainers…"}
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            {filter(
              force ? "types" : "roles",
              rows.map((r) => r.role),
              role,
              setRole,
            )}
            {filter(
              "statuses",
              rows.map((r) => r.status),
              status,
              setStatus,
            )}
          </div>
          {!!results.length && (
            <div className="house-row house-head">
              <span>Name</span>
              <span>{force ? "Strength" : "Role"}</span>
              <span>{pc ? (force ? "Free" : "Location") : "Wages"}</span>
              <span>Status</span>
            </div>
          )}
          {results.map((row) => (
            <button
              key={row.id}
              className="house-row"
              aria-current={row.id === selected?.id}
              onClick={() => {
                scroll.current = window.scrollY;
                select(row.id);
                detail(true);
                view(false);
              }}
            >
              <strong>{row.r.name}</strong>
              <span>
                {force
                  ? Number(row.r.men || 0).toLocaleString() + " troops"
                  : row.role}
              </span>
              <span>
                {pc
                  ? ((force
                      ? row.troop && (
                          <>
                            {row.troop.free}
                            <span className="free-label"> free</span>
                          </>
                        )
                      : row.where) ?? "—")
                  : wage(row.r)}
              </span>
              <span
                className={row.status === "Available" ? "house-available" : ""}
              >
                {row.status}
              </span>
              <ChevronRight size={16} />
            </button>
          ))}
          {!results.length &&
            (rows.length ? (
              <p>
                No matches.{" "}
                <button className="house-text" onClick={() => reset(kind)}>
                  Clear filters
                </button>
              </p>
            ) : (
              <p>
                {force
                  ? "No fighting forces on the roster."
                  : "No retainers on the roster."}
              </p>
            ))}
          {pc && force && <StationControl characterId={pc} />}
        </div>
        {selected && (
          <aside className="house-profile" aria-label="Roster details">
            <button className="house-back" ref={back} onClick={returnToList}>
              <ArrowLeft size={17} />
              Back to {force ? "fighting forces" : "retainers"}
            </button>
            <header>
              <h2>{selected.r.name}</h2>
              <button
                className="house-text"
                onClick={() => props.onEdit(selected.r)}
              >
                Edit
              </button>
            </header>
            <p>
              {selected.role}
              {!!selected.r.level && " · Level " + selected.r.level}
            </p>
            {pc && book && (
              <Assignment
                row={selected}
                book={book}
                ready={ready}
                pc={pc}
                onMap={onMap}
                view={view}
              />
            )}
            <dl>
              <div>
                <dt>{force ? "Upkeep" : "Wages"}</dt>
                <dd>{wage(selected.r)}</dd>
              </div>
              {pc && (
                <div>
                  <dt>Home</dt>
                  <dd>{selected.home || "Unassigned"}</dd>
                </div>
              )}
              {!selected.home && !selected.trip && selected.person?.origin && (
                <div>
                  <dt>Location</dt>
                  <dd>{selected.person.origin}</dd>
                </div>
              )}
              {selected.r.hiringDate && (
                <div>
                  <dt>Hired</dt>
                  <dd>{formatCalendarDate(selected.r.hiringDate)}</dd>
                </div>
              )}
            </dl>
            {force && <Loadout r={selected.r} />}
            {dmCharacterId && (
              <LoyaltyButton
                characterId={dmCharacterId}
                retainerId={selected.id}
                disabled={!ready}
              />
            )}
            <button
              className="house-remove"
              disabled={!!selected.trip || syncing}
              onClick={() => {
                const action = force ? "Disband" : "Fire";
                if (
                  window.confirm(
                    action +
                      " " +
                      selected.r.name +
                      "? This will stop future recurring costs.",
                  )
                )
                  void props
                    .onDelete(selected.r)
                    .then(() => reset(kind))
                    .catch(() => {});
              }}
            >
              {force ? "Disband" : "Fire"} {selected.r.name}
            </button>
          </aside>
        )}
      </div>
    </section>
  );
}
function wage(r: SheetRetainer) {
  if (
    !Number(r.wageGp) &&
    r.type === "force" &&
    (r.clericFightingForce || r.landService === "exempt")
  )
    return "No troop upkeep";
  return (
    Number(r.wageGp || 0).toLocaleString() +
    " " +
    (r.costCoin || "gp") +
    " / " +
    ({ weekly: "week", monthly: "month", annually: "year" }[r.wageFrequency] ||
      "month")
  );
}
function Assignment({
  row,
  pc,
  book,
  ready,
  onMap,
  view,
}: {
  row: Row;
  pc: string;
  book: Registry;
  ready: boolean;
  onMap: boolean;
  view: (v: boolean) => void;
}) {
  const { trip, person, troop } = row;
  return (
    <section className="house-duty">
      <h3>{trip ? "Envoy to " + trip.recipient : row.status}</h3>
      {trip ? (
        <>
          <p>
            {trip.authority} · {row.status}
          </p>
          <p>{legLabel(trip, book.now) || trip.place}</p>
          <div>
            <button
              className="house-add"
              onClick={() =>
                openDiplomacy({ characterId: pc, mission: trip.id })
              }
            >
              View mission
            </button>
            <button
              className="house-text"
              aria-expanded={onMap}
              onClick={() => view(!onMap)}
            >
              <MapPin size={16} />
              {onMap ? "Hide map" : "View on map"}
            </button>
          </div>
          {onMap && (
            <DiplomaticMap code={trip.back ? trip.origin : trip.destination} />
          )}
        </>
      ) : person && !person.busy ? (
        <button
          className="house-add"
          disabled={!ready}
          onClick={() =>
            openDiplomacy({
              characterId: pc,
              retainer: person.id,
              action: "envoy",
            })
          }
        >
          <Flag size={16} />
          Dispatch as envoy
        </button>
      ) : troop ? (
        <p>
          {troop.free} of {row.r.men} troops available.
        </p>
      ) : null}
    </section>
  );
}
function Loadout({ r }: { r: SheetRetainer }) {
  return (
    <section className="house-squads">
      <h3>
        <Users size={18} /> {r.men} troops
      </h3>
      {r.clericFightingForce && <p>Upkeep waived · 200-soldier maximum</p>}
      {(r.roster ?? []).map((s, i) => (
        <div key={s.rosterGroupId || i}>
          <b>
            {s.men} {s.soldierType}
          </b>
          <p>
            <Shield size={15} /> AC{" "}
            {s.armorClass ?? forceArmorClass(s.armor || "None", !!s.shield)} ·{" "}
            {s.armor || "No armor"}
            {s.shield ? " + shield" : ""}
          </p>
          <p>
            {s.weapons?.length
              ? s.weapons
                  .map(
                    (w) =>
                      w.name + " " + w.damageSmallMedium + "/" + w.damageLarge,
                  )
                  .join(", ")
              : s.weaponNames?.join(", ")}
          </p>
          {!!s.missingSerjeants && (
            <p>Missing serjeants · {s.missingSerjeants}</p>
          )}
        </div>
      ))}
      {!r.roster?.length && <p>{r.role}</p>}
    </section>
  );
}
