import type { ApiAction, ApiInput } from "./apiTypes";

export const apiVersion = "1";
export const versionHeader = "X-Campaign-API";
export const actionHeader = "X-Campaign-Action";

// HTTP method and gameplay effects are independent. A lookup sent by POST
// can be read-only. A command may have no safe automatic replay strategy.
const get = { method: "GET", effect: "query", identity: "none" } as const;
const query = { ...get, method: "POST" } as const;
const command = { ...query, effect: "command" } as const;
const receipt = { ...command, identity: "commandId" } as const;
const create = { ...command, identity: "clientMutationId" } as const;
const revision = { ...command, identity: "expectedVersion" } as const;
const dated = { ...command, identity: "expectedUpdatedAt" } as const;

export const operations = {
  // Identity and accounts
  health: get,
  "auth.options": get,
  "auth.login": command,
  "auth.logout": command,
  "auth.register": command,
  "auth.password.change": command,
  "auth.recovery.question": command,
  "auth.recovery.reset": command,
  "auth.session": query,
  "auth.profile.update": command,
  "account-roster": get,
  "world.atlas": get,
  "world.calendar": get,
  "world.holdings": query,
  "world.holding": query,
  "world.holdingReview": query,
  "world.economy": query,
  "loyalty.read": query,
  "adventure.requests": query,
  "adventure.request": receipt,
  "adventure.decline": receipt,
  "adventure.desk": query,
  "adventure.notes": revision,
  "adventure.prepare": revision,
  "adventure.open": receipt,
  "adventure.finish": receipt,
  "adventure.preview": query,
  "adventure.return": receipt,
  "adventure.discuss": receipt,
  "diplomacy.desk": query,
  "diplomacy.mine": query,
  "diplomacy.quote": query,
  "diplomacy.send": receipt,
  "diplomacy.save": revision,
  "loyalty.save": revision,
  "world.controlPreview": query,
  "world.control": command,
  "world.property": query,
  "world.order": command,
  "world.legacy": query,
  "world.linkTerritory": command,
  "world.legacyReport": command,
  "world.location": query,
  "world.pace": query,
  "world.route": query,
  "world.ship": revision,
  "world.water": query,
  "world.water.save": revision,
  "world.walk": receipt,
  "world.circles": query,
  "world.circle": receipt,
  "world.party": query,
  "world.transport": query,
  "world.transport.change": receipt,
  "world.party.change": receipt,
  "world.move": receipt,
  "world.tabletop": receipt,
  "world.knowledge": query,
  "world.discoveries": query,
  "world.explore": receipt,
  "world.local": query,
  "world.fact": revision,
  "world.maps": query,
  "world.sites": query,
  "world.settlement": query,
  "chat.list": query,
  "encounter.read": query,
  "encounter.turn": receipt,
  "encounter.seen": command,
  "chat.read": query,
  "chat.start": receipt,
  "chat.send": receipt,
  "chat.properties": query,
  "chat.grantPreview": query,
  "chat.grant": receipt,
  "business.list": query,
  "business.register": query,
  "world.grantHex": receipt,
  "business.grant": receipt,
  "business.update": receipt,
  "business.collect": receipt,
  "chat.seen": command,
  "world.travelCare": receipt,
  "world.stable": query,
  "world.boardMount": receipt,
  "world.hospitalityRates": query,
  "world.hospitalitySave": revision,
  "world.recruit": receipt,
  "world.moneychanger": query,
  "world.exchangeRate": query,
  "world.exchangeSave": revision,
  "world.changeCoins": receipt,
  "world.temple": query,
  "world.templeOrder": receipt,
  "world.templeHistory": query,
  "world.menu": query,
  "world.serviceOrder": receipt,
  "world.shop": query,
  "world.resaleRates": query,
  "world.resaleSave": revision,
  "world.resale": query,
  "world.sellQuote": query,
  "world.sell": receipt,
  "world.quote": query,
  "world.purchase": receipt,
  "world.site.save": revision,
  "world.editor": query,
  "world.editor.change": revision,
  "world.editor.preview": query,
  "world.visibility": revision,
  "world.report": receipt,
  "world.scout": receipt,
  "mail.lookup": query,
  "mail.counts": query,
  "mail.preferences": query,
  "mail.preferences.save": revision,
  "mail.inbox": query,
  "mail.thread": query,
  "mail.suggest": query,
  "mail.directory": query,
  "mail.postage": query,
  "mail.rates": revision,
  "mail.address": revision,
  "mail.contacts": query,
  "mail.sync": command,
  "mail.contact": revision,
  "mail.npc": receipt,
  "mail.decide": receipt,
  "mail.notice": query,
  "mail.send": receipt,
  "mail.reply": receipt,
  "mail.announce": receipt,
  "mail.schedule": revision,
  "mail.change": revision,
  "mail.dismiss": command,
  "player-roster": get,
  bootstrap: get,
  "character.create": create,
  "character.register": create,
  "character.availability": get,
  "character.overview": query,
  "decisions.list": query,
  "drafts.list": query,
  "drafts.read": query,
  "drafts.preview": query,
  "drafts.change": receipt,
  "dates.list": query,
  "chronicle.list": query,
  "chronicle.bot": query,
  "chronicle.delegate": receipt,
  "chronicle.targets": query,
  "chronicle.save": receipt,
  "dates.reminder": receipt,
  "dates.travel.preview": query,
  "dates.travel": receipt,
  "roster.list": query,
  "roster.change": receipt,
  "events.list": query,
  "events.change": revision,
  "rulings.list": query,
  "rulings.preview": query,
  "rulings.save": receipt,
  "sheet.read": get,
  "sheet.inbox": query,
  "gear.read": query,
  "gear.storage": query,
  "gear.moveCoins": receipt,
  "magic.read": query,
  "magic.change": receipt,
  "progress.read": query,
  "progress.change": receipt,
  "conditions.read": query,
  "conditions.change": receipt,
  "gear.change": receipt,
  "sheet.update": receipt,
  "sheet.review": receipt,
  "character.update": revision,
  "character.delete": revision,
  // Campaign records and administration
  "journal-status": get,
  "retainer-status": get,
  "territory-status": get,
  "sync-revisions": get,
  "recovery.check": query,
  "journal.create": create,
  "journal.update": dated,
  "journal.delete": dated,
  "journal.discord.send": command,
  "territory.hex.upsert": command,
  "tab.push": command,
  "campaign.update": command,
  "player.access.update": command,
  "discord.webhook.update": command,
  "discord.thread.update": command,
  "backend.status": get,
  // Gameplay rules
  "retainer.create": receipt,
  "retainer.update": receipt,
  "retainer.delete": receipt,
  "territory.create": receipt,
  "territory.update": receipt,
  "territory.delete": receipt,
  "territory.tithe.update": receipt,
  "territory.management.update": receipt,
  "territory.fields.update": receipt,
  "territory.fields.expand": receipt,
  "territory.farmland.start": receipt,
  "territory.recruitment.roll": receipt,
  "territory.recruitment.deny": receipt,
  "territory.recruitment.complete": receipt,
  "territory.recruitment.reset": receipt,
  "scouting.notify-start": receipt,
  "scouting.start": receipt,
  "scouting.complete-due": receipt,
  "scouting.complete-test": receipt,
  "scouting.view-results": receipt,
  "scouting.dismiss": receipt,
  "scouting.promote-serjeants": receipt,
  "mission.custom.create": receipt,
  // Database wallet
  "finance.wallets": query,
  "finance.adjustTreasury": receipt,
  "finance.open": command,
  "finance.snapshot": query,
  "finance.read": command,
  "finance.history": query,
  "finance.post": receipt,
  "finance.access": receipt,
  "finance.recipients": query,
  "finance.recipient": query,
  "finance.transfer": receipt,
  "finance.treasuryHistory": query,
  "finance.obligations": query,
  "finance.obligation": receipt,
  // Files and shared club functions
  "territory.map.upload": receipt,
  "territory.poi-map.upload": receipt,
  "territory.workbook.import": receipt,
  "character.portrait.upload": receipt,
  "character.portrait.delete": receipt,
  "upload.create": receipt,
  "documents.list": query,
  "documents.read": query,
  "documents.upload": command,
  "documents.delete": command,
  "site.admin.check": query,
  "site.users.list": query,
  "site.users.update": command,
  "site.keys.list": query,
  "site.keys.create": command,
  "site.keys.revoke": command,
  "site.keys.delete": command,
  "site.guestKeys.list": query,
  "site.guestKeys.create": command,
  "site.guestKeys.updateName": command,
  "site.guestKeys.revoke": command,
  "club.schedule.list": { ...query, method: "GET/POST" },
  "club.schedule.signup": command,
  "club.schedule.withdraw": command,
  "club.schedule.create": command,
  "club.schedule.update": command,
  "club.schedule.delete": command,
  "club.schedule.attendance": command,
  "club.schedule.addPlayer": command,
  "club.schedule.addGuest": command,
  "club.schedule.removePlayer": command,
  "guest.schedule.signup": command,
  "guest.schedule.withdraw": command,
  // Legacy wallet actions blocked in this fork
  wallet: get,
  "wallet.backup.save": create,
  "wallet.backup.load": query,
  "transaction.create": receipt,
  "transaction.delete": receipt,
  "recurring.create": receipt,
  "recurring.update": receipt,
  "recurring.cancel": receipt,
} as const satisfies Record<
  ApiAction,
  {
    method: "GET" | "POST" | "GET/POST";
    effect: "query" | "command";
    identity: string;
  }
>;

export function isApiAction(value: unknown): value is ApiAction {
  return typeof value === "string" && Object.hasOwn(operations, value);
}
export type ActionsFor<M extends "GET" | "POST"> = {
  [A in ApiAction]: (typeof operations)[A]["method"] extends M | "GET/POST"
    ? A
    : never;
}[ApiAction];

export function acceptsMethod(action: ApiAction, method: string) {
  const allowed = operations[action].method;
  return (
    allowed === method ||
    (allowed === "GET/POST" && (method === "GET" || method === "POST"))
  );
}

type Identity<A extends ApiAction> = (typeof operations)[A]["identity"];
export type VersionedInput<A extends ApiAction> = ApiInput<A> &
  (Identity<A> extends "commandId"
    ? { commandId: string }
    : Identity<A> extends "clientMutationId"
      ? { clientMutationId: string }
      : Identity<A> extends "expectedVersion"
        ? { expectedVersion: number }
        : Identity<A> extends "expectedUpdatedAt"
          ? { expectedUpdatedAt: string }
          : unknown);

export const errorCodes = {
  400: "invalid_request",
  404: "not_found",
  401: "session_expired",
  403: "permission_denied",
  405: "invalid_request",
  409: "conflict",
  413: "invalid_request",
  429: "rate_limited",
  501: "not_implemented",
  503: "service_unavailable",
  500: "internal_error",
} as const;
export type ApiFailure = {
  ok: false;
  code: (typeof errorCodes)[keyof typeof errorCodes] | "unsupported_version";
  requestId: string;
  error: string;
};
export function failureCode(status: number): ApiFailure["code"] {
  return errorCodes[status as keyof typeof errorCodes] ?? "invalid_request";
}
