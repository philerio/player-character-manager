import type { CourierRates, Postage, PostageQuote } from "../shared/mail";
import { guestView } from "../shared/settlement";
import {
  civilDayMs,
  worldMoment,
  ordinalDay,
  type WorldCalendar,
} from "../shared/worldClock";
import { previewWalk, regionalWalk } from "../shared/walkPlanner";
import { publicAtlas } from "./geography";
import { visitorDoors } from "./settlement";
import { readWorldCalendar } from "./worldCalendar";
import type { MailMember } from "./mail";
import type { SessionAccess } from "./permissions";
import { ApiError } from "./errors";
import type { Row } from "./ruleContext";
import { accountPosting, characterAccounts } from "./financialAccounts";
import { postageEntry } from "./finance";

export type Stamp = Postage & {
  arrival: number | null;
  requested: number | null;
};
type Pair = { npcId: string; characterId: string; pcOwner: string };
type Dispatch = {
  threadId: string;
  opening?: { members: MailMember[] };
  replyTo?: number;
  decision?: object;
};
type Guard = Pick<SessionAccess, "db" | "requireCurrent">;

export async function postalPair(db: D1Database, letter: Dispatch) {
  if (letter.decision && "choice" in letter.decision) return;
  if (letter.opening) {
    const npc = letter.opening.members.find((m) => m.voice === "npc");
    const pc = letter.opening.members.find((m) => m.voice === "character");
    if (npc?.voice === "npc" && pc?.voice === "character")
      return {
        npcId: npc.npcId,
        characterId: pc.characterId,
        pcOwner: pc.playerId,
      };
    return;
  }
  if (letter.replyTo)
    return (
      (await db
        .prepare(
          `SELECT n.npc_id npcId,p.character_id characterId,p.player_id pcOwner
 FROM mail_members n JOIN mail_members p USING(thread_id)
 WHERE n.thread_id=? AND n.voice='npc' AND p.voice='character'`,
        )
        .bind(letter.threadId)
        .first<Pair>()) ?? undefined
    );
}

// Correspondence uses the same wall time three dates later even across DST.
// For a missing spring hour, use the equivalent minute in the following hour.
export function threeDays(calendar: WorldCalendar, now: number) {
  const minutes = (t: number) => {
    const d = worldMoment(calendar, t);
    return (
      ordinalDay(calendar, d.year, d.month, d.day) * 1440 +
      d.hour * 60 +
      d.minute
    );
  };
  const then = now + 3 * civilDayMs;
  const target = minutes(now) + 4320;
  const adjusted = then + (target - minutes(then)) * 60000;
  return minutes(adjusted) < target ? then : adjusted;
}

async function magicAt(access: Guard, site: string, pc = "", thief = false) {
  const row = await access.db
    .prepare(
      `SELECT version,json_remove(json_extract(details,'$.panorama'),'$.image','$.map') AS panorama
 FROM geo_directory_revisions WHERE site_id=? ORDER BY version DESC LIMIT 1`,
    )
    .bind(site)
    .first<Row>();
  if (!row?.panorama) return false;
  const p = JSON.parse(row.panorama);
  if (
    !p.open ||
    !guestView({ name: "", key: "" }, "City", p, pc, thief).entries.some(
      (e) => e.type === "Magical services" && !e.closed,
    )
  )
    return false;
  access.requireCurrent(
    "(SELECT max(version) FROM geo_directory_revisions WHERE site_id=?)=?",
    site,
    row.version,
  );
  return true;
}

export async function quotePostage(
  access: Guard,
  pair: Pair,
  sender?: SessionAccess,
  method?: Postage["method"],
): Promise<PostageQuote> {
  const { db } = access;
  const { characterId, npcId, pcOwner } = pair;
  const [rates, position, location, atlas] = await Promise.all([
    db
      .prepare("SELECT foot,mounted,magic,version FROM mail_rates WHERE id=1")
      .first<CourierRates>(),
    db
      .prepare("SELECT hex_id,version FROM geo_presence WHERE character_id=?")
      .bind(characterId)
      .first<Row>(),
    db
      .prepare(
        `SELECT a.hex_id,coalesce(a.version,0) version,s.location FROM (SELECT ? npc_id) n
 LEFT JOIN mail_addresses a USING(npc_id) LEFT JOIN npc_sources s ON s.npc_id=n.npc_id AND s.missing=0`,
      )
      .bind(npcId)
      .first<Row>(),
    publicAtlas(db),
  ]);
  if (!rates || !location)
    throw new ApiError(503, "Courier service unavailable.");
  access.requireCurrent(
    "EXISTS(SELECT 1 FROM mail_rates WHERE id=1 AND version=?)",
    rates.version,
  );
  access.requireCurrent(
    "coalesce((SELECT version FROM geo_presence WHERE character_id=?),0)=?",
    characterId,
    position?.version ?? 0,
  );
  access.requireCurrent(
    "coalesce((SELECT version FROM mail_addresses WHERE npc_id=?),0)=? AND (SELECT location FROM npc_sources WHERE npc_id=? AND missing=0) IS ?",
    npcId,
    location.version,
    npcId,
    location.location,
  );
  const { hexes } = atlas;
  const pc = hexes.find((h) => h.hexId === position?.hex_id);
  const address = location.location?.trim().toLowerCase();
  const matches = hexes.filter((h) =>
    location.hex_id
      ? h.hexId === location.hex_id
      : !!address &&
        [h.code, h.caption, h.hexId].some((v) => v?.toLowerCase() === address),
  );
  const npc = matches.length === 1 ? matches[0] : undefined;
  const { calendar, asOf } = await readWorldCalendar(db);
  const options: PostageQuote["options"] = [];
  for (const mode of ["foot", "mounted"] as const) {
    if (method && method !== mode) continue;
    const offer = { method: mode, price: rates[mode] };
    if (pc && npc) {
      if (pc === npc) {
        options.push({ ...offer, arrival: null });
        continue;
      }
      const path = [pc.code, npc.code];
      if (!sender) path.reverse();
      const route = previewWalk(
        regionalWalk(
          hexes,
          mode === "foot" ? 12 : [{ mode: "Light horse", load: 0 }],
        ),
        path,
        calendar,
        asOf,
        () => false,
      );
      if (route) {
        options.push({ ...offer, arrival: route.arrival });
        continue;
      }
    }
    options.push({
      ...offer,
      arrival: threeDays(calendar, asOf),
      fallback: true,
    });
  }
  if (!method || method === "magic") {
    let available = false;
    if (sender && pc && position) {
      const doors = await visitorDoors(
        {
          db,
          player: sender.player,
          target: { id: characterId, player_id: pcOwner },
          requireCurrent: sender.requireCurrent.bind(sender),
        },
        pc.hexId,
        position.version,
      );
      for (const door of doors)
        if (await magicAt(access, door.id, characterId, door.thief)) {
          available = true;
          break;
        }
    } else if (!sender && npc?.siteId)
      available = await magicAt(access, npc.siteId);
    if (available)
      options.push({ method: "magic", price: rates.magic, arrival: null });
  }
  return { options };
}

export async function dispatchPostage(
  access: Guard,
  pair: Pair,
  {
    input,
    requested,
    sender,
    npcMethod = "foot",
  }: {
    input?: Postage;
    requested?: number;
    sender?: SessionAccess;
    npcMethod?: Postage["method"];
  },
) {
  const method = input?.method ?? npcMethod;
  if ((sender && !input) || !["foot", "mounted", "magic"].includes(method))
    throw new ApiError(400, "Choose delivery and confirm the price.");
  const { options } = await quotePostage(access, pair, sender, method);
  const offer = options[0];
  if (!offer)
    throw new ApiError(
      409,
      "Magical delivery needs an open magical service at the sender’s location.",
    );
  if (input && offer.price !== input.price)
    throw new ApiError(
      409,
      "Courier rates changed. Check the delivery price again.",
    );
  const stamp: Stamp = {
    method,
    price: offer.price,
    arrival: offer.arrival,
    requested: requested ?? null,
  };
  return {
    stamp,
    releaseMs: Math.max(offer.arrival ?? 0, requested ?? 0) || undefined,
  };
}

export async function stampStatements(
  db: D1Database,
  author: string,
  commandId: string,
  hash: string,
  stamp: Stamp,
  pair: Pair,
) {
  const { method, arrival, requested, price } = stamp;
  const writes: D1PreparedStatement[] = [];
  let transaction: string | null = null;
  if (author === pair.pcOwner && price) {
    const [purse] = await characterAccounts(db, pair.characterId, false);
    if (!purse?.revision || purse.kind !== "character")
      throw new ApiError(
        409,
        "Open and fund this character’s available purse first.",
      );
    const tx = postageEntry(purse, price, method);
    transaction = tx.transactionId;
    writes.push(
      accountPosting(db, purse, author, "post:" + commandId, hash, {
        origin: "manual",
        transactions: [tx],
      }),
    );
  }
  writes.push(
    db
      .prepare(
        `INSERT INTO mail_postage(message_id,method,price,arrival,requested,transaction_id)
 SELECT id,?,?,?,?,? FROM mail_messages WHERE author_id=? AND command_id=?`,
      )
      .bind(method, price, arrival, requested, transaction, author, commandId),
  );
  return writes;
}

export async function updatePostalSettings(access: SessionAccess, input: Row) {
  const v = input.expectedVersion;
  let statement;
  if (access.action === "mail.rates") {
    if (
      ![
        input.foot,
        input.mounted,
        input.magic === undefined ? 0 : input.magic,
      ].every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 99999)
    )
      throw new ApiError(400, "Choose whole prices from 0 to 99,999 sp.");
    statement = access.db
      .prepare(
        "UPDATE mail_rates SET foot=?,mounted=?,magic=coalesce(?,magic),version=version+1 WHERE id=1 AND version=? RETURNING version",
      )
      .bind(input.foot, input.mounted, input.magic ?? null, v);
  } else {
    const code = input.code.trim().toUpperCase();
    const hex = code
      ? (await publicAtlas(access.db)).hexes.find((h) => h.code === code)
      : undefined;
    if (code && !hex)
      throw new ApiError(
        400,
        "Enter a printed Damocles hex code or leave the address blank.",
      );
    statement = access.db
      .prepare(
        `INSERT INTO mail_addresses(npc_id,hex_id,version)
 SELECT id,?,?+1 FROM mail_npcs WHERE id=? AND dm_id=? AND active=1 AND id NOT GLOB 'mask-*'
 AND coalesce((SELECT version FROM mail_addresses WHERE npc_id=mail_npcs.id),0)=?
 ON CONFLICT(npc_id) DO UPDATE SET version=excluded.version,hex_id=excluded.hex_id RETURNING version`,
      )
      .bind(hex?.hexId ?? null, v, input.npcId, access.player.id, v);
  }
  const result = await access.first(statement);
  if (!result)
    throw new ApiError(409, "Refresh the directory before saving this change.");
  return { ok: true, version: result.version };
}
