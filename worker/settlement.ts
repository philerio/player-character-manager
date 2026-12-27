import { coastal } from "../shared/waterChart";
import {
  type Door,
  type Panorama,
  guestView,
  subsistence,
  listingName,
} from "../shared/settlement";
import { discoverySites, siteLabel, type Discovery } from "../shared/knowledge";
import { cellSites, type MapCell } from "../shared/mapEditor";
import { canHost, settlements } from "../shared/siteDirectory";
import { commandHash } from "./game";
import { ApiError } from "./errors";
import type { SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";
import { requirePresence } from "./presence";
import { defaultStock, sellsEquipment } from "../shared/provisioner";
import { capitalKind } from "../shared/capitals";

type Destination = {
  scheduled?: boolean;
  door: Door;
  id: string;
  kind: string;
  version: number;
  thief: boolean;
};
const eligible =
  "SELECT 1 FROM character_classes c WHERE c.character_id=? AND c.revision=(SELECT max(revision) FROM character_sheets WHERE character_id=c.character_id) AND lower(trim(c.label))='thief' AND c.level>0";
const unavailable = () =>
  new ApiError(
    403,
    "Return to your current location to check available settlements.",
  );

export function localMarketId(hexId: string, cell: string, name: string) {
  return "local/" + JSON.stringify([hexId, cell, name.trim().normalize("NFC")]);
}

export async function visitorDoors(
  access: Pick<SessionAccess, "db" | "player" | "target" | "requireCurrent">,
  hexId: string,
  visit: number,
): Promise<Destination[]> {
  const { db, target } = access;
  if (access.player.role !== "player") return [];
  const pos = await db
    .prepare(
      `SELECT p.cell_key, m.version AS mapVersion, json_extract(m.published,'$.cells') AS cells
     FROM geo_presence p LEFT JOIN geo_editor_maps m ON m.hex_id=p.hex_id
     WHERE p.hex_id=? AND p.character_id=? AND p.version=?`,
    )
    .bind(hexId, target.id, visit)
    .first<Row>();
  if (!pos) return [];

  // A regional visit includes the printed place and every published settlement
  // known to this character. A directory record alone never reveals a site.
  const markers = new Map<
    string,
    { cell: string; name: string; kind: string }
  >();
  const markets: Row[] = [];
  if (pos.cells) {
    const cells: Record<string, MapCell> = JSON.parse(pos.cells);
    const [facts, reports] = await Promise.all([
      db
        .prepare(
          `SELECT f.cell_key, f.id, f.discovery, EXISTS(
            SELECT 1 FROM geo_sight_memory m WHERE m.character_id=? AND m.hex_id=f.hex_id
              AND m.cell_key=f.cell_key AND m.fact_id=f.id
          ) AS seen FROM geo_sight_latest f
          WHERE f.hex_id=? AND f.cell_key IS NOT NULL AND f.discovery IS NOT NULL`,
        )
        .bind(target.id, hexId)
        .all<Row>(),
      db
        .prepare(
          `SELECT DISTINCT m.cell_key, j.value AS label
        FROM geo_sight_memory m, json_each(m.disclosure,'$.sites') j
        WHERE m.character_id=? AND m.hex_id=? AND m.disclosure IS NOT NULL
        AND json_extract(m.disclosure,'$.level') IN ('Located','Visited','Surveyed')`,
        )
        .bind(target.id, hexId)
        .all<Row>(),
    ]);
    const disclosed = new Set(
      reports.results.map((r) => r.cell_key + ":" + r.label),
    );
    const visibleFacts = new Set<number>();
    for (const fact of facts.results) {
      const cell = fact.cell_key;
      const sites = cellSites(cells[cell]);
      if (!sites.length) continue;
      const current = discoverySites(JSON.parse(fact.discovery) as Discovery);
      for (const marker of sites) {
        const name = marker.siteName?.trim(),
          kind = marker.landmark;
        if (!name || !canHost(kind)) continue;
        const matches = current.filter(
          (s) => s.landmark === kind && s.siteName === name,
        );
        if (matches.length !== 1) continue;
        const mode = matches[0].mode;
        if (
          mode !== "mapped" &&
          !(
            (cell === pos.cell_key || fact.seen) &&
            (mode === "passage" || mode === "visit")
          ) &&
          !disclosed.has(cell + ":" + siteLabel(marker))
        )
          continue;
        if (marker.directoryId) {
          markers.set(marker.directoryId, { cell, name, kind });
        } else if (
          settlements.some((k) => k === kind) &&
          sites.filter((s) => s.siteName?.trim() === name).length === 1
        ) {
          // Named settlements on an Inhabitants map may predate the directory.
          markets.push({
            id: localMarketId(hexId, cell, name),
            cell_key: cell,
            name,
            kind,
            version: 0,
          });
        } else continue;
        visibleFacts.add(fact.id);
      }
    }
    if (visibleFacts.size)
      access.requireCurrent(
        `EXISTS(SELECT 1 FROM geo_editor_maps WHERE hex_id=? AND version=?)
       AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM geo_sight_latest f WHERE f.id=j.value))`,
        hexId,
        pos.mapVersion,
        JSON.stringify([...visibleFacts]),
      );
  }

  const { results } = await db
    .prepare(
      `SELECT s.id,s.kind,s.name,s.cell_key,l.caption,coalesce(r.version,0) version,
      json_extract(r.details,'$.panorama.open') AS open,
      json_extract(r.details,'$.panorama.culture') AS culture, json_extract(r.details,'$.panorama.scene') AS scene,
      l.site_id IS NOT NULL AND EXISTS(SELECT 1 FROM geo_water_routes w
        WHERE (w.origin=s.hex_id OR w.destination=s.hex_id)
        AND json_extract(w.details,'$.open')=1 AND json_type(w.details,'$.service')='object') AS scheduled
     FROM geo_sites s LEFT JOIN geo_directory_revisions r ON r.site_id=s.id
       AND r.version=(SELECT max(version) FROM geo_directory_revisions WHERE site_id=s.id)
     LEFT JOIN geo_printed_labels l ON l.site_id=s.id
     WHERE s.hex_id=? AND (l.site_id IS NOT NULL OR s.id IN (SELECT value FROM json_each(?)))
       AND coalesce(json_extract(r.details,'$.panorama.open'),1)=1`,
    )
    .bind(hexId, JSON.stringify([...markers.keys()]))
    .all<Row>();
  const available = results.filter((r) => {
    if (r.caption) return true;
    const marker = markers.get(r.id);
    return (
      marker &&
      marker.cell === r.cell_key &&
      marker.kind === r.kind &&
      marker.name === r.name &&
      (r.open || settlements.some((k) => k === r.kind) || coastal(hexId))
    );
  });
  available.push(...markets);
  if (!available.length) return [];
  // Keep guards bounded even when the hex has many separate shop menus.
  if (results.length)
    access.requireCurrent(
      `NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE
      coalesce((SELECT max(version) FROM geo_directory_revisions WHERE site_id=j.value->>0),0)<>j.value->>1)`,
      JSON.stringify(results.map((r) => [r.id, r.version])),
    );
  const thief = !!(await db.prepare(eligible).bind(target.id).first());
  access.requireCurrent("EXISTS(" + eligible + ")=?", target.id, Number(thief));
  const rank = (r: Row) =>
    pos.cell_key && r.cell_key === pos.cell_key ? 0 : r.caption ? 1 : 2;
  available.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      a.name.localeCompare(b.name) ||
      a.id.localeCompare(b.id),
  );
  return Promise.all(
    available.map(async (r) => {
      let kind = r.kind === "settlement" ? "Settlement" : r.kind;
      if (r.caption && (kind === "Settlement" || !r.open)) {
        const size = capitalKind(hexId.split("/").at(-1)!);
        kind = size === "Keep" || size === "Town" ? size : "City";
      }
      const key = await commandHash({
        id: r.id,
        revision: r.version,
        pc: target.id,
        visit,
        thief,
      });
      return {
        scheduled: !!r.scheduled || coastal(hexId),
        door: {
          key,
          kind,
          ...(r.scene ? { scene: r.scene } : {}),
          ...(r.culture ? { culture: r.culture } : {}),
          name: r.caption ?? r.name,
          ...(!r.caption ? { cellKey: r.cell_key } : {}),
        },
        id: r.id,
        kind,
        version: r.version,
        thief,
      };
    }),
  );
}

export async function visitDirectory(
  access: SessionAccess,
  { hexId, visit, key }: Row,
  includeArt = false,
) {
  if (
    access.player.role !== "player" ||
    (await requirePresence(access, hexId)) !== visit
  )
    throw unavailable();
  const choice = (await visitorDoors(access, hexId, visit)).find(
    (x) => x.door.key === key,
  );
  if (!choice) throw unavailable();
  return readDirectory(access, choice, includeArt);
}

// The regional shortcut uses the very same visitor permissions as the docks.
export async function departureDock(
  access: SessionAccess,
  hexId: string,
  site: string,
  visit: number,
) {
  const choice = (await visitorDoors(access, hexId, visit)).find(
    (x) => x.id === site && !x.door.cellKey,
  );
  if (choice?.scheduled) {
    const { settlement } = await readDirectory(access, choice, false);
    if (settlement.entries.some((s) => s.type === "Harbor" && !s.closed))
      return choice.version;
  }
  throw new ApiError(409, "Scheduled passage is unavailable at this port.");
}

async function readDirectory(
  access: SessionAccess,
  choice: Destination,
  includeArt: boolean,
) {
  const row = await access.db
    .prepare(
      includeArt
        ? "SELECT json_extract(details,'$.panorama') AS panorama FROM geo_directory_revisions WHERE site_id=? AND version=?"
        : "SELECT json_remove(json_extract(details,'$.panorama'),'$.image','$.map') AS panorama FROM geo_directory_revisions WHERE site_id=? AND version=?",
    )
    .bind(choice.id, choice.version)
    .first<{ panorama: string }>();
  if (choice.version && !row) throw unavailable();
  const p: Panorama = row?.panorama
    ? JSON.parse(row.panorama)
    : { open: true, culture: "Lowland", entries: [] };
  const settlement = guestView(
    choice.door,
    choice.kind,
    p,
    access.target.id,
    choice.thief,
  );
  if (choice.scheduled && !p.entries.some((e) => e.type === "Harbor")) {
    let id = "@docks";
    while (p.entries.some((e) => e.id === id)) id += "-";
    settlement.entries.push({ id, type: "Harbor", automatic: true });
  }
  return {
    site: choice.id,
    version: choice.version,
    entries: p.entries,
    settlement,
  };
}
export async function verifyService(
  access: SessionAccess,
  input: Row,
  type: "Training" | "Recruitment" | "Moneychanger",
) {
  const { settlement, site } = await visitDirectory(access, input);
  const service = settlement.entries.find((e) => e.id === input.serviceId);
  if (!service || service.closed || service.type !== type) throw unavailable();
  return { settlement, site, service };
}
export async function currentSpeaker(access: SessionAccess, input: Row) {
  // Circles are printed services independent of the local shop list.
  if (input.key === "@circle" && input.serviceId === "@circle") {
    if (
      access.player.role !== "player" ||
      (await requirePresence(access, input.hexId)) !== input.visit
    )
      throw unavailable();
    const place = await access.db
      .prepare(
        "SELECT l.site_id,l.caption,coalesce((SELECT max(version) FROM geo_directory_revisions WHERE site_id=l.site_id),0) version FROM geo_presence p JOIN geo_printed_labels l USING(hex_id,site_id) WHERE p.character_id=? AND p.hex_id=? AND p.version=?",
      )
      .bind(access.target.id, input.hexId, input.visit)
      .first<{ site_id: string; caption: string; version: number }>();
    if (!place) throw unavailable();
    access.requireCurrent(
      "EXISTS(SELECT 1 FROM geo_presence WHERE character_id=? AND version=? AND site_id=?)",
      access.target.id,
      input.visit,
      place.site_id,
    );
    // A directory entry is at most 80 characters. Never attach its private NPC to the keeper.
    const service_id = "@circle/".padEnd(81, "-");
    const encounter = await commandHash({
      site: place.site_id,
      service: service_id,
      visit: input.visit,
      pc: access.target.id,
      owner: access.target.player_id,
    });
    return withCounter(access, input.hexId, undefined, {
      encounter,
      serviceType: "Other service",
      site_id: place.site_id,
      directory_version: place.version,
      service_id,
      place: place.caption,
      speaker: "Circle keeper",
      visit: input.visit,
    });
  }
  const directory = await visitDirectory(access, input);
  const speaker = await speakerAt(access, input, directory);
  return withCounter(
    access,
    input.hexId,
    directory.settlement.cellKey,
    speaker,
  );
}

// Dialogue references an immutable directory revision. A printed service or a
// discovered town bank may predate any directory entry. Save only the verified
// public location with its first message, without creating an editable place.
async function withCounter<
  T extends { directory_version: number; site_id: string; place: string },
>(
  access: SessionAccess,
  hexId: string,
  cellKey: string | undefined,
  speaker: T,
) {
  if (speaker.directory_version) return speaker;
  const id =
    "counter/" +
    (await commandHash({
      source: speaker.site_id,
      hexId,
      cellKey: cellKey ?? null,
      place: speaker.place,
    }));
  const details = JSON.stringify({ hexId, cellKey, name: speaker.place });
  return {
    ...speaker,
    site_id: id,
    directory_version: 1,
    counterStatements: [
      access.db
        .prepare(
          "INSERT INTO geo_sites(id,hex_id,cell_key,kind,name) VALUES(?,?,?,'counter',?) ON CONFLICT(id) DO NOTHING",
        )
        .bind(id, hexId, cellKey ?? null, speaker.place),
      access.db
        .prepare(
          "INSERT INTO geo_directory_revisions(site_id,version,actor_id,command_id,details) VALUES(?,1,?,?,?) ON CONFLICT(site_id,version) DO NOTHING",
        )
        .bind(id, access.player.id, id, details),
    ],
  };
}

// Reopening a chat from Active chats carries a thread, not a visitor key.
// Recheck the exact visit and current directory before committing a stay.
export async function revisitSpeaker(access: SessionAccess, head: Row) {
  const site = await access.db
    .prepare("SELECT hex_id FROM geo_sites WHERE id=?")
    .bind(head.site_id)
    .first<{ hex_id: string }>();
  const hexId = site?.hex_id;
  if (!hexId || (await requirePresence(access, hexId)) !== head.visit)
    throw unavailable();
  const choice = (await visitorDoors(access, hexId, head.visit)).find(
    (d) => d.id === head.site_id,
  );
  if (!choice) throw unavailable();
  const speaker = await speakerAt(
    access,
    { visit: head.visit, serviceId: head.service_id },
    await readDirectory(access, choice, false),
  );
  if (speaker.encounter !== head.encounter) throw unavailable();
  return speaker;
}

async function speakerAt(
  access: SessionAccess,
  input: Row,
  {
    settlement,
    entries,
    site,
    version,
  }: Awaited<ReturnType<typeof readDirectory>>,
) {
  const service = settlement.entries.find((e) => e.id === input.serviceId);
  if (
    !service ||
    service.closed ||
    service.type === "Landmark" ||
    service.type === "Rumor"
  )
    throw unavailable();
  const npc = entries.find((e) => e.id === service.id)?.npcId;
  const encounter = await commandHash({
    site,
    service: service.id,
    type: service.type,
    npc: npc ?? null,
    name: service.name ?? null,
    pc: access.target.id,
    owner: access.target.player_id,
    visit: input.visit,
  });
  return {
    encounter,
    serviceType: service.type,
    site_id: site,
    directory_version: version,
    service_id: service.id,
    place: settlement.name,
    speaker: listingName(settlement.entries, service),
    npc: service.npc,
    visit: input.visit,
  };
}
export async function openSettlement(access: SessionAccess, input: Row) {
  const { settlement } = await visitDirectory(access, input, true);
  return { ok: true, settlement };
}
export async function currentShop(access: SessionAccess, input: Row) {
  const { settlement, entries } = await visitDirectory(access, input);
  const service = settlement.entries.find((e) => e.id === input.serviceId);
  if (
    subsistence(settlement.kind) ||
    !service ||
    service.closed ||
    !sellsEquipment(service.type)
  )
    throw new ApiError(
      403,
      "This shop is unavailable. Check the settlement again.",
    );
  return {
    place: settlement.name,
    type: service.type,
    shop: listingName(settlement.entries, service),
    stock:
      entries.find((e) => e.id === service.id)?.stock ??
      defaultStock(service.type, entries),
  };
}
