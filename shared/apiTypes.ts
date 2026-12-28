import type * as Mail from "./mail";
import type {
  CharacterSheet,
  CareerPlan,
  RuleDecision,
  Registration,
  Review,
  SheetPatch,
} from "./characterSheet";
import type {
  GrantPermission,
  PaymentRecipient,
  TransferRequest,
} from "./accounts";
import type { BackendStatus } from "./backendStatus";
import type { CoinBalances, CoinType } from "./coins";
import type { LedgerFilter, WalletOverview } from "./ledger";
import type { ObligationHistory, ObligationList } from "./obligations";
import type {
  SheetCharacter,
  SheetPlayer,
  SheetTransaction,
  SheetJournalEntry,
  SheetRecurringExpense,
  SheetRetainer,
  FightingForceGroup,
  SheetTerritory,
  TerritoryRecruitmentOffer,
  SheetScoutingMission,
  SheetCustomMission,
  SheetTerritoryHex,
  SheetWalletData,
  SheetTerritoryStatus,
  SheetSyncTab,
  SheetTabSyncRevisions,
  SheetBootstrap,
  LoginOption,
  LoginResult,
  RegistrationResult,
  TerritoryWorkbookRow,
  AccountRoster,
  Transaction,
  WalletBook,
} from "./campaign";

type Empty = Record<string, never>;
type Operation<Input, Result = unknown> = {
  input: Input;
  result: { ok: true } & Result;
};
type Character = { characterId: string };
type SaveReference = Character & {
  originalAction: string;
  reference: string;
  requestHash: string;
};
type Territory = Character & { territoryId: string };
type Mission = Character & { missionId: string };
type SessionPlayer = SheetPlayer & {
  lastName: string;
  isSiteAdmin: boolean;
  isReferee: boolean;
};
type JournalText = { title: string; category?: string; notes: string };
type JournalTarget = Character & {
  entryId: string;
  expectedUpdatedAt?: string;
};
type TerritoryDetails = {
  name: string;
  hexNumber?: string;
  scoutingWebhookUrl?: string;
};
type Upload = { fileName: string; mimeType: string; base64: string };
type Personnel = {
  type: "individual" | "force";
  name: string;
  role: string;
  level?: number | "";
  amount: number;
  costCoin: "pp" | "gp" | "sp" | "cp";
  wageFrequency: "weekly" | "monthly" | "annually";
  hiringDate?: string;
  men?: number | "";
  roster?: FightingForceGroup[];
  clericFightingForce?: boolean;
};

type WalletTarget = Character & { accountId: string; version: number };
type Page = { page: number; filter?: LedgerFilter };
type Amount = { amount: number; coin: CoinType };
export type WalletCorrection =
  | { kind: "remove"; id: number }
  | ({
      kind: "edit";
      id: number;
      label: string;
      note?: string;
      category?: string;
    } & Amount);
export type WalletChange =
  | WalletCorrection
  | ({
      kind: "purchase";
      itemId: string;
      quantity: number;
      note?: string;
    } & Amount)
  | ({
      kind: "income" | "expense";
      label: string;
      note?: string;
      category?: string;
    } & Amount)
  | ({
      kind: "schedule";
      scheduleId?: string;
      label: string;
      note?: string;
      category?: string;
      frequency: "weekly" | "monthly" | "annually";
      startDate: string;
    } & Amount)
  | { kind: "cancel"; scheduleId: string }
  | { kind: "reverse"; id: number }
  | ({
      kind: "withdraw" | "deposit";
      label: string;
      territoryId: string;
      counterpartyId?: string;
    } & Amount)
  | ({
      kind: "adjust";
      ownerId: string;
      direction: "credit" | "debit";
      reason: string;
    } & Amount)
  | {
      kind: "import";
      transactions: Transaction[];
      recurringExpenses: SheetRecurringExpense[];
    };

export type AccessChange = {
  treasuryAccountId: string;
  accessRevision: number;
  granteeId: string;
  permission: GrantPermission;
};
export type ObligationDecision =
  | { kind: "approve" | "reject" | "cancel" | "release" | "unschedule" }
  | { kind: "schedule"; date: string }
  | {
      kind: "pay";
      party: string;
      sourceId: string;
      sourceRevision: number;
      coins: CoinBalances;
    };
export type ObligationChange =
  | {
      kind: "request";
      debtorId: string;
      debtorName: string;
      coins: CoinBalances;
      description: string;
      dueDate?: string | null;
    }
  | ({ obligationId: string; revision: number } & ObligationDecision);

type ClubDocument = {
  id: string;
  title: string;
  filename: string;
  created_at: string;
};
type SiteUser = {
  id: string;
  email: string;
  displayName: string;
  active: boolean;
  campaignRole: string;
  isSiteAdmin: boolean;
  clubRole: string;
  isReferee: boolean;
};
type KeyTarget = { keyId: string };
type SetupKey = {
  id: string;
  hint: string;
  createdAt: string;
  expiresAt: string;
  status: "active" | "expired" | "revoked" | "used";
};
type GuestKey = Omit<SetupKey, "expiresAt" | "status"> & {
  expiresAt: string | null;
  firstName: string | null;
  lastName: string | null;
  status: "active" | "expired" | "revoked";
};
type GuestName = { firstName: string; lastName: string };
type Game = { gameId: string };
type GameDetails = {
  sessionDate: string;
  startingTime: string;
  ruleSystem: string;
  referee: string;
  venue: string;
  maxPlayers: number;
};
type Member = { id: string; name: string };
type Attendee =
  { playerId: string; guestId?: never } | { guestId: string; playerId?: never };
type ClubGame = GameDetails & {
  id: string;
  signupCount: number;
  signedUp: boolean;
  players: (Member & {
    isGuest?: true;
    lastName?: string;
    attended?: boolean;
    guestKey?: { id: string; hint: string | null; permanent: boolean } | null;
  })[];
};

// Payloads at the adapter boundary. The transport adds the action, credentials
// and any command ID. D1 additionally requires the concurrency fields below.
export type Operations = {
  // Identity and accounts
  health: Operation<Empty, { service: string; stage: string }>;
  "auth.options": Operation<Empty, { players: LoginOption[] }>;
  "auth.login": Operation<
    { email: string; playerId?: string; password: string },
    LoginResult
  >;
  "auth.logout": Operation<Empty>;
  "auth.register": Operation<
    {
      displayName: string;
      email: string;
      setupPassword: string;
    },
    RegistrationResult
  >;
  "auth.password.change": Operation<
    {
      passwordChangeToken: string;
      newPassword: string;
      recoveryQuestion: string;
      recoveryAnswer: string;
    },
    {
      sessionToken: string;
      currentPlayer: SheetPlayer;
      players: SheetPlayer[];
      characters: SheetCharacter[];
    }
  >;
  "auth.recovery.question": Operation<
    {
      playerId?: string;
      email: string;
    },
    { recoveryQuestion: string }
  >;
  "auth.recovery.reset": Operation<{
    playerId?: string;
    email: string;
    recoveryAnswer: string;
    newPassword: string;
  }>;
  "auth.session": Operation<Empty, { currentPlayer: SessionPlayer }>;
  "auth.profile.update": Operation<
    {
      displayName: string;
      lastName?: string;
      email: string;
      currentPassword: string;
    },
    {
      currentPlayer: Pick<
        SessionPlayer,
        "displayName" | "email" | "lastName" | "isSiteAdmin" | "isReferee"
      >;
    }
  >;
  "account-roster": Operation<Empty, AccountRoster>;
  "world.atlas": Operation<Empty, import("./geography").SharedAtlas>;
  "world.calendar": Operation<Empty, import("./worldClock").CalendarSnapshot>;
  "world.holdings": Operation<
    Character,
    { characterId: string; holdings: import("./legacyScouting").Holding[] }
  >;
  "world.legacy": Operation<Empty, import("./legacyScouting").LegacyAudit>;
  "world.holding": Operation<
    import("./land").LandAddress & { orchardArea?: number },
    import("./holding").HoldingRecord
  >;
  "world.controlPreview": Operation<
    import("./control").ControlRequest,
    import("./control").ControlPreview
  >;
  "world.control": Operation<
    import("./control").ControlRequest & { stamp: string; commandId: string },
    { destination?: string }
  >;
  "world.holdingReview": Operation<
    { territoryId: string },
    import("./holding").HoldingRecord
  >;
  "adventure.requests": Operation<{}, import("./adventure").EventBoard>;
  "adventure.request": Operation<
    Character & {
      commandId: string;
      title: string;
      proposal: string;
      partyStamp: string;
    },
    { id: string }
  >;
  "adventure.decline": Operation<
    Character & { commandId: string; id: string; reason: string },
    { id: string }
  >;
  "adventure.desk": Operation<{}, import("./adventure").AdventureDesk>;
  "adventure.preview": Operation<
    import("./adventure").EndingRequest,
    { summary: import("./adventure").AdventureConclusion; review: string }
  >;
  "adventure.finish": Operation<
    import("./adventure").EndingRequest & { commandId: string; review: string },
    { thread: string; revision: number }
  >;
  "adventure.return": Operation<
    Character & { thread: string; commandId: string; hexId: string | null },
    { thread: string; destination: string }
  >;
  "adventure.discuss": Operation<
    Character & {
      thread: string;
      commandId: string;
      expectedRevision: number;
      body: string;
    },
    { thread: string; revision: number }
  >;
  "adventure.notes": Operation<
    { thread: string; expectedVersion: number; notes: string },
    import("./adventure").RefereeNotes
  >;
  "adventure.prepare": Operation<
    import("./adventure").SceneEdit & { state: "draft" | "discard" },
    { id: string; version: number }
  >;
  "adventure.open": Operation<
    Character &
      import("./adventure").SceneEdit & {
        commandId: string;
        ownerId: string;
        party?: import("./adventure").AdventureParty;
        leaderId?: string;
      },
    { thread: string; revision: number }
  >;
  "diplomacy.desk": Operation<{}, import("./diplomacy").Registry>;
  "diplomacy.mine": Operation<Character, import("./diplomacy").Registry>;
  "diplomacy.quote": Operation<
    Character & { request: import("./diplomacy").Request },
    import("./diplomacy").Leg
  >;
  "diplomacy.send": Operation<
    Character & {
      request: import("./diplomacy").Request;
      commandId: string;
      origin: string;
      destination: string;
    },
    { id: string }
  >;
  "diplomacy.save": Operation<
    { id: string; expectedVersion: number; edit: import("./diplomacy").Edit },
    { id: string }
  >;
  "loyalty.read": Operation<
    Character & { retainerId: string },
    import("./loyalty").LoyaltyRecord
  >;
  "loyalty.save": Operation<
    Character & {
      retainerId: string;
      expectedVersion: number;
      base: number;
      note: string;
      since: string;
    },
    import("./loyalty").LoyaltyRecord
  >;
  "world.economy": Operation<
    { page?: number; search?: string; filter?: "all" | "issues" | "held" },
    import("./economy").EconomyPage
  >;
  "world.property": Operation<
    Character & { territoryId: string; hexId: string },
    import("./legacyScouting").PropertyMap
  >;
  "world.order": Operation<
    import("./land").LandCommand,
    { projectId?: string }
  >;
  "world.linkTerritory": Operation<
    import("./legacyScouting").LinkHolding,
    { hexId: string }
  >;
  "world.legacyReport": Operation<
    import("./legacyScouting").OldReport,
    { mission: string }
  >;
  "world.sites": Operation<
    import("./siteDirectory").SiteSearch,
    { sites: import("./siteDirectory").DirectorySite[]; more: boolean }
  >;
  "world.site.save": Operation<
    import("./siteDirectory").SaveSite,
    { site: import("./siteDirectory").DirectorySite }
  >;
  "world.travelCare": Operation<import("./hospitality").CareCommand>;
  "world.stable": Operation<
    import("./provisioner").ShopVisit,
    import("./stables").StableMenu
  >;
  "world.boardMount": Operation<
    import("./stables").Booking,
    { through: string; cost: number }
  >;
  "world.hospitalityRates": Operation<Empty, import("./hospitality").RateBook>;
  "world.hospitalitySave": Operation<
    { expectedVersion: number; prices: import("./hospitality").Prices },
    import("./hospitality").RateBook
  >;
  "world.recruit": Operation<
    import("./recruitment").Recruitment,
    import("./recruitment").Recruited
  >;
  "world.exchangeRate": Operation<Empty, import("./moneychanger").ExchangeRate>;
  "world.exchangeSave": Operation<
    { expectedVersion: number; percent: number },
    import("./moneychanger").ExchangeRate
  >;
  "world.moneychanger": Operation<
    import("./provisioner").ShopVisit,
    import("./moneychanger").Counter
  >;
  "world.changeCoins": Operation<
    import("./moneychanger").CoinOrder,
    { receipt: import("./moneychanger").CoinReceipt }
  >;
  "world.temple": Operation<
    import("./provisioner").ShopVisit,
    import("./temple").TempleMenu
  >;
  "world.templeOrder": Operation<
    import("./temple").TempleOrder,
    { receipt: import("./temple").TempleReceipt }
  >;
  "world.templeHistory": Operation<Empty, import("./temple").TempleHistory>;
  "world.menu": Operation<
    import("./provisioner").ShopVisit,
    import("./hospitality").Menu
  >;
  "world.serviceOrder": Operation<
    import("./hospitality").ServiceOrder,
    { order: import("./hospitality").Stay }
  >;
  "world.shop": Operation<
    import("./provisioner").ShopVisit,
    import("./provisioner").Shop
  >;
  "world.resaleRates": Operation<Empty, import("./resale").ResaleRates>;
  "world.resaleSave": Operation<
    { expectedVersion: number; percent: number },
    import("./resale").ResaleRates
  >;
  "world.resale": Operation<
    import("./provisioner").ShopVisit,
    import("./resale").ResaleList
  >;
  "world.sellQuote": Operation<
    import("./provisioner").Selection,
    import("./resale").SaleQuote
  >;
  "world.sell": Operation<
    import("./provisioner").Checkout,
    import("./resale").SaleReceipt
  >;
  "world.quote": Operation<
    import("./provisioner").Selection,
    import("./provisioner").Quote
  >;
  "world.purchase": Operation<
    import("./provisioner").Checkout,
    import("./provisioner").Purchase
  >;
  "encounter.read": Operation<
    import("./encounters").EncounterRef & { before?: number },
    import("./encounters").EncounterPage
  >;
  "encounter.turn": Operation<
    import("./encounters").EncounterTurn,
    Character & { revision: number }
  >;
  "encounter.seen": Operation<
    import("./encounters").EncounterRef & { revision: number },
    Character
  >;
  "chat.list": Operation<
    {
      view: "badge" | "active" | "past";
      before?: number;
      forCharacter?: string;
      search?: string;
    },
    import("./dialogue").ChatList
  >;
  "chat.properties": Operation<
    import("./enterprise").EventVisit,
    import("./enterprise").PropertyOptions
  >;
  "chat.grantPreview": Operation<
    import("./enterprise").GrantRequest,
    import("./enterprise").GrantPreview
  >;
  "chat.grant": Operation<
    import("./enterprise").GrantRequest & { stamp: string; commandId: string },
    import("./dialogue").ChatRef & { revision: number }
  >;
  "business.list": Operation<Character, import("./enterprise").BusinessList>;
  "business.register": Operation<
    Record<never, never>,
    {
      records: import("./enterprise").BusinessRecord[];
      owners: { id: string; name: string }[];
    }
  >;
  "world.grantHex": Operation<
    Character & { commandId: string; hexId: string; name: string },
    Character & { territoryId: string }
  >;
  "business.grant": Operation<
    Character & {
      commandId: string;
      code: string;
      name: string;
      place: string;
      monthly: number;
    },
    Character & { monthly: number }
  >;
  "business.update": Operation<
    import("./enterprise").RateUpdate,
    Character & { monthly: number }
  >;
  "business.collect": Operation<
    Character & {
      id: number;
      revision: number;
      amount: number;
      destination?: string;
      commandId: string;
    },
    Character & { collected: number; fee?: number }
  >;
  "chat.read": Operation<
    import("./dialogue").ChatAddress & {
      before?: number;
      since?: number;
      orderState?: string;
      notesVersion?: number;
    },
    import("./dialogue").ChatPage | { unchanged: true }
  >;
  "chat.start": Operation<
    Character & { commandId: string; title: string; body: string },
    import("./dialogue").ChatRef & { revision: number }
  >;
  "chat.send": Operation<
    import("./dialogue").SendChat,
    import("./dialogue").ChatRef & {
      revision: number;
      privateRoll?: import("./adventureDice").DiceResult;
    }
  >;
  "chat.seen": Operation<
    import("./dialogue").ChatRef & { revision: number },
    Character
  >;
  "world.settlement": Operation<
    Character & { hexId: string; visit: number; key: string },
    { settlement: import("./settlement").Visit }
  >;
  "world.location": Operation<Character, import("./presence").LocationRecord>;
  "world.ship": Operation<import("./water").ShipOrder, { id: string }>;
  "world.water": Operation<
    { characterId?: string },
    import("./water").WaterBoard
  >;
  "world.water.save": Operation<
    import("./water").WaterEdit,
    { id: string; revision: number }
  >;
  "world.walk": Operation<import("./journey").WalkCommand, Character>;
  "world.circles": Operation<
    import("./circles").CircleVisit,
    import("./circles").CircleBoard
  >;
  "world.circle": Operation<
    import("./circles").CircleOrder,
    import("./circles").CircleResult
  >;
  "world.party": Operation<Character, import("./party").PartyBoard>;
  "world.transport": Operation<Character, import("./transport").TransportBoard>;
  "world.transport.change": Operation<
    import("./transport").TransportCommand,
    Character
  >;
  "world.party.change": Operation<import("./party").PartyCommand, Character>;
  "world.route": Operation<
    import("./routePlan").RouteRequest,
    import("./routePlan").RoutePreview
  >;
  "world.pace": Operation<
    Character & { expectedVersion: number; hexId?: string },
    import("./travelRates").PaceReport
  >;
  "world.tabletop": Operation<
    Character & { placements: import("./presence").TablePlacement[] },
    Character & { count: number }
  >;
  "world.discoveries": Operation<
    Character & { query: string },
    Character & { sites: import("./disclosures").KnownSite[] }
  >;
  "world.knowledge": Operation<
    Character & { hexId: string },
    import("./knowledge").RegionalKnowledge
  >;
  "world.explore": Operation<
    Character & { hexId: string; visit: number },
    Character
  >;
  "world.local": Operation<
    {
      characterId?: string;
      hexId: string;
      visit?: number;
      previewDraft?: boolean;
    },
    import("./knowledge").LocalKnowledge
  >;
  "world.fact": Operation<import("./knowledge").FactChange, { hexId: string }>;
  "world.maps": Operation<
    Empty,
    {
      positions: import("./presence").MapPosition[];
      holdings?: import("./presence").MapHolding[];
      maps: {
        hexId: string;
        draft: boolean;
        published: boolean;
        scouts?: number;
        requests?: string[];
      }[];
    }
  >;
  "world.editor": Operation<{ hexId: string }, import("./mapEditor").Workspace>;
  "world.editor.change": Operation<
    import("./mapEditor").MapChange,
    { hexId: string; version: number }
  >;
  "world.editor.preview": Operation<
    Character & { hexId: string },
    import("./mapEditor").SightPreview
  >;
  "world.visibility": Operation<
    import("./knowledge").VisibilityChoice,
    Character
  >;
  "world.report": Operation<import("./knowledge").CharacterReport, Character>;
  "world.scout": Operation<
    Character & { hexId: string; cellKey: string } & (
        | {
            operation: "start";
            visit: number;
            personal: boolean;
            allocations: import("./knowledge").ScoutUnit[];
          }
        | { operation: "end"; orderId: string }
      ),
    Character
  >;
  "world.move": Operation<
    import("./presence").LocationChange,
    { characterId: string; version: number }
  >;
  "mail.lookup": Operation<{ name: string }, { contact: Mail.MailContact }>;
  "mail.counts": Operation<{ afterAlert?: number }, Mail.MailCounts>;
  "mail.preferences": Operation<Empty, import("./mailAlerts").MailPreferences>;
  "mail.preferences.save": Operation<
    import("./mailAlerts").SavePreferences,
    import("./mailAlerts").MailPreferences
  >;
  "mail.inbox": Operation<Mail.MailQuery, Mail.MailPage>;
  "mail.thread": Operation<Mail.ThreadQuery, Mail.ThreadPage>;
  "mail.suggest": Operation<
    { query: string },
    { matches: Mail.NpcSuggestion[] }
  >;
  "mail.directory": Operation<Empty, Mail.NpcDirectory>;
  "mail.postage": Operation<Mail.PostalQuery, Mail.PostageQuote>;
  "mail.rates": Operation<
    { expectedVersion: number; foot: number; mounted: number; magic?: number },
    { version: number }
  >;
  "mail.address": Operation<
    { expectedVersion: number; npcId: string; code: string },
    { version: number }
  >;
  "mail.contacts": Operation<{ characterId: string }, Mail.NpcContacts>;
  "mail.sync": Operation<Empty, Mail.NpcDirectory>;
  "mail.contact": Operation<Mail.ContactInput, { version: number }>;
  "mail.npc": Operation<Mail.NpcInput, { npcId: string; commandId: string }>;
  "mail.decide": Operation<Mail.DecisionInput, Mail.MailReceipt>;
  "mail.notice": Operation<
    Mail.NoticeQuery,
    Mail.NoticeQuery & { status: Mail.NoticeStatus }
  >;
  "mail.schedule": Operation<
    Mail.ScheduleChange,
    { messageId: number; version: number }
  >;
  "mail.send": Operation<Mail.LetterInput, Mail.MailReceipt>;
  "mail.reply": Operation<Mail.ReplyInput, Mail.MailReceipt>;
  "mail.announce": Operation<Mail.AnnouncementInput, Mail.MailReceipt>;
  "mail.dismiss": Operation<Mail.NoticeQuery, Mail.NoticeQuery>;
  "mail.change": Operation<
    Mail.DeliveryChange,
    { messageId: number; version: number }
  >;
  "character.overview": Operation<
    { characterIds: string[] },
    { summaries: import("./characterOverview").CharacterOverview[] }
  >;
  "roster.list": Operation<
    { playerId?: string },
    import("./rosterAdmin").RosterReport
  >;
  "roster.change": Operation<
    import("./rosterAdmin").RosterChange,
    { playerId: string; generation: number }
  >;
  "decisions.list": Operation<
    {
      filter: import("./decisions").DecisionFilter;
      home?: boolean;
      after?: import("./decisions").DecisionCursor;
    },
    import("./decisions").DecisionPage
  >;
  "drafts.list": Operation<
    { before?: number },
    import("./botDrafts").DraftPage
  >;
  "drafts.read": Operation<{ id: string }, import("./botDrafts").PendingDraft>;
  "drafts.preview": Operation<
    { id: string; expectedRevision: number },
    import("./botDrafts").DraftPreview
  >;
  "drafts.change": Operation<
    import("./botDrafts").DraftChange,
    import("./botDrafts").DraftReceipt
  >;
  "chronicle.bot": Operation<
    { after?: number; health?: true },
    import("./campaignBot").BotStatus
  >;
  "chronicle.delegate": Operation<
    import("./campaignBot").SetDelegation,
    import("./campaignBot").Delegation
  >;
  "chronicle.list": Operation<
    import("./chronicle").LogQuery,
    import("./chronicle").LogPage
  >;
  "chronicle.targets": Operation<
    { kind: import("./chronicle").SubjectKind; search: string; after?: string },
    { items: import("./chronicle").Subject[]; more: boolean }
  >;
  "chronicle.save": Operation<
    import("./chronicle").RecordChange,
    { id: string; revision: number }
  >;
  "dates.list": Operation<
    import("./upcomingDates").DateQuery,
    import("./upcomingDates").DatePage
  >;
  "dates.travel.preview": Operation<
    import("./upcomingDates").TravelRequest,
    import("./upcomingDates").TravelPreview
  >;
  "dates.travel": Operation<
    import("./upcomingDates").TravelRequest & {
      signature: string;
      commandId: string;
    },
    import("./upcomingDates").TravelPreview
  >;
  "dates.reminder": Operation<
    import("./upcomingDates").ReminderChange,
    { id: string; version: number }
  >;
  "events.list": Operation<
    { id?: string; after?: { at: number; id: string } },
    { events: import("./eventTiming").UpcomingEvent[]; more: boolean }
  >;
  "events.change": Operation<
    import("./eventTiming").EventChange,
    { id: string; version: number }
  >;
  "rulings.preview": Operation<
    {
      characterId: string;
      playerId: string;
      effect: import("./rulings").SheetEffect;
    },
    import("./rulings").EffectPreview
  >;
  "rulings.list": Operation<
    {
      state: import("./rulings").RulingState | "active";
      offset: number;
      summary?: boolean;
      matterId?: string;
    },
    import("./rulings").QueuePage
  >;
  "rulings.save": Operation<
    {
      commandId: string;
      record: import("./rulings").RulingForm;
      publish: boolean;
      closeOnly?: boolean;
      schedule?: import("./eventTiming").EventPlan;
    },
    { id: string; revision: number; published: boolean }
  >;
  "character.availability": Operation<
    Character,
    Character & {
      name: string;
      sheetRevision: number;
      availability: import("./availability").Availability;
      access: import("./availability").CharacterAccess;
    }
  >;
  "player-roster": Operation<Empty, AccountRoster>;
  bootstrap: Operation<{ characterId?: string }, SheetBootstrap>;
  "character.register": Operation<
    Registration,
    { character: SheetCharacter; sheetRevision: number }
  >;
  "sheet.inbox": Operation<
    import("./sheetReviews").InboxFilter,
    import("./sheetReviews").Inbox
  >;
  "sheet.read": Operation<
    Character & { section?: "basics" },
    { sheet: CharacterSheet }
  >;
  "gear.read": Operation<Character, import("./gear").GearBook>;
  "gear.storage": Operation<Character, import("./coinStorage").CoinStorage>;
  "gear.moveCoins": Operation<
    import("./coinStorage").CoinMove,
    Character & { entry: number; transferId: string }
  >;
  "magic.read": Operation<Character, import("./magic").MagicBook>;
  "progress.read": Operation<Character, import("./progression").ProgressBook>;
  "conditions.read": Operation<Character, import("./conditions").ConditionBook>;
  "conditions.change": Operation<
    Character & {
      expectedRevision: number;
      sheetRevision: number;
      commandId?: string;
      change: import("./conditions").ConditionChange;
    },
    import("./conditions").ConditionBook
  >;
  "progress.change": Operation<
    Character & {
      expectedRevision: number;
      sheetRevision: number;
      commandId?: string;
      change: Exclude<
        import("./progression").ProgressChange,
        { kind: "complete" }
      >;
    },
    import("./progression").ProgressBook
  >;
  "magic.change": Operation<
    Character & {
      expectedRevision: number;
      sheetRevision: number;
      commandId?: string;
      change: import("./magic").MagicChange;
    },
    import("./magic").MagicBook
  >;
  "gear.change": Operation<
    Character & {
      expectedRevision: number;
      commandId?: string;
      change: import("./gear").GearChange;
    },
    import("./gear").GearBook
  >;
  "sheet.update": Operation<
    Character & {
      section: "basics" | "exception";
      careers?: CareerPlan;
      exception?: RuleDecision;
      expectedRevision: number;
      changes: SheetPatch;
      commandId?: string;
    },
    Character & {
      revision: number;
      changes: SheetPatch;
      careers?: CareerPlan;
      exception?: RuleDecision;
    }
  >;
  "sheet.review": Operation<
    Character & {
      expectedRevision: number;
      decision: Review;
      details?: import("./sheetReviews").ReviewDetails;
      commandId?: string;
    },
    Character & { revision: number; decision: Review; through?: number }
  >;
  "character.create": Operation<
    {
      playerName?: string;
      targetPlayerId?: string;
      name: string;
      class: string;
      level: number;
      clientMutationId?: string;
    },
    { character: SheetCharacter }
  >;
  "character.update": Operation<
    Character & {
      name: string;
      class: string;
      level: number;
      expectedVersion?: number;
    },
    { character: SheetCharacter }
  >;
  "character.delete": Operation<
    Character & { expectedVersion?: number },
    { deletedCharacterId: string }
  >;

  // Campaign records and administration
  "journal-status": Operation<
    Character,
    Character & { journal: SheetJournalEntry[] }
  >;
  "retainer-status": Operation<
    Character,
    Character & { retainers: SheetRetainer[] }
  >;
  "territory-status": Operation<Character, SheetTerritoryStatus>;
  "recovery.check": Operation<
    SaveReference,
    SaveReference & { confirmed: boolean }
  >;
  "sync-revisions": Operation<
    Character,
    Character & { revisions: SheetTabSyncRevisions }
  >;
  "journal.create": Operation<
    Character & JournalText & { clientMutationId?: string },
    { entry: SheetJournalEntry }
  >;
  "journal.update": Operation<
    JournalTarget & JournalText,
    { entry: SheetJournalEntry }
  >;
  "journal.delete": Operation<JournalTarget, { deletedEntryId: string }>;
  "journal.discord.send": Operation<
    Character & {
      entryId: string;
    },
    { messagesSent: number }
  >;
  "territory.hex.upsert": Operation<
    Territory & {
      hexNumber: string;
      mapX: number;
      mapY: number;
      title?: string;
      contents?: string;
      dmRevealed?: boolean;
      revealOnly?: boolean;
      expectedUpdatedAt?: string;
    },
    { hex: SheetTerritoryHex }
  >;
  "tab.push": Operation<
    Character & {
      tab: SheetSyncTab;
    },
    {
      tab: SheetSyncTab;
      revision: number;
      updatedAt: string;
    }
  >;
  "campaign.update": Operation<
    { campaignName: string },
    { campaignName: string }
  >;
  "player.access.update": Operation<
    {
      targetPlayerId: string;
      territoriesEnabled: boolean;
    },
    { player: SheetPlayer }
  >;
  "discord.webhook.update": Operation<
    { targetPlayerId: string; webhookUrl: string },
    { configured: boolean }
  >;
  "discord.thread.update": Operation<
    Character & {
      threadId: string;
    },
    { character: SheetCharacter }
  >;
  "backend.status": Operation<Empty, BackendStatus>;

  // Gameplay rules
  "retainer.create": Operation<
    Character & Personnel & { clientMutationId?: string },
    {
      retainer: SheetRetainer;
      schedule: SheetRecurringExpense | null;
    }
  >;
  "retainer.update": Operation<
    Character & Personnel & { retainerId: string; expectedUpdatedAt?: string },
    {
      retainer: SheetRetainer;
      schedule: SheetRecurringExpense | null;
    }
  >;
  "retainer.delete": Operation<
    Character & { retainerId: string; expectedUpdatedAt?: string },
    { retainerId: string }
  >;
  "territory.create": Operation<
    Character & TerritoryDetails,
    { territory: SheetTerritory }
  >;
  "territory.update": Operation<
    Territory & TerritoryDetails,
    { territory: SheetTerritory }
  >;
  "territory.delete": Operation<Territory, { deletedTerritoryId: string }>;
  "territory.tithe.update": Operation<
    Territory & {
      expectedTithe?: boolean;
      payChurchTithe: boolean;
    },
    { territory: SheetTerritory }
  >;
  "territory.management.update": Operation<
    Territory & {
      population: number;
      assets: Array<{
        type: string;
        name: string;
        quantity: number;
        notes?: string;
      }>;
    },
    { territory: SheetTerritory }
  >;
  "territory.fields.update": Operation<
    Territory & {
      expectedFields?: number[];
      hexId: string;
      cerealFields: number;
      cottonFields: number;
      pastureFields: number;
    },
    { hex: SheetTerritoryHex }
  >;
  "territory.fields.expand": Operation<
    Territory & {
      hexId: string;
      walletBalance: CoinBalances;
    },
    {
      hex: SheetTerritoryHex;
      transaction: SheetTransaction;
    }
  >;
  "territory.farmland.start": Operation<
    Territory & {
      plainsHexId: string;
      settlementHexId: string;
      walletBalance: CoinBalances;
    },
    {
      plainsHex: SheetTerritoryHex;
      settlementHex: SheetTerritoryHex;
      transaction: SheetTransaction;
    }
  >;
  "territory.recruitment.roll": Operation<
    Territory,
    {
      offer: TerritoryRecruitmentOffer;
      funds?: import("./recruitment").RecruitmentFunds;
      consumed?: boolean;
    }
  >;
  "territory.recruitment.deny": Operation<
    Territory & { offerId: string },
    { offer: TerritoryRecruitmentOffer }
  >;
  "territory.recruitment.complete": Operation<
    Territory & {
      offerId: string;
      treasuryId?: string;
      forceId?: string;
      newForceName?: string;
      chosenSoldierType?: string;
      equipment: Array<{
        name: string;
        quantityPerSoldier: number;
        amount: number;
        coin: string;
      }>;
      walletBalance: CoinBalances;
    },
    {
      offer: TerritoryRecruitmentOffer;
      retainer: SheetRetainer;
      schedule: SheetRecurringExpense;
      transaction: SheetTransaction;
    }
  >;
  "territory.recruitment.reset": Operation<Territory, { resetCount: number }>;
  "scouting.notify-start": Operation<
    Territory & {
      clientMissionId: string;
      hexNumber: string;
      mapX: number;
      mapY: number;
      allocations: Array<{
        retainerId: string;
        rosterGroupId?: string;
        soldierType: string;
        men: number;
      }>;
      startedAt: string;
      durationDays: number;
      completesAt: string;
    },
    { duplicatePrevented?: boolean }
  >;
  "scouting.start": Operation<
    Territory & {
      hexNumber: string;
      mapX: number;
      mapY: number;
      allocations: Array<{
        retainerId: string;
        rosterGroupId?: string;
        soldierType: string;
        men: number;
      }>;
      officerRetainerId?: string;
      clientMissionId?: string;
      startedAt?: string;
      durationDays?: number;
    },
    {
      mission: SheetScoutingMission;
      affectedRetainers?: SheetRetainer[];
      territoryPopulation?: { territoryId: string; population: number };
    }
  >;
  "scouting.complete-due": Operation<
    Mission,
    {
      mission: SheetScoutingMission;
      affectedRetainers?: SheetRetainer[];
      territoryPopulation?: { territoryId: string; population: number };
    }
  >;
  "scouting.complete-test": Operation<
    Mission,
    { mission: SheetScoutingMission }
  >;
  "scouting.view-results": Operation<
    Mission,
    { mission: SheetScoutingMission }
  >;
  "scouting.dismiss": Operation<Mission, { mission: SheetScoutingMission }>;
  "scouting.promote-serjeants": Operation<
    Mission & { walletBalance: CoinBalances },
    {
      mission: SheetScoutingMission;
      transaction: SheetTransaction;
    }
  >;
  "mission.custom.create": Operation<
    Character & {
      clientMutationId?: string;
      territoryId: string;
      objective: string;
      missionLocation: string;
      startDate: string;
      durationDays: number;
      allocations: Array<{
        retainerId: string;
        soldierType: string;
        men: number;
      }>;
      officerRetainerId?: string;
      additionalNotes?: string;
    },
    { mission: SheetCustomMission }
  >;

  // Database wallet
  "finance.wallets": Operation<
    { characterId?: string },
    { wallets: WalletOverview[] }
  >;
  "finance.adjustTreasury": Operation<
    Character &
      Amount & {
        ownerId: string;
        treasuryAccountId: string;
        territoryId: string;
        treasuryName: string;
        revision: number;
        direction: "credit" | "debit";
        reason: string;
      },
    Character & {
      treasuryAccountId: string;
      revision: number;
      operationId: string;
    }
  >;
  "finance.open": Operation<
    Character & { collect: boolean; accountId?: string },
    WalletBook
  >;
  "finance.snapshot": Operation<Character & { accountId?: string }, WalletBook>;
  "finance.read": Operation<Character & { accountId?: string }, WalletBook>;
  "finance.history": Operation<WalletTarget & Page, WalletBook>;
  "finance.post": Operation<WalletTarget & WalletChange, WalletBook>;
  "finance.access": Operation<WalletTarget & AccessChange, WalletBook>;
  "finance.recipients": Operation<
    Character & { query: string; offset: number },
    Character & { matches: import("./accounts").PurseMatch[]; more: boolean }
  >;
  "finance.recipient": Operation<
    Character & ({ code: string } | { recipientCharacterId: string }),
    Character & { recipient: PaymentRecipient }
  >;
  "finance.transfer": Operation<
    WalletTarget & TransferRequest,
    WalletBook & { transferId: string }
  >;
  "finance.treasuryHistory": Operation<
    Character & Page & { treasuryAccountId: string; revision: number },
    Character & {
      treasuryAccountId: string;
      revision: number;
      total: number;
      page: number;
      pageSize: number;
      transactions: Transaction[];
    }
  >;
  "finance.obligations": Operation<
    Character & { page: number } & (
        { closed: boolean } | { obligationId: string }
      ),
    Character &
      (ObligationList | (ObligationHistory & { obligationId: string }))
  >;
  "finance.obligation": Operation<
    WalletTarget & ObligationChange,
    WalletBook & { obligationId: string }
  >;

  // Files and shared club functions
  "territory.map.upload": Operation<
    Territory & Upload,
    { territory: SheetTerritory }
  >;
  "territory.poi-map.upload": Operation<
    Territory & Upload,
    { territory: SheetTerritory }
  >;
  "territory.workbook.import": Operation<
    Territory & Upload & { rows: TerritoryWorkbookRow[] },
    {
      territory: SheetTerritory;
      hexes: SheetTerritoryHex[];
    }
  >;
  "character.portrait.upload": Operation<
    Character & Upload,
    { character: SheetCharacter }
  >;
  "character.portrait.delete": Operation<
    Character,
    { character: SheetCharacter }
  >;
  "upload.create": Operation<
    Character & Upload,
    { fileId: string; url: string; fileName: string }
  >;
  "documents.list": Operation<Empty, { documents: ClubDocument[] }>;
  "documents.read": Operation<
    { id: string },
    { document: ClubDocument & { encoded_data: string } }
  >;
  "documents.upload": Operation<
    { title: string; filename: string; base64: string },
    { document: ClubDocument }
  >;
  "documents.delete": Operation<{ id: string }>;
  "site.admin.check": Operation<Empty>;
  "site.users.list": Operation<Empty, { users: SiteUser[] }>;
  "site.users.update": Operation<
    {
      userId: string;
      isSiteAdmin: boolean;
      clubRole: "recruit" | "player" | "officer";
      isReferee: boolean;
    },
    { user: SiteUser }
  >;
  "site.keys.list": Operation<Empty, { keys: SetupKey[] }>;
  "site.keys.create": Operation<
    { expiresAt: string },
    { key: SetupKey; secret: string }
  >;
  "site.keys.revoke": Operation<KeyTarget>;
  "site.keys.delete": Operation<KeyTarget>;
  "site.guestKeys.list": Operation<Empty, { keys: GuestKey[] }>;
  "site.guestKeys.create": Operation<
    { expiresAt: string | null },
    { key: GuestKey; secret: string }
  >;
  "site.guestKeys.updateName": Operation<KeyTarget & GuestName>;
  "site.guestKeys.revoke": Operation<KeyTarget>;
  "club.schedule.list": Operation<
    Empty,
    { games: ClubGame[]; members?: Member[] }
  >;
  "club.schedule.signup": Operation<Game>;
  "club.schedule.withdraw": Operation<Game>;
  "club.schedule.create": Operation<GameDetails, { id: string }>;
  "club.schedule.update": Operation<Game & GameDetails>;
  "club.schedule.delete": Operation<Game>;
  "club.schedule.attendance": Operation<
    Game & Attendee & { attended: boolean }
  >;
  "club.schedule.addPlayer": Operation<Game & { playerId: string }>;
  "club.schedule.addGuest": Operation<Game & GuestName>;
  "club.schedule.removePlayer": Operation<Game & Attendee>;
  "guest.schedule.signup": Operation<Game & GuestName & { guestKey: string }>;
  "guest.schedule.withdraw": Operation<Game & { guestKey: string }>;

  // Legacy wallet actions blocked in this fork
  wallet: Operation<Character, SheetWalletData>;
  "wallet.backup.save": Operation<
    Character & {
      clientMutationId?: string;
      expectedBackupId?: string;
      transactions: Array<Record<string, unknown>>;
      recurringExpenses: Array<Record<string, unknown>>;
    },
    {
      characterId: string;
      backedUpAt: string;
      backupId?: string;
      isLatest?: boolean;
      transactionCount: number;
      recurringExpenseCount: number;
    }
  >;
  "wallet.backup.load": Operation<
    Character,
    {
      characterId: string;
      backedUpAt: string;
      backupId?: string;
      transactions: Array<Record<string, unknown>>;
      recurringExpenses: Array<Record<string, unknown>>;
    }
  >;
  "transaction.create": Operation<
    Character &
      CoinBalances & {
        label: string;
        type: "income" | "expense";
        note?: string;
        preserveSigns?: boolean;
        clientMutationId?: string;
      },
    { transaction: SheetTransaction }
  >;
  "transaction.delete": Operation<
    Character & {
      transactionId: string;
    },
    { transactionId: string }
  >;
  "recurring.create": Operation<
    Character & {
      label: string;
      frequency: "weekly" | "monthly" | "annually";
      startDate: string;
      pp: number;
      gp: number;
      sp: number;
      cp: number;
      note?: string;
    },
    { schedule: SheetRecurringExpense }
  >;
  "recurring.update": Operation<
    Character & {
      scheduleId: string;
      label: string;
      frequency: "weekly" | "monthly" | "annually";
      startDate: string;
      pp: number;
      gp: number;
      sp: number;
      cp: number;
      note?: string;
    },
    { schedule: SheetRecurringExpense }
  >;
  "recurring.cancel": Operation<
    Character & { scheduleId: string },
    {
      scheduleId: string;
      sourceType?: string;
      sourceId?: string;
    }
  >;
};
export type ApiAction = keyof Operations;
export type ApiInput<A extends ApiAction> = Operations[A]["input"];
export type ApiResult<
  A extends ApiAction,
  Input extends ApiInput<A> = ApiInput<A>,
> = A extends "finance.obligations"
  ? Input extends { obligationId: string }
    ? Character & { ok: true; obligationId: string } & ObligationHistory
    : Input extends { closed: boolean }
      ? Character & { ok: true } & ObligationList
      : Operations[A]["result"]
  : Operations[A]["result"];
