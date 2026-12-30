import { campaignZone } from "../shared/worldClock";
import { censusFor, summary, visibleCount } from "./census";
import { legacyLocalKey } from "../shared/geography";
import { encounterAction } from "./encounters";
import {
  sheetAction,
  registerCharacter,
  updateIdentity,
} from "./characterSheets";
import { gearAction } from "./gear";
import { decisions } from "./decisions";
import { manageDraft } from "./botDrafts";
import { administerRoster, linkedSchedule, loadedWagon } from "./rosterAdmin";
import { events } from "./eventSchedules";
import { upcomingDates } from "./upcomingDates";
import { overseeTravel } from "./travelOversight";
import { chronicle } from "./chronicle";
import { loyaltyAction } from "./loyalty";
import { adventureAction } from "./adventure";
import { diplomacyAction } from "./diplomacy";
import { rulings } from "./rulings";
import { characterOverview } from "./characterOverview";
import { publicAtlas, checkLinkedCells } from "./geography";
import { readWorldCalendar } from "./worldCalendar";
import { locationAction } from "./presence";
import { knowledgeAction } from "./knowledge";
import { editorAction } from "./mapEditor";
import { directoryAction } from "./siteDirectory";
import { openSettlement } from "./settlement";
import { dialogue } from "./dialogue";
import { enterprise } from "./enterprise";
import { travelCare } from "./travelMeals";
import { hospitality } from "./hospitality";
import { stable } from "./stables";
import { provisioner } from "./provisioner";
import { resale } from "./resale";
import { moneychanger } from "./moneychanger";
import { circleAction } from "./circles";
import { templeAction } from "./temple";
import { coinStorage } from "./coinStorage";
import { legacyAction } from "./legacyScouting";
import { magicAction } from "./magic";
import { progressAction } from "./progression";
import { conditionsAction } from "./conditions";
import { inbox } from "./sheetReviews";
import { administerBot, campaignBot } from "./campaignBot";
import {
  configured,
  connection,
  canWake,
  type BotBinding,
} from "./botConnection";
import { monitorBot } from "./botSync";
import type { DirectoryBinding } from "./npcSheets";
import { mailAction } from "./mailApi";
import { rosterRows, checkAvailability } from "./availability";
import { campaignPermissions } from "../shared/permissions";
import {
  type Player,
  type SessionAccess,
  authenticated,
  authorize,
  characterAccess,
  digest,
  requiresSession,
} from "./permissions";
import {
  currentPlayer,
  publicPlayer,
  publicCharacter,
  visibleRetainer,
  visibleTerritory,
  visibleScout,
  visibleHex,
  visibleCustom,
  revealedHexes,
  visibleGameResult,
  hexKey,
} from "./projections";
export { digest } from "./permissions";
export { hexKey } from "./projections";
import {
  actionHeader,
  versionHeader,
  apiVersion,
  failureCode,
  type ApiFailure,
} from "../shared/apiContracts";
import type { ApiAction } from "../shared/apiTypes";
import { checkInput, isVersioned, requestAction } from "./apiRequests";
import { guestKeysAction, guestScheduleAction } from "./guestKeys";
import { finance, loadBook, walletOverview } from "./finance";
import { checkRecovery } from "./recovery";
import { clubScheduleAction, listClubGames } from "./clubSchedule";
import { documentAction, documentActions } from "./documents";
import { siteUsersAction } from "./siteUsers";
import { setupKeysAction } from "./setupKeys";
import {
  RecordFieldError,
  canonicalJSON,
  validateWalletBackupFields,
} from "../shared/records.mjs";
import { ApiError } from "./errors";
import { gameMutation, migratedGameActions } from "./game";
import {
  accountAction,
  authRateLimit,
  createPasswordChallenge,
  passwordHash,
  passwordMatches,
} from "./accounts";
import { adminAction, adminActions } from "./admin";
import { mediaAction, mediaActions, serveMedia } from "./media";
import { deliverNotifications, queueJournal } from "./notifications";
import { runScheduled } from "./scheduled";
import { backendStatus } from "./backendStatus";
/** Campaign API and uploaded file storage backed by D1. */
export interface Env extends DirectoryBinding, BotBinding {
  DATABASE_WALLET?: string;
  DB: D1Database;
  REGISTRATION_PLAYER_KEY?: string;
  REGISTRATION_DM_KEY?: string;
}
type Data = Record<string, any>;
type RecordRow = { id: string; updated_at: string; data: string };
function nextVersion(previous: string) {
  const parsed = Date.parse(previous);
  return new Date(
    Math.max(Date.now(), Number.isFinite(parsed) ? parsed + 1 : 0),
  ).toISOString();
}
const tabs = ["wallet", "journal", "retainers", "territories"];
const text = (value: unknown, max = 120) => {
  if (typeof value !== "string" || value.length > max)
    throw new ApiError(400, "Invalid text field.");
  return value.trim();
};
const required = (value: unknown, max = 120) => {
  const result = text(value, max);
  if (!result) throw new ApiError(400, "A required field is empty.");
  return result;
};
const number = (value: unknown, min: number, max: number) => {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < min ||
    value > max
  )
    throw new ApiError(400, "Invalid number field.");
  return value;
};
function equal(a: string, b: string) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++)
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
async function all<T>(
  db: D1Database,
  sql: string,
  ...args: any[]
): Promise<T[]> {
  return (
    await db
      .prepare(sql)
      .bind(...args)
      .all<T>()
  ).results;
}
async function account(db: D1Database, player: Player) {
  const dm = player.role === "dm";
  const [players, characters, campaignName] = await Promise.all([
    dm
      ? all<Player>(
          db,
          "SELECT p.*,EXISTS(SELECT 1 FROM discord_webhooks w WHERE w.player_id=p.id) AS webhook_configured FROM players p WHERE active = 1 ORDER BY id",
        )
      : Promise.resolve([]),
    rosterRows(db, player.id, dm),
    dm
      ? db
          .prepare("SELECT value FROM settings WHERE key='campaignName'")
          .first<{ value: string }>()
      : null,
  ]);
  return {
    currentPlayer: {
      ...currentPlayer(player),
      ...(dm
        ? { campaignName: campaignName?.value || "Campaign Manager" }
        : {}),
    },
    players: players.map(publicPlayer),
    characters: characters.map((row): Data => ({
      ...publicCharacter(row, dm),
      availability: row.availability,
    })),
  };
}
async function records(db: D1Database, kind: string, char: string) {
  return (
    await all<RecordRow>(
      db,
      `SELECT id, data, updated_at FROM records WHERE kind = ? AND character_id = ? ORDER BY ${kind === "journal" ? "updated_at DESC, id" : "id"}`,
      kind,
      char,
    )
  )
    .map((row) => JSON.parse(row.data))
    .filter((row) => kind !== "journal" || !row.deleted);
}
async function wallet(db: D1Database, char: string) {
  const [allTransactions, recurringExpenses] = await Promise.all([
    records(db, "transaction", char),
    records(db, "recurring", char),
  ]);
  const transactions = allTransactions
    .filter((row) => !row.deleted)
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  const balance = { pp: 0, gp: 0, sp: 0, cp: 0 };
  for (const row of transactions)
    for (const coin of ["pp", "gp", "sp", "cp"] as const)
      balance[coin] += row[coin];
  return { balance, transactions, recurringExpenses };
}
async function retainers(db: D1Database, char: string) {
  return (await records(db, "retainer", char))
    .filter((row) => row.active !== false)
    .map(visibleRetainer);
}
async function territoryStatus(db: D1Database, player: Player, char: string) {
  const dm = player.role === "dm";
  const available = campaignPermissions(publicPlayer(player)).territories;
  const base = {
    retainers: await retainers(db, char),
    territories: [] as Data[],
    scoutingMissions: [] as Data[],
    customMissions: [] as Data[],
    territoryHexes: [] as Data[],
  };
  if (!available) return base;
  const [territoryRows, scouts, custom, hexes, books] = await Promise.all([
    all<{ data: string }>(
      db,
      "SELECT data FROM territories WHERE character_id = ? AND active = 1 ORDER BY id",
      char,
    ),
    records(db, "scouting", char),
    records(db, "custom", char),
    records(db, "hex", char),
    censusFor(db, char),
  ]);
  const territories = territoryRows.map((row) =>
    visibleTerritory(JSON.parse(row.data), dm),
  );
  for (const t of territories) {
    const book = books.get(t.territoryId);
    if (book) {
      t.workforce = summary(book);
      t.population = t.workforce.residents;
    }
  }
  for (const h of hexes) {
    const book = books.get(h.territoryId),
      key = legacyLocalKey(String(h.hexNumber));
    const count = book && key ? visibleCount(book, key, dm) : undefined;
    if (count) h.hexPopulationValue = count.residents;
  }
  const activeIds = new Set(territories.map((t) => t.territoryId));
  const revealed = revealedHexes(territories, scouts, hexes);
  return {
    ...base,
    territories,
    territoryHexes: hexes
      .filter((row) => activeIds.has(row.territoryId) && (dm || revealed(row)))
      .map((row) => ({ ...visibleHex(row, dm), isDiscovered: revealed(row) })),
    scoutingMissions: scouts
      .filter(
        (row) => activeIds.has(row.territoryId) && row.status !== "cancelled",
      )
      .map((row) => visibleScout(row, dm)),
    customMissions: custom
      .filter(
        (row) =>
          activeIds.has(row.territoryId) &&
          ["scheduled", "active"].includes(row.status),
      )
      .map((row) => visibleCustom(row, dm)),
  };
}

async function revision(db: D1Database, char: string) {
  const result: Data = { wallet: 0, journal: 0, retainers: 0, territories: 0 };
  for (const row of await all<{ tab: string; revision: number }>(
    db,
    "SELECT tab, revision FROM revisions WHERE character_id = ?1 UNION ALL SELECT 'sheet',max(revision) FROM character_sheets WHERE character_id=?1",
    char,
  ))
    result[row.tab] = row.revision;
  return result;
}
// Credentials can take time to verify. Build the roster with the new session's
// current privileges, including changes made while checking the password.
async function signInRoster(db: D1Database, token: unknown) {
  const player = await authenticated(db, token);
  const access = await authorize(db, player, "account-roster", {});
  const roster = await account(db, player);
  await access.confirm(roster);
  return roster;
}
async function login(db: D1Database, input: Data, ip: string) {
  const id = input.playerId === undefined ? null : required(input.playerId);
  const email = required(input.email, 254).toLowerCase();
  if (
    typeof input.password !== "string" ||
    !input.password ||
    input.password.length > 1024
  )
    throw new ApiError(400, "Invalid password field.");
  const password = input.password;
  const now = new Date().toISOString();
  // Persist throttling across Worker instances. Never store the raw address or credentials.
  // Old and new clients share the same normalized account throttle bucket.
  const key = await digest("login:" + ip + ":" + email);
  const attempt = await db
    .prepare(
      `INSERT INTO login_attempts(key, attempts, expires_at) VALUES (?, 1, ?)
    ON CONFLICT(key) DO UPDATE SET attempts = CASE WHEN expires_at <= ? THEN 1 ELSE attempts + 1 END,
    expires_at = CASE WHEN expires_at <= ? THEN excluded.expires_at ELSE expires_at END RETURNING attempts, expires_at`,
    )
    .bind(key, new Date(Date.now() + 15 * 60 * 1000).toISOString(), now, now)
    .first<{ attempts: number; expires_at: string }>();
  if (attempt!.attempts > 10)
    throw new ApiError(
      429,
      "Too many sign-in attempts. Wait up to 15 minutes before trying again.",
      Math.max(
        1,
        Math.ceil((Date.parse(attempt!.expires_at) - Date.now()) / 1000),
      ),
    );
  const player = await db
    .prepare(
      "SELECT * FROM players WHERE email = ? COLLATE NOCASE AND active = 1 AND (? IS NULL OR id = ?)",
    )
    .bind(email, id, id)
    .first<Player>();
  if (
    !player ||
    !(await passwordMatches(
      password,
      player.password_salt,
      player.password_hash,
    ))
  )
    throw new ApiError(400, "Incorrect email or password.");
  if (JSON.parse(player.data).mustChangePassword)
    return createPasswordChallenge(db, player);
  // Upgrade imported hashes after a successful login without invalidating an
  // intervening password reset. Existing sessions remain hashed in D1.
  if (!player.password_hash.startsWith("pbkdf2:")) {
    const salt = crypto.randomUUID(),
      upgraded = await passwordHash(password, salt);
    const updated = await db
      .prepare(
        "UPDATE players SET password_salt=?,password_hash=? WHERE id=? AND password_hash=? RETURNING id",
      )
      .bind(salt, upgraded, player.id, player.password_hash)
      .first();
    if (!updated)
      throw new ApiError(409, "Account credentials changed. Sign in again.");
    player.password_salt = salt;
    player.password_hash = upgraded;
  }
  const sessionToken = crypto.randomUUID() + crypto.randomUUID();
  const sessionWrite = await db.batch([
    db
      .prepare(
        "INSERT INTO sessions(token_hash, player_id, expires_at) SELECT ?,id,? FROM players WHERE id=? AND active=1 AND password_hash=?",
      )
      .bind(
        await digest(sessionToken),
        new Date(Date.now() + 30 * 86400000).toISOString(),
        player.id,
        player.password_hash,
      ),
    db
      .prepare("DELETE FROM login_attempts WHERE key = ? OR expires_at <= ?")
      .bind(key, now),
    db.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now),
  ]);
  if (sessionWrite[0].meta.changes !== 1)
    throw new ApiError(409, "Account credentials changed. Sign in again.");
  return {
    ok: true,
    mustChangePassword: false,
    sessionToken,
    ...(await signInRoster(db, sessionToken)),
  };
}
// The record and its change signal share the same authorization guard and
// transaction. changes() refers to the immediately preceding record write,
// so retries and conditional writes that lost a race cannot publish a change.
async function saveAndSignal(
  access: SessionAccess,
  tab: "journal" | "territories",
  write: D1PreparedStatement,
) {
  const [result] = await access.batch([
    write,
    access.db
      .prepare(
        "INSERT INTO revisions(character_id,tab,revision,updated_at) SELECT ?,?,1,? WHERE changes()>0 ON CONFLICT(character_id,tab) DO UPDATE SET revision=revision+1,updated_at=excluded.updated_at",
      )
      .bind(access.target.id, tab, new Date().toISOString()),
  ]);
  return result;
}
async function journalMutation(
  db: D1Database,
  access: SessionAccess,
  input: Data,
  action: string,
  char: string,
) {
  if (action === "journal.create") {
    const mutation = required(input.clientMutationId);
    const title = required(input.title, 160),
      notes = required(input.notes, 12000),
      category = text(input.category || "", 500);
    const owner = access.target;
    const id = crypto.randomUUID(),
      now = new Date().toISOString();
    const entry = {
      entryId: id,
      characterId: char,
      playerId: owner.player_id,
      title,
      category,
      notes,
      clientMutationId: mutation,
      createdAt: now,
      updatedAt: now,
    };
    await saveAndSignal(
      access,
      "journal",
      db
        .prepare(
          `INSERT INTO records(kind,id,character_id,mutation_id,updated_at,data) VALUES ('journal',?,?,?,?,?)
      ON CONFLICT(kind,character_id,mutation_id) WHERE mutation_id IS NOT NULL DO NOTHING`,
        )
        .bind(id, char, mutation, now, JSON.stringify(entry)),
    );
    const saved = await db
      .prepare(
        "SELECT data FROM records WHERE kind = 'journal' AND character_id = ? AND mutation_id = ?",
      )
      .bind(char, mutation)
      .first<{ data: string }>();
    const result = JSON.parse(saved!.data);
    if (result.deleted)
      throw new ApiError(
        409,
        "Conflict: this journal entry was deleted in the campaign.",
      );
    if (
      result.title !== title ||
      result.notes !== notes ||
      result.category !== category
    )
      throw new ApiError(
        409,
        "Conflict: this mutation ID was used for another change.",
      );
    return { ok: true, entry: result };
  }
  const id = required(input.entryId),
    expected = required(input.expectedUpdatedAt, 80);
  const row = await db
    .prepare(
      "SELECT data, updated_at FROM records WHERE kind = 'journal' AND id = ? AND character_id = ?",
    )
    .bind(id, char)
    .first<RecordRow>();
  if (!row || JSON.parse(row.data).deleted || row.updated_at !== expected)
    throw new ApiError(409, "Conflict: the journal changed in the campaign.");
  const updatedAt = nextVersion(row.updated_at);
  if (action === "journal.delete") {
    const result = await saveAndSignal(
      access,
      "journal",
      db
        .prepare(
          "UPDATE records SET data = json_set(data, '$.deleted', json('true'), '$.updatedAt', ?), updated_at = ? WHERE kind = 'journal' AND id = ? AND character_id = ? AND updated_at = ? AND COALESCE(json_extract(data, '$.deleted'),0) = 0",
        )
        .bind(updatedAt, updatedAt, id, char, expected),
    );
    if (!result.meta.changes)
      throw new ApiError(409, "Conflict: the journal changed in the campaign.");
    return { ok: true, deletedEntryId: id };
  }
  const entry = {
    ...JSON.parse(row.data),
    title: required(input.title, 160),
    category: text(input.category || "", 500),
    notes: required(input.notes, 12000),
    updatedAt,
  };
  const result = await saveAndSignal(
    access,
    "journal",
    db
      .prepare(
        "UPDATE records SET data = ?, updated_at = ? WHERE kind = 'journal' AND id = ? AND character_id = ? AND updated_at = ? AND COALESCE(json_extract(data, '$.deleted'),0) = 0",
      )
      .bind(JSON.stringify(entry), updatedAt, id, char, expected),
  );
  if (!result.meta.changes)
    throw new ApiError(409, "Conflict: the journal changed in the campaign.");
  return { ok: true, entry };
}
async function upsertHex(
  db: D1Database,
  access: SessionAccess,
  input: Data,
  char: string,
) {
  const territory = required(input.territoryId),
    hex = required(input.hexNumber, 40);
  const parent = await db
    .prepare(
      "SELECT id FROM territories WHERE id = ? AND character_id = ? AND active = 1",
    )
    .bind(territory, char)
    .first();
  if (!parent) throw new ApiError(400, "Territory not found.");
  await checkLinkedCells(db, territory, [hex]);
  if (input.revealOnly !== undefined && typeof input.revealOnly !== "boolean")
    throw new ApiError(400, "Invalid reveal mode.");
  const revealOnly =
    input.revealOnly === true ||
    (input.dmRevealed !== undefined &&
      input.title === undefined &&
      input.contents === undefined);
  if (
    (revealOnly || input.dmRevealed !== undefined) &&
    typeof input.dmRevealed !== "boolean"
  )
    throw new ApiError(400, "Invalid reveal flag.");
  const expected =
    input.expectedUpdatedAt === undefined
      ? ""
      : text(input.expectedUpdatedAt, 80);
  for (let attempt = 0; attempt < (revealOnly ? 3 : 1); attempt++) {
    const existing = await db
      .prepare(
        "SELECT id, data, updated_at FROM records WHERE kind = 'hex' AND territory_id = ? AND character_id = ? AND hex_key = ?",
      )
      .bind(territory, char, hexKey(hex))
      .first<RecordRow>();
    if (
      !revealOnly &&
      (existing ? existing.updated_at !== expected : !!expected)
    )
      throw new ApiError(
        409,
        "Conflict: the hex changed in the campaign. Load the latest hex before editing.",
      );
    if (
      revealOnly &&
      existing &&
      JSON.parse(existing.data).dmRevealed === input.dmRevealed
    )
      return { ok: true, hex: JSON.parse(existing.data) };
    const now = existing
      ? nextVersion(existing.updated_at)
      : new Date().toISOString();
    const patch: Data = { updatedAt: now };
    if (revealOnly) patch.dmRevealed = input.dmRevealed;
    else {
      patch.hexNumber = hex;
      patch.mapX = number(input.mapX, 0, 100);
      patch.mapY = number(input.mapY, 0, 100);
      for (const name of ["title", "contents"])
        if (input[name] !== undefined)
          patch[name] = text(input[name], name === "title" ? 160 : 12000);
      if (input.dmRevealed !== undefined) patch.dmRevealed = input.dmRevealed;
    }
    const base = {
      hexId: crypto.randomUUID(),
      characterId: char,
      territoryId: territory,
      hexNumber: hex,
      mapX: existing ? 0 : number(input.mapX, 0, 100),
      mapY: existing ? 0 : number(input.mapY, 0, 100),
      title: "",
      contents: "",
      dmRevealed: false,
      createdAt: now,
      ...patch,
    };
    // Conditional mutation protects edits. Reveal retries re-read versions and patch visibility only.
    const write = await saveAndSignal(
      access,
      "territories",
      db
        .prepare(
          `INSERT INTO records(kind,id,character_id,territory_id,hex_key,updated_at,data) VALUES ('hex',?,?,?,?,?,?)
      ON CONFLICT(territory_id,hex_key) WHERE kind = 'hex' DO UPDATE SET data = json_patch(records.data, ?), updated_at = excluded.updated_at
      WHERE records.updated_at = ? RETURNING data`,
        )
        .bind(
          base.hexId,
          char,
          territory,
          hexKey(hex),
          now,
          JSON.stringify(base),
          JSON.stringify(patch),
          existing?.updated_at ?? null,
        ),
    );
    const row = write.results[0] as { data: string } | undefined;
    if (row) return { ok: true, hex: JSON.parse(row.data) };
  }
  throw new ApiError(
    409,
    "Conflict: the hex changed in the campaign. Retry after checking the latest copy.",
  );
}

async function characterMutation(
  db: D1Database,
  access: SessionAccess,
  input: Data,
  action: string,
  databaseWallet: boolean,
) {
  if (action === "character.create" || action === "character.register")
    return registerCharacter(access, input);
  const id = required(input.characterId);

  const expectedVersion = number(
    input.expectedVersion,
    1,
    Number.MAX_SAFE_INTEGER,
  );
  if (!Number.isSafeInteger(expectedVersion))
    throw new ApiError(
      400,
      "Invalid character version. Refresh the roster before trying again.",
    );
  if (action === "character.delete") {
    const { name, availability } = await checkAvailability(access);
    if (availability.commitment)
      throw new ApiError(
        409,
        name +
          " has an active " +
          (availability.commitment.kind === "training"
            ? "training session"
            : "adventure") +
          ". Resolve it before deleting this character.",
      );
    // Initialize any legacy opening balance before testing the current totals.
    if (databaseWallet) await loadBook(access, false);
    const fundsGuard = databaseWallet
      ? ` AND NOT EXISTS(
      SELECT 1 FROM finance_accounts a JOIN account_totals t ON a.id=t.account_id
      WHERE (t.pp<>0 OR t.gp<>0 OR t.sp<>0 OR t.cp<>0) AND
      ((a.kind='character' AND a.entity_id=characters.id) OR
       (a.kind='territory' AND a.entity_id IN (SELECT id FROM territories WHERE character_id=characters.id AND active=1))))
      AND NOT EXISTS(SELECT 1 FROM current_obligations o JOIN finance_accounts a ON a.id IN(o.creditor,o.debtor)
        WHERE a.kind='character' AND a.entity_id=characters.id AND o.status IN ('pending','open'))`
      : "";
    // Retain related history and the account, but remove the character from active access.
    const result = await access.run(
      db
        .prepare(
          "UPDATE characters SET active = 0, version = version + 1, data = json_set(data,'$.active',json('false')) WHERE id = ? AND active = 1 AND version = ? AND NOT EXISTS(SELECT 1 FROM character_commitments WHERE character_id=characters.id AND released_at IS NULL)" +
            " AND NOT " +
            linkedSchedule("characters.id") +
            " AND NOT " +
            loadedWagon("characters.id") +
            fundsGuard,
        )
        .bind(id, expectedVersion),
    );
    if (!result.meta.changes)
      throw new ApiError(
        409,
        databaseWallet
          ? "Resolve pending requests, obligations and remaining funds before deleting this character. Unload any wagon cargo and ask the DM to check linked records."
          : "Refresh the roster and ask the DM to check linked records before deleting.",
      );
    return { ok: true, deletedCharacterId: id };
  }
  return updateIdentity(access, input, expectedVersion);
}
type BackupRow = {
  id: string;
  backed_up_at: string;
  data: string;
  payload_hash: string;
  sequence: number;
  base_backup_id: string | null;
};
async function walletBackup(
  db: D1Database,
  access: SessionAccess,
  input: Data,
  action: string,
  char: string,
) {
  const { player } = access;
  if (action === "wallet.backup.load") {
    const row = await db
      .prepare(
        "SELECT id,backed_up_at,data FROM wallet_backups WHERE character_id = ? ORDER BY sequence DESC LIMIT 1",
      )
      .bind(char)
      .first<BackupRow>();
    if (!row)
      throw new ApiError(404, "No wallet backup exists for this character.");
    const payload = JSON.parse(row.data);
    validateWalletBackupFields(
      payload.transactions,
      payload.recurringExpenses,
      char,
    );
    return {
      ok: true,
      characterId: char,
      backupId: row.id,
      backedUpAt: row.backed_up_at,
      transactions: payload.transactions,
      recurringExpenses: payload.recurringExpenses,
    };
  }
  const mutationId = required(input.clientMutationId);
  const expectedBackupId = text(input.expectedBackupId);
  try {
    validateWalletBackupFields(
      input.transactions,
      input.recurringExpenses,
      char,
    );
  } catch (error) {
    if (!(error instanceof RecordFieldError)) throw error;
    throw new ApiError(
      400,
      `Wallet backup ${error.path}: expected ${error.expected}. The saved backup was kept.`,
    );
  }
  const payload = canonicalJSON({
    transactions: input.transactions,
    recurringExpenses: input.recurringExpenses,
  });
  const hash = await digest(payload),
    now = new Date().toISOString(),
    id = crypto.randomUUID();
  await access.run(
    db
      .prepare(
        `INSERT INTO wallet_backups(id,character_id,player_id,mutation_id,payload_hash,backed_up_at,data,base_backup_id)
    SELECT ?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM characters WHERE id = ? AND active = 1)
      AND COALESCE((SELECT id FROM wallet_backups WHERE character_id = ? ORDER BY sequence DESC LIMIT 1),'') = ?
    ON CONFLICT(character_id,player_id,mutation_id) DO NOTHING`,
      )
      .bind(
        id,
        char,
        player.id,
        mutationId,
        hash,
        now,
        payload,
        expectedBackupId,
        char,
        char,
        expectedBackupId,
      ),
  );
  const saved = await db
    .prepare(
      "SELECT id,backed_up_at,payload_hash,sequence,base_backup_id FROM wallet_backups WHERE character_id = ? AND player_id = ? AND mutation_id = ?",
    )
    .bind(char, player.id, mutationId)
    .first<BackupRow>();
  if (!saved)
    throw new ApiError(
      409,
      "Conflict: a newer campaign wallet backup exists or this character is no longer available. Your local wallet was kept. Review the campaign backup before replacing it.",
    );
  if (saved.payload_hash !== hash || saved.base_backup_id !== expectedBackupId)
    throw new ApiError(
      409,
      "Conflict: this backup request ID was already used for a different ledger. Your saved backup was kept.",
    );
  const latest = await db
    .prepare(
      "SELECT id FROM wallet_backups WHERE character_id = ? ORDER BY sequence DESC LIMIT 1",
    )
    .bind(char)
    .first<{ id: string }>();
  return {
    ok: true,
    characterId: char,
    backupId: saved.id,
    isLatest: latest?.id === saved.id,
    backedUpAt: saved.backed_up_at,
    transactionCount: input.transactions.length,
    recurringExpenseCount: input.recurringExpenses.length,
  };
}
const legacyWalletActions = new Set<ApiAction>([
  "transaction.create",
  "transaction.delete",
  "recurring.create",
  "recurring.update",
  "recurring.cancel",
  "wallet.backup.save",
  "wallet.backup.load",
  "wallet",
]);
async function dispatch(
  request: Request,
  env: Env,
  input: Data,
  action: ApiAction,
  versioned: boolean,
) {
  const db = env.DB,
    read = request.method === "GET";
  if (!requiresSession(action, request.method, input.sessionToken)) {
    if (read && action === "health")
      return {
        ok: true,
        service: "Campaign Manager D1",
        stage: "migration",
      };
    if (read && action === "club.schedule.list") return listClubGames(db);
    // D1 uses email login. Keep the historical response shape without
    // disclosing active accounts to an anonymous caller.
    if (read && action === "auth.options") return { ok: true, players: [] };
    if (
      !read &&
      ["guest.schedule.signup", "guest.schedule.withdraw"].includes(action)
    )
      return guestScheduleAction(
        db,
        action,
        input,
        request.headers.get("CF-Connecting-IP") || "local",
      );
    if (!read && action === "auth.login")
      return login(
        db,
        input,
        request.headers.get("CF-Connecting-IP") || "local",
      );
    if (!read && action === "auth.logout") {
      if (typeof input.sessionToken === "string")
        await db
          .prepare("DELETE FROM sessions WHERE token_hash = ?")
          .bind(await digest(input.sessionToken))
          .run();
      return { ok: true };
    }
    if (
      !read &&
      [
        "auth.register",
        "auth.password.change",
        "auth.recovery.question",
        "auth.recovery.reset",
      ].includes(action)
    ) {
      const result = await accountAction(
        env,
        input,
        action,
        request.headers.get("CF-Connecting-IP") || "local",
      );
      if (action === "auth.password.change") {
        return {
          ok: true,
          sessionToken: result.sessionToken,
          ...(await signInRoster(db, result.sessionToken)),
        };
      }
      return result;
    }
    throw new ApiError(400, "Unknown public operation.");
  }
  const player = await authenticated(
    db,
    input.sessionToken,
    action !== "backend.status",
  );
  if (env.DATABASE_WALLET === "true" && legacyWalletActions.has(action))
    throw new ApiError(
      409,
      "This wallet now uses the database ledger. Reload the app.",
    );
  const access = await authorize(db, player, action, input);
  const result = await dispatchSession(
    request,
    env,
    input,
    action,
    versioned,
    access,
  );
  return access.confirm(result);
}
async function dispatchSession(
  request: Request,
  env: Env,
  input: Data,
  action: ApiAction,
  versioned: boolean,
  access: SessionAccess,
) {
  const { player, sessionHash } = access;
  if (action.startsWith("mail.")) {
    if (!versioned) checkInput(action, input);
    return mailAction(access, input, env);
  }
  if (action === "recovery.check") return checkRecovery(access, input);
  if (action === "decisions.list") return decisions(access, input);
  if (action.startsWith("adventure.")) return adventureAction(access, input);
  if (action.startsWith("diplomacy.")) return diplomacyAction(access, input);
  if (action === "loyalty.read" || action === "loyalty.save")
    return loyaltyAction(access, input);
  if (action.startsWith("drafts.")) return manageDraft(access, input);
  if (action === "chronicle.bot" || action === "chronicle.delegate")
    return administerBot(access, input, env);
  if (
    action === "chronicle.list" ||
    action === "chronicle.save" ||
    action === "chronicle.targets"
  )
    return chronicle(access, input);
  if (action === "dates.travel" || action === "dates.travel.preview")
    return overseeTravel(access, input);
  if (action === "dates.list" || action === "dates.reminder")
    return upcomingDates(access, input);
  if (action === "roster.list" || action === "roster.change")
    return administerRoster(access, input);
  if (action === "events.list" || action === "events.change")
    return events(access, input);
  if (
    action === "rulings.list" ||
    action === "rulings.save" ||
    action === "rulings.preview"
  )
    return rulings(access, input);
  if (action === "character.availability") return checkAvailability(access);
  if (
    action === "world.legacy" ||
    action === "world.holdings" ||
    action === "world.holding" ||
    action === "world.holdingReview" ||
    action === "world.economy" ||
    action === "world.control" ||
    action === "world.controlPreview" ||
    action === "world.property" ||
    action === "world.order" ||
    action === "world.linkTerritory" ||
    action === "world.legacyReport"
  ) {
    if (!versioned) checkInput(action, input);
    return legacyAction(access, input);
  }
  if (action === "world.stable" || action === "world.boardMount") {
    if (!versioned) checkInput(action, input);
    if (env.DATABASE_WALLET !== "true")
      throw new ApiError(409, "Stabling requires a database wallet.");
    return stable(access, input);
  }
  if (action === "world.travelCare") {
    if (!versioned) checkInput(action, input);
    return travelCare(access, input);
  }
  if (
    [
      "world.hospitalityRates",
      "world.hospitalitySave",
      "world.menu",
      "world.serviceOrder",
    ].includes(action)
  ) {
    if (!versioned) checkInput(action, input);
    if (
      env.DATABASE_WALLET !== "true" &&
      (action === "world.menu" || action === "world.serviceOrder")
    )
      throw new ApiError(409, "Purchases require a database wallet.");
    return hospitality(access, input);
  }
  if (
    action === "world.moneychanger" ||
    action === "world.changeCoins" ||
    action === "world.exchangeRate" ||
    action === "world.exchangeSave"
  ) {
    if (!versioned) checkInput(action, input);
    if (
      env.DATABASE_WALLET !== "true" &&
      (action === "world.moneychanger" || action === "world.changeCoins")
    )
      throw new ApiError(409, "Moneychangers require a database wallet.");
    return moneychanger(access, input);
  }
  if (
    action === "world.temple" ||
    action === "world.templeOrder" ||
    action === "world.templeHistory"
  ) {
    if (!versioned) checkInput(action, input);
    if (env.DATABASE_WALLET !== "true" && action !== "world.templeHistory")
      throw new ApiError(409, "Temple payments require a database wallet.");
    return templeAction(access, input);
  }
  if (action === "world.circles" || action === "world.circle") {
    if (!versioned) checkInput(action, input);
    if (env.DATABASE_WALLET !== "true")
      throw new ApiError(409, "Circle travel requires a database wallet.");
    return circleAction(access, input);
  }
  if (
    action === "world.resale" ||
    action === "world.sellQuote" ||
    action === "world.sell" ||
    action === "world.resaleRates" ||
    action === "world.resaleSave"
  ) {
    if (!versioned) checkInput(action, input);
    if (
      env.DATABASE_WALLET !== "true" &&
      action !== "world.resaleRates" &&
      action !== "world.resaleSave"
    )
      throw new ApiError(409, "Sales require a database wallet.");
    return resale(access, input);
  }
  if (
    action === "world.shop" ||
    action === "world.quote" ||
    action === "world.purchase"
  ) {
    if (env.DATABASE_WALLET !== "true")
      throw new ApiError(409, "Purchases require a database wallet.");
    if (!versioned) checkInput(action, input);
    return provisioner(access, input);
  }
  if (action === "world.settlement") {
    if (!versioned) checkInput(action, input);
    return openSettlement(access, input);
  }
  if (action.startsWith("encounter.")) {
    if (!versioned) checkInput(action, input);
    return encounterAction(access, input);
  }
  if (
    action === "world.grantHex" ||
    action.startsWith("business.") ||
    action === "chat.properties" ||
    action === "chat.grant" ||
    action === "chat.grantPreview"
  ) {
    if (!versioned) checkInput(action, input);
    return enterprise(access, input);
  }
  if (action.startsWith("chat.")) {
    if (!versioned) checkInput(action, input);
    return dialogue(access, input);
  }
  if (action === "world.sites" || action === "world.site.save") {
    if (!versioned) checkInput(action, input);
    return directoryAction(access, input);
  }
  if (
    action === "world.maps" ||
    action === "world.editor" ||
    action === "world.editor.change" ||
    action === "world.editor.preview"
  ) {
    if (!versioned) checkInput(action, input);
    return editorAction(access, input);
  }
  if (
    action === "world.knowledge" ||
    action === "world.discoveries" ||
    action === "world.explore" ||
    action === "world.local" ||
    action === "world.fact" ||
    action === "world.visibility" ||
    action === "world.report" ||
    action === "world.scout"
  ) {
    if (!versioned) checkInput(action, input);
    return knowledgeAction(access, input);
  }
  if (
    action === "world.location" ||
    action === "world.pace" ||
    action === "world.route" ||
    action === "world.ship" ||
    action === "world.water" ||
    action === "world.water.save" ||
    action === "world.walk" ||
    action === "world.party" ||
    action === "world.transport" ||
    action === "world.transport.change" ||
    action === "world.party.change" ||
    action === "world.move" ||
    action === "world.tabletop"
  ) {
    if (!versioned) checkInput(action, input);
    return locationAction(access, input);
  }
  if (action === "character.overview")
    return characterOverview(access, input.characterIds, true);
  if (action === "sheet.inbox")
    return inbox(
      env.DB,
      input,
      configured(env) && (await connection(env.DB, env)).granted,
    );
  if (action === "conditions.read" || action === "conditions.change")
    return conditionsAction(access, input);
  if (action === "progress.read" || action === "progress.change")
    return progressAction(access, input);
  if (action === "magic.read" || action === "magic.change")
    return magicAction(access, input);
  if (action === "gear.storage" || action === "gear.moveCoins") {
    if (env.DATABASE_WALLET !== "true")
      throw new ApiError(409, "Storage requires a database wallet.");
    if (!versioned) checkInput(action, input);
    return coinStorage(access, input);
  }
  if (action === "gear.read" || action === "gear.change")
    return gearAction(access, input);
  if (
    action === "sheet.read" ||
    action === "sheet.update" ||
    action === "sheet.review"
  )
    return sheetAction(access, input);
  const db = env.DB,
    read = request.method === "GET";
  if (read && action === "auth.options") {
    const roster = await account(db, player);
    return {
      ok: true,
      players: (player.role === "dm"
        ? roster.players
        : [roster.currentPlayer]
      ).map(({ playerId, displayName }) => ({ playerId, displayName })),
    };
  }
  if (env.DATABASE_WALLET === "true") {
    if (!read && action === "finance.wallets") {
      return walletOverview(db, input.characterId);
    }
    if (
      !read &&
      (action === "finance.obligations" ||
        action === "finance.adjustTreasury" ||
        action === "finance.obligation" ||
        action === "finance.transfer" ||
        action === "finance.recipients" ||
        action === "finance.recipient" ||
        action === "finance.treasuryHistory" ||
        action === "finance.access" ||
        action === "finance.history" ||
        action === "finance.read" ||
        action === "finance.open" ||
        action === "finance.snapshot" ||
        action === "finance.post")
    ) {
      const { sessionToken, accessKey, ...payload } = input;
      try {
        return await finance(
          access,
          input,
          await digest(canonicalJSON(payload)),
          versioned,
        );
      } catch (error) {
        if (error instanceof RecordFieldError)
          throw new ApiError(
            400,
            `Invalid wallet data at ${error.path}. Expected ${error.expected}.`,
          );
        throw error;
      }
    }
  }
  if (
    !read &&
    [
      "site.guestKeys.list",
      "site.guestKeys.create",
      "site.guestKeys.revoke",
      "site.guestKeys.updateName",
    ].includes(action)
  )
    return guestKeysAction(db, access, action, input);
  if (!read && action.startsWith("club.schedule."))
    return clubScheduleAction(db, access, action, input);
  if (!read && action === "auth.profile.update") {
    const displayName = required(input.displayName, 80);
    if (
      input.lastName !== undefined &&
      (typeof input.lastName !== "string" || input.lastName.trim().length > 80)
    )
      throw new ApiError(400, "Enter a valid last name.");
    const lastName =
      typeof input.lastName === "string" ? input.lastName.trim() : null;
    const email = required(input.email, 254).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      throw new ApiError(400, "Enter a valid email address.");
    if (
      typeof input.currentPassword !== "string" ||
      !input.currentPassword ||
      input.currentPassword.length > 1024
    )
      throw new ApiError(400, "Enter your current password.");
    const password = input.currentPassword;
    await authRateLimit(
      db,
      request.headers.get("CF-Connecting-IP") || "local",
      "auth.profile.update:" + player.id,
    );
    if (
      !(await passwordMatches(
        password,
        player.password_salt,
        player.password_hash,
      ))
    )
      throw new ApiError(400, "Current password is incorrect.");
    try {
      const result = await access.run(
        db
          .prepare(
            "UPDATE players SET email=?, data=json_set(data, '$.email', ?, '$.displayName', ?, '$.lastName', COALESCE(?, json_extract(data, '$.lastName'), '')) WHERE id=? AND active=1 AND password_hash=?",
          )
          .bind(
            email,
            email,
            displayName,
            lastName,
            player.id,
            player.password_hash,
          ),
      );
      if (!result.meta.changes)
        throw new ApiError(401, "Your session has expired. Sign in again.");
    } catch (error) {
      if (
        await db
          .prepare(
            "SELECT id FROM players WHERE email=? COLLATE NOCASE AND id<>?",
          )
          .bind(email, player.id)
          .first()
      )
        throw new ApiError(409, "That email is already registered.");
      throw error;
    }
    return {
      ok: true,
      currentPlayer: {
        displayName,
        lastName:
          lastName ??
          (typeof JSON.parse(player.data).lastName === "string"
            ? JSON.parse(player.data).lastName
            : ""),
        email,
        isSiteAdmin: player.site_admin === 1,
        isReferee: player.is_referee === 1,
      },
    };
  }
  if (!read && action === "auth.session") {
    return {
      ok: true,
      currentPlayer: currentPlayer(player),
    };
  }
  if (
    !read &&
    [
      "site.keys.list",
      "site.keys.create",
      "site.keys.revoke",
      "site.keys.delete",
    ].includes(action)
  )
    return setupKeysAction(db, access, action, input);
  if (!read && ["site.users.list", "site.users.update"].includes(action))
    return siteUsersAction(db, access, action, input);
  if (!read && documentActions.has(action))
    return documentAction(db, access, input, action);
  if (!read && action === "site.admin.check") {
    return { ok: true };
  }
  if (read && action === "backend.status") {
    return backendStatus(db);
  }
  if (!read && adminActions.has(action)) {
    const result = await adminAction(db, input, action, access);
    if (result.playerRow)
      return { ok: true, player: publicPlayer(result.playerRow as Player) };
    if (result.characterRow)
      return {
        ok: true,
        character: publicCharacter(result.characterRow as any, true),
      };
    return result;
  }
  if (!read && mediaActions.has(action)) {
    const char = required(input.characterId);

    const result = await mediaAction(
      request,
      env,
      access,
      {
        ...publicPlayer(player),
        ownerId: access.target.player_id,
        sessionHash,
      },
      input,
      action,
    );
    if (result.character) {
      const row = await db
        .prepare(
          "SELECT id,player_id,data,version,EXISTS(SELECT 1 FROM discord_webhooks w WHERE w.player_id=characters.player_id) AS webhook_configured FROM characters WHERE id=?",
        )
        .bind(char)
        .first<{ data: string; version: number }>();
      result.character = publicCharacter(row!, player.role === "dm");
    }
    return visibleGameResult(result, player.role === "dm");
  }
  if (!read && action === "journal.discord.send") {
    const ids = await queueJournal(db, access, input);
    for (const id of ids) await deliverNotifications(db, undefined, id);
    const sent = await db
      .prepare(
        "SELECT count(*) AS n FROM notification_outbox WHERE id IN(SELECT value FROM json_each(?)) AND status='sent'",
      )
      .bind(JSON.stringify(ids))
      .first<{ n: number }>();
    if (sent?.n !== ids.length)
      throw new ApiError(
        503,
        "The Discord message is queued but delivery is not confirmed. Try again later.",
      );
    return { ok: true, messagesSent: ids.length };
  }
  if (!read && migratedGameActions.has(action)) {
    const result = await gameMutation(
      access,
      {
        databaseWallet: env.DATABASE_WALLET === "true",
        ...publicPlayer(player),
        ownerId: access.target.player_id,
        sessionHash,
      },
      input,
      action,
    );
    return result;
  }
  if (
    !read &&
    [
      "character.create",
      "character.register",
      "character.update",
      "character.delete",
    ].includes(action)
  )
    return characterMutation(
      db,
      access,
      input,
      action,
      env.DATABASE_WALLET === "true",
    );
  if (read && action === "world.atlas") return publicAtlas(db);
  if (read && action === "world.calendar")
    return { ok: true, ...(await readWorldCalendar(db)) };
  if (read && ["account-roster", "player-roster"].includes(action))
    return { ok: true, ...(await account(db, player)) };
  if (read && action === "bootstrap") {
    const roster = await account(db, player);
    const char = input.characterId || roster.characters[0]?.characterId || "";
    if (char && !access.character)
      access.character = await characterAccess(db, player, char);
    const [money, territory, journal, settings] = await Promise.all([
      env.DATABASE_WALLET === "true"
        ? {
            balance: { pp: 0, gp: 0, sp: 0, cp: 0 },
            transactions: [],
            recurringExpenses: [],
          }
        : wallet(db, char),
      territoryStatus(db, player, char),
      records(db, "journal", char),
      all<{ key: string; value: string }>(
        db,
        "SELECT key,value FROM settings WHERE key IN ('campaignName','coinWeightPerPound')",
      ),
    ]);
    const config = Object.fromEntries(
      settings.map((row) => [row.key, row.value]),
    );
    return {
      ok: true,
      ...roster,
      selectedCharacterId: char,
      ...money,
      ...territory,
      journal,
      campaignTimeZone: campaignZone,
      campaignName: config.campaignName || "Campaign Manager",
      coinWeightPerPound: Number(config.coinWeightPerPound) || 10,
      discordWebhookConfigured: !!player.webhook_configured,
      permissions: campaignPermissions(publicPlayer(player)),
    };
  }
  const supported = read
    ? [
        "journal-status",
        "retainer-status",
        "territory-status",
        "wallet",
        "sync-revisions",
      ]
    : [
        "journal.create",
        "journal.update",
        "journal.delete",
        "territory.hex.upsert",
        "tab.push",
        "wallet.backup.save",
        "wallet.backup.load",
      ];
  if (!supported.includes(action))
    throw new ApiError(400, "Unknown campaign operation.");
  const char = required(input.characterId);

  if (read) {
    if (action === "journal-status")
      return {
        ok: true,
        characterId: char,
        journal: await records(db, "journal", char),
      };
    if (action === "retainer-status")
      return {
        ok: true,
        characterId: char,
        retainers: await retainers(db, char),
      };
    if (action === "territory-status")
      return {
        ok: true,
        characterId: char,
        ...(await territoryStatus(db, player, char)),
      };
    if (action === "wallet")
      return { ok: true, characterId: char, ...(await wallet(db, char)) };
    if (action === "sync-revisions")
      return {
        ok: true,
        characterId: char,
        revisions: await revision(db, char),
      };
  } else {
    if (["wallet.backup.save", "wallet.backup.load"].includes(action))
      return walletBackup(db, access, input, action, char);
    if (["journal.create", "journal.update", "journal.delete"].includes(action))
      return journalMutation(db, access, input, action, char);
    if (action === "territory.hex.upsert")
      return upsertHex(db, access, input, char);
    if (action === "tab.push") {
      if (!tabs.includes(input.tab)) throw new ApiError(400, "Unknown tab.");
      const updatedAt = new Date().toISOString();
      const row = await access.first<{ revision: number }>(
        db
          .prepare(
            `INSERT INTO revisions(character_id,tab,revision,updated_at) VALUES (?,?,1,?)
        ON CONFLICT(character_id,tab) DO UPDATE SET revision = revision+1, updated_at = excluded.updated_at RETURNING revision`,
          )
          .bind(char, input.tab, updatedAt),
      );
      return {
        ok: true,
        characterId: char,
        tab: input.tab,
        revision: row!.revision,
        updatedAt,
      };
    }
  }
  throw new ApiError(400, "Unknown campaign operation.");
}
function failureMetadata(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  const failure = /no such table|no such column|schema/i.test(message)
    ? "database_schema"
    : /constraint|foreign key|unique/i.test(message)
      ? "database_constraint"
      : /limit|quota|too many/i.test(message)
        ? "database_limit"
        : /D1|database|SQLITE/i.test(message)
          ? "database_error"
          : "internal_error";
  const table = /no such table:\s*([a-z_]+)/i.exec(message)?.[1];
  const resource =
    table &&
    [
      "players",
      "characters",
      "territories",
      "records",
      "revisions",
      "sessions",
      "settings",
      "migration_archive",
      "login_attempts",
      "wallet_backups",
    ].includes(table)
      ? table
      : undefined;
  return { failure, ...(resource ? { resource } : {}) };
}
function queryHasSessionToken(url: URL) {
  for (const key of url.searchParams.keys())
    if (key.toLowerCase() === "sessiontoken") return true;
  return false;
}
function bearerSessionToken(request: Request) {
  const header = request.headers.get("Authorization") ?? "";
  const match = /^Bearer ([^\s]+)$/i.exec(header.trim());
  return match?.[1];
}
function applyBearerSession(request: Request, input: Data) {
  const token = bearerSessionToken(request);
  if (token) input.sessionToken = token;
}
export default {
  async scheduled(
    _event: ScheduledController,
    env: Env,
    _ctx?: ExecutionContext,
  ) {
    await runScheduled(env.DB, undefined, env);
  },
  async fetch(
    request: Request,
    env: Env,
    ctx?: ExecutionContext,
  ): Promise<Response> {
    const requestId = crypto.randomUUID();
    let action = "unknown";
    const origin = request.headers.get("Origin");
    const allowed = (env.ALLOWED_ORIGINS || "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    const headers = new Headers({
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      Vary: "Origin",
      "X-Request-ID": requestId,
    });
    if (origin && allowed.includes(origin)) {
      headers.set("Access-Control-Allow-Origin", origin);
      headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      headers.set(
        "Access-Control-Allow-Headers",
        `Content-Type, Authorization, ${versionHeader}`,
      );
      headers.set(
        "Access-Control-Expose-Headers",
        `X-Request-ID, X-Campaign-Time, Retry-After, ${versionHeader}, ${actionHeader}`,
      );
    }
    try {
      if (origin && !allowed.includes(origin))
        throw new ApiError(403, "Origin is not allowed.");
      const url = new URL(request.url);
      if (queryHasSessionToken(url))
        throw new ApiError(
          400,
          "Session tokens must not be sent in the URL. Use the Authorization header.",
        );
      const isBot = url.pathname.startsWith("/campaign-bot/");
      if (isBot) {
        action = "campaign-bot";
        if (origin !== null || url.search)
          throw new ApiError(403, "Bot authorization required.");
        if (request.method !== "POST") {
          headers.set("Allow", "POST");
          throw new ApiError(405, "Method not allowed.");
        }
        if (!configured(env))
          throw new ApiError(503, "Campaign Bot is disabled.");
        if (
          !equal(
            request.headers.get("Authorization") ?? "",
            "Bearer " + env.CAMPAIGN_BOT_KEY,
          )
        )
          throw new ApiError(403, "Bot authorization required.");
      }
      if (request.method === "OPTIONS")
        return new Response(null, { status: 204, headers });
      const mediaPath = /^\/files\/([a-f0-9-]{36})$/.exec(url.pathname);
      if (request.method === "GET" && mediaPath) {
        const response = await serveMedia(request, env, mediaPath[1]);
        for (const [name, value] of headers)
          if (
            name.startsWith("access-control-") ||
            name === "vary" ||
            name === "x-request-id"
          )
            response.headers.set(name, value);
        return response;
      }
      if (!["GET", "POST"].includes(request.method))
        throw new ApiError(405, "Method not allowed.");
      headers.set(versionHeader, apiVersion);
      const versioned = isVersioned(request);
      let input: Data;
      if (request.method === "GET")
        input = Object.fromEntries(new URL(request.url).searchParams);
      else {
        // Enforce a limit while streaming, including requests without Content-Length.
        const reader = request.body?.getReader();
        if (!reader) throw new ApiError(400, "Missing JSON request.");
        const chunks: Uint8Array[] = [];
        let size = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > (isBot ? 64 * 1024 : 8 * 1024 * 1024)) {
            await reader.cancel();
            throw new ApiError(413, "Request too large.");
          }
          chunks.push(value);
        }
        const buffer = new Uint8Array(size);
        let offset = 0;
        for (const chunk of chunks) {
          buffer.set(chunk, offset);
          offset += chunk.length;
        }
        try {
          input = JSON.parse(new TextDecoder().decode(buffer));
        } catch {
          throw new ApiError(400, "Invalid JSON request.");
        }
        if (!input || typeof input !== "object" || Array.isArray(input))
          throw new ApiError(400, "Invalid JSON request.");
      }
      if (!isBot) applyBearerSession(request, input);
      if (isBot) {
        return await campaignBot(
          env.DB,
          env,
          url.pathname,
          input,
          headers,
          request.headers.get("MCP-Protocol-Version"),
          request.headers.get("X-Campaign-Proof"),
        );
      }
      const operation = requestAction(request, input);
      action = operation;
      headers.set(actionHeader, operation);
      if (
        versioned &&
        !(env.DATABASE_WALLET === "true" && legacyWalletActions.has(operation))
      )
        checkInput(operation, input);
      const data = await dispatch(request, env, input, operation, versioned);
      if (
        ctx &&
        env.CAMPAIGN_BOT_CALLER &&
        canWake(env) &&
        ((operation === "chat.send" &&
          ["say", "request", "reopen"].includes(input.kind)) ||
          (operation === "world.order" &&
            input.order?.op === "create" &&
            input.order.kind === "custom") ||
          (["mail.send", "mail.reply"].includes(operation) &&
            !input.releaseMs &&
            !(data as { arrival?: number }).arrival))
      ) {
        // A committed message never depends on an external service. The
        // scheduled monitor recovers a missed or interrupted wake-up.
        ctx.waitUntil(monitorBot(env.DB, env).catch(() => undefined));
      }
      headers.set("X-Campaign-Time", new Date().toISOString());
      return new Response(JSON.stringify(data), { headers });
    } catch (error) {
      const known = error instanceof ApiError;
      if (!known)
        console.error("campaign_request_failed", {
          requestId,
          action,
          ...failureMetadata(error),
        });
      if (known && error.retryAfterSeconds !== undefined)
        headers.set("Retry-After", String(error.retryAfterSeconds));
      return new Response(
        JSON.stringify({
          ok: false,
          code: known
            ? (error.code ?? failureCode(error.status))
            : "internal_error",
          requestId,
          error: known
            ? error.message
            : `The campaign service could not complete the request. Reference: ${requestId}.`,
        } satisfies ApiFailure),
        { status: known ? error.status : 500, headers },
      );
    }
  },
};
