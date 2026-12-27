import {
  object,
  text,
  match,
  boolean,
  string,
  count,
  invalid,
} from "./validation";

// Loaded only when opening or changing an event, never for player startup.
export function validateRuling(
  action: string,
  data: Record<string, any>,
  request: Record<string, unknown>,
) {
  if (action === "rulings.preview") {
    count(data.sheetRevision);
    count(data.progressRevision);
    text(data.summary);
  } else if (action === "rulings.list") {
    const totals = object(data.counts);
    for (const state of ["needs", "waiting", "resolved"]) count(totals[state]);
    boolean(data.more);
    if (!Array.isArray(data.items)) invalid("items");
    for (const r of data.items) {
      text(object(r).id);
      match(r.id, request.matterId, "matterId");
      count(r.revision);
      text(r.characterId);
      text(r.playerId);
      text(r.title);
      if (request.state === "active") {
        if (r.state !== "needs" && r.state !== "waiting") invalid("state");
      } else match(r.state, request.state, "state");
      for (const k of ["situation", "notes", "location", "outcome"])
        string(r[k]);
      if (r.others !== undefined && !Array.isArray(r.others)) invalid("others");
      const seen = new Set();
      for (const a of [r, ...(r.others ?? [])]) {
        text(object(a).characterId);
        text(a.playerId);
        string(a.outcome);
        if (seen.has(a.characterId)) invalid("participant");
        seen.add(a.characterId);
        if (a.effect !== undefined) {
          for (const k of ["hp", "xp", "slot"])
            if (!Number.isSafeInteger(object(a.effect)[k])) invalid("effect");
        }
        if (a.preview !== undefined) {
          text(object(a.preview).summary);
          count(a.preview.sheetRevision);
          count(a.preview.progressRevision);
        }
        if (a.fee !== null) {
          text(object(a.fee).payee);
          for (const k of ["pp", "gp", "sp", "cp"])
            count(object(a.fee.coins)[k]);
        }
      }
    }
  } else if (action === "rulings.save") {
    const record = object(request.record);
    match(data.id, record.id, "id");
    match(data.revision, record.revision + 1, "revision");
    match(
      data.published,
      request.schedule ? false : request.publish,
      "published",
    );
  }
}
