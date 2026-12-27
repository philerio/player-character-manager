import { combinedBalance, transportBalances } from "./available";
import {
  overviewPageSize,
  type CharacterOverview,
} from "../shared/characterOverview";
import { equippedStats } from "../shared/defense";
import { type Condition } from "../shared/conditions";
import type { SheetFields } from "../shared/characterSheet";
import type { CampaignReader } from "./permissions";
import { mapPositions } from "./mapPositions";
import { ApiError } from "./errors";

type Row = Pick<
  CharacterOverview,
  | "characterId"
  | "playerId"
  | "sheetRevision"
  | "openObligations"
  | "hirelings"
  | "forces"
> & {
  worn: string;
  fields: string;
  classes: string;
  conditions: string;
  lands: string;
  balance: string | null;
  stores: string;
};

// One consistent read per visible group of IDs. Opening a finance book would
// initialize a purse. A character bootstrap could also resume device drafts.
export async function characterOverview(
  access: CampaignReader,
  ids: unknown,
  includePositions = false,
) {
  if (access.player.role !== "dm")
    throw new ApiError(403, "DM access required.");
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > overviewPageSize ||
    new Set(ids).size !== ids.length ||
    ids.some(
      (id) =>
        typeof id !== "string" || !id || id.trim() !== id || id.length > 120,
    )
  )
    throw new ApiError(
      400,
      "Choose up to " + overviewPageSize + " distinct characters.",
    );
  const now = Date.now();
  const { results } = await access.db
    .prepare(
      `
    SELECT c.id characterId,c.player_id playerId,s.revision sheetRevision,
      json_remove(s.fields,'$.weapons','$.armorAndShields','$.carriedGear','$.otherEquipment','$.weaponProficiencies','$.secondarySkills') fields,
      (SELECT json_group_array(json(e.state)) FROM gear_events e WHERE e.character_id=c.id AND json_extract(e.state,'$.location')='equipped' AND json_extract(e.state,'$.kind') IN ('Armor','Shield') AND e.revision=(SELECT max(newest.revision) FROM gear_events newest WHERE newest.character_id=e.character_id AND newest.item_id=e.item_id)) worn,
    (SELECT json_group_array(json_object('label',k.label,'level',k.level,'xp',k.xp))
        FROM (SELECT label,level,xp FROM character_classes WHERE character_id=c.id AND revision=s.revision ORDER BY slot) k) classes,
      (SELECT json_group_array(json(z.state)) FROM open_conditions z WHERE z.character_id=c.id
        AND json_extract(z.state,'$.start')<=?1 AND coalesce(json_extract(z.state,'$.until'),9007199254740991)>?1) conditions,
      CASE WHEN t.account_id IS NOT NULL THEN json_object('pp',t.pp,'gp',t.gp,'sp',t.sp,'cp',t.cp)
        WHEN a.id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM wallet_backups WHERE character_id=c.id)
          AND NOT EXISTS (SELECT 1 FROM records WHERE character_id=c.id AND kind='transaction')
        THEN json_object('pp',0,'gp',0,'sp',0,'cp',0) END balance,
      ${transportBalances("c.id", "?1")} stores,
      (SELECT count(*) FROM current_obligations WHERE (debtor=a.id OR creditor=a.id) AND status IN ('pending','open')) openObligations,
      (SELECT count(*) FROM records WHERE character_id=c.id AND kind='retainer'
        AND coalesce(json_extract(data,'$.active'),1) AND coalesce(json_extract(data,'$.type'),'individual')<>'force') hirelings,
      (SELECT count(*) FROM records WHERE character_id=c.id AND kind='retainer'
        AND coalesce(json_extract(data,'$.active'),1) AND json_extract(data,'$.type')='force') forces,
      (SELECT json_group_array(json_object('name',coalesce(nullif(trim(json_extract(l.data,'$.name')),''),l.id),
        'hex',coalesce(cast(json_extract(l.data,'$.hexNumber') as text),''),
        'population',json_extract(l.data,'$.population'))) FROM territories l WHERE l.character_id=c.id AND l.active=1) lands
    FROM characters c JOIN character_sheets s ON s.character_id=c.id
      AND s.revision=(SELECT max(revision) FROM character_sheets WHERE character_id=c.id)
    LEFT JOIN finance_accounts a ON a.entity_id=c.id AND a.kind='character' AND a.slot='primary'
    LEFT JOIN account_totals t ON t.account_id=a.id
    WHERE c.active=1 AND c.id IN (SELECT value FROM json_each(?2))`,
    )
    .bind(now, JSON.stringify(ids))
    .all<Row>();
  const positions = new Map(
    (includePositions ? await mapPositions(access.db, ids) : []).map((p) => [
      p.characterId,
      p,
    ]),
  );
  const summaries = results.map((row): CharacterOverview => {
    const classes = JSON.parse(row.classes);
    const { fields, active } = equippedStats(
      JSON.parse(row.fields) as SheetFields,
      JSON.parse(row.conditions) as Condition[],
      now,
      JSON.parse(row.worn),
      classes,
    );
    const territories: CharacterOverview["territories"] = JSON.parse(row.lands);
    return {
      characterId: row.characterId,
      position: positions.get(row.characterId),
      playerId: row.playerId,
      sheetRevision: row.sheetRevision,
      race: fields.race || null,
      alignment: fields.alignment || null,
      currentHp: fields.currentHp ?? null,
      maximumHp: fields.maximumHp ?? null,
      armorClass: fields.armorClass ?? null,
      classes,
      conditions: active.map((c) => c.name),
      wallet:
        row.balance === null
          ? null
          : combinedBalance(JSON.parse(row.balance), row.stores),
      openObligations: row.openObligations,
      hirelings: row.hirelings,
      forces: row.forces,
      territories: territories
        .map((t) => ({
          ...t,
          population: typeof t.population === "number" ? t.population : null,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  });
  return { ok: true, summaries };
}
