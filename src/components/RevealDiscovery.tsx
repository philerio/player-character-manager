import { useRef, useState } from "react";
import { siteLabel } from "../../shared/knowledge";
import {
  areaDiscovery,
  type MapArea,
  composeDiscovery,
  discoveryLevels,
  discoveryNotice,
  revealChoices,
  scoutFindings,
  travelKnown,
  type DiscoveryLevel,
  type DiscoveryRecipient,
} from "../../shared/disclosures";
import { scoutSite, scoutInhabitants } from "../../shared/scoutSigns";
import { addresses, fields } from "../../shared/mapEditor";
import type { WorldFact, LocalOrder } from "../../shared/knowledge";
import type { AtlasHex } from "../app/worldAtlas";
import { campaignDate } from "../app/campaignClock";
import { postSheetAction } from "../google-sheets-api";
import type { PresenceModel } from "./WorldPresence";

type Props = {
  recipient?: string;
  initialSite?: number;
  order?: LocalOrder;
  hex: Pick<AtlasHex, "id" | "hexId">;
  at: string;
  model: Pick<PresenceModel, "owners"> &
    Partial<Pick<PresenceModel, "hexes" | "refresh">> & {
      pcs: DiscoveryRecipient[];
    };
  fact?: WorldFact;
  areaFacts?: WorldFact[];
  reload: (message: string) => void;
};
export function RevealDiscovery(props: Props) {
  const [open, setOpen] = useState<"single" | "area">();
  if (!open)
    return (
      <>
        <button className="sight-add" onClick={() => setOpen("single")}>
          {props.order ? "Resolve scouting" : "Reveal discovery"}
        </button>
        {props.areaFacts?.some((f) => f.place.cellKey && f.terrain) && (
          <button className="sight-add" onClick={() => setOpen("area")}>
            Reveal map area
          </button>
        )}
      </>
    );
  return (
    <RevealForm
      {...props}
      areaFacts={open === "area" ? props.areaFacts : undefined}
      close={() => setOpen(undefined)}
    />
  );
}
export function RevealForm({
  initialSite,
  recipient,
  order,
  hex,
  at,
  model: m,
  fact: published,
  areaFacts,
  reload,
  close,
  dismiss,
}: Props & { close: () => void; dismiss?: () => void }) {
  const review = order?.status === "review";
  const current = review ? (order.searchFact ?? undefined) : published;
  const [fact] = useState(current);
  const [map] = useState(areaFacts);
  const [keys, setKeys] = useState<string[]>(
    at && current?.terrain ? [at] : [],
  );
  const [symbols, setSymbols] = useState(false);
  const [routes, setRoutes] = useState(false);
  const tiles = new Map(
    map
      ?.filter((f) => f.terrain && f.place.cellKey)
      .map((f) => [f.place.cellKey!, f]),
  );
  const available = addresses.filter((key) => tiles.has(key));
  const stale = map
    ? keys.some(
        (k) =>
          areaFacts?.find((f) => f.place.cellKey === k)?.version !==
          tiles.get(k)?.version,
      )
    : current?.version !== fact?.version;
  const [selected, select] = useState<string[]>(
    order
      ? [order.characterId]
      : recipient && m.pcs.some((p) => p.characterId === recipient)
        ? [recipient]
        : [],
  );
  const [level, setLevel] = useState<DiscoveryLevel>(
    order || map ? "Surveyed" : at ? "Located" : "Rumored",
  );
  const attempt = useRef<{ key: string; id: string } | undefined>(undefined);
  const rumor = level === "Rumored";
  const [scouted, markScouted] = useState(!!order);
  const [search, filter] = useState("");
  const [date, setDate] = useState(() => order?.searchDate ?? campaignDate());
  const [note, write] = useState("");
  const findings = review && fact ? scoutFindings(at, fact) : undefined;
  const [terrain, showTerrain] = useState(!!fact?.terrain);
  const [selectedSites, showSites] = useState<number[]>(
    initialSite === undefined ? (findings?.sites ?? []) : [initialSite],
  );
  const [identified, identify] = useState<number[]>([]);
  const [inhabitants, showPeople] = useState(!!findings?.inhabitants);
  const [crops, showCrops] = useState(!!findings?.fields);
  const { ways, sites: choices } = revealChoices(at, fact);
  const dungeons = choices.flatMap((site, i) =>
    site.landmark === "Dungeon" ? [i] : [],
  );
  const defaults = ways.flatMap((w, i) => (w.secret ? [] : [i]));
  const [lines, showLines] = useState<number[]>(
    findings?.ways ?? (order && !review ? defaults : []),
  );
  const [destinations, reveal] = useState<number[]>([]);
  const destination = (id?: string) =>
    id && m.hexes?.find((h) => h.hexId === id)?.id;
  const [busy, pending] = useState(false);
  const [error, warn] = useState("");
  const d = fact?.discovery;
  const selection = {
    version: fact?.version ?? 0,
    level,
    sites: selectedSites,
    revealedDungeons: scouted && identified.length ? identified : undefined,
    terrain: !rumor && terrain,
    ways: rumor ? [] : lines,
    destinations: rumor ? [] : destinations,
    fields: !rumor && crops,
    inhabitants: !rumor && inhabitants,
    note,
  };
  const report = composeDiscovery(selection, at, fact, destination, scouted);
  const area: MapArea | undefined =
    map && level !== "Rumored"
      ? {
          cells: available
            .filter((k) => keys.includes(k))
            .map((key) => ({ key, version: tiles.get(key)!.version })),
          level,
          landmarks: symbols,
          routes,
          fields: crops,
        }
      : undefined;
  const group =
    area && map ? areaDiscovery(area, map, hex.id, date) : undefined;
  const description = (map ? group : report)?.description ?? "";
  const source = scouted ? "Scouting" : "At the table";
  const preview =
    group?.notice ??
    discoveryNotice(level, hex.id, at, description, source, date.trim());
  const recipients: DiscoveryRecipient[] = m.pcs
    .filter((pc) => selected.includes(pc.characterId))
    .map(({ characterId, playerId, name }) => ({
      characterId,
      playerId,
      name,
    }));
  const pcs = m.pcs.filter(
    (pc) =>
      selected.includes(pc.characterId) ||
      [pc.name, m.owners.get(pc.playerId)].some((s) =>
        s?.toLowerCase().includes(search.toLowerCase()),
      ),
  );
  async function send() {
    if (busy) return;
    pending(true);
    warn("");
    try {
      const payload = {
        characterId: recipients[0].characterId,
        place: {
          hexId: hex.hexId!,
          cellKey: map ? undefined : at || undefined,
        },
        description,
        source,
        orderId: order?.id,
        date: date.trim(),
        reveal: area ? { recipients, area } : { recipients, selection },
      };
      const key = JSON.stringify(payload);
      if (attempt.current?.key !== key)
        attempt.current = { key, id: crypto.randomUUID() };
      await postSheetAction("world.report", {
        ...payload,
        commandId: attempt.current.id,
      });
      if (!dismiss) close();
      if (order) void m.refresh?.();
      reload(
        "Discovery recorded for " +
          selected.length +
          " character" +
          (selected.length === 1 ? "" : "s") +
          (group
            ? " · " + group.description + ". One Inbox report each."
            : ". Inbox notices sent."),
      );
    } catch (e) {
      warn(
        e instanceof Error
          ? e.message
          : "No confirmation. Retry the same report to check delivery.",
      );
    } finally {
      pending(false);
    }
  }
  return (
    <fieldset className="discovery-form" disabled={busy}>
      <legend>
        {review ? "Review scouting" : "Reveal"} {hex.id} ·{" "}
        {map ? "Map area" : at || "Regional rumor"}
      </legend>
      <p>
        {review
          ? fact
            ? "Review what the scouts found at the time of the search. Uncheck anything you want to withhold."
            : "No map was published here when the scouts searched. Write a report or close without revealing anything."
          : "This sends a dated report to each character’s Inbox. It does not move them or grant live sight."}
      </p>
      {scouted && !!dungeons.length && (
        <section className="scout-dungeons">
          <strong>Dungeon discovery</strong>
          <p>
            Each dungeon stays hidden unless you choose to reveal it. Contents
            and DM notes stay private.
          </p>
          {dungeons.map((i, index) => {
            const site = choices[i];
            const name = site.siteName || "Dungeon " + (index + 1);
            return (
              <label key={i}>
                {name}
                {site.mode === "private" && " · DM reveal only"}
                <select
                  value={
                    identified.includes(i)
                      ? "reveal"
                      : selectedSites.includes(i)
                        ? "ruins"
                        : "withhold"
                  }
                  onChange={(e) => {
                    const decision = e.target.value;
                    const other = selectedSites.filter((n) => n !== i);
                    const named = identified.filter((n) => n !== i);
                    showSites(decision === "withhold" ? other : [...other, i]);
                    identify(decision === "reveal" ? [...named, i] : named);
                  }}
                >
                  <option value="withhold">Withhold discovery</option>
                  <option value="ruins">Show only ruins</option>
                  <option value="reveal">
                    {site.mode === "private"
                      ? "Reveal as DM"
                      : "Reveal dungeon"}
                  </option>
                </select>
              </label>
            );
          })}
        </section>
      )}
      {map && (
        <section className="reveal-area">
          <strong>
            Terrain · {keys.length} of {available.length} selected
          </strong>
          <div>
            <button type="button" onClick={() => setKeys(available)}>
              Select all {available.length}
            </button>
            <button
              type="button"
              disabled={!keys.length}
              onClick={() => setKeys([])}
            >
              Clear selection
            </button>
          </div>
          {available.length < addresses.length && (
            <p>Only subhexes with published terrain are available.</p>
          )}
          <details>
            <summary>Choose subhexes</summary>
            <div className="reveal-cells">
              {available.map((key) => (
                <button
                  type="button"
                  key={key}
                  aria-pressed={keys.includes(key)}
                  title={key + " · " + tiles.get(key)?.terrain}
                  onClick={() =>
                    setKeys(
                      keys.includes(key)
                        ? keys.filter((k) => k !== key)
                        : [...keys, key],
                    )
                  }
                >
                  {keys.includes(key) ? "✓ " : ""}
                  {key}
                </button>
              ))}
            </div>
          </details>
          <label>
            <input
              type="checkbox"
              checked={symbols}
              onChange={(e) => setSymbols(e.target.checked)}
            />
            Include landmarks, including hidden sites
          </label>
          <label>
            <input
              type="checkbox"
              checked={routes}
              onChange={(e) => setRoutes(e.target.checked)}
            />
            Include roads, waterways and crossings
          </label>
          <label>
            <input
              type="checkbox"
              checked={crops}
              onChange={(e) => showCrops(e.target.checked)}
            />
            Include fields
          </label>
          <p>
            Omits DM-only sites, secret routes, exit destinations and
            inhabitants. Dungeons appear as ruins.
          </p>
        </section>
      )}
      {(at || map) && (
        <label>
          Discovery level
          <select
            value={level}
            onChange={(e) => setLevel(e.target.value as DiscoveryLevel)}
          >
            {discoveryLevels
              .filter((l) => (!scouted && !map) || l !== "Rumored")
              .map((l) => (
                <option key={l}>{l}</option>
              ))}
          </select>
        </label>
      )}
      <p>
        {rumor
          ? "Share the regional hex only. Leave exact directions and coordinates out of the text."
          : travelKnown(level)
            ? "Selected sites can be chosen for travel. Only checked details are shared."
            : "Marks the subhex. A visit or survey is needed to choose a site for travel."}
      </p>
      {!order && (
        <>
          <label>
            Find characters
            <input
              type="search"
              value={search}
              onChange={(e) => filter(e.target.value)}
            />
          </label>
          {!!search.trim() && pcs.length > 1 && (
            <button
              type="button"
              onClick={() => select(pcs.map((p) => p.characterId))}
            >
              Select all shown ({pcs.length})
            </button>
          )}
          <div className="discovery-pcs">
            {pcs.map((pc) => (
              <label key={pc.characterId}>
                <input
                  type="checkbox"
                  checked={selected.includes(pc.characterId)}
                  onChange={(e) =>
                    select(
                      e.target.checked
                        ? [...selected, pc.characterId]
                        : selected.filter((id) => id !== pc.characterId),
                    )
                  }
                />
                {pc.name} · {m.owners.get(pc.playerId)}
              </label>
            ))}
          </div>
          {at && !map && (
            <label>
              <input
                type="checkbox"
                checked={scouted}
                onChange={(e) => {
                  markScouted(e.target.checked);
                  showSites(selectedSites.filter((i) => !dungeons.includes(i)));
                  identify([]);
                  setLevel(e.target.checked ? "Surveyed" : "Located");
                  showLines(e.target.checked ? defaults : []);
                  reveal([]);
                }}
              />
              Scouted at the table
            </label>
          )}
        </>
      )}
      {!map && (
        <>
          {!rumor && !review && !fact?.terrain && (
            <p role="status" className="reveal-warning">
              No published terrain here. This report leaves the ground fogged.
              To share terrain, publish it in World → Edit map → Review &amp;
              publish first.
            </p>
          )}
          {!rumor && fact?.terrain && (
            <label>
              <input
                type="checkbox"
                checked={terrain}
                onChange={(e) => showTerrain(e.target.checked)}
              />
              Reveal terrain · {fact.terrain}
            </label>
          )}
          {!rumor && !!((fact?.drawing ?? 0) & fields) && (
            <label>
              <input
                type="checkbox"
                checked={crops}
                onChange={(e) => showCrops(e.target.checked)}
              />
              Fields
            </label>
          )}
          {!rumor &&
            ways.map((way, i) => (
              <div key={i}>
                <label>
                  <input
                    type="checkbox"
                    checked={lines.includes(i)}
                    onChange={(e) => {
                      showLines(
                        e.target.checked
                          ? [...lines, i]
                          : lines.filter((n) => n !== i),
                      );
                      reveal(destinations.filter((n) => n !== i));
                    }}
                  />
                  {way.label}
                  {way.secret ? " · DM only" : ""}
                </label>
                {lines.includes(i) && destination(way.destination) && (
                  <label>
                    <input
                      type="checkbox"
                      checked={destinations.includes(i)}
                      onChange={(e) =>
                        reveal(
                          e.target.checked
                            ? [...destinations, i]
                            : destinations.filter((n) => n !== i),
                        )
                      }
                    />
                    Also reveal destination {destination(way.destination)}
                  </label>
                )}
              </div>
            ))}
          {choices.map((s, i) =>
            scouted && s.landmark === "Dungeon" ? null : (
              <label key={i}>
                <input
                  type="checkbox"
                  checked={selectedSites.includes(i)}
                  onChange={(e) =>
                    showSites(
                      e.target.checked
                        ? [...selectedSites, i]
                        : selectedSites.filter((n) => n !== i),
                    )
                  }
                />
                {siteLabel(s)}
                {scouted && s.mode === "private" && " · DM only"}
                {scouted &&
                  siteLabel(s) !== siteLabel(scoutSite(s)) &&
                  " → " + siteLabel(scoutSite(s))}
              </label>
            ),
          )}
          {!rumor && d?.inhabitants && (
            <label>
              <input
                type="checkbox"
                checked={inhabitants}
                onChange={(e) => showPeople(e.target.checked)}
              />
              {scouted ? scoutInhabitants(d.inhabitants) : d.inhabitants}
            </label>
          )}
          <label>
            What they discovered
            <textarea
              rows={2}
              maxLength={500}
              value={note}
              onChange={(e) => write(e.target.value)}
            />
          </label>
        </>
      )}
      <label>
        Campaign date
        <input
          maxLength={60}
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </label>
      <div className="discovery-preview">
        <b>Recipients ({recipients.length})</b>
        {recipients.length ? (
          <ul>
            {recipients.map((r) => (
              <li key={r.characterId}>
                {r.name} · {m.owners.get(r.playerId)}
              </li>
            ))}
          </ul>
        ) : (
          <p>Select the characters who learned this.</p>
        )}
        {!map && !rumor && (
          <div className={terrain ? undefined : "reveal-warning"}>
            {terrain
              ? "Map update · " + fact?.terrain
              : "No terrain included. This will not lift ground fog."}
          </div>
        )}
        <b>Inbox preview</b>
        <h4>{preview.subject}</h4>
        <p className={map ? "area-report" : undefined}>
          {description
            ? preview.body
            : map
              ? keys.length
                ? "This report is too long. Select fewer tiles or fewer layers."
                : "Select one or more subhexes."
              : "Choose details or enter a description."}
        </p>
      </div>
      {stale && (
        <p role="alert">
          This subhex changed. Reopen the discovery to review its new details.
        </p>
      )}
      {selected.length !== recipients.length && (
        <p role="alert">
          A selected character is unavailable. Reopen the discovery before
          sending.
        </p>
      )}
      {description.length > 500 && (
        <p>Shorten the description to 500 characters.</p>
      )}
      {error && <p role="alert">{error}</p>}
      <button
        className="atlas-open"
        onClick={send}
        disabled={
          stale ||
          selected.length !== recipients.length ||
          !description ||
          description.length > 500 ||
          !date.trim() ||
          !selected.length
        }
      >
        {order
          ? order.status === "review"
            ? "Send scouting report"
            : "Send report and release scouts"
          : map
            ? "Reveal " +
              keys.length +
              (keys.length === 1 ? " subhex" : " subhexes") +
              " to " +
              selected.length +
              " selected"
            : "Reveal to " + selected.length + " selected"}
      </button>
      <button onClick={close}>Cancel</button>
      {dismiss && (
        <button type="button" className="secondary-action" onClick={dismiss}>
          Close without discovery
        </button>
      )}
    </fieldset>
  );
}
