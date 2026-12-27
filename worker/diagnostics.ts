import type { BackendStatus, Diagnostics } from "../shared/backendStatus";
import { populationBoundary } from "./scheduled";
import { campaignZone } from "../shared/worldClock";
import { developments } from "./projectDates";
import { digest } from "./permissions";
import manifest from "./schemaManifest.json";
import { schemaText } from "./schemaText";

export const expectedMigrations = manifest.migrations;

export async function schemaReadiness(
  db: D1Database,
): Promise<BackendStatus["schema"]> {
  const definitions = await db
    .prepare(
      "SELECT type,name,sql FROM sqlite_master WHERE sql IS NOT NULL AND type IN ('table','view','index','trigger')",
    )
    .all<{ type: string; name: string; sql: string }>();
  const actual = new Map(
    definitions.results.map((row) => [row.type + ":" + row.name, row.sql]),
  );
  const missing: string[] = [],
    changed: string[] = [];
  const expected = Object.entries(manifest.objects);
  for (const [key, hash] of expected) {
    const sql = actual.get(key),
      name = key.slice(key.indexOf(":") + 1);
    if (!sql) missing.push(name);
    else if ((await digest(schemaText(sql))) !== hash) changed.push(name);
  }
  // The emulator's migration history is optional on restored databases.
  // Never echo unexpected names, SQL text, or migration contents.
  let appliedMigrations: string[] | null = null,
    unknownMigrations = 0;
  if (actual.has("table:d1_migrations")) {
    const columns = await db
      .prepare("PRAGMA table_info(d1_migrations)")
      .all<{ name: string }>();
    if (!columns.results.some((c) => c.name === "name")) {
      missing.push("d1_migrations.name");
      appliedMigrations = [];
    } else {
      const rows = await db
        .prepare("SELECT name FROM d1_migrations")
        .all<{ name: string }>();
      const names = new Set(rows.results.map((row) => row.name));
      appliedMigrations = expectedMigrations.filter((name) => names.has(name));
      unknownMigrations = rows.results.length - appliedMigrations.length;
    }
  }
  const pendingMigrations = appliedMigrations
    ? expectedMigrations.filter((name) => !appliedMigrations.includes(name))
    : [];
  return {
    ready:
      !missing.length &&
      !changed.length &&
      !pendingMigrations.length &&
      !unknownMigrations,
    requiredObjects: expected.length,
    migrationCount: expectedMigrations.length,
    missing,
    changed,
    appliedMigrations,
    pendingMigrations,
    unknownMigrations,
  };
}

export function safeDate(raw: unknown) {
  if (
    typeof raw !== "string" ||
    !/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)?$/.test(
      raw,
    )
  )
    return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

// A settings row is not an API response. Only release recognized fields.
function projectHeartbeat(value?: string, characterId?: string | null) {
  type Heartbeat = NonNullable<BackendStatus["scheduler"]>;
  const empty: Heartbeat = {
    lastStartedAt: null,
    lastFinishedAt: null,
    lastSucceededAt: null,
    outcome: null,
    failureCount: 0,
    lastFailureCharacterId: null,
    lastFailureCategory: null,
  };
  if (value === undefined) return { scheduler: empty, invalidHeartbeat: false };
  try {
    const raw = JSON.parse(value);
    const outcome = raw.outcome;
    if (
      ["running", "ok", "partial", "failed"].includes(outcome) &&
      safeDate(raw.lastStartedAt) &&
      (outcome === "running" || safeDate(raw.lastFinishedAt)) &&
      Number.isSafeInteger(raw.failureCount) &&
      raw.failureCount >= 0
    ) {
      const scheduler: Heartbeat = {
        lastStartedAt: safeDate(raw.lastStartedAt),
        lastFinishedAt: safeDate(raw.lastFinishedAt),
        lastSucceededAt: safeDate(raw.lastSucceededAt),
        outcome,
        failureCount: raw.failureCount,
        lastFailureCharacterId: characterId ?? null,
        lastFailureCategory: ["conflict", "processing_error"].includes(
          raw.lastFailureCategory,
        )
          ? raw.lastFailureCategory
          : null,
      };
      return { scheduler, invalidHeartbeat: false };
    }
  } catch {
    /* Report a damaged heartbeat independently of schema health. */
  }
  return { scheduler: empty, invalidHeartbeat: true };
}

// Deadline and checkpoint counts use the same eligibility and campaign
// calendar as the scheduled handler. Never select a gameplay payload.
export async function jobDiagnostics(db: D1Database, checkedAt: string) {
  const row = await db
    .prepare(
      `SELECT s.value AS heartbeat,c.id
    FROM (SELECT 1) LEFT JOIN settings s ON s.key='backend.scheduler'
    LEFT JOIN characters c ON c.id=CASE WHEN json_valid(s.value) THEN json_extract(s.value,'$.lastFailureCharacterId') END`,
    )
    .first<{
      heartbeat: string | null;
      id: string | null;
    }>();
  const { scheduler, invalidHeartbeat } = projectHeartbeat(
    row?.heartbeat ?? undefined,
    row?.id,
  );
  const { through, day } = populationBoundary(
    new Date(checkedAt),
    campaignZone,
  );
  const counts = await db
    .prepare(
      `SELECT count(*) AS activeCharacters,
     count(f.value) AS retrying,count(*) FILTER (WHERE f.value='conflict') AS conflicts,
     count(*) FILTER (WHERE m.value<?) AS populationDue
    FROM characters c JOIN players p ON c.player_id=p.id
    LEFT JOIN settings f ON f.key='jobs.failure.'||c.id
    LEFT JOIN settings m ON m.key='jobs.population.'||c.id
    WHERE c.active=1 AND p.active=1`,
    )
    .bind(through)
    .first<{
      activeCharacters: number;
      retrying: number;
      conflicts: number;
      populationDue: number;
    }>();
  const deadlines = await db
    .prepare(
      `WITH development AS (${developments}), work AS (
    SELECT r.kind,r.data d FROM records r JOIN characters c ON c.id=r.character_id
    JOIN players p ON c.player_id=p.id WHERE c.active=1 AND p.active=1 AND r.kind IN ('scouting','custom')
  ), dates(kind,deadline) AS (
    SELECT 'scouting',json_extract(d,'$.completesAt') FROM work WHERE kind='scouting' AND coalesce(json_extract(d,'$.status'),'active')='active'
    UNION ALL SELECT 'custom', CASE WHEN json_extract(d,'$.status')='active' THEN json_extract(d,'$.completesAt')
      ELSE coalesce(nullif(json_extract(d,'$.startsAt'),''),CASE WHEN json_extract(d,'$.startDate')<=? THEN ? ELSE json_extract(d,'$.startDate')||'T23:59:59Z' END) END
      FROM work WHERE kind='custom' AND coalesce(json_extract(d,'$.status'),'scheduled') IN ('active','scheduled')
    UNION ALL SELECT 'fields',d.deadline FROM development d JOIN characters c ON c.id=d.character_id
      JOIN players p ON c.player_id=p.id WHERE c.active=1 AND p.active=1
  ), timed AS (SELECT kind,julianday(deadline) due FROM dates)
  SELECT count(*) FILTER (WHERE due IS NULL) AS invalidDeadlines,
    count(*) FILTER (WHERE kind='scouting' AND due IS NOT NULL) AS scoutingDue,
    count(*) FILTER (WHERE kind='custom' AND due IS NOT NULL) AS ordersDue,
    count(*) FILTER (WHERE kind='fields' AND due IS NOT NULL) AS projectsDue,
    strftime('%Y-%m-%dT%H:%M:%fZ',min(due)) AS oldestDueAt
    FROM timed WHERE due IS NULL OR due<=julianday(?)`,
    )
    .bind(day, checkedAt, checkedAt)
    .first<
      Pick<
        Diagnostics["jobs"],
        | "invalidDeadlines"
        | "scoutingDue"
        | "ordersDue"
        | "projectsDue"
        | "oldestDueAt"
      >
    >();
  const { activeCharacters, ...rest } = counts!;
  return {
    activeCharacters,
    scheduler,
    jobs: { invalidHeartbeat, ...rest, ...deadlines! },
  };
}

export async function saveDiagnostics(
  db: D1Database,
): Promise<Diagnostics["saves"]> {
  const row = await db
    .prepare(
      `SELECT
    max(updated_at) FILTER (WHERE tab='journal') AS journal,
    max(updated_at) FILTER (WHERE tab='retainers') AS retainers,
    max(updated_at) FILTER (WHERE tab='territories') AS territories,
    (SELECT max(created_at) FROM command_receipts) AS receipts,
    (SELECT max(created_at) FROM account_events) AS finance FROM revisions WHERE revision>0`,
    )
    .first<Diagnostics["saves"]>();
  return {
    journal: safeDate(row?.journal),
    retainers: safeDate(row?.retainers),
    territories: safeDate(row?.territories),
    finance: safeDate(row?.finance),
    receipts: safeDate(row?.receipts),
  };
}

// A few read-only preflight checks, not an assertion that a restorable
// backup exists. The CLI verifies all events, chunks and file digests.
export async function recoveryDiagnostics(db: D1Database) {
  return (await db
    .prepare(
      `SELECT
    (SELECT count(*) FROM pragma_foreign_key_check) AS foreignKeys,
    (SELECT count(*) FROM transaction_guards) AS openGuards,
    (SELECT count(*) FROM media_files m WHERE storage='d1' AND (part_count<=0 OR
      part_count<>(SELECT count(*) FROM media_file_parts WHERE file_id=m.id)
      OR part_count-1<>(SELECT max(part) FROM media_file_parts WHERE file_id=m.id)))
    + (SELECT count(*) FROM club_documents d WHERE part_count>0 AND (
      part_count<>(SELECT count(*) FROM club_document_parts WHERE document_id=d.id)
      OR part_count-1<>(SELECT max(part) FROM club_document_parts WHERE document_id=d.id))) AS incompleteFiles,
    (SELECT count(*) FROM finance_accounts a LEFT JOIN account_totals t ON a.id=t.account_id
      LEFT JOIN ledger_entries l ON l.account_id=a.id AND l.seq=t.entries
      WHERE coalesce(t.revision,0)<>coalesce(1+(SELECT max(version) FROM account_events WHERE account_id=a.id),0)
        OR coalesce(t.entries,0)<>coalesce((SELECT max(seq) FROM ledger_entries WHERE account_id=a.id),0)
        OR (t.pp,t.gp,t.sp,t.cp)<>(coalesce(l.pp,0),coalesce(l.gp,0),coalesce(l.sp,0),coalesce(l.cp,0))) AS accountMismatches`,
    )
    .first<Diagnostics["recovery"]>())!;
}
