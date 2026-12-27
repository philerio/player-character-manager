import { useEffect, useState, useRef, type ReactNode } from "react";
import { HoldingDesk } from "./HoldingDesk";
import { Dispatch } from "./Dispatch";
import { DiplomaticMap } from "./DiplomaticMap";
import { legLabel, greeting, currentTerms } from "./useRepresentatives";
import {
  Flag,
  Shield,
  Handshake,
  Coins,
  MapPin,
  ArrowLeft,
  ArrowRight,
  Feather,
  Landmark,
  ScrollText,
} from "lucide-react";
import {
  endings,
  stage,
  statusOf,
  type Launch,
  type Registry,
  type Named,
  type Faction,
  type Entry,
  type Mission,
  type Terms,
  type Edit,
  type Source,
} from "../../shared/diplomacy";
import { postSheetAction } from "../google-sheets-api";
import { errorMessage } from "../app/errors";
import "./Diplomacy.css";

type Props = {
  dm: boolean;
  characters: Named[];
  runningId?: string;
  initial: Launch;
  reload: number;
  letter: (
    characterId: string,
    office?: string,
    intro?: string,
    authority?: string,
  ) => void;
  readLetter: (thread: string, messageId: number) => void;
  closeInbox?: () => void;
};
type Tab = "Factions" | "Missions" | "Agreements" | "Trade";
const time = (at: number) =>
  new Date(at).toLocaleString("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }) + " ET";
const names = (items: Named[], ids: string[]) =>
  items.filter((i) => ids.includes(i.id)).map((i) => i.name);
const join = (...items: (string | undefined | false)[]) =>
  items.filter(Boolean).join(" · ");
const blankFaction: Faction = {
  name: "",
  leader: "",
  headquarters: "",
  description: "",
  members: [],
  lands: [],
  office: "",
  hex: "",
  secret: true,
  notes: "",
};
const blankTerms: Terms = {
  title: "",
  parties: "",
  start: "",
  expires: "",
  body: "",
  pcs: [],
  lands: [],
  factions: [],
  npcs: [],
  groups: [],
  readers: [],
  status: "Active",
  notes: "",
  remind: false,
};

export default function Diplomacy(props: Props) {
  const { dm, characters, initial, runningId, reload } = props;
  const [pc, select] = useState(
    () =>
      characters.find((c) => c.id === (initial.characterId || runningId))?.id ||
      characters[0]?.id ||
      "",
  );
  const [book, setBook] = useState<Registry>(),
    [failure, fail] = useState(""),
    [version, refresh] = useState(0);
  const [busy, lock] = useState(false);
  // Refresh a visible mission on arrival or return. Keep the editor mounted.
  useEffect(() => {
    if (!book || busy) return;
    const deadline = book.missions.reduce((earliest, m) => {
      const end = m.back ?? m.arrival;
      return end > book.now ? Math.min(earliest, end) : earliest;
    }, Infinity);
    if (!Number.isFinite(deadline)) return;
    const timer = window.setTimeout(
      () => refresh((v) => v + 1),
      Math.min(2147483647, deadline - book.now + 500),
    );
    return () => window.clearTimeout(timer);
  }, [book, busy]);
  useEffect(() => {
    let live = true;
    fail("");
    if (!pc && !dm) {
      fail("Select an active character to use diplomacy.");
      return;
    }
    const read = dm
      ? postSheetAction("diplomacy.desk", {})
      : postSheetAction("diplomacy.mine", { characterId: pc });
    read
      .then((data) => {
        if (live) setBook(data);
      })
      .catch((err) => {
        if (live) {
          setBook(undefined);
          fail(errorMessage(err));
        }
      });
    return () => {
      live = false;
    };
  }, [dm, pc, version, reload]);
  return (
    <section className="diplo" aria-label="Diplomatic records">
      {book ? (
        <Desk
          selectCharacter={(characterId) => {
            setBook(undefined);
            select(characterId);
          }}
          {...props}
          initial={
            dm || !initial.characterId || initial.characterId === pc
              ? initial
              : {}
          }
          key={pc}
          book={book}
          pc={pc}
          lock={lock}
          busy={busy}
          refresh={() => refresh((v) => v + 1)}
        />
      ) : (
        <p className="dip-empty" role={failure ? "alert" : "status"}>
          {failure || "Opening diplomacy…"}
        </p>
      )}
    </section>
  );
}

function options(items: Named[]) {
  return items.map((n) => (
    <option key={n.id} value={n.id}>
      {n.name}
    </option>
  ));
}
function links(t: Terms, b: Registry) {
  return [
    ...names(b.characters, t.pcs),
    ...names(b.factions, t.factions),
    ...names(b.npcs, t.npcs),
    ...names(b.lands, t.lands),
  ];
}
function nearing(t: Terms, b: Registry) {
  return (
    t.remind &&
    t.expires &&
    statusOf(t, b.today) === "Active" &&
    Date.parse(t.expires) - Date.parse(b.today) <= 30 * 86400000
  );
}
type Editor =
  { kind: "faction"; value: Faction } | { kind: "terms"; value: Terms };
type Save = (edit: Edit) => void;
function Desk({
  book: b,
  selectCharacter,
  characters,
  pc,
  dm,
  initial,
  readLetter,
  runningId,
  letter,
  closeInbox,
  lock,
  busy,
  refresh,
}: Props & {
  book: Registry;
  pc: string;
  selectCharacter: (id: string) => void;
  lock: (v: boolean) => void;
  busy: boolean;
  refresh: () => void;
}) {
  const envoy = b.envoys.find((e) => e.id === initial.retainer);
  const pending = b.missions.filter(
    (m) => stage(m, b.now) === "Awaiting audience",
  );
  const current = initial.mission
    ? b.missions.find((m) => m.id === initial.mission)
    : envoy &&
      b.missions.find(
        (m) =>
          m.retainer === envoy.id && (m.back === undefined || m.back > b.now),
      );
  const [tab, choose] = useState<Tab>(
    !dm && initial.trade && pc === initial.characterId
      ? "Trade"
      : initial.source
        ? "Agreements"
        : current || (dm && pending.length && !initial.characterId)
          ? "Missions"
          : "Factions",
  );
  const [scope, filter] = useState(dm ? initial.characterId || "" : "");
  const [query, search] = useState("");
  const [id, pick] = useState(current?.id || initial.faction || "");
  const detailPane = useRef<HTMLDivElement>(null);
  function newTerms(source?: Source): Editor {
    const audience =
      source?.kind === "chat"
        ? b.missions.find((item) => "audience:" + item.id === source.thread)
        : undefined;
    const parties = audience
      ? [audience.as, audience.recipient].join(" and ")
      : "";
    const involved = [
      audience?.faction,
      audience?.capacity.startsWith("faction:")
        ? audience.capacity.slice(8)
        : undefined,
    ];
    return {
      kind: "terms",
      value: {
        ...blankTerms,
        start: b.today,
        parties,
        pcs: source?.characterId ? [source.characterId] : scope ? [scope] : [],
        factions: b.factions
          .filter((group) => involved.includes(group.id))
          .map((group) => group.id),
        lands: b.lands
          .filter((land) => audience?.capacity === "land:" + land.id)
          .map((land) => land.id),
        source,
      },
    };
  }
  const [draft, edit] = useState<Editor | undefined>(() =>
    dm && initial.source ? newTerms(initial.source) : undefined,
  );
  const [error, fail] = useState(""),
    [notice, tell] = useState("");
  const fresh = useRef(crypto.randomUUID());
  const pane = useRef<HTMLDivElement>(null);
  const f = b.factions.find((x) => x.id === id),
    m = b.missions.find((x) => x.id === id),
    t = b.terms.find((x) => x.id === id);
  const original = useRef(0);
  function go(next: Tab, target = "") {
    choose(next);
    places(false);
    send(undefined);
    pick(target);
    edit(undefined);
    fail("");
    tell("");
    map(false);
    detailPane.current?.scrollTo(0, 0);
    fresh.current = crypto.randomUUID();
    original.current = 0;
    pane.current?.scrollTo(0, 0);
  }
  function start(entry: Editor, version = 0) {
    original.current = version;
    edit(entry);
    fail("");
    tell("");
    pane.current?.scrollTo(0, 0);
  }
  async function run(
    task: () => Promise<{ id: string }>,
    next: Tab,
    label: string,
  ) {
    if (busy) return;
    lock(true);
    fail("");
    tell("");
    try {
      const result = await task();
      go(next, result.id);
      send(undefined);
      window.dispatchEvent(new Event("pcm-diplomacy-update"));
      tell(label);
      refresh();
      window.dispatchEvent(new Event("pcm-chat-refresh"));
      window.dispatchEvent(new Event("pcm-decisions-changed"));
    } catch (err) {
      fail(errorMessage(err));
      pane.current?.scrollTo(0, 0);
    } finally {
      lock(false);
    }
  }
  const save: Save = (entry) =>
    void run(
      () =>
        postSheetAction("diplomacy.save", {
          id: id || fresh.current,
          expectedVersion:
            entry.kind === "mission" ? m!.version : original.current,
          edit: entry,
        }),
      entry.kind === "faction"
        ? "Factions"
        : entry.kind === "mission"
          ? "Missions"
          : "Agreements",
      entry.kind === "faction"
        ? "Faction saved."
        : entry.kind === "mission"
          ? "Mission updated."
          : "Terms recorded.",
    );
  function openSource(s: Source) {
    if (s.kind === "letter") {
      readLetter(s.thread, s.messageId!);
      return;
    }
    closeInbox?.();
    window.dispatchEvent(
      new CustomEvent("pcm-open-chat", {
        detail: {
          characterId: s.characterId,
          thread: s.thread,
          encounter: s.kind === "encounter",
        },
      }),
    );
  }
  const [filterBy, category] = useState("All");
  const [showMap, map] = useState(false);
  const [history, past] = useState(
    initial.action === "history" ||
      (!!current && current.back !== undefined && current.back <= b.now),
  );
  const [dispatch, send] = useState<"visit" | "envoy" | undefined>(() =>
    !dm &&
    pc === initial.characterId &&
    !current &&
    (initial.action === "envoy" || initial.action === "visit")
      ? initial.action
      : undefined,
  );
  const [as, represent] = useState(
    () => b.capacities.find((c) => c.id === initial.capacity)?.id || "self",
  );
  const [related, relate] = useState(
    initial.action === "relations" ? initial.faction : undefined,
  );
  const [authority, chooseAuthority] = useState(initial.faction);
  const capacity = b.capacities.find((c) => c.id === as);
  const principal = b.factions.find((g) => g.id === related);
  const relatedTerms = related ? currentTerms(b, related, as) : undefined;
  const [showPlace, places] = useState(false);
  const label = (hex: string) =>
    b.places.find((z) => z.id === hex)?.name ?? hex;
  const relevant = (type: string) => filterBy === type || filterBy === "All";
  const rows: {
    kind: "Faction" | "Mission" | "Agreement";
    id: string;
    title: string;
    desc: string;
    status: string;
    at: number;
    priority: number;
  }[] = [];
  const ended = (m: Entry<Mission>) => m.back !== undefined && m.back <= b.now;
  const latest = new Map<string, number>();
  for (const x of b.missions)
    latest.set(x.faction, Math.max(latest.get(x.faction) ?? 0, x.updated));
  const match = (...words: string[]) =>
    words.join(" ").toLowerCase().includes(query.trim().toLowerCase());
  if (!history && relevant("Factions"))
    for (const x of b.factions) {
      if (
        (scope && !x.members.some((u) => u.pc === scope)) ||
        (related && x.id !== related) ||
        !match(
          x.name,
          x.description,
          x.leader,
          label(x.hex),
          x.headquarters,
          x.hex,
          ...names(
            b.characters,
            x.members.map((y) => y.pc),
          ),
          ...names(b.npcs, [x.office]),
        )
      )
        continue;
      rows.push({
        kind: "Faction",
        id: x.id,
        title: x.name,
        desc: join(x.headquarters, label(x.hex), x.leader),
        status: join(x.secret && "Private", !dm && x.members[0]?.rank),
        priority: 1,
        at: latest.get(x.id) || x.updated,
      });
    }
  if (relevant("Missions"))
    for (const x of b.missions) {
      if (
        (scope && x.character !== scope) ||
        (related && (x.faction !== related || x.capacity !== as)) ||
        history !== ended(x) ||
        !match(
          x.name,
          x.as,
          x.recipient,
          x.body,
          x.place,
          x.report || "",
          stage(x, b.now),
          label(x.destination),
        )
      )
        continue;
      rows.push({
        kind: "Mission",
        id: x.id,
        title: x.recipient,
        desc: join(x.name, x.authority || "Personal audience", x.place),
        status: stage(x, b.now),
        priority: history ? 0 : pending.includes(x) ? 4 : 3,
        at: x.updated,
      });
    }
  if (relevant("Agreements"))
    for (const x of b.terms) {
      const state = statusOf(x, b.today);
      if (
        history !== !["Active", "Upcoming"].includes(state) ||
        (scope &&
          !x.pcs.includes(scope) &&
          !b.factions.some(
            (g) =>
              x.factions.includes(g.id) &&
              g.members.some((u) => u.pc === scope),
          )) ||
        (relatedTerms && !relatedTerms.includes(x)) ||
        !match(x.title, x.parties, x.body, state, ...links(x, b))
      )
        continue;
      rows.push({
        kind: "Agreement",
        id: x.id,
        title: x.title,
        desc: join(x.parties, x.expires && "Through " + x.expires),
        status: nearing(x, b) ? "Expires soon" : state,
        priority: history ? 0 : nearing(x, b) ? 2 : 1,
        at: x.updated,
      });
    }
  rows.sort(
    (a, b) =>
      b.priority - a.priority || b.at - a.at || a.title.localeCompare(b.title),
  );

  const tool =
    tab === "Trade" ? "trade" : (dispatch ?? (showPlace ? "map" : draft?.kind));
  const detail = !!(id || tool);
  const returnToList = () => {
    if (draft && id) {
      edit(undefined);
      fail("");
    } else go("Factions");
  };
  const selectFaction = (id: string) => {
    places(false);
    past(false);
    relate(undefined);
    go("Factions", id);
  };
  function openDispatch(mode: "visit" | "envoy", faction?: string) {
    chooseAuthority(faction);
    send(mode);
    fail("");
    tell("");
    detailPane.current?.scrollTo(0, 0);
    pane.current?.scrollTo(0, 0);
  }
  const listEntry = (item: (typeof rows)[number]) => {
    const Icon =
      item.kind === "Faction"
        ? Shield
        : item.kind === "Mission"
          ? Flag
          : Handshake;
    return (
      <button
        key={item.id}
        className="dip-row"
        aria-current={!tool && item.id === id}
        onClick={() =>
          go(
            item.kind === "Mission"
              ? "Missions"
              : item.kind === "Faction"
                ? "Factions"
                : "Agreements",
            item.id,
          )
        }
      >
        <Icon size={20} />
        <span>
          <strong>{item.title}</strong>
          <small>{join(item.kind, item.status)}</small>
          {item.desc && <small>{item.desc}</small>}
        </span>
        <ArrowRight size={16} />
      </button>
    );
  };
  return (
    <>
      <div ref={pane} className="dip-body">
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        <fieldset disabled={busy} className="dip-content">
          <div className="diplomatic-records" data-detail={detail}>
            <div className="dip-index">
              {!dm && characters.length > 1 && (
                <select
                  aria-label="Diplomatic character"
                  disabled={busy}
                  value={pc}
                  onChange={(e) => selectCharacter(e.target.value)}
                >
                  {options(characters)}
                </select>
              )}
              <nav aria-label="Diplomacy actions">
                {history && <strong>Sent · Diplomatic history</strong>}
                {!history && (
                  <>
                    {dm ? (
                      <>
                        <button
                          onClick={() => {
                            go("Factions");
                            start({ kind: "faction", value: blankFaction });
                          }}
                        >
                          <Landmark size={17} />
                          New faction
                        </button>
                        <button
                          onClick={() => {
                            go("Agreements");
                            start(newTerms());
                          }}
                        >
                          <ScrollText size={17} />
                          New agreement
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          aria-pressed={showPlace}
                          onClick={() => {
                            go("Factions");
                            places(true);
                          }}
                        >
                          <MapPin size={16} />
                          Choose on map
                        </button>
                        <button
                          aria-pressed={dispatch === "envoy"}
                          onClick={() => {
                            if (dispatch !== "envoy") {
                              go("Factions");
                              openDispatch("envoy");
                            }
                          }}
                        >
                          <Flag size={17} />
                          Dispatch an envoy
                        </button>
                        <button
                          aria-pressed={tab === "Trade"}
                          onClick={() => go("Trade")}
                        >
                          <Coins size={17} />
                          Trade
                        </button>
                      </>
                    )}
                  </>
                )}
              </nav>
              <input
                type="search"
                aria-label="Search diplomacy"
                placeholder="Search diplomacy…"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <div className="dip-filters">
                <select
                  aria-label="Filter diplomacy"
                  value={filterBy}
                  onChange={(e) => category(e.target.value)}
                >
                  {[
                    "All",
                    "Missions",
                    "Agreements",
                    ...(history ? [] : ["Factions"]),
                  ].map((k) => (
                    <option key={k} value={k}>
                      {k === "All" ? "All records" : k}
                    </option>
                  ))}
                </select>
                {dm && (
                  <select
                    aria-label="Filter by character"
                    value={scope}
                    onChange={(e) => filter(e.target.value)}
                  >
                    <option value="">All characters</option>
                    {options(b.characters)}
                  </select>
                )}
              </div>
              {principal && (
                <button className="dip-link" onClick={() => relate(undefined)}>
                  {principal.name} · Show all
                </button>
              )}
              {rows.map(listEntry)}
              {history && dm && !scope && filterBy === "All" && (
                <details>
                  <summary>Revision history</summary>
                  {b.changes
                    .filter((x) => match(x.label))
                    .map((x) => (
                      <button
                        className="dip-row"
                        key={x.subject + "-" + x.version}
                        onClick={() =>
                          go(
                            b.terms.some((z) => z.id === x.subject)
                              ? "Agreements"
                              : b.factions.some((z) => z.id === x.subject)
                                ? "Factions"
                                : "Missions",
                            x.subject,
                          )
                        }
                      >
                        <ScrollText size={17} />
                        <span>
                          {x.label}
                          <small>
                            {time(x.at)} · Revision {x.version}
                          </small>
                        </span>
                        <ArrowRight size={16} />
                      </button>
                    ))}
                </details>
              )}
              {!rows.length && (
                <p className="dip-empty">
                  {query || scope || filterBy !== "All"
                    ? "No matching records."
                    : history
                      ? "No completed missions or agreements."
                      : "No active diplomatic records."}
                </p>
              )}
              {!history && !dm && (
                <button className="dip-link" onClick={() => letter(pc)}>
                  <Feather size={16} />
                  Write letter
                </button>
              )}
            </div>
            <div className="dip-selection" ref={detailPane}>
              <div className="dip-pane" key={tool || id || "list"}>
                {detail && !dispatch && !draft && (
                  <button className="dip-link dip-back" onClick={returnToList}>
                    <ArrowLeft size={17} />
                    {history ? "Diplomatic history" : "Diplomacy"}
                  </button>
                )}
                {tab === "Trade" ? (
                  <>
                    <h3>Trade</h3>
                    <HoldingDesk
                      characterId={pc}
                      initial={
                        initial.characterId === pc ? initial.trade : undefined
                      }
                    />
                  </>
                ) : dispatch ? (
                  <Dispatch
                    book={b}
                    pc={pc}
                    capacity={as}
                    visit={dispatch === "visit"}
                    faction={authority}
                    selected={envoy ? envoy.id : ""}
                    cancel={() => {
                      send(undefined);
                      fail("");
                    }}
                    onSend={(task) =>
                      void run(task, "Missions", "Request sent.")
                    }
                  />
                ) : showPlace ? (
                  <>
                    <h3>Choose on map</h3>
                    <DiplomaticMap
                      book={b}
                      code={f?.hex || initial.hex}
                      choose={selectFaction}
                    />
                  </>
                ) : draft ? (
                  <>
                    <button className="dip-link" onClick={returnToList}>
                      <ArrowLeft size={16} />
                      Cancel
                    </button>
                    {draft.kind === "faction" ? (
                      <FactionForm initial={draft.value} book={b} save={save} />
                    ) : (
                      <TermsForm initial={draft.value} book={b} save={save} />
                    )}
                  </>
                ) : (
                  <>
                    {!detail && (
                      <div className="dip-welcome">
                        <Handshake size={37} />
                        <h3>{history ? "Diplomatic history" : "Diplomacy"}</h3>
                        <p>
                          {history
                            ? "Open a record to review its terms or the mission report."
                            : dm
                              ? "Choose a faction, mission or agreement to review."
                              : "Open a faction to write a letter, request an audience or send an envoy."}
                        </p>
                      </div>
                    )}
                    {f ? (
                      <>
                        <h3>{f.name}</h3>
                        <p>
                          {join(
                            f.leader,
                            f.headquarters,
                            f.hex,
                            f.secret ? "Private faction" : "Public faction",
                          )}
                        </p>
                        <p className="dip-text">{f.description}</p>
                        {b.missions
                          .filter(
                            (x) =>
                              x.faction === f.id &&
                              !ended(x) &&
                              (!related || x.capacity === as),
                          )
                          .map((x) => (
                            <button
                              key={x.id}
                              className="dip-link"
                              onClick={() => go("Missions", x.id)}
                            >
                              <Flag size={17} />
                              {join(x.name || x.as, stage(x, b.now))}
                            </button>
                          ))}
                        {f.members.map((u) => (
                          <p key={u.pc}>
                            {join(
                              names(b.characters, [u.pc])[0],
                              u.rank,
                              u.represent && "Can represent this faction",
                            )}
                          </p>
                        ))}
                        {f.lands.length > 0 && (
                          <p>{names(b.lands, f.lands).join(", ")}</p>
                        )}
                        {dm ? (
                          <>
                            <Private text={f.notes} />
                            <button
                              onClick={() =>
                                start({ kind: "faction", value: f }, f.version)
                              }
                            >
                              Edit faction
                            </button>
                          </>
                        ) : (
                          <>
                            <label>
                              Acting as
                              <select
                                value={as}
                                onChange={(e) => represent(e.target.value)}
                              >
                                {options(b.capacities)}
                              </select>
                            </label>
                            <div className="dip-tools">
                              <button
                                onClick={() =>
                                  letter(
                                    pc,
                                    f.office || undefined,
                                    greeting(
                                      f.name,
                                      as === "self"
                                        ? undefined
                                        : capacity?.name,
                                    ),
                                    f.name,
                                  )
                                }
                              >
                                <Feather size={16} />
                                Write letter{!f.office && " via DM"}
                              </button>
                              {f.hex && (
                                <button
                                  onClick={() => openDispatch("envoy", f.id)}
                                >
                                  Dispatch an envoy
                                </button>
                              )}
                              {b.present.includes(f.hex) && (
                                <button
                                  onClick={() => openDispatch("visit", f.id)}
                                >
                                  Request audience
                                </button>
                              )}
                            </div>
                          </>
                        )}
                        {currentTerms(b, f.id, related ? as : undefined).map(
                          (x) => (
                            <button
                              key={x.id}
                              className="dip-link"
                              onClick={() => go("Agreements", x.id)}
                            >
                              <Handshake size={17} />
                              {x.title}
                            </button>
                          ),
                        )}
                      </>
                    ) : t ? (
                      <>
                        <h3>{t.title}</h3>
                        <p>
                          {join(
                            statusOf(t, b.today),
                            t.start,
                            t.expires && "Through " + t.expires,
                          )}
                        </p>
                        <strong>{t.parties}</strong>
                        <p className="dip-text">{t.body}</p>
                        {links(t, b).length > 0 && (
                          <p>Linked to {links(t, b).join(", ")}</p>
                        )}
                        {dm && (
                          <>
                            <Private text={t.notes} />
                            <p>
                              Visible to{" "}
                              {[
                                "DM",
                                ...names(b.characters, t.readers),
                                ...names(b.factions, t.groups).map(
                                  (n) => n + " members",
                                ),
                              ].join(", ")}
                            </p>
                            <div className="dip-tools">
                              <button
                                onClick={() =>
                                  start({ kind: "terms", value: t }, t.version)
                                }
                              >
                                Edit agreement
                              </button>
                              {t.source && (
                                <button onClick={() => openSource(t.source!)}>
                                  Open {t.source.kind}
                                </button>
                              )}
                            </div>
                          </>
                        )}
                      </>
                    ) : m ? (
                      <>
                        <MissionView
                          key={m.id + m.version}
                          dm={dm}
                          mission={m}
                          book={b}
                          save={save}
                          open={openSource}
                        />
                        {m.retainer && (
                          <div className="dip-tools">
                            <button
                              onClick={() => map(!showMap)}
                              aria-expanded={showMap}
                            >
                              <MapPin size={16} />
                              {showMap ? "Hide map" : "View on map"}
                            </button>
                            {!dm &&
                              m.character === runningId &&
                              b.envoys.some((e) => e.id === m.retainer) && (
                                <button
                                  onClick={() => {
                                    closeInbox?.();
                                    window.dispatchEvent(
                                      new CustomEvent("pcm-show-retainer", {
                                        detail: {
                                          characterId: pc,
                                          retainer: m.retainer,
                                        },
                                      }),
                                    );
                                  }}
                                >
                                  View retainer
                                </button>
                              )}
                          </div>
                        )}
                        {showMap && (
                          <DiplomaticMap
                            code={m.back ? m.origin : m.destination}
                          />
                        )}
                      </>
                    ) : detail ? (
                      <p>Record unavailable.</p>
                    ) : null}
                  </>
                )}{" "}
              </div>
            </div>
          </div>
        </fieldset>
      </div>
    </>
  );
}
function Private({ text }: { text: string }) {
  return text ? <p className="dip-text dip-private">DM only · {text}</p> : null;
}

function Field({
  label,
  value,
  set,
  limit = 120,
  required = false,
  rows,
  date = false,
}: {
  label: string;
  value: string;
  set: (s: string) => void;
  limit?: number;
  required?: boolean;
  rows?: number;
  date?: boolean;
}) {
  return (
    <label>
      {label}
      {rows ? (
        <textarea
          value={value}
          rows={rows}
          required={required}
          maxLength={limit}
          onChange={(e) => set(e.target.value)}
        />
      ) : (
        <input
          type={date ? "date" : "text"}
          value={value}
          required={required}
          maxLength={limit}
          onChange={(e) => set(e.target.value)}
        />
      )}
    </label>
  );
}
function Check({
  yes,
  onToggle,
  children,
}: {
  yes: boolean;
  onToggle: (yes: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className="dip-check">
      <input
        type="checkbox"
        checked={yes}
        onChange={(e) => onToggle(e.target.checked)}
      />
      {children}
    </label>
  );
}
function Multi({
  label,
  items,
  ids,
  set,
}: {
  label: string;
  items: Named[];
  ids: string[];
  set: (ids: string[]) => void;
}) {
  const [q, change] = useState("");
  if (!items.length && !ids.length) return null;
  return (
    <details>
      <summary>
        {label} · {ids.length}
      </summary>
      {items.length > 8 && (
        <input
          aria-label={"Filter " + label}
          type="search"
          value={q}
          onChange={(e) => change(e.target.value)}
        />
      )}
      <div className="dip-list">
        {items
          .filter((i) => i.name.toLowerCase().includes(q.trim().toLowerCase()))
          .map((n) => (
            <Check
              key={n.id}
              yes={ids.includes(n.id)}
              onToggle={(yes) =>
                set(yes ? [...ids, n.id] : ids.filter((x) => x !== n.id))
              }
            >
              {n.name}
            </Check>
          ))}
        {ids
          .filter((id) => !items.some((i) => i.id === id))
          .map((id) => (
            <Check
              key={id}
              yes
              onToggle={() => set(ids.filter((x) => x !== id))}
            >
              Unavailable · clear to save
            </Check>
          ))}
      </div>
    </details>
  );
}
function FactionForm({
  initial,
  book: b,
  save,
}: {
  initial: Faction;
  book: Registry;
  save: Save;
}) {
  const [f, update] = useState(initial);
  const set =
    <K extends keyof Faction>(k: K) =>
    (v: Faction[K]) =>
      update((old) => ({ ...old, [k]: v }));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save({ kind: "faction", value: f });
      }}
    >
      <h3>{initial.name || "New faction"}</h3>
      <div className="dip-grid">
        <Field label="Faction name" value={f.name} set={set("name")} required />
        <Field label="Leadership" value={f.leader} set={set("leader")} />
        <Field
          label="Headquarters"
          value={f.headquarters}
          set={set("headquarters")}
        />
        <label>
          Regional destination
          <select value={f.hex} onChange={(e) => set("hex")(e.target.value)}>
            <option value="">Letters only</option>
            {options(b.places)}
          </select>
        </label>
        <label>
          Correspondent
          <select
            value={f.office}
            onChange={(e) => set("office")(e.target.value)}
          >
            <option value="">No contact selected</option>
            {options(b.npcs)}
          </select>
        </label>
        <Check yes={f.secret} onToggle={set("secret")}>
          Only members can see this faction
        </Check>
      </div>
      <Field
        label="Description for players"
        value={f.description}
        set={set("description")}
        rows={3}
        limit={2000}
      />
      <h4>Members and authority</h4>
      {f.members.map((m) => {
        const patch = (changes: Partial<typeof m>) =>
          set("members")(
            f.members.map((i) => (i === m ? { ...m, ...changes } : i)),
          );
        return (
          <div key={m.pc} className="dip-tools">
            <strong>{names(b.characters, [m.pc])[0] || "Unavailable"}</strong>
            <Field
              label="Rank"
              value={m.rank}
              set={(rank) => patch({ rank })}
            />
            <Check
              yes={m.represent}
              onToggle={(represent) => patch({ represent })}
            >
              May represent
            </Check>
            <button
              type="button"
              onClick={() => set("members")(f.members.filter((i) => i !== m))}
            >
              Remove
            </button>
          </div>
        );
      })}
      <label>
        Add member
        <select
          value=""
          onChange={(e) =>
            set("members")([
              ...f.members,
              { pc: e.target.value, rank: "", represent: false },
            ])
          }
        >
          <option value="" disabled>
            Select character
          </option>
          {options(
            b.characters.filter((c) => !f.members.some((m) => m.pc === c.id)),
          )}
        </select>
      </label>
      <Multi
        label="Linked holdings"
        items={b.lands}
        ids={f.lands}
        set={set("lands")}
      />
      <Field
        label="Private DM notes"
        value={f.notes}
        set={set("notes")}
        rows={2}
        limit={3000}
      />
      <button className="dip-main">Save faction</button>
    </form>
  );
}
function TermsForm({
  initial,
  book: b,
  save,
}: {
  initial: Terms;
  book: Registry;
  save: Save;
}) {
  const [t, update] = useState(initial);
  const set =
    <K extends keyof Terms>(k: K) =>
    (v: Terms[K]) =>
      update((old) => ({ ...old, [k]: v }));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save({ kind: "terms", value: t });
      }}
    >
      <h3>{initial.title || "New agreement"}</h3>
      <p>
        {t.source && "Linked to the original " + t.source.kind + ". "}This saves
        a written record. Handle payments, land and trade separately.
      </p>
      <div className="dip-grid">
        <Field
          label="Agreement title"
          value={t.title}
          required
          set={set("title")}
          limit={160}
        />
        <Field
          label="Parties"
          value={t.parties}
          required
          set={set("parties")}
          limit={500}
        />
      </div>
      <Field
        label="Agreed terms"
        value={t.body}
        required
        set={set("body")}
        limit={8000}
        rows={5}
      />
      <div className="dip-grid">
        <Field
          label="Effective date"
          date
          value={t.start}
          required
          set={set("start")}
        />
        <Field
          label="Last day (optional)"
          date
          value={t.expires}
          set={set("expires")}
        />
        <label>
          Status
          <select
            value={t.status}
            onChange={(e) => set("status")(e.target.value as Terms["status"])}
          >
            {endings.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <Check yes={t.remind} onToggle={set("remind")}>
          Flag in Diplomacy during the last 30 days
        </Check>
      </div>
      <h4>File with</h4>
      <div className="dip-grid">
        <Multi
          label="Characters"
          items={b.characters}
          ids={t.pcs}
          set={set("pcs")}
        />
        <Multi
          label="Factions"
          items={b.factions}
          ids={t.factions}
          set={set("factions")}
        />
        <Multi
          label="Holdings"
          items={b.lands}
          ids={t.lands}
          set={set("lands")}
        />
        <Multi label="NPCs" items={b.npcs} ids={t.npcs} set={set("npcs")} />
      </div>
      <h4>Who can read these terms?</h4>
      <p>
        Only the DM and readers selected below. Faction access follows
        membership.
      </p>
      <div className="dip-grid">
        <Multi
          label="Share with characters"
          items={b.characters}
          ids={t.readers}
          set={set("readers")}
        />
        <Multi
          label="Share with faction members"
          items={b.factions}
          ids={t.groups}
          set={set("groups")}
        />
      </div>
      <Field
        label="Private DM notes"
        value={t.notes}
        set={set("notes")}
        rows={2}
        limit={3000}
      />
      <button className="dip-main">Save agreement</button>
    </form>
  );
}
const endedIndex = (status: string) =>
  status === "Outbound"
    ? 0
    : status === "Returning"
      ? 2
      : ["Report", "Declined"].includes(status)
        ? 3
        : 1;
function MissionView({
  mission: m,
  book,
  save,
  open,
  dm,
}: {
  mission: Entry<Mission>;
  book: Registry;
  save: Save;
  open: (s: Source) => void;
  dm: boolean;
}) {
  const [message, write] = useState("");
  const status = stage(m, book.now);
  const act = (
    op: Extract<Edit, { kind: "mission" }>["op"],
    label: string,
    main = false,
  ) => (
    <button
      className={main ? "dip-main" : ""}
      disabled={!message.trim()}
      onClick={() => save({ kind: "mission", op, message })}
    >
      {label}
    </button>
  );
  return (
    <>
      <h3>{m.recipient}</h3>
      <p>{join(status, m.place, m.as)}</p>
      {m.retainer && (
        <>
          <ol className="mission-legs" aria-label="Mission progress">
            {["Outbound", "Audience", "Returning", "Report"].map((step, i) => (
              <li
                aria-current={i === endedIndex(status) ? "step" : undefined}
                key={step}
              >
                {step}
              </li>
            ))}
          </ol>
          {legLabel(m, book.now) && <strong>{legLabel(m, book.now)}</strong>}
        </>
      )}
      {m.retainer && (
        <p>
          {join(
            m.name,
            m.authority,
            m.origin + " → " + m.destination,
            m.miles + " miles",
            m.arrival <= book.now && "Arrived " + time(m.arrival),
          )}
        </p>
      )}
      <p className="dip-text">{m.body}</p>
      {m.instructions && (
        <p className="dip-private dip-text">
          Private instructions · {m.instructions}
        </p>
      )}
      {dm && !!m.checks?.length && (
        <Private text={"Possible encounters · " + m.checks.join(", ")} />
      )}
      {m.opened && (
        <button
          onClick={() =>
            open({
              kind: "chat",
              thread: "audience:" + m.id,
              characterId: m.character,
            })
          }
        >
          Open audience
        </button>
      )}
      {m.report && <p className="dip-text">{m.report}</p>}
      {m.back !== undefined && m.back <= book.now && m.retainer && (
        <p>Returned · {time(m.back)}</p>
      )}
      {dm && m.back === undefined && (
        <>
          <Field
            label={
              m.opened
                ? "Report for the player"
                : "Opening reply or report for the player"
            }
            rows={4}
            limit={2000}
            value={message}
            set={write}
          />
          <div className="dip-tools">
            {status === "Awaiting audience" && (
              <>
                {act("grant", "Grant audience", true)}
                {act("decline", "Decline")}
              </>
            )}
            {m.arrival <= book.now &&
              act(
                "finish",
                m.retainer ? "Send home" : "Finish mission",
                !!m.opened,
              )}
            {m.retainer && act("release", "Release immediately")}
          </div>
          {m.opened && (
            <p>
              Finish here to release the representative. The conversation stays
              available in Active chats.
            </p>
          )}
        </>
      )}
    </>
  );
}
