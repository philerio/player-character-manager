import { object, text, match, count, invalid } from "./validation";
function array(rows: unknown, path: string) {
  if (!Array.isArray(rows) || !rows.length) invalid(path);
  return rows.map((r) => object(r));
}
function kind(value: unknown) {
  if (!["letter", "reply", "ruling", "announcement"].includes(String(value)))
    invalid("kind");
}
export function validateDraftResponse(
  action: string,
  data: Record<string, any>,
  request: Record<string, unknown>,
) {
  if (action === "drafts.list") {
    if (!Array.isArray(data.items) || data.items.length > 12) invalid("items");
    if (data.next !== undefined) count(data.next);
    for (const row of data.items) {
      text(object(row).id);
      kind(row.kind);
      text(row.title);
      text(row.to);
      count(row.revision);
      count(row.at);
    }
    return;
  }
  text(data.id);
  match(data.id, request.id, "id");
  count(data.revision);
  if (action === "drafts.change") {
    match(data.revision, Number(request.expectedRevision) + 1, "revision");
    match(
      data.state,
      request.operation === "approve"
        ? "approved"
        : request.operation === "discard"
          ? "discarded"
          : "pending",
      "state",
    );
  } else if (action === "drafts.preview") {
    match(data.revision, request.expectedRevision, "revision");
    text(data.reviewKey);
    text(data.subject);
    text(data.from);
    for (const message of array(data.messages, "messages")) {
      text(message.to);
      text(message.body);
    }
  } else if (action === "drafts.read") {
    const d = object(data.draft),
      audience = object(data.audience);
    kind(d.kind);
    text(audience.from);
    const targets = array(audience.targets, "targets");
    for (const target of targets) {
      text(target.id);
      text(target.label);
    }
    if (d.kind === "ruling") {
      text(d.title);
      const recipients = array(d.recipients, "recipients");
      if (recipients.length !== targets.length) invalid("recipients");
      for (const [i, r] of recipients.entries()) {
        match(r.characterId, targets[i].id, "characterId");
        text(r.playerId);
        text(r.outcome);
        if (r.effect !== undefined)
          for (const k of ["hp", "xp", "slot"])
            if (!Number.isSafeInteger(object(r.effect)[k])) invalid(k);
        if (r.fee !== null) {
          text(object(r.fee).payee);
          for (const k of ["pp", "gp", "sp", "cp"])
            count(object(r.fee.coins)[k]);
        }
      }
    } else {
      text(d.body);
      text(d.kind === "reply" ? audience.subject : d.subject);
      if (d.kind === "letter")
        match(d.characterId, targets[0].id, "characterId");
    }
  } else invalid("action");
}
