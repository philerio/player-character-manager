import {
  businessMoney,
  defaultRate,
  monthlyNet,
  type GrantPreview,
  type GrantPlan,
  type PropertyOptions,
} from "../shared/enterprise";
import { services, type Listing } from "../shared/settlement";
import {
  accrued,
  businessAction,
  customBusiness,
  checkRate,
  closeBusiness,
  closedMonth,
  currentSQL,
  type Deed,
} from "./business";
import { characterCommand } from "./characterCommand";
import { ApiError } from "./errors";
import {
  eventHead,
  eventReply,
  eventTerms,
  staleEvent,
  type EventHead,
} from "./eventChat";
import { commandHash } from "./game";
import { guard } from "./parties";
import type { SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";

const vacantSQL = `SELECT x.id,x.code FROM geo_hexes x WHERE x.region_id='damocles'
 AND NOT EXISTS(SELECT 1 FROM geo_territories l WHERE l.hex_id=x.id)
 AND NOT EXISTS(SELECT 1 FROM geo_candidates c WHERE c.hex_id=x.id)`;

async function establishment(db: D1Database, h: EventHead, month: number) {
  const site = await db
    .prepare(
      `SELECT r.version,r.details,o.details original FROM geo_directory_revisions r
 JOIN geo_directory_revisions o ON o.site_id=r.site_id AND o.version=?
 WHERE r.site_id=? ORDER BY r.version DESC LIMIT 1`,
    )
    .bind(h.directory_version, h.site_id)
    .first<Row>();
  if (!site) return;
  const find = (data: Row) =>
    data.panorama?.entries?.find((v: Listing) => v.id === h.service_id) as
      Listing | undefined;
  const details = JSON.parse(site.details),
    entry = find(details),
    old = find(JSON.parse(site.original));
  if (
    !entry ||
    !old ||
    entry.type !== old.type ||
    entry.name !== old.name ||
    entry.npcId !== old.npcId ||
    !services.some((t) => t === entry.type)
  )
    return;
  const previous = await db
    .prepare(currentSQL + " WHERE b.site_id=? AND b.service_id=?")
    .bind(h.site_id, h.service_id)
    .first<Deed>();
  // Keep the same public name (including any branch number) the PC saw.
  const name = h.speaker,
    settlement = details.kind,
    trade = entry.type;
  const business = {
    name,
    trade,
    settlement,
    owner: previous?.owner,
    mine: previous?.character_id === h.character_id,
    monthly: previous?.monthly_cp ?? 0,
    balance: previous ? previous.balance + accrued(previous, month) : 0,
    rate: previous
      ? JSON.parse(previous.terms_json)
      : defaultRate(settlement, trade),
  };
  return { version: site.version, business, previous };
}

async function properties(db: D1Database, h: EventHead) {
  const site = await establishment(db, h, closedMonth());
  const [owned, vacant] = await db.batch<Row>([
    db
      .prepare(
        `SELECT t.id,json_extract(t.data,'$.name') name,x.code,
 CASE WHEN g.since_ms IS NOT NULL THEN 'NPC management' ELSE coalesce(json_extract(c.data,'$.name'),c.id) END owner,
 json_group_array(g.cell_key) cells FROM geo_domain_cells g JOIN territories t ON t.id=g.territory_id JOIN characters c ON c.id=g.character_id
 JOIN geo_hexes x ON x.id=g.hex_id WHERE (g.since_ms IS NOT NULL OR g.character_id<>?) GROUP BY t.id ORDER BY x.code,t.id`,
      )
      .bind(h.character_id),
    db.prepare(vacantSQL + " ORDER BY x.grid_col,x.half_row"),
  ]);
  const result: PropertyOptions = {
    business: site?.business,
    vacant: vacant.results.map((r) => r.code),
    land: owned.results.map((r) => ({
      id: r.id,
      name: r.name,
      code: r.code,
      owner: r.owner,
      cells: JSON.parse(r.cells),
    })),
  };
  return { ok: true, ...result };
}

// One ownership transaction for negotiated grants and direct map grants.
// A new holding links to any existing map without changing discoveries.
async function landGrant(
  access: SessionAccess,
  input: Row,
  site: { id: string; code: string },
  name: string,
  recipient: string,
  terms: string,
  h?: EventHead,
) {
  const { db, player } = access,
    characterId = access.target.id,
    summary = name + " · " + site.code;

  const id = crypto.randomUUID(),
    at = Date.now(),
    empty = { pp: 0, gp: 0, sp: 0, cp: 0 };
  const cells = (
    await db
      .prepare("SELECT cell_key FROM geo_grid")
      .all<{ cell_key: string }>()
  ).results.map((r) => r.cell_key);
  const record = {
    territoryId: id,
    characterId: characterId,
    name,
    hexNumber: site.code,
    active: true,
    createdAt: new Date(at).toISOString(),
    assets: [],
  };
  const effect = {
    summary,
    before: "Unclaimed",
    after: recipient,
    cells,
    destroyed: [],
    cancelled: [],
    workers: 0,
    soldiers: 0,
    residents: 0,
    take: empty,
    remove: empty,
    left: empty,
    reason: h ? "Special event" : "DM grant",
  };
  return {
    id,
    statements: [
      ...guard(db, "EXISTS(" + vacantSQL + " AND x.id=?)", site.id),
      ...(h
        ? eventReply(
            access,
            h,
            "Land granted · " + summary + " · Whole holding\n" + terms,
          )
        : []),
      db
        .prepare(
          "INSERT INTO territories(id,character_id,active,data) VALUES(?,?,1,?)",
        )
        .bind(id, characterId, JSON.stringify(record)),
      db
        .prepare("INSERT OR IGNORE INTO geo_local_maps(hex_id) VALUES(?)")
        .bind(site.id),
      db
        .prepare("INSERT INTO geo_territories(territory_id,hex_id) VALUES(?,?)")
        .bind(id, site.id),
      db
        .prepare(
          "INSERT INTO geo_control_history(actor_id,command_id,territory_id,destination,hex_id,recorded_ms,data) VALUES(?,?,?,?,?,?,?)",
        )
        .bind(
          player.id,
          input.commandId,
          id,
          id,
          site.id,
          at,
          JSON.stringify({
            ...(h ? { thread: h.thread, revision: h.revision + 1 } : {}),
            terms,
            effect,
            to: characterId,
            removed: [],
            burned: [],
          }),
        ),
    ],
  };
}
async function directGrant(access: SessionAccess, input: Row) {
  const { db, target, player } = access;
  if (player.role !== "dm") throw new ApiError(403, "DM access required.");
  return characterCommand(
    access,
    input,
    async () => {
      const name = input.name.trim();
      if (!name || name.length > 100 || /[\x00-\x1f\x7f]/.test(name))
        throw new ApiError(
          400,
          "Enter a holding name of up to 100 characters.",
        );
      const ownerSQL =
        "SELECT o.name FROM notice_owners o JOIN players p ON p.id=o.player_id WHERE p.role='player' AND o.character_id=?";
      const owner = await db
        .prepare(ownerSQL)
        .bind(target.id)
        .first<{ name: string }>();
      if (!owner) throw new ApiError(400, "Choose an active player character.");
      const site = await db
        .prepare(vacantSQL + " AND x.id=?")
        .bind(input.hexId)
        .first<{ id: string; code: string }>();
      if (!site)
        throw new ApiError(
          409,
          "This hex is unavailable. Check the existing holding record.",
        );
      const { id, statements } = await landGrant(
        access,
        input,
        site,
        name,
        owner.name,
        "Granted by DM",
      );
      return {
        result: { territoryId: id },
        statements: [
          ...guard(db, "EXISTS(" + ownerSQL + ")", target.id),
          ...statements,
        ],
      };
    },
    "The owner or hex changed. Refresh the map and check the holding.",
  );
}

async function prepare(access: SessionAccess, input: Row, h: EventHead) {
  const { db, player } = access,
    plan = input.plan as GrantPlan,
    terms = eventTerms(plan?.terms);
  const month = closedMonth(),
    recipient = h.name;
  const preview = async (
    summary: string,
    effect: string,
    state: unknown,
  ): Promise<GrantPreview> => ({
    summary,
    effect,
    recipient,
    terms,
    stamp: await commandHash({
      thread: h.thread,
      revision: h.revision,
      recipient,
      character: h.character_id,
      summary,
      effect,
      terms,
      state,
    }),
  });
  if (plan.kind === "custom") {
    const business = await customBusiness(access, plan, terms);
    const summary = [business.name, business.place, business.code]
      .filter(Boolean)
      .join(" · ");
    const effect =
      businessMoney(business.monthly) +
      " monthly for " +
      recipient +
      ". A new business account will be created.";
    const result = await preview(summary, effect, {
      plan,
      start: business.start,
    });
    const commit = async () => [
      ...eventReply(
        access,
        h,
        "Business granted · " +
          summary +
          "\n" +
          businessMoney(business.monthly) +
          " monthly.\n" +
          terms,
      ),
      ...business.statements,
    ];
    return { result, commit };
  }
  if (plan.kind === "land") {
    if (
      typeof plan.name !== "string" ||
      !plan.name.trim() ||
      plan.name.length > 100 ||
      typeof plan.code !== "string"
    )
      throw new ApiError(400, "Choose an unclaimed hex and name the holding.");
    const site = await db
      .prepare(vacantSQL + " AND x.code=?")
      .bind(plan.code)
      .first<{ id: string; code: string }>();
    if (!site) throw staleEvent();
    const name = plan.name.trim(),
      summary = name + " · " + site.code;
    const result = await preview(
      summary,
      "Unclaimed → " +
        recipient +
        " · All 61 subhexes and an empty treasury. Exploration stays separate.",
      site.id,
    );
    const commit = async () =>
      (await landGrant(access, input, site, name, recipient, terms, h))
        .statements;
    return { result, commit };
  }
  if (
    plan.kind !== "business" ||
    (plan.includeBalance !== undefined &&
      typeof plan.includeBalance !== "boolean")
  )
    throw new ApiError(400, "Choose a property.");
  const site = await establishment(db, h, month);
  if (!site) throw staleEvent();
  const { business, previous, version } = site;
  if (business.mine)
    throw new ApiError(409, "This character already owns the business.");
  const rate = checkRate(plan.rate),
    monthly = monthlyNet(rate),
    carry = !!previous && !!plan.includeBalance;
  const summary = business.name + " · " + h.place;
  const proceeds = previous
    ? carry
      ? businessMoney(business.balance) + " included in the sale."
      : "Existing proceeds stay with the former owner."
    : "New account.";
  const effect =
    (business.owner || "Proprietor") +
    " → " +
    recipient +
    " · " +
    businessMoney(monthly) +
    " monthly. " +
    proceeds +
    " No purchase price was deducted. Record any payment separately.";
  const result = await preview(summary, effect, {
    month,
    version,
    rate,
    carry,
    prior: previous?.id ?? 0,
    revision: previous?.revision ?? 0,
    priorRate: previous?.rate_id ?? 0,
    balance: business.balance,
  });
  const commit = async () => {
    const account = carry ? previous!.account_id : crypto.randomUUID();
    const out = guard(
      db,
      `(SELECT max(version) FROM geo_directory_revisions WHERE site_id=?)=? AND
   coalesce((SELECT max(id) FROM enterprise_deeds WHERE site_id=? AND service_id=?),0)=?`,
      h.site_id,
      version,
      h.site_id,
      h.service_id,
      previous?.id ?? 0,
    );
    if (previous) {
      out.push(
        ...guard(
          db,
          "coalesce((SELECT revision FROM account_totals WHERE account_id=?),0)=?",
          previous.account_id,
          previous.revision,
        ),
        ...(await closeBusiness(db, previous, month)),
      );
    }
    if (!carry)
      out.push(
        db
          .prepare(
            "INSERT INTO finance_accounts(id,kind,entity_id,label) VALUES(?,'enterprise',?,?)",
          )
          .bind(account, account, summary),
      );
    out.push(
      ...eventReply(
        access,
        h,
        "Business granted · " +
          summary +
          "\n" +
          businessMoney(monthly) +
          " monthly. " +
          proceeds +
          " No purchase price was deducted. Record any payment separately.\n" +
          terms,
      ),
      db
        .prepare(
          `INSERT INTO enterprise_deeds(site_id,service_id,account_id,character_id,actor_id,thread,turn,terms,label,place,trade,settlement,start_month)
   VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .bind(
          h.site_id,
          h.service_id,
          account,
          h.character_id,
          player.id,
          h.thread,
          h.revision + 1,
          terms,
          business.name,
          h.place,
          business.trade,
          business.settlement,
          month + 1,
        ),
      db
        .prepare(
          `INSERT INTO enterprise_rates(deed_id,actor_id,monthly_cp,terms_json,effective_month)
   VALUES((SELECT id FROM enterprise_deeds WHERE thread=? AND turn=?),?,?,?,?)`,
        )
        .bind(
          h.thread,
          h.revision + 1,
          player.id,
          monthly,
          JSON.stringify(rate),
          month + 1,
        ),
    );
    return out;
  };
  return { result, commit };
}

export async function enterprise(access: SessionAccess, input: Row) {
  const { action, db } = access;
  if (action === "world.grantHex") return directGrant(access, input);
  if (action.startsWith("business.")) return businessAction(access, input);
  const visit = () =>
    eventHead(access, access.target.id, {
      thread: input.thread,
      revision: input.revision,
    });
  if (action === "chat.properties") return properties(db, await visit());
  if (action === "chat.grantPreview")
    return {
      ok: true,
      ...(await prepare(access, input, await visit())).result,
    };
  return characterCommand(
    access,
    input,
    async () => {
      const h = await visit(),
        { result, commit } = await prepare(access, input, h);
      if (input.stamp !== result.stamp) throw staleEvent();
      return {
        statements: await commit(),
        result: { thread: h.thread, revision: h.revision + 1 },
      };
    },
    "This conversation or property changed. Review it again.",
  );
}
