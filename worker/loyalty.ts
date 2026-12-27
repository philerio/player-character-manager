import { loyaltyAdjustment } from "../shared/abilityModifiers";
import {
  assessLoyalty,
  defaultLoyalty,
  type LoyaltyRecord,
  type LoyaltyProfile,
  type LoyaltyContext,
} from "../shared/loyalty";
import { validDay } from "../shared/obligations";
import { campaignZone } from "../shared/worldClock";
import { ApiError } from "./errors";
import type { CharacterReader, SessionAccess } from "./permissions";
import { formatDate, type Row } from "./ruleContext";

// Ordinary retainer edits rebuild the legacy row. Never put the private
// profile there or expose it in status, sync, character or roster APIs.
const profileKey = (access: CharacterReader, id: string) =>
  "dm.loyalty." + JSON.stringify([access.player.id, access.target.id, id]);
const active = `FROM records r JOIN notice_owners o ON o.character_id=r.character_id
 WHERE r.kind='retainer' AND r.id=? AND r.character_id=?
 AND coalesce(json_extract(r.data,'$.active'),1)=1
 AND coalesce(json_extract(r.data,'$.characterId'),r.character_id)=r.character_id
 AND coalesce(json_extract(r.data,'$.retainerId'),r.id)=r.id`;
const unavailable = () => new ApiError(403, "This hireling is unavailable.");
const changed = () =>
  new ApiError(409, "This private record changed. Reopen it before saving.");

export async function readLoyalty(
  access: CharacterReader,
  id: string,
): Promise<LoyaltyRecord> {
  if (access.player.role !== "dm") throw unavailable();
  if (
    typeof id !== "string" ||
    id.length > 120 ||
    !id.trim() ||
    id.trim() !== id
  )
    throw new ApiError(400, "Select a hireling.");
  const pc = access.target.id;
  const row = await access.db
    .prepare(
      `SELECT o.name AS employer,json_extract(r.data,'$.name') name,
    json_extract(r.data,'$.type') kind,json_extract(r.data,'$.landService') service,
    json_extract(r.data,'$.clericFightingForce') clerical,json_extract(r.data,'$.hiringDate') hired,
    (SELECT json_extract(s.fields,'$.charisma') FROM character_sheets s
     WHERE s.character_id=r.character_id ORDER BY s.revision DESC LIMIT 1) charisma,
    (SELECT value FROM settings WHERE key=?) profile ${active}`,
    )
    .bind(profileKey(access, id), id, pc)
    .first<Row>();
  if (!row) throw unavailable();
  access.requireCurrent(`EXISTS(SELECT 1 ${active})`, id, pc);
  const context: LoyaltyContext = {
    characterId: pc,
    retainerId: id,
    name: String(row.name || "Unnamed hireling"),
    character: String(row.employer),
    kind:
      row.kind !== "force"
        ? "individual"
        : row.clerical === 1 || row.clerical === "true"
          ? "clerical"
          : row.service === "exempt" || row.service === "pledged"
            ? "pledged"
            : "mercenary",
    hired: validDay(row.hired) ? row.hired : undefined,
    today: formatDate(new Date(), campaignZone, "yyyy-MM-dd"),
    charisma: Number.isInteger(row.charisma) ? row.charisma : undefined,
    charismaAdjustment: loyaltyAdjustment(row.charisma),
  };
  const profile: LoyaltyProfile = row.profile
    ? JSON.parse(row.profile)
    : defaultLoyalty;
  return { ...context, profile, reference: assessLoyalty(context, profile) };
}

export async function loyaltyAction(access: SessionAccess, input: Row) {
  const current = await readLoyalty(access, input.retainerId);
  if (access.action === "loyalty.read") return { ok: true, ...current };
  const { base, expectedVersion, note, since } = input;
  if (
    !Number.isSafeInteger(base) ||
    base < 0 ||
    base > 100 ||
    typeof note !== "string" ||
    note.length > 2000 ||
    note.includes("\0") ||
    !Number.isSafeInteger(expectedVersion) ||
    expectedVersion < 0 ||
    (since !== "" &&
      (!validDay(since) ||
        since > "9999-01-01" ||
        since < "1000-01-01" ||
        since > current.today))
  )
    throw new ApiError(
      400,
      "Use a base of 0–100, a valid past or current date and at most 2,000 characters.",
    );
  if (current.profile.version !== expectedVersion) throw changed();
  const profile: LoyaltyProfile = {
    base,
    version: expectedVersion + 1,
    note: note.trim(),
    since,
  };
  const key = profileKey(access, current.retainerId);
  // One guarded conditional write, including the first save. Concurrent
  // editors cannot replace a newer note with a stale copy.
  const write =
    expectedVersion === 0
      ? access.db
          .prepare(
            "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING",
          )
          .bind(key, JSON.stringify(profile))
      : access.db
          .prepare(
            "UPDATE settings SET value=? WHERE key=? AND json_extract(value,'$.version')=?",
          )
          .bind(JSON.stringify(profile), key, expectedVersion);
  if (!(await access.run(write)).meta.changes) throw changed();
  return {
    ok: true,
    ...current,
    profile,
    reference: assessLoyalty(current, profile),
  };
}
