import type { SharedAtlas, SharedHex } from "../shared/geography";
import { ApiError } from "./errors";
import { legacyLocalKey } from "../shared/geography";

// Unassigned legacy territories may still use their own notation. Never
// reinterpret an invalid address as the nearest cell on a linked map.
export async function checkLinkedCells(
  db: D1Database,
  territoryId: string,
  keys: unknown[],
) {
  const bad = keys.findIndex((k) => !legacyLocalKey(String(k)));
  if (bad < 0) return;
  const linked = await db
    .prepare("SELECT 1 FROM geo_territories WHERE territory_id=?")
    .bind(territoryId)
    .first();
  if (linked)
    throw new ApiError(
      400,
      keys.length > 1
        ? "Entry " +
            (bad + 1) +
            " has an invalid subhex. Use all 61 printed column.row coordinates."
        : "Choose a valid subhex on this map.",
    );
}

// The plate is common to every signed-in role. Do not join operational
// tables, site names, territory links or the existence of a detailed map.
export async function publicAtlas(
  db: D1Database,
): Promise<SharedAtlas & { ok: true }> {
  const { results } = await db
    .prepare(
      `
    SELECT w.campaign_id AS campaignId,w.id AS worldId,r.id AS regionId,
           h.id AS hexId,h.code,h.grid_col AS "column",h.half_row AS halfRow,
           p.site_id AS siteId,p.caption
      FROM geo_worlds w JOIN geo_regions r ON r.world_id=w.id
      JOIN geo_hexes h ON h.region_id=r.id
      LEFT JOIN geo_printed_labels p ON p.hex_id=h.id
     WHERE w.id='eordeweard' AND r.id='damocles'
     ORDER BY h.grid_col,h.half_row`,
    )
    .all<SharedHex & Omit<SharedAtlas, "hexes">>();
  if (
    results.length !== 424 ||
    results.filter((h) => h.siteId !== null).length !== 40
  )
    throw new ApiError(503, "The regional map is incomplete.");
  const { campaignId, worldId, regionId } = results[0];
  return {
    ok: true,
    campaignId,
    worldId,
    regionId,
    hexes: results.map(({ hexId, code, column, halfRow, siteId, caption }) => ({
      hexId,
      code,
      column,
      halfRow,
      siteId,
      caption,
    })),
  };
}
