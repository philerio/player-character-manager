import {
  characterAccessFor,
  validAvailability,
} from "../../shared/availability";
import {
  applyFields,
  missingInputs,
  savedSheetValue,
} from "../../shared/characterSheet";
import { categories, origins, initiators } from "../../shared/ledger";
import {
  decisions,
  obligationStatuses,
  denominations,
  validDay,
} from "../../shared/obligations";
import { isBackendStatus } from "../../shared/backendStatus";
import {
  RecordFieldError,
  validateRecordFields,
  validateWalletBackupFields,
} from "../../shared/records.mjs";
import { AppError, type DataIssue } from "./errors";
import { decisionKinds, decisionLimit } from "../../shared/decisions";
import { territoryHexKey } from "./territoryRules";
let recordContext: Partial<DataIssue> = {};
function receivedType(value: unknown): string {
  if (value === undefined) return "missing";
  if (value === null) return "null";
  if (typeof value === "string") return value.trim() ? "text" : "blank text";
  if (typeof value === "number" && !Number.isFinite(value))
    return "non-finite number";
  if (Array.isArray(value)) return "array";
  return typeof value;
}
export function invalid(
  path = "response",
  expected = "valid campaign data",
  value?: unknown,
): never {
  throw new AppError(
    "validation",
    "The campaign returned incomplete or invalid data. The existing working copy was kept. Retry or contact the DM.",
    false,
    { ...recordContext, path, expected, received: receivedType(value) },
  );
}
export function object(value: unknown, path = "response"): Record<string, any> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    invalid(path, "an object", value);
  return value as Record<string, any>;
}
export function text(value: unknown, path = "response") {
  if (typeof value !== "string" || !value.trim())
    invalid(path, "non-empty text", value);
}
function number(value: unknown, path = "response") {
  if (typeof value !== "number" || !Number.isFinite(value))
    invalid(path, "a finite number", value);
}
export function oneOf(
  value: unknown,
  allowed: readonly string[],
  path: string,
) {
  if (!allowed.includes(value as string))
    invalid(path, `one of: ${allowed.join(", ")}`, value);
}
const identifiers: Record<string, string> = {
  characters: "characterId",
  players: "playerId",
  retainers: "retainerId",
  territories: "territoryId",
  territoryHexes: "hexId",
  scoutingMissions: "missionId",
  customMissions: "missionId",
  journal: "entryId",
  transactions: "transactionId",
  recurringExpenses: "scheduleId",
};
function rows(
  data: Record<string, any>,
  name: string,
  characterId?: string,
  optional = false,
  path = name,
  single = false,
) {
  if (optional && data[name] === undefined) return;
  if (!Array.isArray(data[name])) invalid(path, "an array", data[name]);
  const ids = new Set<string>();
  for (const [index, value] of data[name].entries()) {
    const rowPath = single ? path : `${path}[${index}]`;
    const previous = recordContext;
    recordContext = {
      collection: name,
      recordIndex: single ? undefined : index + 1,
    };
    try {
      const row = object(value, rowPath);
      if (
        name === "characters" &&
        row.availability !== undefined &&
        !validAvailability(row.availability)
      )
        invalid(
          rowPath + ".availability",
          "a valid character status",
          row.availability,
        );
      const idField = identifiers[name];
      text(row[idField], `${rowPath}.${idField}`);
      recordContext.recordId = row[idField];
      if (ids.has(row[idField]))
        invalid(`${rowPath}.${idField}`, "a unique record ID", row[idField]);
      ids.add(row[idField]);
      if (characterId && row.characterId !== characterId)
        invalid(
          `${rowPath}.characterId`,
          "the requested character ID",
          row.characterId,
        );
      try {
        validateRecordFields(name, row, rowPath);
      } catch (error) {
        if (!(error instanceof RecordFieldError)) throw error;
        throw new AppError(
          "validation",
          "The campaign returned incomplete or invalid data. The existing working copy was kept. Retry or contact the DM.",
          false,
          {
            ...recordContext,
            path: error.path,
            expected: error.expected,
            received: error.received,
          },
        );
      }
    } finally {
      recordContext = previous;
    }
  }
}
/** Sheets may coerce hex labels to numbers and checkbox values to text.
 * Normalize only recognized representations; never infer discovery from row existence.
 */
export function normalizeSheetResponse(input: unknown): boolean {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const data = input as Record<string, unknown>;
  let changed = false;
  const normalize = (value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return;
    const row = value as Record<string, unknown>;
    if (typeof row.hexNumber === "number" && Number.isFinite(row.hexNumber)) {
      row.hexNumber = String(row.hexNumber);
      changed = true;
    }
    for (const key of ["dmRevealed", "isDiscovered"]) {
      const flag = row[key];
      // Apps Script returns unset spreadsheet checkbox cells as empty strings.
      if (flag === "" || flag === 0 || flag === 1) {
        row[key] = flag === 1;
        changed = true;
      } else if (
        typeof flag === "string" &&
        /^(true|false)$/i.test(flag.trim())
      ) {
        row[key] = flag.trim().toLowerCase() === "true";
        changed = true;
      }
    }
  };
  for (const key of [
    "territories",
    "managedTerritories",
    "territoryHexes",
    "hexes",
    "scoutingMissions",
  ])
    if (Array.isArray(data[key])) for (const row of data[key]) normalize(row);
  for (const key of [
    "territory",
    "hex",
    "plainsHex",
    "settlementHex",
    "mission",
  ])
    normalize(data[key]);
  return changed;
}
function validateTraces(rows: Record<string, any>[]) {
  for (const row of rows) {
    if (row.trace === undefined) continue;
    const trace = object(row.trace, "trace");
    oneOf(trace.category, Object.keys(categories), "trace.category");
    oneOf(trace.origin, Object.keys(origins), "trace.origin");
    oneOf(trace.initiator, Object.keys(initiators), "trace.initiator");
    count(trace.sequence, "trace.sequence");
    text(trace.operationId, "trace.operationId");
    text(trace.postedAt, "trace.postedAt");
    for (const key of [
      "name",
      "actorId",
      "action",
      "recordId",
      "scheduleId",
      "territoryId",
      "obligationId",
    ])
      if (trace[key] !== undefined) string(trace[key], "trace." + key);
  }
}
export function validateResponse(
  action: string,
  input: unknown,
  requestedCharacterId?: string,
  request: Record<string, unknown> = {},
): void {
  const data = object(input);
  if (typeof data.ok !== "boolean") invalid("ok", "a boolean", data.ok);
  if (!data.ok) return;
  if (
    [
      "bootstrap",
      "territory-status",
      "journal-status",
      "retainer-status",
      "wallet",
    ].includes(action)
  ) {
    const id =
      action === "bootstrap" ? data.selectedCharacterId : data.characterId;
    if (requestedCharacterId && id !== requestedCharacterId)
      invalid(
        action === "bootstrap" ? "selectedCharacterId" : "characterId",
        "the requested character ID",
        id,
      );
    if (action === "bootstrap") {
      rows(data, "characters");
      rows(data, "players");
      text(
        object(data.currentPlayer, "currentPlayer").playerId,
        "currentPlayer" + ".playerId",
      );
      if (typeof data.selectedCharacterId !== "string")
        invalid("selectedCharacterId", "text", data.selectedCharacterId);
      if (
        data.characters.length &&
        !data.characters.some((c: any) => c.characterId === id)
      )
        invalid("selectedCharacterId", "a character in the roster", id);
      for (const key of [
        "isDm",
        "territories",
        "retainers",
        "playerManagement",
      ])
        if (typeof object(data.permissions, "permissions")[key] !== "boolean")
          invalid(`permissions.${key}`, "a boolean", data.permissions[key]);
    } else text(id, "characterId");
    const required =
      action === "bootstrap"
        ? [
            "transactions",
            "recurringExpenses",
            "retainers",
            "territories",
            "territoryHexes",
            "scoutingMissions",
            "journal",
          ]
        : action === "territory-status"
          ? ["retainers", "territories", "territoryHexes", "scoutingMissions"]
          : action === "retainer-status"
            ? ["retainers"]
            : action === "journal-status"
              ? ["journal"]
              : ["transactions", "recurringExpenses"];
    for (const name of required) rows(data, name, id || undefined);
    if (action === "bootstrap" || action === "territory-status")
      rows(data, "customMissions", id || undefined, true);
    if (action === "bootstrap" || action === "wallet")
      for (const coin of ["pp", "gp", "sp", "cp"])
        number(object(data.balance, "balance")[coin], "balance" + "." + coin);
  } else if (action === "account-roster" || action === "player-roster") {
    if (data.currentPlayer?.campaignName !== undefined)
      text(data.currentPlayer.campaignName, "currentPlayer.campaignName");
    rows(data, "characters");
    rows(data, "players");
    text(
      object(data.currentPlayer, "currentPlayer").playerId,
      "currentPlayer" + ".playerId",
    );
  } else if (action === "auth.options") {
    if (!Array.isArray(data.players))
      invalid("players", "an array", data.players);
    for (const [index, row] of data.players.entries()) {
      const rowPath = `players[${index}]`;
      text(object(row, rowPath).playerId, rowPath + ".playerId");
      text(row.displayName, rowPath + ".displayName");
    }
  } else if (action === "recovery.check") {
    for (const field of [
      "characterId",
      "originalAction",
      "reference",
      "requestHash",
    ]) {
      text(data[field], field);
      if (data[field] !== request[field])
        invalid(field, "the requested save reference", data[field]);
    }
    if (typeof data.confirmed !== "boolean")
      invalid("confirmed", "a boolean", data.confirmed);
  } else if (action === "roster.change") {
    count(data.generation);
    match(data.playerId, request.playerId, "playerId");
    if (data.generation !== Number(request.generation) + 1)
      invalid("generation");
  } else if (action === "roster.list") {
    count(data.generation);
    if (!Array.isArray(data.owners)) invalid("owners");
    const ids = new Set<string>();
    for (const entry of data.owners) {
      const o = object(entry);
      text(o.id);
      text(o.name);
      if (request.playerId) match(o.id, request.playerId, "playerId");
      oneOf(o.state, ["active", "deleted", "archived"], "state");
      if (!Array.isArray(o.characters)) invalid("characters");
      for (const entry of o.characters) {
        const c = object(entry);
        text(c.name);
        text(c.id);
        count(c.version);
        boolean(c.archived);
        if (
          ids.has(c.id) ||
          !c.version ||
          (!request.playerId && !c.archived) ||
          [c.commitment, c.transferBlock, c.deleteBlock].some(
            (x) => typeof x !== "string",
          )
        )
          invalid("character");
        ids.add(c.id);
      }
    }
  } else if (action === "mail.counts") {
    // The header polls this small response even when the inbox stays closed.
    // Require exactly the badge fields and, when requested, the alert flags.
    count(data.unread);
    count(data.version);
    const after = request.afterAlert;
    const split = data.letters !== undefined || data.reports !== undefined;
    if (split) {
      count(data.letters);
      count(data.reports);
      if (Number(data.letters) + Number(data.reports) !== data.unread)
        invalid("counts");
    }
    if (
      Object.keys(data).length !==
      (after === undefined ? 3 : 4) + (split ? 2 : 0)
    )
      invalid("counts");
    if (after !== undefined) {
      const a = object(data.alerts);
      count(a.cursor);
      boolean(a.eligible);
      boolean(a.banner);
      if (
        Object.keys(a).length !== 3 ||
        (a.banner && !a.eligible) ||
        (a.eligible &&
          !(typeof after === "number" && after >= 0 && a.cursor > after))
      )
        invalid("alerts");
    }
  } else if (action === "decisions.list") {
    count(data.asOf);
    if (data.botPaused !== undefined && data.botPaused !== true)
      invalid("botPaused");
    const totals = object(data.counts);
    if (totals.drafts !== undefined) count(totals.drafts);
    for (const kind of [...decisionKinds, "waiting", "replies"])
      if (
        ![
          "chat",
          "land",
          "scout",
          "encounter",
          "audience",
          "exploration",
        ].includes(kind) ||
        totals[kind] !== undefined
      )
        count(totals[kind]);
    boolean(data.more);
    if (
      !Array.isArray(data.items) ||
      data.items.length > decisionLimit ||
      (data.more && data.items.length !== decisionLimit)
    )
      invalid("items");
    const filter = request.filter ?? "all";
    if (typeof filter !== "string") invalid("filter");
    oneOf(filter, ["all", ...decisionKinds], "filter");
    const total =
      filter === "all"
        ? totals.review +
          totals.training +
          totals.ruling +
          (totals.land ?? 0) +
          (totals.scout ?? 0) +
          (totals.exploration ?? 0) +
          (totals.encounter ?? 0) +
          (totals.audience ?? 0) +
          (totals.chat ?? 0)
        : (totals[filter] ?? 0);
    if (
      !request.after &&
      (data.items.length !== Math.min(decisionLimit, total) ||
        data.more !== total > decisionLimit)
    )
      invalid("counts");
    const keys = new Set<string>();
    for (const row of data.items) {
      const r = object(row);
      oneOf(r.kind, decisionKinds, "kind");
      if (filter !== "all") match(r.kind, filter, "kind");
      else if (r.kind === "correction") invalid("kind");
      for (const key of ["key", "name", "characterId", "playerId", "owner"])
        text(r[key], key);
      count(r.at);
      if (r.at > 8640000000000000) invalid("at");
      if (keys.has(r.key) || !totals[r.kind]) invalid("key");
      keys.add(r.key);
      if (r.kind === "review") {
        boolean(r.followUp);
        count(r.through);
        count(r.changes);
        if (!r.through || !r.changes) invalid("review");
        match(r.key, "review:" + r.characterId);
      } else if (r.kind === "correction") {
        count(r.revision);
        if (!r.revision) invalid("revision");
        match(r.key, "correction:" + r.characterId);
      } else if (r.kind === "training") {
        text(r.label);
        count(r.level);
        text(r.courseId);
        match(r.key, "training:" + r.courseId);
      } else if (r.kind === "audience") {
        text(r.mission);
        text(r.title);
        match(r.key, "audience:" + r.mission);
      } else if (r.kind === "chat" || r.kind === "encounter") {
        text(r.thread);
        text(r.title);
        match(r.key, r.kind + ":" + r.thread);
      } else if (r.kind === "exploration") {
        text(r.hexId);
        text(r.code);
        match(r.key, "exploration:" + JSON.stringify([r.hexId, r.characterId]));
      } else if (r.kind === "scout") {
        for (const key of ["orderId", "title", "code", "hexId", "cellKey"])
          text(r[key], key);
        match(r.key, "scout:" + r.orderId);
      } else if (r.kind === "land") {
        text(r.title);
        text(r.project);
        text(r.territoryId);
        text(r.hexId);
        match(r.key, "land:" + r.project);
      } else {
        text(r.title);
        text(r.matterId);
        match(r.key, "ruling:" + r.matterId);
      }
    }
  } else if (action === "character.overview") {
    if (!Array.isArray(data.summaries) || !Array.isArray(request.characterIds))
      invalid("summaries");
    const ids = new Set(request.characterIds);
    for (const item of data.summaries) {
      const row = object(item);
      if (!ids.delete(row.characterId))
        invalid("characterId", "a requested character", row.characterId);
      text(row.playerId);
      for (const k of [
        "sheetRevision",
        "hirelings",
        "forces",
        "openObligations",
      ])
        count(row[k], k);
      for (const k of ["currentHp", "maximumHp", "armorClass"])
        if (row[k] !== null) number(row[k], k);
      for (const k of ["race", "alignment"])
        if (row[k] !== null) text(row[k], k);
      if (row.wallet !== null)
        for (const coin of ["pp", "gp", "sp", "cp"])
          count(object(row.wallet)[coin], coin);
      for (const k of ["territories", "conditions", "classes"])
        if (!Array.isArray(row[k])) invalid(k);
      for (const label of row.conditions) text(label);
      for (const entry of row.classes) {
        string(object(entry).label);
        if (entry.xp !== null) count(entry.xp);
        if (entry.level !== null) count(entry.level);
      }
      for (const land of row.territories) {
        text(object(land).name);
        string(land.hex);
        if (land.population !== null) number(land.population);
      }
    }
  } else if (action === "character.availability") {
    text(data.characterId);
    match(data.characterId, requestedCharacterId, "characterId");
    count(data.sheetRevision, "sheetRevision");
    if (
      !data.sheetRevision ||
      typeof data.name !== "string" ||
      !validAvailability(data.availability)
    )
      invalid("availability", "a verified character status", data.availability);
    const policy = characterAccessFor(data.name, data.availability);
    const actual = object(data.access, "access");
    for (const [field, value] of Object.entries(policy)) {
      if (JSON.stringify(actual[field]) !== JSON.stringify(value))
        invalid("access." + field, "a matching access decision", actual[field]);
    }
  } else if (action === "character.register") {
    const row = object(data.character, "character");
    text(row.characterId);
    text(row.name);
    text(row.class);
    text(row.playerId);
    count(row.version, "character.version");
    count(data.sheetRevision, "sheetRevision");
    if (
      !row.version ||
      !data.sheetRevision ||
      row.sheetRevision !== data.sheetRevision ||
      (request.targetPlayerId && row.playerId !== request.targetPlayerId)
    )
      invalid("character", "a saved character", row);
  } else if (action === "sheet.inbox") {
    for (const key of ["pending", "through", "sheetRevision"])
      count(data[key], key);
    if (
      !Array.isArray(data.events) ||
      typeof data.more !== "boolean" ||
      typeof data.connected !== "boolean"
    )
      invalid("inbox", "sheet activity", data);
    for (const item of data.events) {
      const row = object(item);
      count(row.id);
      text(row.characterId);
      text(row.summary);
      if (request.characterId)
        match(row.characterId, request.characterId, "characterId");
      oneOf(
        row.state,
        ["pending", "automatic", "flagged", "reviewed"],
        "state",
      );
    }
  } else if (action === "conditions.read" || action === "conditions.change") {
    text(data.characterId);
    match(data.characterId, requestedCharacterId, "characterId");
    count(data.revision, "revision");
    count(data.sheetRevision, "sheetRevision");
    count(data.now, "now");
    if (
      !data.sheetRevision ||
      !data.now ||
      !Array.isArray(data.entries) ||
      (action === "conditions.change" &&
        data.revision <= Number(request.expectedRevision))
    )
      invalid("conditions", "current effects", data);
    for (const item of data.entries) {
      const row = object(item);
      text(row.id);
      text(row.name);
      text(row.source);
      oneOf(row.by, ["dm", "player"], "by");
      count(row.start, "start");
      if (row.until !== null) {
        count(row.until, "until");
        if (row.until <= row.start) invalid("until", "after start", row.until);
      }
      if (row.ended !== null) count(row.ended, "ended");
      if (
        typeof row.scope !== "string" ||
        typeof row.notes !== "string" ||
        typeof row.blocks !== "boolean" ||
        typeof row.category !== "string" ||
        (row.privateNote !== undefined && typeof row.privateNote !== "string")
      )
        invalid("condition", "effect details", row);
      if (!Array.isArray(row.adjustments))
        invalid("adjustments", "condition adjustments", row);
      for (const change of row.adjustments) {
        const a = object(change);
        text(a.target);
        oneOf(a.mode, ["add", "set"], "mode");
        if (!Number.isSafeInteger(a.value))
          invalid("value", "whole adjustment", a.value);
      }
    }
  } else if (action === "progress.read" || action === "progress.change") {
    text(data.characterId);
    match(data.characterId, requestedCharacterId, "characterId");
    count(data.revision, "revision");
    count(data.sheetRevision, "sheetRevision");
    const state = object(data.state);
    object(state.locks);
    object(state.permissions);
    text(data.zone);
    text(data.today);
    if (data.trainingDueAt !== undefined) {
      text(data.trainingDueAt);
      if (!Number.isFinite(Date.parse(data.trainingDueAt)))
        invalid("training deadline");
    }
    if (
      !data.sheetRevision ||
      typeof data.purse !== "boolean" ||
      !Array.isArray(state.requests) ||
      !Array.isArray(data.bills) ||
      !Array.isArray(data.payees) ||
      !Array.isArray(data.history) ||
      (action === "progress.change" &&
        data.revision <= Number(request.expectedRevision))
    )
      invalid("progress", "verified advancement", data);
    for (const bill of data.bills) {
      const b = object(bill);
      text(b.id);
      text(b.course);
      for (const k of ["fee", "paid", "due", "waived", "revision"])
        count(b[k], k);
    }
  } else if (action === "magic.read" || action === "magic.change") {
    text(data.characterId);
    match(data.characterId, requestedCharacterId, "characterId");
    count(data.revision, "revision");
    count(data.sheetRevision, "sheetRevision");
    if (
      !data.sheetRevision ||
      !Array.isArray(data.entries) ||
      (action === "magic.change" &&
        data.revision <= Number(request.expectedRevision))
    )
      invalid("magic", "saved spells and revision", data);
    for (const entry of data.entries) {
      const spell = object(entry);
      text(spell.id);
      text(spell.source);
      text(spell.name);
      count(spell.rank, "rank");
      count(spell.ready, "ready");
      count(spell.spent, "spent");
    }
  } else if (action === "gear.read" || action === "gear.change") {
    text(data.characterId);
    match(data.characterId, requestedCharacterId, "characterId");
    count(data.revision, "revision");
    if (data.purse !== null) count(data.purse, "purse");
    if (data.carried !== null) count(data.carried, "carried");
    if (
      !Array.isArray(data.items) ||
      (action === "gear.change" &&
        data.revision <= Number(request.expectedRevision))
    )
      invalid("gear", "inventory and current revision", data);
    for (const row of data.items) {
      const item = object(row);
      text(item.id);
      text(item.name);
      text(item.location);
      count(item.quantity, "quantity");
      if (!item.quantity) invalid("quantity", "positive", item.quantity);
    }
  } else if (action === "sheet.read") {
    const sheet = object(data.sheet, "sheet");
    match(sheet.characterId, requestedCharacterId, "sheet.characterId");
    text(sheet.characterId);
    count(sheet.revision, "sheet.revision");
    if (
      !sheet.revision ||
      typeof sheet.name !== "string" ||
      sheet.scoresAdjusted !== true ||
      sheet.rulesVersion !== 1 ||
      (sheet.identityVersion !== undefined &&
        (!Number.isSafeInteger(sheet.identityVersion) ||
          sheet.identityVersion < 1)) ||
      (sheet.exceptions !== undefined &&
        (!Array.isArray(sheet.exceptions) ||
          sheet.exceptions.some(
            (id: unknown) => typeof id !== "string" || !id,
          ))) ||
      ![null, "approved", "correction"].includes(sheet.review) ||
      !Array.isArray(sheet.classes) ||
      !sheet.classes.length ||
      sheet.classes.length > 3
    )
      invalid("sheet", "a current character sheet", sheet);
    for (const [i, c] of sheet.classes.entries()) {
      if (
        object(c).slot !== i + 1 ||
        typeof c.label !== "string" ||
        !["single", "simultaneous", "legacy"].includes(c.kind) ||
        (c.level !== null &&
          (!Number.isSafeInteger(c.level) || c.level < 1 || c.level > 100)) ||
        (c.xp !== null && (!Number.isSafeInteger(c.xp) || c.xp < 0))
      )
        invalid("sheet.classes", "ordered class progressions", c);
    }
    try {
      const fields = applyFields({}, sheet.fields);
      if (
        Object.keys(fields).length !== Object.keys(sheet.fields).length ||
        JSON.stringify(sheet.missing) !==
          JSON.stringify(missingInputs(fields, sheet.classes, sheet.name))
      )
        throw Error();
    } catch {
      invalid("sheet.fields", "valid values and missing inputs", sheet.fields);
    }
  } else if (action === "sheet.update" || action === "sheet.review") {
    text(data.characterId);
    match(data.characterId, requestedCharacterId, "characterId");
    count(data.revision, "revision");
    if (data.revision !== Number(request.expectedRevision) + 1)
      invalid("revision", "the next sheet revision", data.revision);
    if (action === "sheet.review") {
      oneOf(data.decision, ["approved", "correction"], "decision");
      if (data.decision !== request.decision)
        invalid("decision", "the submitted review", data.decision);
      if (
        data.through !==
        (request.details as { through?: number } | undefined)?.through
      )
        invalid("through", "reviewed changes", data.through);
    } else {
      if (
        JSON.stringify(data.careers) !== JSON.stringify(request.careers) ||
        JSON.stringify(data.exception) !== JSON.stringify(request.exception)
      )
        invalid("sheet", "the submitted career or rule decision", data);
      const saved = object(data.changes),
        sent = object(request.changes);
      if (
        Object.keys(sent).length !== Object.keys(saved).length ||
        Object.entries(sent).some(
          ([k, v]) => saved[k] !== savedSheetValue(k, v),
        )
      )
        invalid("changes", "the saved sheet fields", saved);
    }
  } else if (action === "sync-revisions") {
    if (data.revisions?.sheet !== undefined)
      count(data.revisions.sheet, "revisions.sheet");
    for (const tab of ["wallet", "journal", "retainers", "territories"]) {
      const value = object(data.revisions, "revisions")[tab];
      count(value, `revisions.${tab}`);
    }
  }
  if (
    (action === "sync-revisions" || action === "tab.push") &&
    data.characterId !== undefined
  )
    match(data.characterId, requestedCharacterId, "characterId");
  if (action === "backend.status" && !isBackendStatus(data))
    invalid("backend.status", "valid backend status", data);
  validateActionResult(action, data, requestedCharacterId, request);
}
// Validate the data each API method promises before callers change local state.
const mutationRecords: Record<string, Array<[string, string, string?]>> = {
  "character.create": [["character", "characters"]],
  "character.update": [["character", "characters", "characterId"]],
  "character.portrait.upload": [["character", "characters", "characterId"]],
  "character.portrait.delete": [["character", "characters", "characterId"]],
  "discord.thread.update": [["character", "characters", "characterId"]],
  "player.access.update": [["player", "players", "targetPlayerId"]],
  "transaction.create": [["transaction", "transactions"]],
  "recurring.create": [["schedule", "recurringExpenses"]],
  "recurring.update": [["schedule", "recurringExpenses", "scheduleId"]],
  "retainer.create": [["retainer", "retainers"]],
  "retainer.update": [["retainer", "retainers", "retainerId"]],
  "territory.create": [["territory", "territories"]],
  "territory.update": [["territory", "territories", "territoryId"]],
  "territory.tithe.update": [["territory", "territories", "territoryId"]],
  "territory.management.update": [["territory", "territories", "territoryId"]],
  "territory.map.upload": [["territory", "territories", "territoryId"]],
  "territory.poi-map.upload": [["territory", "territories", "territoryId"]],
  "territory.workbook.import": [["territory", "territories", "territoryId"]],
  "territory.hex.upsert": [["hex", "territoryHexes"]],
  "territory.fields.update": [["hex", "territoryHexes", "hexId"]],
  "territory.fields.expand": [
    ["hex", "territoryHexes", "hexId"],
    ["transaction", "transactions"],
  ],
  "territory.farmland.start": [
    ["plainsHex", "territoryHexes", "plainsHexId"],
    ["settlementHex", "territoryHexes", "settlementHexId"],
    ["transaction", "transactions"],
  ],
  "scouting.start": [["mission", "scoutingMissions"]],
  "scouting.complete-due": [["mission", "scoutingMissions", "missionId"]],
  "scouting.complete-test": [["mission", "scoutingMissions", "missionId"]],
  "scouting.view-results": [["mission", "scoutingMissions", "missionId"]],
  "scouting.dismiss": [["mission", "scoutingMissions", "missionId"]],
  "scouting.promote-serjeants": [
    ["mission", "scoutingMissions", "missionId"],
    ["transaction", "transactions"],
  ],
  "mission.custom.create": [["mission", "customMissions"]],
  "journal.create": [["entry", "journal"]],
  "journal.update": [["entry", "journal", "entryId"]],
  "territory.recruitment.complete": [
    ["retainer", "retainers"],
    ["transaction", "transactions"],
  ],
};
const deletionIds: Record<string, [string, string]> = {
  "character.delete": ["deletedCharacterId", "characterId"],
  "transaction.delete": ["transactionId", "transactionId"],
  "recurring.cancel": ["scheduleId", "scheduleId"],
  "retainer.delete": ["retainerId", "retainerId"],
  "territory.delete": ["deletedTerritoryId", "territoryId"],
  "journal.delete": ["deletedEntryId", "entryId"],
};
export function match(value: unknown, expected: unknown, path = "response") {
  if (expected !== undefined && value !== expected)
    invalid(path, "a value matching the requested record", value);
}
export function string(value: unknown, path = "response") {
  if (typeof value !== "string") invalid(path, "text", value);
}
export function boolean(value: unknown, path = "response") {
  if (typeof value !== "boolean") invalid(path, "a boolean", value);
}
export function count(value: unknown, path = "response") {
  number(value, path);
  if ((value as number) < 0 || !Number.isSafeInteger(value))
    invalid(path, "a non-negative safe integer", value);
}
function roster(data: Record<string, any>, optionalLists = false) {
  if (data.currentPlayer?.campaignName !== undefined)
    text(data.currentPlayer.campaignName, "currentPlayer.campaignName");
  rows(
    { players: [object(data.currentPlayer, "currentPlayer")] },
    "players",
    undefined,
    false,
    "currentPlayer",
    true,
  );
  rows(data, "players", undefined, optionalLists);
  rows(data, "characters", undefined, optionalLists);
}
function validateActionResult(
  action: string,
  data: Record<string, any>,
  characterId: string | undefined,
  request: Record<string, unknown>,
) {
  for (const [key, collection, expectedId] of mutationRecords[action] || []) {
    const previous = recordContext;
    recordContext = {
      collection,
      recordId:
        typeof data[key]?.[identifiers[collection]] === "string"
          ? data[key][identifiers[collection]]
          : undefined,
    };
    try {
      const record = object(data[key], key);
      // Character rows identify themselves by characterId; player records have no characterId.
      rows(
        { [collection]: [record] },
        collection,
        collection === "characters" || collection === "players"
          ? undefined
          : characterId,
        false,
        key,
        true,
      );
      if (expectedId)
        match(
          record[identifiers[collection]],
          request[expectedId],
          key + "." + identifiers[collection],
        );
      if (
        request.territoryId !== undefined &&
        ["territoryHexes", "scoutingMissions", "customMissions"].includes(
          collection,
        )
      )
        match(record.territoryId, request.territoryId, key + ".territoryId");
      if (action === "territory.hex.upsert") {
        if (
          request.hexNumber !== undefined &&
          territoryHexKey(record.hexNumber) !==
            territoryHexKey(request.hexNumber)
        )
          invalid(
            `${key}.hexNumber`,
            "the requested hex number",
            record.hexNumber,
          );
        for (const field of ["mapX", "mapY"]) {
          if (
            request.revealOnly !== true &&
            request[field] !== undefined &&
            (typeof request[field] !== "number" ||
              Math.abs(record[field] - (request[field] as number)) > 0.000001)
          )
            invalid(
              `${key}.${field}`,
              "the requested map coordinate",
              record[field],
            );
        }
      }
      if (
        action.endsWith(".create") &&
        request.clientMutationId !== undefined &&
        record.clientMutationId !== undefined
      )
        match(
          record.clientMutationId,
          request.clientMutationId,
          key + ".clientMutationId",
        );
    } finally {
      recordContext = previous;
    }
  }
  if (deletionIds[action]) {
    const [field, requested] = deletionIds[action];
    text(data[field], String(field));
    match(data[field], request[requested], String(field));
  }
  if (action === "auth.login") {
    boolean(data.mustChangePassword, "mustChangePassword");
    if (data.mustChangePassword)
      text(data.passwordChangeToken, "passwordChangeToken");
    else {
      text(data.sessionToken, "sessionToken");
      roster(data, true);
      match(
        data.currentPlayer.playerId,
        request.playerId,
        "currentPlayer" + ".playerId",
      );
      if (request.playerId === undefined && typeof request.email === "string") {
        text(data.currentPlayer.email, "currentPlayer.email");
        match(
          data.currentPlayer.email.trim().toLowerCase(),
          request.email.trim().toLowerCase(),
          "currentPlayer.email",
        );
      }
    }
  } else if (action === "auth.password.change") {
    text(data.sessionToken, "sessionToken");
    roster(data);
  } else if (action === "auth.register") {
    if (data.mustChangePassword !== true)
      invalid(
        "mustChangePassword",
        "true for initial registration",
        data.mustChangePassword,
      );
    text(data.passwordChangeToken, "passwordChangeToken");
  } else if (action === "auth.recovery.question") {
    text(data.recoveryQuestion, "recoveryQuestion");
  } else if (action === "finance.obligations") {
    match(data.characterId, characterId, "characterId");
    match(data.page, request.page, "page");
    boolean(data.more, "more");
    const history = request.obligationId !== undefined;
    if (history) match(data.obligationId, request.obligationId, "obligationId");
    const list = history ? data.events : data.items;
    if (!Array.isArray(list)) invalid("obligations", "an array", list);
    for (const value of list) {
      const item = object(value, "obligation");
      count(item.revision, "revision");
      text(item.createdAt, "createdAt");
      if (history) {
        oneOf(item.kind, decisions, "kind");
        if (item.paid) text(item.transferId, "transferId");
      } else {
        for (const name of ["id", "party", "description"])
          text(item[name], name);
        oneOf(item.status, obligationStatuses, "status");
        boolean(item.owed, "owed");
      }
      for (const name of ["scheduledFor", "dueDate"])
        if (item[name] != null && !validDay(item[name]))
          invalid(name, "calendar date", item[name]);
      for (const amounts of history
        ? item.paid
          ? [item.paid]
          : []
        : [item.requested, item.remaining])
        for (const unit of denominations) count(object(amounts)[unit], unit);
    }
  } else if (action === "finance.wallets") {
    if (!Array.isArray(data.wallets))
      invalid("wallets", "a list", data.wallets);
    const ids = new Set<string>();
    for (const value of data.wallets) {
      const w = object(value, "wallet");
      for (const key of [
        "characterId",
        "name",
        "playerId",
        "playerName",
        "accountId",
      ])
        text(w[key], "wallet." + key);
      if (ids.has(w.accountId)) invalid("wallets", "unique wallets", value);
      ids.add(w.accountId);
      if (request.characterId !== undefined)
        match(w.characterId, request.characterId, "wallet.characterId");
      count(w.openObligations, "wallet.openObligations");
      if (!Array.isArray(w.treasuries))
        invalid("wallet.treasuries", "a list", w.treasuries);
      for (const row of w.treasuries) {
        const treasury = object(row, "treasury");
        for (const field of ["accountId", "territoryId", "name"])
          text(treasury[field], "treasury." + field);
        if (ids.has(treasury.accountId))
          invalid("treasury.accountId", "a unique owned treasury", row);
        ids.add(treasury.accountId);
        count(treasury.revision, "treasury.revision");
        count(treasury.total, "treasury.total");
        const amounts = object(treasury.balance, "treasury.balance");
        for (const c of denominations)
          count(amounts[c], "treasury.balance." + c);
      }
      count(w.version, "wallet.version");
      count(w.total, "wallet.total");
      if (w.balance === null && !w.total && !w.version) continue;
      const balance = object(w.balance, "wallet.balance");
      for (const key of denominations)
        count(balance[key], "wallet.balance." + key);
    }
  } else if (action === "finance.adjustTreasury") {
    match(data.characterId, characterId, "characterId");
    match(
      data.treasuryAccountId,
      request.treasuryAccountId,
      "treasuryAccountId",
    );
    match(data.revision, Number(request.revision) + 1, "revision");
    text(data.operationId, "operationId");
  } else if (action === "finance.recipients") {
    match(data.characterId, characterId, "characterId");
    boolean(data.more);
    if (!Array.isArray(data.matches) || data.matches.length > 8)
      invalid("matches");
    for (const row of data.matches) {
      const item = object(row);
      text(item.name);
      text(item.id);
      if (item.hint !== undefined) text(item.hint);
    }
  } else if (action === "finance.recipient") {
    match(data.characterId, characterId, "characterId");
    const recipient = object(data.recipient, "recipient");
    text(recipient.id, "recipient.id");
    text(recipient.name, "recipient.name");
    if (request.code) match(recipient.id, request.code, "recipient.id");
  } else if (action === "finance.treasuryHistory") {
    match(data.characterId, characterId, "characterId");
    match(
      data.treasuryAccountId,
      request.treasuryAccountId,
      "treasuryAccountId",
    );
    match(data.revision, request.revision, "revision");
    match(data.page, request.page, "page");
    count(data.total, "total");
    count(data.pageSize, "pageSize");
    if (
      !data.pageSize ||
      !Array.isArray(data.transactions) ||
      data.transactions.length !==
        Math.min(data.pageSize, data.total - data.page * data.pageSize)
    )
      invalid("transactions", "a complete treasury page", data.transactions);
    validateWalletBackup(data.transactions, [], characterId!);
    validateTraces(data.transactions);
  } else if (
    action === "finance.obligation" ||
    action === "finance.transfer" ||
    action === "finance.access" ||
    action === "finance.history" ||
    action === "finance.read" ||
    action === "finance.open" ||
    action === "finance.snapshot" ||
    action === "finance.post"
  ) {
    text(data.characterId, "characterId");
    match(data.characterId, characterId, "characterId");
    count(data.version, "version");
    if (action === "finance.obligation")
      text(data.obligationId, "obligationId");
    if (action === "finance.transfer") text(data.transferId, "transferId");
    count(data.total, "total");
    count(data.page, "page");
    count(data.pageSize, "pageSize");
    if (
      !data.pageSize ||
      !Array.isArray(data.transactions) ||
      data.transactions.length !==
        Math.min(data.pageSize, data.total - data.page * data.pageSize)
    )
      invalid("transactions", "a complete ledger page", data.transactions);
    validateTraces(data.transactions);
    text(data.accountId, "accountId");
    match(data.accountId, request.accountId, "accountId");
    if (action === "finance.history") {
      if (request.version !== undefined && data.version !== request.version)
        throw new AppError(
          "conflict",
          "Wallet changed. Refresh the ledger and try again.",
        );
      match(data.page, request.page, "page");
    } else match(data.page, 0, "page");
    if (
      action === "finance.post" &&
      typeof request.version === "number" &&
      data.version <= request.version
    )
      invalid("version", "a newer wallet version", data.version);
    if (action === "finance.obligation")
      match(data.obligationId, request.obligationId, "obligationId");
    if (!Array.isArray(data.accounts))
      invalid("accounts", "account summaries", data.accounts);
    const ids = new Set<string>(),
      entities = new Set<string>();
    for (const value of data.accounts) {
      const account = object(value, "account");
      text(account.id, "account.id");
      text(account.entityId, "account.entityId");
      oneOf(account.kind, ["character", "territory"], "account.kind");
      oneOf(account.slot, ["primary"], "account.slot");
      count(account.revision, "account.revision");
      const key = account.kind + ":" + account.entityId;
      if (ids.has(account.id) || entities.has(key))
        invalid("accounts", "unique accounts", value);
      ids.add(account.id);
      entities.add(key);
      const wallet = account.kind === "character";
      if (!wallet) {
        const access = object(account.access, "account.access");
        text(access.name, "access.name");
        const levels = ["view", "deposit", "withdraw", "both"];
        oneOf(access.permission, ["owner", ...levels], "access.permission");
        if (access.permission === "owner") {
          count(access.revision, "access.revision");
          if (!Array.isArray(access.grants))
            invalid("access.grants", "an array", access.grants);
          for (const value of access.grants) {
            const grant = object(value, "access.grant");
            text(grant.characterId, "grant.characterId");
            text(grant.name, "grant.name");
            oneOf(grant.permission, levels, "grant.permission");
          }
        } else if (access.grants !== undefined || access.revision !== undefined)
          invalid("access", "only the current character's permission", access);
      }
      if (
        wallet &&
        (account.id !== data.accountId ||
          account.entityId !== data.characterId ||
          account.revision !== data.version + 1)
      )
        invalid("account", "selected character wallet", value);
      const expected = object(
        wallet ? data.balance : object(data.treasuries)[account.entityId],
        "account.balance",
      );
      for (const coin of ["pp", "gp", "sp", "cp"]) {
        if (object(account.balance)[coin] !== expected[coin])
          invalid("account.balance", "matching coin amounts", account.balance);
      }
    }
    if (
      !entities.has("character:" + data.characterId) ||
      ids.size !== Object.keys(object(data.treasuries)).length + 1
    )
      invalid(
        "accounts",
        "a purse and all accessible treasuries",
        data.accounts,
      );
    validateWalletBackup(
      data.transactions,
      data.recurringExpenses,
      data.characterId,
    );
    for (const purse of [
      data.balance,
      ...Object.values(object(data.treasuries, "treasuries")),
    ])
      for (const coin of ["pp", "gp", "sp", "cp"])
        count(object(purse)[coin], coin);
  } else if (
    action === "wallet.backup.load" ||
    action === "wallet.backup.save"
  ) {
    text(data.characterId, "characterId");
    match(data.characterId, characterId, "characterId");
    text(data.backedUpAt, "backedUpAt");
    if (data.backupId !== undefined) text(data.backupId, "backupId");
    if (data.isLatest !== undefined) boolean(data.isLatest, "isLatest");
    if (action.endsWith("load"))
      validateWalletBackup(
        data.transactions,
        data.recurringExpenses,
        data.characterId,
      );
    else {
      count(data.transactionCount, "transactionCount");
      count(data.recurringExpenseCount, "recurringExpenseCount");
    }
  } else if (action === "tab.push") {
    oneOf(data.tab, ["wallet", "journal", "retainers", "territories"], "tab");
    match(data.tab, request.tab, "tab");
    count(data.revision, "revision");
    text(data.updatedAt, "updatedAt");
  } else if (action === "campaign.update") {
    text(data.campaignName, "campaignName");
  } else if (action === "discord.webhook.update") {
    boolean(data.configured, "configured");
  } else if (action === "journal.discord.send") {
    count(data.messagesSent, "messagesSent");
  } else if (action === "territory.recruitment.reset") {
    count(data.resetCount, "resetCount");
  }
  if (
    [
      "retainer.create",
      "retainer.update",
      "territory.recruitment.complete",
    ].includes(action)
  ) {
    if (data.schedule !== null)
      rows(
        { recurringExpenses: [object(data.schedule, "schedule")] },
        "recurringExpenses",
        characterId,
        false,
        "schedule",
        true,
      );
  }
  if (action === "territory.workbook.import") {
    rows(
      { territoryHexes: data.hexes },
      "territoryHexes",
      characterId,
      false,
      "hexes",
    );
    for (const [index, hex] of data.hexes.entries())
      match(
        hex.territoryId,
        request.territoryId,
        `hexes[${index}].territoryId`,
      );
  }
  if (
    action.startsWith("territory.recruitment.") &&
    action !== "territory.recruitment.reset"
  ) {
    const offer = object(data.offer, "offer");
    text(offer.offerId, "offer" + ".offerId");
    match(offer.offerId, request.offerId, "offer" + ".offerId");
    match(offer.characterId, characterId, "offer" + ".characterId");
    match(offer.territoryId, request.territoryId, "offer" + ".territoryId");
    text(offer.rollDate, "offer" + ".rollDate");
    text(offer.soldierType, "offer" + ".soldierType");
    number(offer.percentileRoll, "offer" + ".percentileRoll");
    number(offer.quantityRoll, "offer" + ".quantityRoll");
    count(offer.quantity, "offer" + ".quantity");
    oneOf(
      offer.status,
      ["available", "recruited", "denied", "reset"],
      "offer.status",
    );
  }
  if (data.affectedRetainers !== undefined)
    rows(
      { retainers: data.affectedRetainers },
      "retainers",
      characterId,
      false,
      "affectedRetainers",
    );
  if (data.territoryPopulation !== undefined) {
    const population = object(data.territoryPopulation, "territoryPopulation");
    text(population.territoryId, "territoryPopulation" + ".territoryId");
    number(population.population, "territoryPopulation" + ".population");
    match(
      population.territoryId,
      request.territoryId,
      "territoryPopulation" + ".territoryId",
    );
  }
}
export function validateWalletBackup(
  transactions: unknown,
  schedules: unknown,
  characterId: string,
) {
  try {
    validateWalletBackupFields(transactions, schedules, characterId);
  } catch (error) {
    if (!(error instanceof RecordFieldError)) throw error;
    throw new AppError(
      "validation",
      "The campaign returned incomplete or invalid data. The existing working copy was kept. Retry or contact the DM.",
      false,
      {
        path: error.path,
        expected: error.expected,
        received: error.received,
        collection: error.collection,
        recordIndex: error.recordIndex,
        recordId: error.recordId,
      },
    );
  }
}
