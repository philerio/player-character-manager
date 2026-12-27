import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import {
  calendarDay,
  ordinalDay,
  civilDayMs,
  type CalendarSnapshot,
} from "../../shared/worldClock";
import {
  validLocation,
  validPlace,
  type LocationRecord,
  type Place,
  type TablePlacement,
} from "../../shared/presence";
import { loadWorldCalendar, postSheetAction } from "../google-sheets-api";
import type { AtlasHex } from "../app/worldAtlas";
import "./TabletopSession.css";

type Entry = {
  characterId: string;
  ownerId: string;
  name: string;
  record: LocationRecord;
  hex: string;
  precision: "hex" | "cell" | "site";
  cell: string;
  arrived: string;
  available: string;
  note: string;
};
type Pc = { characterId: string; playerId: string; name: string };
type Props = {
  model: {
    pc?: Pc | null;
    pcs: readonly Pc[];
    owners: ReadonlyMap<string, string>;
    hexes?: AtlasHex[] | null;
  };
  selected?: AtlasHex;
  close: () => void;
  saved: (id: string, count: number) => void;
};
function formatPlace(p: Place, hexes: AtlasHex[]) {
  const h = hexes.find((h) => h.hexId === p.hexId);
  return p.siteId
    ? h?.name + " (" + h?.id + ")"
    : (h?.id ?? p.hexId) + (p.cellKey ? " · " + p.cellKey : "");
}

export function TabletopSession({ model: m, selected, close, saved }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [clock, setClock] = useState<CalendarSnapshot>();
  const [query, search] = useState("");
  const [items, setItems] = useState<Entry[]>([]);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, warn] = useState("");
  const writing = useRef(false);
  const hexes = m.hexes ?? [];
  const hex = (row: Entry) =>
    hexes.find((h) => h.id === row.hex.trim().toUpperCase() && h.hexId);
  const target = (row: Entry): Place => {
    const h = hex(row);
    return {
      hexId: h?.hexId ?? "",
      ...(row.precision === "cell"
        ? { cellKey: row.cell.trim() }
        : row.precision === "site"
          ? { siteId: h?.siteId ?? "" }
          : {}),
    };
  };
  const label = (s: string) => clock && calendarDay(clock.calendar, s)?.label;
  const today = clock?.today;
  const now =
    clock && today
      ? new Date(
          ordinalDay(clock.calendar, today.year, today.month, today.day) *
            civilDayMs,
        )
          .toISOString()
          .slice(0, 10)
      : "";
  useLayoutEffect(() => {
    const d = dialog.current!;
    d.showModal();
    return () => d.close();
  }, []);
  useEffect(() => {
    let live = true;
    loadWorldCalendar().then(
      async (c) => {
        if (!live) return;
        setClock(c);
        if (m.pc) await add(m.pc, c);
      },
      () => {
        if (live)
          warn("Couldn’t load the campaign date. Reopen this window to retry.");
      },
    );
    return () => {
      live = false;
    };
  }, []);
  async function add(pc: Pc, c = clock) {
    if (!c || busy || items.some((row) => row.characterId === pc.characterId))
      return;
    setBusy(true);
    warn("");
    try {
      const { characterId, name, playerId: ownerId } = pc;
      const record = await postSheetAction("world.location", { characterId });
      if (!validLocation(record, characterId))
        throw Error("Refresh this PC’s location.");
      const t = c.today;
      const date = new Date(
        ordinalDay(c.calendar, t.year, t.month, t.day) * civilDayMs,
      )
        .toISOString()
        .slice(0, 10);
      const prior = record.tabletop;
      const place = record.current ?? record.destination;
      const initial =
        (selected?.hexId ? selected : undefined) ??
        hexes.find((h) => h.hexId === place?.hexId);
      const same = initial?.hexId === place?.hexId;
      const first = items[0];
      const keep = prior && prior.available >= date;
      const arrived = keep ? prior.arrived : (first?.arrived ?? date);
      const row: Entry = {
        characterId,
        ownerId,
        name,
        record,
        hex: first?.hex ?? initial?.id ?? "",
        precision:
          first?.precision ??
          (same && place?.siteId
            ? "site"
            : same && place?.cellKey
              ? "cell"
              : "hex"),
        cell: first?.cell ?? (same ? (place?.cellKey ?? "") : ""),
        arrived,
        available: keep ? prior.available : (first?.available ?? arrived),
        note: prior?.note ?? "",
      };
      setItems((prev) => [...prev, row]);
      search("");
    } catch (e) {
      warn(e instanceof Error ? e.message : "Couldn’t load this character.");
    } finally {
      setBusy(false);
    }
  }
  function patch(i: number, changes: Partial<Entry>) {
    setItems((prev) =>
      prev.map((r, j) => (i === j ? { ...r, ...changes } : r)),
    );
    warn("");
  }
  const matches = query.trim()
    ? m.pcs
        .filter(
          (p) =>
            !items.some((r) => r.characterId === p.characterId) &&
            [p.name, m.owners.get(p.playerId)].some((t) =>
              t?.toLowerCase().includes(query.trim().toLowerCase()),
            ),
        )
        .slice(0, 6)
    : [];
  const ready =
    !busy &&
    items.length > 0 &&
    items.every(
      (r) =>
        validPlace(target(r)) &&
        label(r.arrived) &&
        label(r.available) &&
        r.available >= r.arrived,
    );
  async function save() {
    if (!ready || !review || writing.current) return;
    writing.current = true;
    setBusy(true);
    warn("");
    const placements: TablePlacement[] = items.map((r) => ({
      characterId: r.characterId,
      ownerId: r.ownerId,
      expectedVersion: r.record.version,
      expectedRevision: r.record.tabletop?.revision ?? 0,
      target: target(r),
      arrived: r.arrived,
      available: r.available,
      note: r.note.trim(),
    }));
    const characterId = placements[0].characterId;
    try {
      const ack = await postSheetAction("world.tabletop", {
        characterId,
        placements,
      });
      if (ack.characterId !== characterId || ack.count !== placements.length)
        throw Error("Check the recorded locations before retrying.");
      saved(characterId, ack.count);
    } catch (e) {
      warn(
        e instanceof Error
          ? e.message
          : "Check the saved locations before retrying.",
      );
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }
  return createPortal(
    <dialog
      ref={dialog}
      className="tabletop-session"
      aria-labelledby="tabletop-heading"
      onCancel={(e) => {
        e.preventDefault();
        if (!writing.current) close();
      }}
    >
      <header>
        <div>
          <small>World · {label(now) ?? "Campaign calendar"}</small>
          <h2 id="tabletop-heading">
            {review ? "Review placements" : "Record tabletop session"}
          </h2>
        </div>
        <button
          aria-label="Close session"
          disabled={writing.current}
          onClick={close}
        >
          <X />
        </button>
      </header>
      <div className="session-rows" key={String(review)}>
        <p>
          {review
            ? "Confirming places these PCs immediately and ends their current journeys. Existing orders and training stay in place."
            : "Set where play ended. Enter real dates to see their campaign equivalents. Each PC can act again at midnight Eastern on the availability date."}
        </p>
        {items.map((r, i) => {
          const rec = r.record,
            place = target(r),
            h = hex(r),
            prior = rec.tabletop;
          return (
            <section key={r.characterId} className="session-pc">
              <div className="session-name">
                <h3>
                  {r.name} <small>{m.owners.get(r.ownerId)}</small>
                </h3>
                {!review && (
                  <button
                    disabled={busy}
                    onClick={() => {
                      setItems(items.filter((x) => x !== r));
                      warn("");
                    }}
                  >
                    Remove
                  </button>
                )}
              </div>
              <p>
                {rec.current
                  ? "Currently at " + formatPlace(rec.current, hexes)
                  : rec.destination
                    ? "In transit to " +
                      formatPlace(rec.destination, hexes) +
                      ". This placement ends the journey."
                    : "No location recorded."}
                {prior &&
                  " Previous availability date " + prior.available + "."}
              </p>
              {rec.blockers.length > 0 && (
                <details>
                  <summary>Current restrictions</summary>
                  {rec.blockers.map((b) => (
                    <p key={b}>{b}</p>
                  ))}
                </details>
              )}
              {review ? (
                <>
                  <strong>{formatPlace(place, hexes)}</strong>
                  <p>
                    Arrival · {label(r.arrived)} ({r.arrived})
                  </p>
                  <p>
                    Available · {label(r.available)} ({r.available})
                  </p>
                  {r.note && (
                    <p className="session-note">Only you · {r.note}</p>
                  )}
                </>
              ) : (
                <fieldset disabled={busy}>
                  <div className="session-location">
                    <label>
                      Regional hex
                      <input
                        value={r.hex}
                        maxLength={8}
                        autoComplete="off"
                        placeholder="M4"
                        onChange={(e) =>
                          patch(i, {
                            hex: e.target.value.toUpperCase(),
                            precision:
                              r.precision === "site" ? "hex" : r.precision,
                          })
                        }
                      />
                    </label>
                    <label>
                      Position
                      <select
                        value={r.precision}
                        onChange={(e) =>
                          patch(i, {
                            precision: e.target.value as Entry["precision"],
                          })
                        }
                      >
                        <option value="hex">Regional hex only</option>
                        <option value="cell">Three-mile subhex</option>
                        {h?.siteId && (
                          <option value="site">Inside {h.name}</option>
                        )}
                      </select>
                    </label>
                    {r.precision === "cell" && (
                      <label>
                        Subhex
                        <input
                          value={r.cell}
                          placeholder="4.4"
                          maxLength={5}
                          onChange={(e) => patch(i, { cell: e.target.value })}
                        />
                      </label>
                    )}
                  </div>
                  {r.hex && (!h || !validPlace(place)) && (
                    <p role="alert">
                      Check the regional hex and position on the map.
                    </p>
                  )}
                  <div className="session-dates">
                    <label>
                      Arrival date
                      <input
                        type="date"
                        value={r.arrived}
                        onChange={(e) => {
                          const arrived = e.target.value;
                          patch(i, {
                            arrived,
                            available:
                              r.available === r.arrived || r.available < arrived
                                ? arrived
                                : r.available,
                          });
                        }}
                      />
                      <small>{label(r.arrived)}</small>
                    </label>
                    <label>
                      Available again
                      <input
                        type="date"
                        value={r.available}
                        min={r.arrived}
                        onChange={(e) =>
                          patch(i, { available: e.target.value })
                        }
                      />
                      <small>{label(r.available)}</small>
                    </label>
                  </div>
                  {r.available < r.arrived && (
                    <p role="alert">
                      Availability must be on or after arrival.
                    </p>
                  )}
                  <label>
                    Private note · only you
                    <textarea
                      value={r.note}
                      rows={2}
                      maxLength={1000}
                      placeholder="Where the session ended, training or other commitments"
                      onChange={(e) => patch(i, { note: e.target.value })}
                    />
                  </label>
                </fieldset>
              )}
              {r.available > now && (
                <p className="session-lock">
                  Ahead of campaign time until {label(r.available)}. The player
                  can still view records and edit the sheet.
                </p>
              )}
            </section>
          );
        })}
        {!review && items.length < 20 && (
          <div className="session-find">
            <label>
              {items.length ? "Add another character" : "Find a character"}
              <input
                type="search"
                disabled={busy || !clock}
                value={query}
                autoComplete="off"
                placeholder="Character or player name"
                onChange={(e) => search(e.target.value)}
              />
            </label>
            {query.trim() && !matches.length && <p>No matching characters.</p>}
            {matches.map((p) => (
              <button
                key={p.characterId}
                disabled={busy}
                onClick={() => add(p)}
              >
                {p.name} · {m.owners.get(p.playerId)}
              </button>
            ))}
          </div>
        )}
      </div>
      <footer>
        {error && <p role="alert">{error}</p>}
        <button
          className="secondary-action"
          disabled={writing.current}
          onClick={() => {
            if (review) {
              setReview(false);
              warn("");
            } else close();
          }}
        >
          {review ? "Edit" : "Cancel"}
        </button>
        <button
          className="primary-action"
          disabled={!ready}
          onClick={() => (review ? save() : setReview(true))}
        >
          {busy
            ? review
              ? "Saving…"
              : "Loading…"
            : review
              ? "Confirm placements"
              : "Review placements"}
        </button>
      </footer>
    </dialog>,
    document.body,
  );
}
