import type { Holding } from "../shared/legacyScouting";
import type { LandBoard } from "../shared/land";
import { advance, censusFor, censusWrite, populationBoundary } from "./census";
import { resumeEstimates } from "./harvest";
import { ApiError } from "./errors";
import { readWorldCalendar } from "./worldCalendar";
import { readTrade } from "./tradeBook";
import { belongs, shiftCargo } from "./shipmentCargo";
import { saveCargo, saveDeal } from "./shipmentOrders";
import { jobGuard, protect } from "./shipmentPostings";
import { harvestWindow } from "../shared/harvest";

// Submitted with the same controller, revision and replay guards as a land
// order. No project completions, growth or harvests accrue during setup.
export async function setHoldingStatus(
  db: D1Database,
  h: Holding,
  b: LandBoard,
  actor: string,
  pending: boolean,
) {
  if (typeof pending !== "boolean" || pending === (b.heldAt != null))
    throw new ApiError(409, "Refresh this holding before changing its status.");
  const { characterId: pc, territoryId: id, hexId: hex } = h;
  const at = b.asOf;
  const c = (await censusFor(db, pc, id, at)).get(id);
  if (!c || c.row.revision !== b.revision || c.row.hex_id !== hex)
    throw new ApiError(409, "Refresh this holding.");
  const statements: D1PreparedStatement[] = [];
  const { calendar } = await readWorldCalendar(db);
  const book = await readTrade(db, calendar, at);
  protect(book, jobGuard(db, statements));
  const window = harvestWindow(calendar, at)!;
  for (const { value: s } of book.shipments) {
    if (s.result || !belongs(s, id)) continue;
    if (pending) {
      if (s.paused != null) continue;
      s.paused = window.today;
    } else {
      if (
        s.paused == null ||
        [s.seller, s.buyer].some(
          (p) => p && p.id !== id && book.all.get(p.id)?.held != null,
        )
      )
        continue;
      const wait = Math.max(0, window.today - s.paused);
      if (
        !s.sent &&
        !s.stored &&
        s.period !== "before" &&
        s.cycle >= s.paused
      ) {
        shiftCargo(s, window.next - s.cycle, window.today);
        s.cycle = window.next;
      } else shiftCargo(s, wait, window.today);
      if (s.stopped != null) s.stopped += wait;
      delete s.paused;
    }
    statements.push(saveCargo(db, s, actor));
  }
  if (!pending)
    for (const { value: d, version } of book.deals) {
      if (
        !d.auto ||
        d.status !== "active" ||
        ![d.initiator.id, d.other?.id].includes(id)
      )
        continue;
      const booked = book.shipments.some(
        ({ value: s }) => s.agreement === d.id && s.cycle === window.next,
      );
      if (!booked && d.auto.next >= window.today) continue;
      d.auto.next = booked ? window.following : window.next;
      statements.push(saveDeal(db, d, actor, version));
    }
  await advance(db, statements, c, populationBoundary(new Date(at)).through);
  if (c.changed || c.row.version || Object.keys(c.state.cells).length)
    statements.push(censusWrite(db, c, at, actor));
  if (b.heldAt != null) {
    const held = Math.min(at, b.heldAt);
    statements.push(
      ...(await resumeEstimates(db, pc, id, hex, actor, held, at)),
    );
    // Keep original revisions immutable. Preserve completed work and exact
    // time remaining, including jobs whose original deadline passed on hold.
    statements.push(
      db
        .prepare(
          `INSERT INTO geo_land_log(project,character_id,territory_id,hex_id,cell_key,actor_id,operation,data,private_data)
      SELECT project,character_id,territory_id,hex_id,cell_key,?1,'activate',
      json_set(data,'$.timer.since',json_extract(data,'$.timer.since')+?2,'$.timer.due',json_extract(data,'$.timer.due')+?2),private_data
      FROM geo_land_current WHERE territory_id=?3 AND character_id=?4 AND hex_id=?5
      AND json_extract(data,'$.status')='active' AND json_extract(data,'$.timer.due')>?6`,
        )
        .bind(actor, at - held, id, pc, hex, held),
    );
    for (const prefix of ["fieldExpansion", "farmland"]) {
      const due = "$." + prefix + "CompletesAt";
      const done = "$." + prefix + "CompletedAt";
      statements.push(
        db
          .prepare(
            `UPDATE records SET data=json_set(data,?1,strftime('%Y-%m-%dT%H:%M:%fZ',
        (round(unixepoch(json_extract(data,?1),'subsec')*1000)+?2)/1000.0,'unixepoch'))
        WHERE territory_id=?3 AND character_id=?4 AND kind='hex' AND coalesce(json_extract(data,?5),'')=''
        AND round(unixepoch(json_extract(data,?1),'subsec')*1000)>?6`,
          )
          .bind(due, at - held, id, pc, done, held),
      );
    }
  }
  statements.push(
    db
      .prepare(
        "INSERT INTO geo_land_settings(character_id,force_id,actor_id,data) VALUES(?,?,?,?)",
      )
      .bind(
        pc,
        JSON.stringify(["setup", id, hex]),
        actor,
        JSON.stringify({ held: pending ? at : null }),
      ),
    db
      .prepare(
        "INSERT INTO campaign_clocks(character_id,revision) VALUES(?,1) ON CONFLICT(character_id) DO UPDATE SET revision=revision+1",
      )
      .bind(pc),
  );
  return statements;
}
