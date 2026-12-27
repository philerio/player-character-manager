import type { MapDraft } from "../shared/mapEditor";
import { neighboring, type Incoming } from "../shared/routes";
import type { SharedHex } from "../shared/geography";
import type { SessionAccess } from "./permissions";
import { ApiError } from "./errors";

export async function checkExits(
  access: Pick<SessionAccess, "db">,
  hexId: string,
  draft: MapDraft,
) {
  const exits = draft.network?.exits.filter((x) => x.toHexId);
  if (!exits?.length) return;
  const rows = await access.db
    .prepare(
      `SELECT b.id hexId,b.grid_col as 'column',b.half_row halfRow FROM geo_hexes a JOIN geo_hexes b ON b.region_id=a.region_id
 WHERE a.id=? AND abs(b.grid_col-a.grid_col)<=1 AND abs(b.half_row-a.half_row)<=2`,
    )
    .bind(hexId)
    .all<SharedHex>();
  const here = rows.results.find((r) => r.hexId === hexId);
  if (
    !here ||
    exits.some(
      (e) =>
        !rows.results.some(
          (r) => r.hexId === e.toHexId && neighboring(here, r) === e.direction,
        ),
    )
  )
    throw new ApiError(
      400,
      "Choose a neighboring regional hex in the exit direction.",
    );
}
// Read published approaches only. Opening a neighboring map never edits it.
export async function approaches(
  access: SessionAccess,
  hexId: string,
): Promise<Incoming[]> {
  const rows = await access.db
    .prepare(
      `SELECT a.hex_id hexId,h.code,a.cell_key as 'at',a.kind,a.direction,a.target_hex toHexId,a.target_key toKey,a.secret,
 EXISTS (SELECT 1 FROM geo_route_exits b WHERE b.hex_id=a.target_hex AND b.cell_key=a.target_key AND b.kind=a.kind AND b.target_hex=a.hex_id AND b.target_key=a.cell_key) connected
 FROM geo_hexes t JOIN geo_hexes h ON h.region_id=t.region_id
 AND h.grid_col BETWEEN t.grid_col-1 AND t.grid_col+1
 AND abs(h.half_row-t.half_row)<=2
 JOIN geo_route_exits a ON a.hex_id=h.id
 WHERE t.id=? AND a.target_hex=t.id AND a.target_key IS NOT NULL`,
    )
    .bind(hexId)
    .all<Incoming>();
  return rows.results.map((r) => ({
    ...r,
    secret: !!r.secret,
    connected: !!r.connected,
  }));
}
