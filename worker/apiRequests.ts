import {
  isApiAction,
  acceptsMethod,
  apiVersion,
  versionHeader,
  type VersionedInput,
} from "../shared/apiContracts";
import type { ApiAction } from "../shared/apiTypes";
import { ApiError } from "./errors";

// Check the wire types before the first database access. Domain constraints,
// authorization, receipt replay and conditional writes stay with the handlers.
type Rule =
  | "text"
  | "id"
  | "number"
  | "count"
  | "boolean"
  | "list"
  | "object"
  | "decision"
  | "nullableText";
type FieldRule<T> = [number | "withdraw"] extends [T]
  ? "decision"
  : [T] extends [string]
    ? "text" | "id"
    : [T] extends [number]
      ? "number" | "count"
      : [T] extends [boolean]
        ? "boolean"
        : [T] extends [string | null]
          ? "nullableText"
          : [T] extends [unknown[]]
            ? "list"
            : "object";
type RequiredFields<T> = {
  [K in keyof T & string as {} extends Pick<T, K> ? never : K]: FieldRule<T[K]>;
};
type Shapes = { [A in ApiAction]: RequiredFields<VersionedInput<A>> };

const character = { characterId: "id" } as const;
const mutation = { ...character, commandId: "id" } as const;
const shop = {
  ...character,
  hexId: "id",
  visit: "count",
  key: "id",
  serviceId: "id",
} as const;
const selection = {
  ...shop,
  accountId: "id",
  itemId: "id",
  quantity: "count",
} as const;
const territory = { ...mutation, territoryId: "id" } as const;
const mission = { ...mutation, missionId: "id" } as const;
const personnel = {
  ...mutation,
  type: "id",
  name: "text",
  role: "text",
  amount: "number",
  costCoin: "id",
  wageFrequency: "id",
} as const;
const upload = {
  ...mutation,
  fileName: "id",
  mimeType: "text",
  base64: "id",
} as const;
const map = { ...upload, territoryId: "id" } as const;
const scout = {
  ...territory,
  hexNumber: "id",
  mapX: "number",
  mapY: "number",
  allocations: "list",
} as const;
const journal = {
  ...character,
  entryId: "id",
  expectedUpdatedAt: "id",
} as const;
const wallet = { ...mutation, accountId: "id", version: "count" } as const;
const game = { gameId: "id" } as const;
const names = { firstName: "id", lastName: "id" } as const;
const guest = { ...game, guestKey: "id" } as const;
const session = {
  sessionDate: "id",
  startingTime: "id",
  ruleSystem: "id",
  referee: "id",
  venue: "text",
  maxPlayers: "count",
} as const;
const key = { keyId: "id" } as const;
const coins = {
  pp: "number",
  gp: "number",
  sp: "number",
  cp: "number",
} as const;
const schedule = {
  ...mutation,
  ...coins,
  label: "id",
  frequency: "id",
  startDate: "id",
} as const;

const shapes: Shapes = {
  health: {},
  "auth.options": {},
  "auth.login": { email: "id", password: "text" },
  "auth.logout": {},
  "auth.register": { displayName: "id", email: "id", setupPassword: "id" },
  "auth.password.change": {
    passwordChangeToken: "id",
    newPassword: "text",
    recoveryQuestion: "id",
    recoveryAnswer: "text",
  },
  "auth.recovery.question": { email: "id" },
  "auth.recovery.reset": {
    email: "id",
    recoveryAnswer: "text",
    newPassword: "text",
  },
  "auth.session": {},
  "auth.profile.update": {
    displayName: "id",
    email: "id",
    currentPassword: "text",
  },
  "account-roster": {},
  "world.atlas": {},
  "world.calendar": {},
  "world.holdings": character,
  "world.holding": { ...character, territoryId: "id", hexId: "id" },
  "world.holdingReview": { territoryId: "id" },
  "world.economy": {},
  "loyalty.read": { ...character, retainerId: "id" },
  "adventure.requests": {},
  "adventure.request": {
    ...mutation,
    title: "text",
    proposal: "text",
    partyStamp: "text",
  },
  "adventure.decline": { ...mutation, id: "id", reason: "text" },
  "adventure.desk": {},
  "adventure.preview": {
    ...character,
    thread: "id",
    expectedRevision: "count",
    totals: "object",
  },
  "adventure.finish": {
    ...character,
    thread: "id",
    commandId: "id",
    expectedRevision: "count",
    totals: "object",
    review: "id",
  },
  "adventure.discuss": {
    ...character,
    thread: "id",
    commandId: "id",
    expectedRevision: "count",
    body: "text",
  },
  "adventure.return": { ...mutation, thread: "id", hexId: "nullableText" },
  "adventure.notes": { thread: "id", expectedVersion: "count", notes: "text" },
  "adventure.prepare": {
    id: "id",
    expectedVersion: "count",
    scene: "object",
    state: "id",
  },
  "adventure.open": {
    ...character,
    id: "id",
    expectedVersion: "count",
    scene: "object",
    ownerId: "id",
    commandId: "id",
  },
  "diplomacy.desk": {},
  "diplomacy.mine": character,
  "diplomacy.quote": { ...character, request: "object" },
  "diplomacy.send": {
    ...character,
    request: "object",
    commandId: "id",
    origin: "id",
    destination: "id",
  },
  "diplomacy.save": { id: "id", expectedVersion: "count", edit: "object" },
  "loyalty.save": {
    ...character,
    retainerId: "id",
    expectedVersion: "count",
    base: "count",
    note: "text",
    since: "text",
  },
  "world.controlPreview": { territoryId: "id", plan: "object" },
  "world.control": {
    territoryId: "id",
    plan: "object",
    stamp: "id",
    commandId: "id",
  },
  "world.property": { ...character, territoryId: "id", hexId: "id" },
  "world.order": {
    ...territory,
    hexId: "id",
    revision: "count",
    order: "object",
  },
  "world.legacy": {},
  "world.linkTerritory": {
    ...character,
    territoryId: "id",
    hexId: "id",
    label: "text",
  },
  "world.legacyReport": {
    ...character,
    territoryId: "id",
    hexId: "id",
    cellKey: "id",
    mission: "id",
    opened: "id",
    source: "id",
    date: "id",
    description: "id",
  },
  "world.location": character,
  "world.ship": {
    ...character,
    id: "id",
    expectedVersion: "count",
    operation: "id",
  },
  "world.water": {},
  "world.water.save": {
    id: "id",
    expectedVersion: "count",
    kind: "id",
    details: "object",
  },
  "world.pace": { ...character, expectedVersion: "count" },
  "world.route": {
    ...character,
    expectedVersion: "count",
    target: "object",
    via: "list",
  },
  "world.knowledge": { ...character, hexId: "id" },
  "world.discoveries": { ...character, query: "id" },
  "world.explore": { ...mutation, hexId: "id", visit: "count" },
  "world.local": { hexId: "id" },
  "world.grantHex": { ...mutation, hexId: "id", name: "id" },
  "world.maps": {},
  "world.sites": {},
  "world.settlement": { ...character, hexId: "id", visit: "count", key: "id" },
  "chat.list": { view: "id" },
  "encounter.read": { ...character, encounter: "id" },
  "encounter.turn": {
    ...mutation,
    encounter: "id",
    operation: "id",
    revision: "count",
  },
  "encounter.seen": { ...character, encounter: "id", revision: "count" },
  "chat.start": { ...mutation, title: "id", body: "text" },
  "chat.read": character,
  "chat.properties": { ...character, thread: "id", revision: "count" },
  "chat.grantPreview": {
    ...character,
    thread: "id",
    revision: "count",
    plan: "object",
  },
  "chat.grant": {
    ...mutation,
    thread: "id",
    revision: "count",
    plan: "object",
    stamp: "id",
  },
  "business.list": character,
  "business.register": {},
  "business.grant": {
    ...mutation,
    code: "id",
    name: "id",
    place: "text",
    monthly: "count",
  },
  "business.update": {
    ...mutation,
    id: "count",
    revision: "count",
    rate: "object",
  },
  "business.collect": {
    ...mutation,
    id: "count",
    revision: "count",
    amount: "count",
  },
  "chat.send": {
    ...mutation,
    thread: "id",
    expectedRevision: "count",
    kind: "id",
    body: "text",
  },
  "chat.seen": { ...character, thread: "id", revision: "count" },
  "world.travelCare": { ...mutation, operation: "id" },
  "world.stable": shop,
  "world.boardMount": {
    ...shop,
    commandId: "id",
    mount: "id",
    days: "count",
    quoteId: "id",
  },
  "world.hospitalityRates": {},
  "world.hospitalitySave": { expectedVersion: "count", prices: "object" },
  "world.recruit": { ...shop, commandId: "id", order: "object" },
  "world.moneychanger": shop,
  "world.exchangeRate": {},
  "world.exchangeSave": { expectedVersion: "count", percent: "count" },
  "world.changeCoins": {
    ...shop,
    commandId: "id",
    quoteId: "id",
    order: "object",
  },
  "world.temple": shop,
  "world.templeOrder": {
    ...shop,
    commandId: "id",
    quoteId: "id",
    choice: "id",
  },
  "world.templeHistory": {},
  "world.menu": shop,
  "world.serviceOrder": {
    ...shop,
    commandId: "id",
    choice: "id",
    quantity: "count",
    quoteId: "id",
  },
  "world.shop": shop,
  "world.resaleRates": {},
  "world.resaleSave": { expectedVersion: "count", percent: "count" },
  "world.resale": shop,
  "world.sellQuote": selection,
  "world.sell": { ...selection, commandId: "id", quoteId: "id" },
  "world.quote": selection,
  "world.purchase": { ...selection, commandId: "id", quoteId: "id" },
  "world.site.save": {
    expectedVersion: "count",
    commandId: "id",
    details: "object",
  },
  "world.editor": { hexId: "id" },
  "world.editor.change": {
    hexId: "id",
    expectedVersion: "count",
    base: "count",
    operation: "id",
  },
  "world.editor.preview": { ...character, hexId: "id" },
  "world.fact": {
    place: "object",
    description: "id",
    activity: "text",
    observable: "boolean",
    expectedVersion: "count",
  },
  "world.visibility": {
    ...character,
    hexId: "id",
    visit: "count",
    factId: "count",
    enabled: "boolean",
    expectedVersion: "count",
  },
  "world.report": {
    ...mutation,
    place: "object",
    description: "id",
    source: "id",
    date: "id",
  },
  "world.move": { ...mutation, operation: "id", expectedVersion: "count" },
  "world.walk": { ...mutation, operation: "id", expectedVersion: "count" },
  "world.circles": { ...character, visit: "count" },
  "world.circle": { ...mutation, visit: "count", operation: "id", stamp: "id" },
  "world.party": character,
  "world.transport": character,
  "world.transport.change": { ...mutation, operation: "id", stamp: "id" },
  "world.party.change": { ...mutation, operation: "id", stamp: "id" },
  "world.tabletop": { ...mutation, placements: "list" },
  "world.scout": { ...mutation, hexId: "id", cellKey: "id", operation: "id" },
  "mail.lookup": { name: "id" },
  "mail.counts": {},
  "mail.preferences": {},
  "mail.preferences.save": {
    expectedVersion: "count",
    banners: "boolean",
    topics: "list",
  },
  "mail.inbox": {},
  "mail.thread": { threadId: "id" },
  "mail.suggest": { query: "id" },
  "mail.directory": {},
  "mail.postage": {},
  "mail.rates": { expectedVersion: "count", foot: "count", mounted: "count" },
  "mail.address": { expectedVersion: "count", npcId: "id", code: "text" },
  "mail.contacts": { characterId: "id" },
  "mail.sync": {},
  "mail.contact": {
    npcId: "id",
    characterId: "id",
    playerId: "id",
    mode: "id",
    expectedVersion: "count",
  },
  "mail.npc": { commandId: "id", name: "id", title: "text" },
  "mail.decide": {
    commandId: "id",
    threadId: "id",
    messageId: "count",
    choice: "decision",
  },
  "mail.notice": { threadId: "id", messageId: "count" },
  "mail.dismiss": { threadId: "id", messageId: "count" },
  "mail.send": {
    commandId: "id",
    from: "object",
    to: "object",
    subject: "id",
    body: "id",
  },
  "mail.reply": {
    commandId: "id",
    threadId: "id",
    replyTo: "count",
    body: "id",
  },
  "mail.announce": {
    commandId: "id",
    subject: "id",
    body: "id",
    audience: "object",
  },
  "mail.schedule": {
    messageId: "count",
    expectedVersion: "count",
    operation: "id",
  },
  "mail.change": {
    messageId: "count",
    expectedVersion: "count",
    field: "id",
    on: "boolean",
  },
  "player-roster": {},
  "character.register": {
    name: "id",
    classes: "list",
    scores: "object",
    clientMutationId: "id",
  },
  "sheet.read": character,
  "gear.read": character,
  "gear.storage": character,
  "gear.moveCoins": {
    ...mutation,
    ...shop,
    accountId: "id",
    revision: "count",
    direction: "id",
    coins: "object",
    location: "id",
  },
  "magic.read": character,
  "progress.read": character,
  "conditions.read": character,
  "conditions.change": {
    ...mutation,
    expectedRevision: "count",
    sheetRevision: "count",
    change: "object",
  },
  "progress.change": {
    ...mutation,
    expectedRevision: "count",
    sheetRevision: "count",
    change: "object",
  },
  "magic.change": {
    ...character,
    commandId: "id",
    expectedRevision: "count",
    sheetRevision: "count",
    change: "object",
  },
  "gear.change": {
    ...character,
    commandId: "id",
    expectedRevision: "count",
    change: "object",
  },
  "character.availability": character,
  "character.overview": { characterIds: "list" },
  "decisions.list": { filter: "id" },
  "drafts.list": {},
  "drafts.read": { id: "id" },
  "drafts.preview": { id: "id", expectedRevision: "count" },
  "drafts.change": {
    id: "id",
    expectedRevision: "count",
    operation: "id",
    commandId: "id",
  },
  "dates.list": { filter: "id" },
  "chronicle.list": { section: "id" },
  "chronicle.bot": {},
  "chronicle.delegate": {
    commandId: "id",
    expectedRevision: "count",
    enabled: "boolean",
  },
  "chronicle.targets": { kind: "id", search: "text" },
  "chronicle.save": {
    id: "id",
    kind: "id",
    expectedRevision: "count",
    commandId: "id",
    title: "id",
    body: "text",
  },
  "dates.reminder": {
    id: "id",
    commandId: "id",
    expectedVersion: "count",
    operation: "id",
  },
  "roster.list": {},
  "roster.change": {
    playerId: "id",
    generation: "count",
    operation: "id",
    changes: "list",
    reason: "id",
    confirmation: "id",
    commandId: "id",
  },
  "events.list": {},
  "dates.travel.preview": { ...character, crew: "list", arrival: "count" },
  "dates.travel": {
    ...mutation,
    crew: "list",
    arrival: "count",
    signature: "id",
  },
  "events.change": { id: "id", expectedVersion: "count", operation: "id" },
  "rulings.list": { state: "id", offset: "count" },
  "rulings.preview": { characterId: "id", playerId: "id", effect: "object" },
  "rulings.save": { commandId: "id", record: "object", publish: "boolean" },
  "sheet.update": {
    ...character,
    commandId: "id",
    expectedRevision: "count",
    section: "id",
    changes: "object",
  },
  "sheet.review": {
    ...character,
    commandId: "id",
    expectedRevision: "count",
    decision: "id",
  },
  "sheet.inbox": {},
  bootstrap: {},
  "character.create": {
    name: "id",
    class: "id",
    level: "count",
    clientMutationId: "id",
  },
  "character.update": {
    ...character,
    name: "id",
    class: "id",
    level: "count",
    expectedVersion: "count",
  },
  "character.delete": { ...character, expectedVersion: "count" },
  "journal-status": character,
  "retainer-status": character,
  "territory-status": character,
  "sync-revisions": character,
  "recovery.check": {
    ...character,
    originalAction: "id",
    reference: "id",
    requestHash: "id",
  },
  "journal.create": {
    ...character,
    clientMutationId: "id",
    title: "id",
    notes: "id",
  },
  "journal.update": { ...journal, title: "id", notes: "id" },
  "journal.delete": journal,
  "journal.discord.send": { ...character, entryId: "id" },
  "territory.hex.upsert": {
    ...character,
    territoryId: "id",
    hexNumber: "id",
    mapX: "number",
    mapY: "number",
  },
  "tab.push": { ...character, tab: "id" },
  "campaign.update": { campaignName: "id" },
  "player.access.update": {
    targetPlayerId: "id",
    territoriesEnabled: "boolean",
  },
  "discord.webhook.update": { targetPlayerId: "id", webhookUrl: "text" },
  "discord.thread.update": { ...character, threadId: "text" },
  "backend.status": {},
  "retainer.create": personnel,
  "retainer.update": { ...personnel, retainerId: "id" },
  "retainer.delete": { ...mutation, retainerId: "id" },
  "territory.create": { ...mutation, name: "id" },
  "territory.update": { ...territory, name: "id" },
  "territory.delete": territory,
  "territory.tithe.update": { ...territory, payChurchTithe: "boolean" },
  "territory.management.update": {
    ...territory,
    population: "count",
    assets: "list",
  },
  "territory.fields.update": {
    ...territory,
    hexId: "id",
    cerealFields: "count",
    cottonFields: "count",
    pastureFields: "count",
  },
  "territory.fields.expand": {
    ...territory,
    hexId: "id",
    walletBalance: "object",
  },
  "territory.farmland.start": {
    ...territory,
    plainsHexId: "id",
    settlementHexId: "id",
    walletBalance: "object",
  },
  "territory.recruitment.roll": territory,
  "territory.recruitment.deny": { ...territory, offerId: "id" },
  "territory.recruitment.complete": {
    ...territory,
    offerId: "id",
    equipment: "list",
    walletBalance: "object",
  },
  "territory.recruitment.reset": territory,
  "scouting.notify-start": {
    ...scout,
    clientMissionId: "id",
    startedAt: "id",
    durationDays: "number",
    completesAt: "id",
  },
  "scouting.start": scout,
  "scouting.complete-due": mission,
  "scouting.complete-test": mission,
  "scouting.view-results": mission,
  "scouting.dismiss": mission,
  "scouting.promote-serjeants": { ...mission, walletBalance: "object" },
  "mission.custom.create": {
    ...territory,
    objective: "id",
    missionLocation: "text",
    startDate: "id",
    durationDays: "number",
    allocations: "list",
  },
  "finance.wallets": {},
  "finance.adjustTreasury": {
    ...territory,
    ownerId: "id",
    treasuryAccountId: "id",
    treasuryName: "id",
    revision: "count",
    direction: "id",
    reason: "id",
    amount: "count",
    coin: "id",
  },
  "finance.open": { ...character, collect: "boolean" },
  "finance.snapshot": character,
  "finance.read": character,
  "finance.history": {
    ...character,
    accountId: "id",
    version: "count",
    page: "count",
  },
  "finance.post": { ...wallet, kind: "id" },
  "finance.access": {
    ...wallet,
    treasuryAccountId: "id",
    accessRevision: "count",
    granteeId: "id",
    permission: "id",
  },
  "finance.recipients": { ...character, query: "text", offset: "count" },
  "finance.recipient": character,
  "finance.transfer": {
    ...wallet,
    sourceId: "id",
    sourceRevision: "count",
    destinationId: "id",
    destinationName: "id",
    coins: "object",
    note: "text",
  },
  "finance.treasuryHistory": {
    ...character,
    treasuryAccountId: "id",
    revision: "count",
    page: "count",
  },
  "finance.obligations": { ...character, page: "count" },
  "finance.obligation": { ...wallet, kind: "id" },
  "territory.map.upload": map,
  "territory.poi-map.upload": map,
  "territory.workbook.import": { ...map, rows: "list" },
  "character.portrait.upload": upload,
  "character.portrait.delete": mutation,
  "upload.create": upload,
  "documents.list": {},
  "documents.read": { id: "id" },
  "documents.upload": { title: "id", filename: "id", base64: "id" },
  "documents.delete": { id: "id" },
  "site.admin.check": {},
  "site.users.list": {},
  "site.users.update": {
    userId: "id",
    isSiteAdmin: "boolean",
    clubRole: "id",
    isReferee: "boolean",
  },
  "site.keys.list": {},
  "site.keys.create": { expiresAt: "id" },
  "site.keys.revoke": key,
  "site.keys.delete": key,
  "site.guestKeys.list": {},
  "site.guestKeys.create": { expiresAt: "nullableText" },
  "site.guestKeys.updateName": { ...key, ...names },
  "site.guestKeys.revoke": key,
  "club.schedule.list": {},
  "club.schedule.signup": game,
  "club.schedule.withdraw": game,
  "club.schedule.create": session,
  "club.schedule.update": { ...game, ...session },
  "club.schedule.delete": game,
  "club.schedule.attendance": { ...game, attended: "boolean" },
  "club.schedule.addPlayer": { ...game, playerId: "id" },
  "club.schedule.addGuest": { ...game, ...names },
  "club.schedule.removePlayer": game,
  "guest.schedule.signup": { ...guest, ...names },
  "guest.schedule.withdraw": guest,

  // Valid only on the historical backend. The database ledger rejects these
  // before applying the schema so the caller still receives the migration conflict.
  wallet: character,
  "wallet.backup.save": {
    ...character,
    clientMutationId: "id",
    transactions: "list",
    recurringExpenses: "list",
  },
  "wallet.backup.load": character,
  "transaction.create": { ...mutation, ...coins, label: "id", type: "id" },
  "transaction.delete": { ...mutation, transactionId: "id" },
  "recurring.create": schedule,
  "recurring.update": { ...schedule, scheduleId: "id" },
  "recurring.cancel": { ...mutation, scheduleId: "id" },
};
const test: Record<Rule, (value: unknown) => boolean> = {
  text: (v) => typeof v === "string",
  id: (v) => typeof v === "string" && !!v.trim(),
  nullableText: (v) => v === null || typeof v === "string",
  decision: (v) =>
    v === "withdraw" ||
    (typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 6),
  number: Number.isFinite,
  count: (v) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0,
  boolean: (v) => typeof v === "boolean",
  list: Array.isArray,
  object: (v) => !!v && typeof v === "object" && !Array.isArray(v),
};

type Input = Record<string, unknown>;
function check(input: Input, fields: Record<string, Rule>) {
  for (const [field, rule] of Object.entries(fields))
    if (!test[rule](input[field]))
      throw new ApiError(400, `Missing or invalid ${field}.`);
}
function oneOf(input: Input, a: string, b: string) {
  if (Object.hasOwn(input, a) === Object.hasOwn(input, b))
    throw new ApiError(400, `Specify either ${a} or ${b}.`);
  check(input, { [Object.hasOwn(input, a) ? a : b]: "id" });
}

const amount = { amount: "count", coin: "id" } as const;
const entry = { ...amount, label: "id" } as const;
const exchange = { ...entry, territoryId: "id" } as const;
const postings = {
  purchase: { ...amount, itemId: "id", quantity: "count" },
  income: entry,
  expense: entry,
  schedule: { ...entry, frequency: "id", startDate: "id" },
  cancel: { scheduleId: "id" },
  reverse: { id: "number" },
  edit: { ...entry, id: "count" },
  remove: { id: "count" },
  deposit: exchange,
  withdraw: exchange,
  import: { transactions: "list", recurringExpenses: "list" },
  adjust: { ...amount, ownerId: "id", direction: "id", reason: "id" },
} as const satisfies Record<
  VersionedInput<"finance.post">["kind"],
  Record<string, Rule>
>;

export function checkInput(action: ApiAction, input: Input) {
  check(input, shapes[action]);
  switch (action) {
    case "finance.post": {
      const kind = input.kind as keyof typeof postings;
      if (!Object.hasOwn(postings, kind))
        throw new ApiError(400, "Invalid wallet operation.");
      check(input, postings[kind]);
      break;
    }
    case "finance.obligation":
      if (input.kind === "request")
        check(input, {
          debtorId: "id",
          debtorName: "id",
          description: "id",
          coins: "object",
        });
      else {
        check(input, { obligationId: "id", revision: "count" });
        if (input.kind === "schedule") check(input, { date: "id" });
        if (input.kind === "pay")
          check(input, {
            party: "id",
            sourceId: "id",
            sourceRevision: "count",
            coins: "object",
          });
      }
      break;
    case "finance.obligations":
      if ("obligationId" in input) check(input, { obligationId: "id" });
      else check(input, { closed: "boolean" });
      break;
    case "finance.recipient":
      oneOf(input, "code", "recipientCharacterId");
      break;
    case "club.schedule.attendance":
    case "club.schedule.removePlayer":
      oneOf(input, "playerId", "guestId");
      break;
  }
}

export function requestAction(request: Request, input: Input): ApiAction {
  const action =
    input.action ?? (request.method === "GET" ? "health" : undefined);
  if (!isApiAction(action))
    throw new ApiError(400, "Unknown campaign operation.");
  if (!acceptsMethod(action, request.method))
    throw new ApiError(405, "Method not allowed for this operation.");
  return action;
}

export function isVersioned(request: Request) {
  const version = request.headers.get(versionHeader);
  if (version === null) return false;
  if (version !== apiVersion)
    throw new ApiError(
      400,
      "Unsupported campaign API version. Reload the app.",
      undefined,
      "unsupported_version",
    );
  return true;
}
