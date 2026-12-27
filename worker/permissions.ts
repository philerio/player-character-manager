import type { ApiAction } from "../shared/apiTypes";
import { operations } from "../shared/apiContracts";
import { ApiError } from "./errors";
import type { Row } from "./ruleContext";
import { campaignPermissions } from "../shared/permissions";
import { requirePlayable, requiresPlay } from "./timeLock";

export type Player = {
  id: string;
  email: string;
  role: "dm" | "player";
  active: number;
  site_admin: number;
  is_referee: number;
  password_salt: string;
  password_hash: string;
  data: string;
  webhook_configured?: number;
};

type Character = { id: string; player_id: string };
// Pure read services can also serve a verified personal DM lookup. This
// context has no login token, account credentials or command methods.
export type CampaignReader = Pick<SessionAccess, "db" | "requireCurrent"> & {
  player: Pick<Player, "id" | "role">;
};
export type CharacterReader = CampaignReader & Pick<SessionAccess, "target">;
type Policy =
  | "public"
  | "options"
  | "schedule"
  | "guest"
  | "session"
  | "create"
  | "bootstrap"
  | "character"
  | "worldLocal"
  | "territory"
  | "dm"
  | "dmCharacter"
  | "site"
  | "manager";

// A new API action must have an explicit access policy. Credential, guest key,
// ownership, game-state and financial checks still run in the owning handlers.
export const policies = {
  // Identity and accounts
  health: "public",
  "auth.options": "options",
  "auth.login": "public",
  "auth.logout": "public",
  "auth.register": "public",
  "auth.password.change": "public",
  "auth.recovery.question": "public",
  "auth.recovery.reset": "public",
  "auth.session": "session",
  "auth.profile.update": "session",
  "account-roster": "session",
  "world.atlas": "session",
  "world.calendar": "session",
  "world.holdings": "territory",
  "world.holding": "territory",
  "world.holdingReview": "dm",
  "world.economy": "dm",
  "loyalty.read": "dmCharacter",
  "adventure.requests": "session",
  "adventure.request": "character",
  "adventure.decline": "dmCharacter",
  "adventure.desk": "dm",
  "adventure.notes": "dm",
  "adventure.prepare": "dm",
  "adventure.open": "dmCharacter",
  "adventure.finish": "dmCharacter",
  "adventure.preview": "dmCharacter",
  "adventure.return": "character",
  "adventure.discuss": "character",
  "diplomacy.desk": "dm",
  "diplomacy.mine": "character",
  "diplomacy.quote": "character",
  "diplomacy.send": "character",
  "diplomacy.save": "dm",
  "loyalty.save": "dmCharacter",
  "world.controlPreview": "dm",
  "world.control": "dm",
  "world.property": "territory",
  "world.order": "territory",
  "world.legacy": "dm",
  "world.linkTerritory": "dmCharacter",
  "world.legacyReport": "dmCharacter",
  "world.location": "character",
  "world.pace": "character",
  "world.route": "character",
  "world.ship": "character",
  "world.water": "worldLocal",
  "world.water.save": "dm",
  "world.walk": "character",
  "world.circles": "character",
  "world.circle": "character",
  "world.party": "character",
  "world.transport": "character",
  "world.transport.change": "character",
  "world.party.change": "character",
  "world.knowledge": "character",
  "world.discoveries": "character",
  "world.explore": "character",
  "world.local": "worldLocal",
  "world.fact": "dm",
  "world.grantHex": "dmCharacter",
  "world.maps": "dm",
  "world.sites": "dm",
  "world.settlement": "character",
  "chat.list": "session",
  "encounter.read": "character",
  "encounter.turn": "character",
  "encounter.seen": "character",
  "chat.read": "character",
  "chat.start": "dmCharacter",
  "chat.send": "character",
  "chat.properties": "dmCharacter",
  "chat.grantPreview": "dmCharacter",
  "chat.grant": "dmCharacter",
  "business.list": "character",
  "business.register": "dm",
  "business.grant": "dmCharacter",
  "business.update": "dmCharacter",
  "business.collect": "character",
  "chat.seen": "character",
  "world.travelCare": "character",
  "world.stable": "character",
  "world.boardMount": "character",
  "world.hospitalityRates": "dm",
  "world.hospitalitySave": "dm",
  "world.recruit": "character",
  "world.moneychanger": "character",
  "world.exchangeRate": "dm",
  "world.exchangeSave": "dm",
  "world.changeCoins": "character",
  "world.temple": "character",
  "world.templeOrder": "character",
  "world.templeHistory": "dm",
  "world.menu": "character",
  "world.serviceOrder": "character",
  "world.shop": "character",
  "world.resaleRates": "dm",
  "world.resaleSave": "dm",
  "world.resale": "character",
  "world.sellQuote": "character",
  "world.sell": "character",
  "world.quote": "character",
  "world.purchase": "character",
  "world.site.save": "dm",
  "world.editor": "dm",
  "world.editor.change": "dm",
  "world.editor.preview": "dmCharacter",
  "world.visibility": "dmCharacter",
  "world.report": "dmCharacter",
  "world.scout": "character",
  "world.move": "character",
  "world.tabletop": "dmCharacter",
  "mail.lookup": "session",
  "mail.counts": "session",
  "mail.preferences": "session",
  "mail.preferences.save": "session",
  "mail.inbox": "session",
  "mail.thread": "session",
  "mail.suggest": "dm",
  "mail.directory": "dm",
  "mail.postage": "session",
  "mail.rates": "dm",
  "mail.address": "dm",
  "mail.contacts": "session",
  "mail.sync": "dm",
  "mail.contact": "dm",
  "mail.npc": "dm",
  "mail.decide": "session",
  "mail.notice": "session",
  "mail.schedule": "session",
  "mail.send": "session",
  "mail.reply": "session",
  "mail.announce": "dm",
  "mail.change": "session",
  "mail.dismiss": "dm",
  "player-roster": "session",
  bootstrap: "bootstrap",
  "character.create": "create",
  "character.register": "create",
  "character.availability": "character",
  "character.overview": "dm",
  "decisions.list": "dm",
  "drafts.list": "dm",
  "drafts.read": "dm",
  "drafts.preview": "dm",
  "drafts.change": "dm",
  "dates.list": "dm",
  "chronicle.list": "dm",
  "chronicle.bot": "dm",
  "chronicle.delegate": "dm",
  "chronicle.save": "dm",
  "chronicle.targets": "dm",
  "dates.reminder": "dm",
  "dates.travel.preview": "dmCharacter",
  "dates.travel": "dmCharacter",
  "roster.list": "dm",
  "roster.change": "dm",
  "events.list": "dm",
  "events.change": "dm",
  "rulings.list": "dm",
  "rulings.preview": "dm",
  "rulings.save": "dm",
  "sheet.read": "character",
  "gear.read": "character",
  "gear.storage": "character",
  "gear.moveCoins": "character",
  "magic.read": "character",
  "magic.change": "character",
  "progress.read": "character",
  "progress.change": "character",
  "conditions.read": "character",
  "conditions.change": "character",
  "gear.change": "character",
  "sheet.update": "character",
  "sheet.review": "dmCharacter",
  "sheet.inbox": "dm",
  "character.update": "character",
  "character.delete": "character",
  // Campaign records and administration
  "journal-status": "character",
  "retainer-status": "character",
  "territory-status": "character",
  "sync-revisions": "character",
  "recovery.check": "character",
  "journal.create": "character",
  "journal.update": "character",
  "journal.delete": "character",
  "journal.discord.send": "character",
  "territory.hex.upsert": "dmCharacter",
  "tab.push": "dmCharacter",
  "campaign.update": "dm",
  "player.access.update": "dm",
  "discord.webhook.update": "dm",
  "discord.thread.update": "dmCharacter",
  "backend.status": "dm",
  // Gameplay rules
  "retainer.create": "character",
  "retainer.update": "character",
  "retainer.delete": "character",
  "territory.create": "territory",
  "territory.update": "territory",
  "territory.delete": "dmCharacter",
  "territory.tithe.update": "territory",
  "territory.management.update": "territory",
  "territory.fields.update": "territory",
  "territory.fields.expand": "territory",
  "territory.farmland.start": "territory",
  "territory.recruitment.roll": "territory",
  "territory.recruitment.deny": "territory",
  "territory.recruitment.complete": "territory",
  "territory.recruitment.reset": "dmCharacter",
  "scouting.notify-start": "territory",
  "scouting.start": "territory",
  "scouting.complete-due": "territory",
  "scouting.complete-test": "dmCharacter",
  "scouting.view-results": "territory",
  "scouting.dismiss": "territory",
  "scouting.promote-serjeants": "territory",
  "mission.custom.create": "territory",
  // Database wallet
  "finance.wallets": "dm",
  "finance.adjustTreasury": "dmCharacter",
  "finance.open": "character",
  "finance.snapshot": "character",
  "finance.read": "character",
  "finance.history": "character",
  "finance.post": "character",
  "finance.access": "dmCharacter",
  "finance.recipients": "character",
  "finance.recipient": "character",
  "finance.transfer": "character",
  "finance.treasuryHistory": "character",
  "finance.obligations": "character",
  "finance.obligation": "character",
  // Files and shared club functions
  "territory.map.upload": "dmCharacter",
  "territory.poi-map.upload": "dmCharacter",
  "territory.workbook.import": "dmCharacter",
  "character.portrait.upload": "character",
  "character.portrait.delete": "character",
  "upload.create": "character",
  "documents.list": "session",
  "documents.read": "session",
  "documents.upload": "site",
  "documents.delete": "site",
  "site.admin.check": "site",
  "site.users.list": "site",
  "site.users.update": "site",
  "site.keys.list": "site",
  "site.keys.create": "site",
  "site.keys.revoke": "site",
  "site.keys.delete": "site",
  "site.guestKeys.list": "site",
  "site.guestKeys.create": "site",
  "site.guestKeys.updateName": "site",
  "site.guestKeys.revoke": "site",
  "club.schedule.list": "schedule",
  "club.schedule.signup": "session",
  "club.schedule.withdraw": "session",
  "club.schedule.create": "manager",
  "club.schedule.update": "manager",
  "club.schedule.delete": "manager",
  "club.schedule.attendance": "manager",
  "club.schedule.addPlayer": "manager",
  "club.schedule.addGuest": "manager",
  "club.schedule.removePlayer": "manager",
  "guest.schedule.signup": "guest",
  "guest.schedule.withdraw": "guest",
  // Legacy wallet actions blocked in this fork
  wallet: "character",
  "wallet.backup.save": "character",
  "wallet.backup.load": "character",
  "transaction.create": "character",
  "transaction.delete": "character",
  "recurring.create": "character",
  "recurring.update": "character",
  "recurring.cancel": "character",
} as const satisfies Record<ApiAction, Policy>;

export function requiresSession(
  action: ApiAction,
  method: string,
  token: unknown,
) {
  const policy = policies[action];
  return (
    policy !== "public" &&
    policy !== "guest" &&
    !(policy === "options" && !token) &&
    !(policy === "schedule" && method === "GET")
  );
}
export function requireDm(player: Row) {
  if (player.role !== "dm")
    throw new ApiError(403, "Only the DM can perform this action.");
}
export function requireOwnerOrDm(
  role: unknown,
  actorId: string,
  ownerId: string,
) {
  if (role !== "dm" && (!actorId || actorId !== ownerId))
    throw new ApiError(403, "Access denied.");
}
export function requireTerritories(player: Row) {
  if (!campaignPermissions(player).territories)
    throw new ApiError(403, "Territories are disabled for this account.");
}
export function territoryFlag(player: Player) {
  const enabled = JSON.parse(player.data).territoriesEnabled;
  return enabled === true || enabled === 1;
}
export async function digest(value: string) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
  );
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_");
}

export async function authenticated(
  db: D1Database,
  token: unknown,
  includeWebhook = true,
) {
  if (typeof token !== "string" || token.length > 200 || !token)
    throw new ApiError(401, "Session expired.");
  const sessionHash = await digest(token);
  const player = await db
    .prepare(
      `SELECT p.*,${includeWebhook ? "EXISTS(SELECT 1 FROM discord_webhooks w WHERE w.player_id=p.id)" : "0"} AS webhook_configured FROM players p JOIN sessions s ON s.player_id = p.id WHERE s.token_hash = ? AND s.expires_at > ? AND p.active = 1`,
    )
    .bind(sessionHash, new Date().toISOString())
    .first<Player>();
  if (!player) throw new ApiError(401, "Session expired.");
  return { ...player, sessionHash };
}

export async function characterAccess(
  db: D1Database,
  player: Player,
  id: unknown,
) {
  if (
    typeof id !== "string" ||
    !id.trim() ||
    id !== id.trim() ||
    id.length > 120
  )
    throw new ApiError(400, "Select a character first.");
  const row = await db
    .prepare("SELECT id,player_id FROM characters WHERE id=? AND active=1")
    .bind(id)
    .first<Character>();
  if (!row) throw new ApiError(403, "Access denied.");
  requireOwnerOrDm(player.role, player.id, row.player_id);
  return row;
}

export async function authorize(
  db: D1Database,
  player: Player & { sessionHash: string },
  action: ApiAction,
  input: Row,
) {
  const policy = policies[action];
  if (
    policy === "create" &&
    (player.role !== "player" ||
      (input.targetPlayerId && input.targetPlayerId !== player.id))
  )
    throw new ApiError(403, "Players can register only their own characters.");
  if (
    policy === "dm" ||
    policy === "dmCharacter" ||
    (action === "finance.post" && input.kind === "adjust") ||
    (policy === "territory" &&
      typeof input.scoutingWebhookUrl === "string" &&
      input.scoutingWebhookUrl.trim())
  )
    requireDm(player);
  if (policy === "site" && player.site_admin !== 1)
    throw new ApiError(403, "Site administrator access required.");
  if (
    policy === "manager" &&
    player.site_admin !== 1 &&
    player.is_referee !== 1
  )
    throw new ApiError(403, "Referee or administrator access required.");
  if (policy === "territory")
    requireTerritories({
      role: player.role,
      territoriesEnabled: territoryFlag(player),
    });
  const character =
    policy === "character" ||
    (policy === "worldLocal" &&
      (player.role !== "dm" || input.characterId !== undefined)) ||
    policy === "dmCharacter" ||
    policy === "territory" ||
    (policy === "bootstrap" && input.characterId)
      ? await characterAccess(db, player, input.characterId)
      : undefined;
  const session = new SessionAccess(
    db,
    player,
    player.sessionHash,
    action,
    character,
    policy === "create" ? player.id : undefined,
    action === "territory.hex.upsert"
      ? String(input.territoryId || "")
      : undefined,
  );
  if (character && requiresPlay(action, input))
    await requirePlayable(session, character.id);
  return session;
}

// One authenticated request. Compare the session and the original selection
// with current database rows, including ownership when a DM is acting for a player.
export class SessionAccess {
  constructor(
    readonly db: D1Database,
    readonly player: Player,
    readonly sessionHash: string,
    readonly action: ApiAction,
    public character?: Character,
    private ownerId?: string,
    private territoryId?: string,
  ) {}

  get target() {
    if (!this.character)
      throw new ApiError(403, "Select an authorized character.");
    return this.character;
  }

  // Additional server-owned constraints checked at commit and before returning
  // private data, e.g. when more than one character participates in a mailbox.
  private constraints: { sql: string; args: unknown[] }[] = [];
  requireCurrent(sql: string, ...args: unknown[]) {
    this.constraints.push({ sql, args });
  }
  private condition(result?: Row) {
    const { player, character, action } = this;
    const clauses = [
      "s.token_hash=?",
      "s.expires_at>?",
      "p.id=?",
      "p.active=1",
      "p.role=?",
    ];
    const args: unknown[] = [
      this.sessionHash,
      new Date().toISOString(),
      player.id,
      player.role,
    ];
    const policy = policies[action];
    for (const guard of this.constraints) {
      clauses.push("(" + guard.sql + ")");
      args.push(...guard.args);
    }
    if (policy === "site") clauses.push("p.site_admin=1");
    if (
      policy === "manager" ||
      action === "club.schedule.list" ||
      result?.currentPlayer
    ) {
      clauses.push("p.site_admin=?", "p.is_referee=?");
      args.push(player.site_admin, player.is_referee);
    }
    if (character && !(result && action === "character.delete")) {
      clauses.push(
        "EXISTS(SELECT 1 FROM characters c WHERE c.id=? AND c.active=1 AND c.player_id=?)",
      );
      args.push(character.id, character.player_id);
    }
    if (
      (character ||
        policy === "bootstrap" ||
        action === "account-roster" ||
        action === "player-roster") &&
      player.role !== "dm"
    ) {
      clauses.push(
        "(COALESCE(json_extract(p.data,'$.territoriesEnabled'),0)=1)=?",
      );
      args.push(Number(territoryFlag(player)));
    }
    if (this.ownerId) {
      clauses.push(
        "EXISTS(SELECT 1 FROM players o WHERE o.id=? AND o.active=1)",
      );
      args.push(this.ownerId);
    }
    if (this.territoryId && character) {
      clauses.push(
        "EXISTS(SELECT 1 FROM territories t WHERE t.id=? AND t.active=1 AND t.character_id=?)",
      );
      args.push(this.territoryId, character.id);
    }
    if (result?.currentPlayer && result.characters?.length) {
      // A roster can contain more characters than the one being opened.
      clauses.push(`NOT EXISTS (SELECT 1 FROM json_each(?) item WHERE NOT EXISTS (
 SELECT 1 FROM characters c WHERE c.id=json_extract(item.value,'$[0]') AND c.active=1
 AND c.player_id=json_extract(item.value,'$[1]') AND (p.role='dm' OR c.player_id=p.id)))`);
      args.push(
        JSON.stringify(
          result.characters.map((c: Row) => [c.characterId, c.playerId]),
        ),
      );
    }
    if (
      result &&
      (action === "finance.treasuryHistory" ||
        action === "finance.adjustTreasury") &&
      character
    ) {
      clauses.push(
        "EXISTS(SELECT 1 FROM treasury_access x WHERE x.character_id=? AND x.account_id=? AND x.permission='owner')",
      );
      args.push(character.id, result.treasuryAccountId);
    }
    if (result?.accounts && character) {
      const accounts = result.accounts
        .filter((a: Row) => a.kind === "territory")
        .map((a: Row) => [a.id, a.access?.permission]);
      if (accounts.length) {
        clauses.push(`NOT EXISTS (SELECT 1 FROM json_each(?) item WHERE NOT EXISTS (
 SELECT 1 FROM treasury_access x WHERE x.character_id=? AND x.account_id=json_extract(item.value,'$[0]') AND x.permission=json_extract(item.value,'$[1]')))`);
        args.push(JSON.stringify(accounts), character.id);
      }
    }
    return {
      sql:
        "SELECT 1 FROM players p JOIN sessions s ON s.player_id=p.id WHERE " +
        clauses.join(" AND "),
      args,
    };
  }

  async confirm(result: Row) {
    const { sql, args } = this.condition(result);
    if (
      !(await this.db
        .prepare(sql)
        .bind(...args)
        .first())
    ) {
      // A command might already have committed. Keep the original retry ID.
      if (operations[this.action].effect === "command")
        throw new ApiError(
          503,
          "Access changed while saving. Refresh and check the campaign before retrying.",
        );
      throw new ApiError(403, "Access changed. Refresh the campaign.");
    }
    return result;
  }

  // Direct writes use the same permission check within the D1 transaction.
  // Game, media and financial batches have additional domain-specific guards.
  async domainBatch(statements: D1PreparedStatement[]) {
    const { sql, args } = this.condition();
    const id = crypto.randomUUID();
    const results = await this.db.batch([
      this.db
        .prepare(
          `INSERT INTO transaction_guards(id,valid) VALUES(?,EXISTS(${sql}))`,
        )
        .bind(id, ...args),
      ...statements,
      this.db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(id),
    ]);
    return results.slice(1, -1);
  }
  async batch(statements: D1PreparedStatement[]) {
    try {
      return await this.domainBatch(statements);
    } catch (error) {
      const { sql, args } = this.condition();
      if (
        !(await this.db
          .prepare(sql)
          .bind(...args)
          .first())
      )
        throw new ApiError(
          403,
          "Access changed before this change could be saved.",
        );
      throw error;
    }
  }
  async run(statement: D1PreparedStatement) {
    return (await this.batch([statement]))[0];
  }
  async first<T = Row>(statement: D1PreparedStatement): Promise<T | null> {
    const result = await this.run(statement);
    return (result.results[0] as T | undefined) ?? null;
  }
}
