import { censusFor, summary, visibleCount } from "./census";
import { playerOwnedSQL } from "./ownership";
import { campaignZone } from "../shared/worldClock";
import type { SessionAccess } from "./permissions";
import { WorldNotices } from "./campaignNotices";
import { reservedCrews } from "./landTime";
import { legacyLocalKey } from "../shared/geography";
import { fields as fieldMark } from "../shared/mapEditor";
import { squadRate } from "./squadArmor";
import { timeScouts } from "./scoutTime";
import { dungeonPatrols } from "./scoutReview";
import { revealedHexes, visibleGameResult, visibleScout } from "./projections";
import { canonicalJSON, validateRecordFields } from "../shared/records.mjs";
import { ApiError } from "./errors";
import { loadBook, gamePayment } from "./finance";
import { gameActions, runGameRules } from "./gameRules";
import { recruit, recruitmentFunds } from "./recruitment";
import { accountPosting } from "./financialAccounts";
import { fromRecord } from "./walletOpening";
import { purseValueInCopper } from "../shared/coins";
import { verifyService } from "./settlement";
import type { Row, RuleContext } from "./ruleContext";

export const gameKinds: Record<string, [string, string, string]> = {
  Retainers: ["retainer", "retainerId", "retainers"],
  "Recurring Expenses": ["recurring", "scheduleId", "recurringExpenses"],
  "Wallet Transactions": ["transaction", "transactionId", "transactions"],
  "Scouting Missions": ["scouting", "missionId", "scoutingMissions"],
  "Custom Missions": ["custom", "missionId", "customMissions"],
  "Territory Hexes": ["hex", "hexId", "territoryHexes"],
  "Territory Recruitment": ["recruitment", "offerId", ""],
};
export const migratedGameActions = new Set([
  ...gameActions,
  "world.recruit",
  "territory.delete",
  "transaction.create",
  "scouting.notify-start",
]);
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const key = (value: unknown) => String(value).trim().toLowerCase();
const hash = async (value: string) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
    ),
  )
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("");
export function toLegacy(row: Row): Row {
  const result = clone(row);
  for (const name of ["roster", "allocations", "assets"])
    if (Array.isArray(result[name])) {
      result[name + "Json"] = JSON.stringify(result[name]);
      delete result[name];
    }
  return result;
}
export function fromLegacy(row: Row): Row {
  const result = clone(row);
  for (const name of ["roster", "allocations", "assets"])
    if (name + "Json" in result) {
      result[name] = result[name + "Json"]
        ? JSON.parse(result[name + "Json"])
        : [];
      delete result[name + "Json"];
    }
  return result;
}
export async function readClock(db: D1Database, char: string) {
  return (
    (
      await db
        .prepare("SELECT revision FROM campaign_clocks WHERE character_id=?")
        .bind(char)
        .first<{ revision: number }>()
    )?.revision || 0
  );
}
export async function loadGameContext(
  db: D1Database,
  player: Row,
  char: string,
  scheduled = false,
): Promise<{ context: RuleContext; clock: number }> {
  const clock = await readClock(db, char);
  const [character, territories, records, settings] = await Promise.all([
    db
      .prepare("SELECT data FROM characters WHERE id=? AND active=1")
      .bind(char)
      .first<{ data: string }>(),
    db
      .prepare("SELECT data FROM territories WHERE character_id=? AND active=1")
      .bind(char)
      .all<{ data: string }>(),
    db
      .prepare(
        scheduled
          ? "SELECT kind,data FROM records WHERE character_id=? AND kind IN ('scouting','custom','retainer','hex') ORDER BY id"
          : "SELECT kind,data FROM records WHERE character_id=? ORDER BY id",
      )
      .bind(char)
      .all<{ kind: string; data: string }>(),
    db
      .prepare("SELECT value FROM settings WHERE key='campaignTimeZone'")
      .first<{ value: string }>(),
  ]);
  if (!character) throw new ApiError(403, "Character is no longer available.");
  const sheets: Record<string, Row[]> = {
    Characters: [JSON.parse(character.data)],
    Territories: territories.results.map((row) =>
      toLegacy(JSON.parse(row.data)),
    ),
  };
  for (const [sheet, [kind]] of Object.entries(gameKinds))
    sheets[sheet] = records.results
      .filter(
        (row) =>
          row.kind === kind &&
          (kind !== "hex" ||
            sheets.Territories.some(
              (t) => t.territoryId === JSON.parse(row.data).territoryId,
            )),
      )
      .map((row) => toLegacy(JSON.parse(row.data)));
  sheets["Map Scouts"] = records.results
    .filter((r) => r.kind === "map-scout")
    .map((r) => toLegacy(JSON.parse(r.data)));
  if (!scheduled) {
    sheets["Land Population"] = [...(await censusFor(db, char)).values()].map(
      (c) => ({
        territoryId: c.row.id,
        ...summary(c),
        counts: Object.fromEntries(
          Object.keys(c.state.cells).map((k) => [
            String(Number(k)),
            visibleCount(c, k)?.residents,
          ]),
        ),
      }),
    );
    const crews = await db
      .prepare(
        `${reservedCrews("?2")} UNION ALL SELECT NULL,NULL,data FROM geo_party_squads WHERE character_id=?1`,
      )
      .bind(char, Date.now())
      .all<Row>();
    for (const r of crews.results) {
      const work = JSON.parse(r.data);
      sheets["Map Scouts"].push(
        toLegacy({
          status: "active",
          allocations: work.allocations,
          escort: r.territory_id == null,
        }),
      );
    }
  }
  if ((await readClock(db, char)) !== clock)
    throw new ApiError(
      409,
      "Campaign data changed while loading. Refresh and retry.",
    );
  return {
    clock,
    context: {
      sheets,
      player,
      timeZone: campaignZone,
      legacyZone: settings?.value || "UTC",
      notifications: [],
    },
  };
}
export function validateGameInput(
  action: string,
  input: Row,
  context: RuleContext,
) {
  for (const field of [
    "name",
    "label",
    "hexNumber",
    "missionId",
    "retainerId",
    "territoryId",
    "objective",
    "missionLocation",
    "startDate",
    "frequency",
  ])
    if (
      input[field] !== undefined &&
      (typeof input[field] !== "string" || input[field].length > 12000)
    )
      throw new ApiError(400, `Invalid ${field}.`);
  for (const field of ["mapX", "mapY"])
    if (
      input[field] !== undefined &&
      (typeof input[field] !== "number" ||
        !Number.isFinite(input[field]) ||
        input[field] < 0 ||
        input[field] > 100)
    )
      throw new ApiError(400, "Map coordinates must be between 0 and 100.");
  if (
    input.territoryId &&
    action !== "territory.create" &&
    !context.sheets.Territories.some((r) => r.territoryId === input.territoryId)
  )
    throw new ApiError(404, "Territory not found.");
  if (
    action === "territory.tithe.update" &&
    input.expectedTithe !== undefined
  ) {
    const territory = context.sheets.Territories.find(
      (r) => r.territoryId === input.territoryId,
    );
    if (typeof input.expectedTithe !== "boolean")
      throw new ApiError(400, "Invalid previous tithe setting.");
    if (!!territory?.payChurchTithe !== input.expectedTithe)
      throw new ApiError(
        409,
        "The tithe setting changed. Review the campaign copy.",
      );
  }
  if (
    action === "territory.fields.update" ||
    action === "territory.fields.expand"
  ) {
    const hex = context.sheets["Territory Hexes"].find(
      (r) => r.hexId === input.hexId && r.territoryId === input.territoryId,
    );
    const canSee = revealedHexes(
      context.sheets.Territories,
      context.sheets["Scouting Missions"],
      context.sheets["Territory Hexes"],
    );
    if (!hex || !canSee(hex))
      throw new ApiError(
        403,
        "Discover this sub-hex before developing its fields.",
      );
    if (
      action === "territory.fields.update" &&
      input.expectedFields !== undefined
    ) {
      const values = input.expectedFields;
      if (
        !Array.isArray(values) ||
        values.length !== 3 ||
        values.some((n) => !Number.isFinite(n))
      )
        throw new ApiError(400, "Invalid previous field allocation.");
      if (
        [hex.cerealFields, hex.cottonFields, hex.pastureFields].some(
          (n, i) => (Number(n) || 0) !== values[i],
        )
      )
        throw new ApiError(
          409,
          "The field allocation changed. Review the campaign copy.",
        );
    }
  }
  const check = (value: unknown, positive = false) => {
    if (
      typeof value !== "number" ||
      !Number.isFinite(value) ||
      Math.abs(value) > 1e12 ||
      (positive && value < 0)
    )
      throw new ApiError(400, "Enter a valid amount or count.");
  };
  for (const field of [
    "pp",
    "gp",
    "sp",
    "cp",
    "amount",
    "population",
    "cerealFields",
    "cottonFields",
    "pastureFields",
  ])
    if (input[field] !== undefined)
      check(input[field], !["pp", "gp", "sp", "cp"].includes(field));
  if (input.walletBalance)
    for (const coin of ["pp", "gp", "sp", "cp"])
      check(input.walletBalance[coin], true);
  for (const field of ["roster", "allocations", "equipment", "assets"])
    if (input[field] !== undefined) {
      if (
        !Array.isArray(input[field]) ||
        input[field].length > 100 ||
        input[field].some(
          (r: unknown) => !r || typeof r !== "object" || Array.isArray(r),
        )
      )
        throw new ApiError(400, "Invalid campaign allocation list.");
      for (const item of input[field])
        for (const name of [
          "men",
          "missingSerjeants",
          "amount",
          "quantity",
          "quantityPerSoldier",
        ])
          if (item[name] !== undefined) check(item[name], true);
    }
  if (
    action === "mission.custom.create" &&
    input.clientMutationId !== undefined
  ) {
    const id = input.clientMutationId;
    if (typeof id !== "string" || !id.trim() || id.length > 160)
      throw new ApiError(400, "Invalid mission creation ID.");
    if (
      context.sheets["Custom Missions"].some(
        (row) => row.clientMutationId === id,
      )
    )
      throw new ApiError(409, "This mission creation ID was already used.");
  }
  if (action === "retainer.create" && input.clientMutationId !== undefined) {
    const id = input.clientMutationId;
    if (typeof id !== "string" || !id.trim() || id.length > 200)
      throw new ApiError(400, "Invalid retainer creation ID.");
    // An identical command already replayed its receipt. A different command
    // must not create another hireling under the same recovery ID.
    if (context.sheets.Retainers.some((row) => row.clientMutationId === id))
      throw new ApiError(409, "This retainer creation ID was already used.");
  }
  const current = context.sheets.Retainers.find(
    (r) => r.retainerId === input.retainerId,
  );
  if (action === "retainer.update" || action === "retainer.delete") {
    if (!current || current.active === false)
      throw new ApiError(404, "Retainer not found.");
    if (current.updatedAt && input.expectedUpdatedAt !== current.updatedAt)
      throw new ApiError(
        409,
        "Retainer changed in the campaign. Refresh before editing.",
      );
  }
  if (action === "retainer.update" && current && input.type !== current.type)
    throw new ApiError(
      400,
      "A retainer cannot change between an individual and a fighting force.",
    );
  const missions = [
    ...(context.sheets["Map Scouts"] ?? []).filter(
      (r) => r.status === "active",
    ),
    ...context.sheets["Scouting Missions"].filter((r) => r.status === "active"),
    ...context.sheets["Custom Missions"].filter((r) =>
      ["active", "scheduled"].includes(r.status),
    ),
  ];
  if (action === "scouting.promote-serjeants") {
    const mission = context.sheets["Scouting Missions"].find(
      (r) => r.missionId === input.missionId,
    );
    for (const allocation of JSON.parse(mission?.allocationsJson || "[]"))
      if (
        allocation.strandedMen > 0 &&
        !context.sheets.Retainers.some(
          (r) => r.retainerId === allocation.retainerId && r.active !== false,
        )
      )
        throw new ApiError(
          409,
          "The fighting force for this promotion is no longer available. No fee was charged.",
        );
  }
  if (
    action === "retainer.delete" &&
    missions.some(
      (m) =>
        JSON.parse(m.allocationsJson || "[]").some(
          (a: Row) => a.retainerId === input.retainerId,
        ) || m.officerRetainerId === input.retainerId,
    )
  )
    throw new ApiError(409, "This retainer is assigned to an active mission.");
  if (action === "retainer.update" && current?.type === "force") {
    const roster = JSON.parse(current.rosterJson || "[]");
    for (const group of input.roster || []) {
      group.rosterGroupId ||=
        roster.find((r: Row) => r.soldierType === group.soldierType)
          ?.rosterGroupId || crypto.randomUUID();
    }
    for (const mission of missions)
      for (const allocation of JSON.parse(mission.allocationsJson || "[]"))
        if (allocation.retainerId === input.retainerId) {
          const group = (input.roster || []).find((g: Row) =>
            allocation.rosterGroupId
              ? g.rosterGroupId === allocation.rosterGroupId
              : g.soldierType === allocation.soldierType,
          );
          const reserved = missions
            .flatMap((m) => JSON.parse(m.allocationsJson || "[]"))
            .filter(
              (a: Row) =>
                a.retainerId === allocation.retainerId &&
                (allocation.rosterGroupId
                  ? a.rosterGroupId === allocation.rosterGroupId
                  : a.soldierType === allocation.soldierType),
            )
            .reduce((sum: number, a: Row) => sum + a.men, 0);
          if (
            !group ||
            group.soldierType !== allocation.soldierType ||
            (mission.escort && (group.armor || "None") !== allocation.armor) ||
            group.men - (group.missingSerjeants || 0) * 9 < reserved
          )
            throw new ApiError(
              409,
              "The roster change would remove soldiers assigned to active missions.",
            );
        }
  }
  if (action === "scouting.start" && input.clientMissionId !== undefined) {
    const id = input.clientMissionId;
    if (
      typeof id !== "string" ||
      !id.trim() ||
      id !== id.trim() ||
      id.length > 160
    )
      throw new ApiError(400, "Invalid scouting order ID.");
    if (
      context.sheets["Scouting Missions"].some((r) => r.clientMissionId === id)
    )
      throw new ApiError(
        409,
        "That scouting order already exists. Refresh the campaign.",
      );
  }
  if (action === "scouting.start" || action === "mission.custom.create") {
    const units = [];
    if (!Array.isArray(input.allocations) || !input.allocations.length)
      throw new ApiError(400, "Select soldiers for this mission.");
    const seen = new Set<string>();
    for (const a of input.allocations) {
      if (!Number.isInteger(a.men) || a.men < 10 || a.men % 10)
        throw new ApiError(400, "Assign complete groups of 10 soldiers.");
      const force = context.sheets.Retainers.find(
        (r) =>
          r.retainerId === a.retainerId &&
          r.type === "force" &&
          r.active !== false,
      );
      const roster = JSON.parse(force?.rosterJson || "[]");
      const group = roster.find((g: Row) =>
        a.rosterGroupId
          ? g.rosterGroupId === a.rosterGroupId
          : g.soldierType === a.soldierType,
      );
      if (!force || !group || group.soldierType !== a.soldierType)
        throw new ApiError(
          400,
          "Selected soldiers no longer match the fighting force.",
        );
      const groupKey =
        force.retainerId + "::" + (group.rosterGroupId || group.soldierType);
      if (seen.has(groupKey))
        throw new ApiError(400, "A troop group was selected more than once.");
      seen.add(groupKey);
      const reserved = missions
        .flatMap((m) => JSON.parse(m.allocationsJson || "[]"))
        .filter(
          (r: Row) =>
            r.retainerId === force.retainerId &&
            (r.rosterGroupId && group.rosterGroupId
              ? r.rosterGroupId === group.rosterGroupId
              : r.soldierType === group.soldierType),
        )
        .reduce((s: number, r: Row) => s + r.men, 0);
      if (group.men - (group.missingSerjeants || 0) * 9 - reserved < a.men)
        throw new ApiError(
          409,
          "Not enough uncommitted soldiers are available.",
        );
      units.push({ men: a.men, inches: squadRate(group.armor || "None") });
    }
    return units;
  }
}
export function commandHash(input: Row) {
  const { sessionToken, accessKey, authPlayer, commandId, ...payload } = input;
  return hash(canonicalJSON(payload));
}
// Territory orders keep working from afar. The character and active grant,
// never the player's other characters or map visibility, confer authority.
async function orderControl(access: SessionAccess, action: string, input: Row) {
  if (
    action === "territory.create" ||
    action === "territory.delete" ||
    !(
      action.startsWith("territory.") ||
      action.startsWith("scouting.") ||
      action === "mission.custom.create"
    )
  )
    return;
  const byMission =
    action.startsWith("scouting.") &&
    action !== "scouting.start" &&
    action !== "scouting.notify-start";
  const scope = byMission
    ? "t.id=(SELECT territory_id FROM records WHERE kind='scouting' AND id=? AND character_id=t.character_id)"
    : "t.id=?";
  const args: unknown[] = [
    access.target.id,
    byMission ? input.missionId : input.territoryId,
  ];
  if (typeof args[1] !== "string" || !args[1])
    throw new ApiError(400, "Select a territory or mission.");
  // General administration applies to the remaining holding. Scouting
  // and farm orders each require the precise controlled parcels.
  const cell =
    action === "scouting.start" || action === "scouting.notify-start"
      ? legacyLocalKey(String(input.hexNumber))
      : "*";
  args.push(cell ?? null, cell ?? null);
  const ids =
    action === "territory.farmland.start"
      ? [input.plainsHexId, input.settlementHexId]
      : action.startsWith("territory.fields.")
        ? [input.hexId]
        : [];
  const parcels = ids.map((id, index) => {
    args.push(id ?? null);
    const developing =
      !index &&
      (action === "territory.farmland.start" ||
        action === "territory.fields.expand");
    return `EXISTS(SELECT 1 FROM geo_legacy_records r JOIN records card ON card.kind=r.kind AND card.id=r.record_id
      WHERE r.kind='hex' AND r.record_id=? AND r.territory_id=t.id AND card.character_id=t.character_id AND r.hex_id=l.hex_id AND r.cell_key IS NOT NULL
      AND EXISTS(SELECT 1 FROM geo_holding_control cell WHERE cell.territory_id=t.id AND cell.cell_key=r.cell_key)
      ${
        developing
          ? `AND coalesce(json_extract(card.data,'$.establishedFields'),0)=0
      AND NOT EXISTS(SELECT 1 FROM geo_editor_maps m WHERE m.hex_id=l.hex_id
        AND (json_extract(m.published,'$.cells."'||r.cell_key||'".drawing') & ${fieldMark})<>0)`
          : ""
      })`;
  });
  const condition = `EXISTS(SELECT 1 FROM territories t LEFT JOIN geo_territories l ON l.territory_id=t.id
   WHERE t.character_id=? AND t.active=1 AND ${scope} AND
   ${
     action.startsWith("territory.fields.") ||
     action === "territory.farmland.start"
       ? `(l.hex_id IS NULL OR (${playerOwnedSQL} AND NOT EXISTS(SELECT 1 FROM geo_paused_holdings q WHERE q.territory_id=t.id))) AND`
       : ""
   }
   (l.hex_id IS NULL OR (EXISTS(SELECT 1 FROM geo_holding_control h WHERE h.territory_id=t.id AND h.character_id=t.character_id AND (?='*' OR h.cell_key=?))
   ${parcels.map((p) => " AND " + p).join("")}
   ${
     action === "territory.farmland.start" ||
     action === "territory.fields.expand"
       ? `AND NOT EXISTS(SELECT 1 FROM geo_land_current v JOIN geo_legacy_records g
   ON v.hex_id=g.hex_id AND v.cell_key=g.cell_key AND g.kind='hex' AND g.record_id=?
   WHERE v.territory_id=t.id AND json_extract(v.data,'$.area')>0 AND json_extract(v.data,'$.status') NOT IN ('cancelled','denied'))`
       : ""
   })))`;
  if (action === "territory.farmland.start") args.push(input.plainsHexId);
  if (action === "territory.fields.expand") args.push(input.hexId);
  if (
    !(await access.db
      .prepare("SELECT 1 WHERE " + condition)
      .bind(...args)
      .first())
  ) {
    if (!cell) throw new ApiError(400, "Choose a valid subhex on this map.");
    throw new ApiError(404, "Territory not found for this character or order.");
  }
  access.requireCurrent(condition, ...args);
  return { condition, args };
}

export async function gameMutation(
  access: SessionAccess,
  player: Row,
  input: Row,
  action: string,
) {
  const db = access.db,
    char = access.target.id;
  // A receipt is proof of a previous change, never a permanent grant to its data.
  async function replay(saved: Row) {
    const fields = [saved.hex, saved.plainsHex, saved.settlementHex].filter(
      Boolean,
    );
    if (fields.length && player.role !== "dm") {
      const {
        context: { sheets },
      } = await loadGameContext(db, player, char);
      const active = new Set(sheets.Territories.map((t) => t.territoryId));
      const hexes = sheets["Territory Hexes"];
      const visible = revealedHexes(
        sheets.Territories,
        sheets["Scouting Missions"],
        hexes,
      );
      for (const field of fields) {
        const current = hexes.find(
          (h) => h.hexId === field.hexId && h.territoryId === field.territoryId,
        );
        if (!current || !active.has(current.territoryId) || !visible(current))
          throw new ApiError(403, "This sub-hex is no longer visible.");
      }
    }
    return visibleGameResult(saved, player.role === "dm");
  }
  const mutation = String(
    input.commandId || input.clientMutationId || input.clientMissionId || "",
  );
  if (!mutation || mutation.length > 200)
    throw new ApiError(
      400,
      "A stable command ID is required. Refresh the app and retry.",
    );
  const payloadHash = await commandHash(input);
  const control = await orderControl(access, action, input);
  const receipt = await db
    .prepare(
      "SELECT * FROM command_receipts WHERE actor_id=? AND mutation_id=?",
    )
    .bind(player.playerId, mutation)
    .first<Row>();
  if (receipt) {
    if (
      receipt.action !== action ||
      receipt.character_id !== char ||
      receipt.payload_hash !== payloadHash
    )
      throw new ApiError(
        409,
        "This command ID was already used for a different change.",
      );
    return replay(JSON.parse(receipt.response));
  }
  const recruiting =
    action === "world.recruit"
      ? await verifyService(access, input, "Recruitment")
      : undefined;
  const { context, clock } = await loadGameContext(db, player, char);
  // Legacy financial schedules keep the calendar used when they were created.
  if (action.startsWith("recurring."))
    context.timeZone = context.legacyZone ?? "UTC";
  const before = clone(context.sheets);
  const request: Row = { ...clone(input), authPlayer: player };
  const troopKit = recruiting && ["offer", "hire"].includes(input.order?.kind);
  const roll = action === "territory.recruitment.roll";
  const complete = action === "territory.recruitment.complete";
  const payment =
    troopKit || roll || complete
      ? await recruitmentFunds(
          access,
          recruiting
            ? { hexId: input.hexId, cellKey: recruiting.settlement.cellKey }
            : { territoryId: input.territoryId },
          player.databaseWallet,
          complete || (input.order?.kind === "hire" && !!recruiting),
          recruiting ? input.order.treasuryId : input.treasuryId,
        )
      : undefined;
  const treasury = payment?.account;
  const book =
    player.databaseWallet &&
    !treasury &&
    (troopKit ||
      (payment && payment.funds.walletHere) ||
      [
        "territory.fields.expand",
        "territory.farmland.start",
        "scouting.promote-serjeants",
        "territory.delete",
      ].includes(action))
      ? await loadBook(access, !payment)
      : undefined;
  if (treasury || book)
    request.walletBalance = treasury?.balance ?? book!.balance;
  const units = validateGameInput(action, request, context);
  const envoy =
    action === "retainer.delete"
      ? request.retainerId
      : action === "mission.custom.create"
        ? request.officerRetainerId
        : undefined;
  if (envoy) {
    const occupied =
      "SELECT 1 FROM diplomacy_away WHERE character_id=? AND retainer=?";
    if (await db.prepare(occupied).bind(char, envoy).first())
      throw new ApiError(409, "This retainer is away on a diplomatic mission.");
    access.requireCurrent("NOT EXISTS(" + occupied + ")", char, envoy);
  }
  if (action === "scouting.start" && units) {
    const cell = legacyLocalKey(String(request.hexNumber));
    // Unlinked maps with a private coordinate convention have no measurable distance.
    if (cell)
      context.scouting = await timeScouts(
        db,
        { territoryId: request.territoryId },
        "4.4",
        cell,
        units,
      );
  }
  let result: Row;
  const extra: D1PreparedStatement[] = [];
  try {
    if (action === "territory.delete") {
      if (
        book &&
        Object.values(book.treasuries[input.territoryId] ?? {}).some(Boolean)
      )
        throw new ApiError(
          409,
          "Withdraw the treasury before deleting this territory.",
        );
      if (book)
        extra.push(
          db
            .prepare(
              `INSERT INTO transaction_guards(id,valid) SELECT ?,MAX(version)=? AND NOT EXISTS(
 SELECT 1 FROM finance_accounts a JOIN account_totals t ON t.account_id=a.id
 WHERE a.kind='territory' AND a.entity_id=? AND (t.pp<>0 OR t.gp<>0 OR t.sp<>0 OR t.cp<>0)
 ) FROM account_events WHERE account_id=?`,
            )
            .bind(
              "delete:" + mutation,
              book.version,
              input.territoryId,
              book.accountId,
            ),
          db
            .prepare("DELETE FROM transaction_guards WHERE id=?")
            .bind("delete:" + mutation),
        );
      if (player.role !== "dm")
        throw new ApiError(403, "Only the DM can delete territories.");
      const territory = context.sheets.Territories.find(
        (r) => r.territoryId === input.territoryId,
      );
      if (!territory) throw new ApiError(404, "Territory not found.");
      territory.active = false;
      const files = [
        territory.mapFileId,
        territory.poiMapFileId,
        territory.workbookFileId,
      ]
        .filter((id) => typeof id === "string" && id.startsWith("d1:"))
        .map((id) => id.slice(3));
      extra.push(
        db
          .prepare(
            "DELETE FROM media_files WHERE character_id=? AND storage='d1' AND id IN (SELECT value FROM json_each(?))",
          )
          .bind(char, JSON.stringify(files)),
      );
      for (const sheet of ["Scouting Missions", "Custom Missions"])
        for (const row of context.sheets[sheet])
          if (row.territoryId === input.territoryId) row.status = "cancelled";
      result = { ok: true, deletedTerritoryId: territory.territoryId };
    } else if (action === "transaction.create") {
      if (
        !["income", "expense"].includes(input.type) ||
        !String(input.label || "").trim()
      )
        throw new ApiError(400, "Enter a transaction label and type.");
      const transaction: Row = {
        transactionId: crypto.randomUUID(),
        characterId: char,
        timestamp: new Date().toISOString(),
        type: input.type,
        label: String(input.label).trim().slice(0, 160),
        note: String(input.note || "").slice(0, 500),
        clientMutationId: input.clientMutationId || mutation,
        createdBy: player.playerId,
        recurring: false,
      };
      for (const coin of ["pp", "gp", "sp", "cp"])
        transaction[coin] = input.preserveSigns
          ? Number(input[coin] || 0)
          : Math.abs(Number(input[coin] || 0)) *
            (input.type === "expense" ? -1 : 1);
      context.sheets["Wallet Transactions"].push(transaction);
      result = { ok: true, transaction };
    } else if (action === "scouting.notify-start") {
      // Compatibility acknowledgement only. A separate message can no
      // longer create an orphan alert or a second notice for the same order.
      const existing = context.sheets["Scouting Missions"].some(
        (r) =>
          r.clientMissionId &&
          r.clientMissionId === input.clientMissionId &&
          r.territoryId === input.territoryId,
      );
      result = {
        ok: true,
        notificationQueued: existing,
        duplicatePrevented: existing,
      };
    } else if (recruiting) {
      result = recruit(
        context,
        recruiting.site,
        char,
        input.order,
        treasury?.balance ?? book?.balance,
      );
    } else result = runGameRules(context, action, request);
    if (payment && (roll || (recruiting && input.order.kind === "offer"))) {
      result.funds = payment.funds;
      if (book) result.funds.walletCp = purseValueInCopper(book.balance);
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof ReferenceError || error instanceof TypeError)
      throw error;
    if (error instanceof Error) throw new ApiError(400, error.message);
    throw error;
  }
  result = visibleGameResult(normalizeResult(result), player.role === "dm");
  if (treasury && result.transaction) {
    const tx = fromRecord(result.transaction, treasury.maxId + 1);
    if (purseValueInCopper(tx.coins) !== 0)
      extra.push(
        accountPosting(
          db,
          treasury,
          player.playerId,
          "game:recruit:" + mutation,
          payloadHash,
          {
            transactions: [{ ...tx, gameAction: true, category: "expense" }],
          },
        ),
      );
  } else if (book && result.transaction)
    extra.push(
      gamePayment(
        db,
        book,
        player.playerId,
        mutation,
        payloadHash,
        result.transaction,
      ),
    );
  const committed = await commitGame(
    db,
    context,
    before,
    clock,
    char,
    player,
    {
      mutation,
      action,
      payloadHash,
      result,
      control,
      access,
    },
    extra,
  );
  return committed ? result : replay(result);
}
function normalizeResult(result: Row): Row {
  const normalized = clone(result);
  for (const name of [
    "mission",
    "territory",
    "retainer",
    "schedule",
    "hex",
    "plainsHex",
    "settlementHex",
  ])
    if (normalized[name]) normalized[name] = fromLegacy(normalized[name]);
  if (normalized.affectedRetainers)
    normalized.affectedRetainers = normalized.affectedRetainers.map(fromLegacy);
  return normalized;
}
export async function commitGame(
  db: D1Database,
  context: RuleContext,
  before: Record<string, Row[]>,
  clock: number,
  char: string,
  player: Row,
  receipt?: {
    mutation: string;
    action: string;
    payloadHash: string;
    result: Row;
    control?: { condition: string; args: unknown[] };
    access?: SessionAccess;
  },
  extra: D1PreparedStatement[] = [],
  scheduledRunId?: string,
) {
  const guard = crypto.randomUUID(),
    now = new Date().toISOString();
  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO transaction_guards(id,valid) VALUES(?,CASE WHEN COALESCE((SELECT revision FROM campaign_clocks WHERE character_id=?),0)=? AND EXISTS(SELECT 1 FROM characters c JOIN players p ON p.id=? WHERE c.id=? AND c.active=1 AND p.active=1 AND p.role=? AND COALESCE(json_extract(p.data,'$.territoriesEnabled'),0)=? AND (p.role='dm' OR c.player_id=p.id) AND (? IS NULL OR c.player_id=?)) AND (? IS NULL OR EXISTS(SELECT 1 FROM sessions WHERE token_hash=? AND player_id=? AND expires_at>?)) AND (? IS NULL OR ?=(SELECT json_extract(value,'$.runId') FROM settings WHERE key='backend.scheduler')) THEN 1 ELSE 0 END)`,
      )
      .bind(
        guard,
        char,
        clock,
        player.playerId,
        char,
        player.role,
        player.territoriesEnabled ? 1 : 0,
        player.ownerId ?? null,
        player.ownerId ?? null,
        player.sessionHash || null,
        player.sessionHash || null,
        player.playerId,
        now,
        scheduledRunId ?? null,
        scheduledRunId ?? null,
      ),
  ];
  const changedTabs = new Set<string>();
  if (receipt?.control) {
    const { condition, args } = receipt.control;
    statements.push(
      db
        .prepare(
          "UPDATE transaction_guards SET valid=(" + condition + ") WHERE id=?",
        )
        .bind(...args, guard),
    );
  }
  const notices = new WorldNotices();
  const recordWrites: Row[] = [],
    territoryWrites: Row[] = [],
    recordDeletes: Row[] = [],
    retainerDeletes: string[] = [];
  for (const [sheet, kindInfo] of Object.entries({
    Territories: ["territory", "territoryId", "territories"],
    ...gameKinds,
  })) {
    const [kind, idField, collection] = kindInfo;
    const old = new Map(
      (before[sheet] || []).map((row) => [row[idField], row]),
    );
    const updated = new Map(
      (context.sheets[sheet] || []).map((row) => [row[idField], row]),
    );
    const reviews =
      kind === "scouting"
        ? await dungeonPatrols(
            db,
            [...updated.values()].filter(
              (m) =>
                m.status === "completed" &&
                (old.get(m.missionId)?.status || "active") === "active",
            ),
          )
        : undefined;
    for (const [id, row] of updated) {
      if (canonicalJSON(old.get(id) || null) === canonicalJSON(row)) continue;
      const data = fromLegacy(row);
      const review = reviews?.get(id);
      if (review) {
        data.status = "review";
        recordWrites.push({
          kind: "map-scout",
          id: review.id,
          hex_key: review.hexId,
          data: {
            ...review,
            characterId: char,
            allocations: data.allocations,
            trip: data.trip,
          },
        });
        if (receipt && receipt.result.mission?.missionId === id)
          receipt.result.mission = visibleScout(data, player.role === "dm");
      }
      notices.track(kind, id, old.get(id), data);
      if (data.characterId !== char)
        throw new ApiError(400, "Campaign ownership cannot be changed.");
      // Identity and foreign keys are enforced again at the SQL boundary.
      if (collection) validateRecordFields(collection, data);
      data.updatedAt = now;
      for (const value of [
        ...Object.values(receipt?.result || {}),
        ...Object.values(receipt?.result || {}).flatMap((value) =>
          Array.isArray(value) ? value : [],
        ),
      ])
        if (value && typeof value === "object" && value[idField] === id)
          value.updatedAt = now;
      if (kind === "territory")
        territoryWrites.push({
          id,
          active: data.active === false ? 0 : 1,
          data,
        });
      else
        recordWrites.push({
          kind,
          id,
          territory_id: data.territoryId || null,
          hex_key:
            kind === "hex"
              ? Number.isFinite(Number(data.hexNumber))
                ? String(Number(data.hexNumber))
                : key(data.hexNumber)
              : null,
          mutation_id: data.clientMutationId || null,
          data,
        });
      changedTabs.add(
        ["transaction", "recurring"].includes(kind)
          ? "wallet"
          : kind === "retainer"
            ? "retainers"
            : "territories",
      );
    }
    for (const [id, row] of old)
      if (!updated.has(id)) {
        if (kind === "territory")
          throw new Error("Territories must be soft-deleted.");
        // Keep history for personnel; other records are only removed by an explicit domain operation.
        if (kind === "retainer") retainerDeletes.push(id);
        else recordDeletes.push({ kind, id });
        changedTabs.add(kind === "retainer" ? "retainers" : "territories");
      }
  }
  // Idle background passes need no write transaction or revision bump.
  if (
    !receipt &&
    !changedTabs.size &&
    !context.notifications.length &&
    !extra.length
  )
    return true;
  // Bind JSON sets instead of issuing one SQL statement per hex/mission. This
  // keeps large workbook imports and catch-up jobs within D1 query limits.
  if (
    [
      JSON.stringify(recordWrites),
      JSON.stringify(territoryWrites),
      JSON.stringify(receipt?.result || {}),
    ].some((value) => new TextEncoder().encode(value).length > 1500000)
  )
    throw new ApiError(
      413,
      "This campaign update is too large to save in one operation. Reduce long notes or workbook detail fields and retry.",
    );
  if (territoryWrites.length)
    statements.push(
      db
        .prepare(
          "INSERT INTO territories(id,character_id,active,data) SELECT json_extract(value,'$.id'),?,json_extract(value,'$.active'),json_extract(value,'$.data') FROM json_each(?) WHERE 1 ON CONFLICT(id) DO UPDATE SET active=excluded.active,data=excluded.data WHERE territories.character_id=excluded.character_id",
        )
        .bind(char, JSON.stringify(territoryWrites)),
    );
  if (recordWrites.length)
    statements.push(
      db
        .prepare(
          "INSERT INTO records(kind,id,character_id,territory_id,hex_key,mutation_id,updated_at,data) SELECT json_extract(value,'$.kind'),json_extract(value,'$.id'),?,json_extract(value,'$.territory_id'),json_extract(value,'$.hex_key'),json_extract(value,'$.mutation_id'),?,json_extract(value,'$.data') FROM json_each(?) WHERE 1 ON CONFLICT(kind,id) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at WHERE records.character_id=excluded.character_id",
        )
        .bind(char, now, JSON.stringify(recordWrites)),
    );
  notices.append(db, char, statements);
  if (retainerDeletes.length)
    statements.push(
      db
        .prepare(
          "UPDATE records SET data=json_set(data,'$.active',json('false'),'$.updatedAt',?),updated_at=? WHERE character_id=? AND kind='retainer' AND id IN(SELECT value FROM json_each(?))",
        )
        .bind(now, now, char, JSON.stringify(retainerDeletes)),
    );
  if (recordDeletes.length)
    statements.push(
      db
        .prepare(
          "DELETE FROM records WHERE character_id=? AND EXISTS(SELECT 1 FROM json_each(?) WHERE json_extract(value,'$.kind')=records.kind AND json_extract(value,'$.id')=records.id)",
        )
        .bind(char, JSON.stringify(recordDeletes)),
    );
  if (context.notifications.length) {
    // Batch even when many orders activate after downtime. Older installations
    // could have already queued a start by client ID before the server order.
    const notices = context.notifications.map(({ key, event, data }) => ({
      key,
      event,
      data,
      legacyKey:
        event === "scouting" && data.clientMissionId
          ? "scouting-start:" + char + ":" + data.clientMissionId
          : null,
    }));
    statements.push(
      db
        .prepare(
          `INSERT INTO notification_outbox(id,character_id,event,data,next_attempt_at,created_at)
      SELECT json_extract(n.value,'$.key'),?,json_extract(n.value,'$.event'),json_extract(n.value,'$.data'),?,?
      FROM json_each(?) n WHERE NOT EXISTS (
        SELECT 1 FROM notification_outbox old WHERE old.id=json_extract(n.value,'$.legacyKey') AND old.character_id=?
      ) ON CONFLICT(id) DO NOTHING`,
        )
        .bind(char, now, now, JSON.stringify(notices), char),
    );
  }
  statements.push(...extra);
  for (const tab of changedTabs)
    statements.push(
      db
        .prepare(
          "INSERT INTO revisions(character_id,tab,revision,updated_at) VALUES(?,?,1,?) ON CONFLICT(character_id,tab) DO UPDATE SET revision=revision+1,updated_at=excluded.updated_at",
        )
        .bind(char, tab, now),
    );
  if (receipt)
    statements.push(
      db
        .prepare(
          "INSERT INTO command_receipts(actor_id,mutation_id,action,character_id,payload_hash,response,created_at) VALUES(?,?,?,?,?,?,?)",
        )
        .bind(
          player.playerId,
          receipt.mutation,
          receipt.action,
          char,
          receipt.payloadHash,
          JSON.stringify(receipt.result),
          now,
        ),
    );
  statements.push(
    db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(guard),
  );
  try {
    if (receipt?.access) await receipt.access.domainBatch(statements);
    else await db.batch(statements);
    return true;
  } catch (error) {
    // A competing copy of the same command may have won the transaction.
    if (receipt) {
      const saved = await db
        .prepare(
          "SELECT action,character_id,payload_hash,response FROM command_receipts WHERE actor_id=? AND mutation_id=?",
        )
        .bind(player.playerId, receipt.mutation)
        .first<Row>();
      if (
        saved &&
        saved.action === receipt.action &&
        saved.character_id === char &&
        saved.payload_hash === receipt.payloadHash
      ) {
        Object.assign(receipt.result, JSON.parse(saved.response));
        return false;
      }
    }
    // A delegate's deposit can change the treasury without advancing the
    // owning character's campaign clock. Report the failed deletion guard.
    if (
      receipt?.action === "territory.delete" &&
      /CHECK constraint failed:.*valid\s*=\s*1/i.test(String(error))
    )
      throw new ApiError(
        409,
        "The balance or access changed. Refresh and check the treasury before deleting.",
      );
    if ((await readClock(db, char)) !== clock)
      throw new ApiError(
        409,
        "Campaign data changed on another device. Refresh and retry; this change was not applied.",
      );
    if (/CHECK constraint failed:.*valid\s*=\s*1/i.test(String(error)))
      throw new ApiError(
        409,
        "Campaign access changed. Refresh before saving.",
      );
    throw error;
  }
}
