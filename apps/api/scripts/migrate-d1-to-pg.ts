import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { Client } from 'pg';

/**
 * Tables in strict foreign-key topological order (parents before children).
 * Matches all 42 tables in `apps/api/src/db/schema/`.
 */
export const TABLE_ORDER = [
  'users',
  'addresses',
  'platform_settings',
  'boarder_profiles',
  'landlord_profiles',
  'landlord_verification_documents',
  'password_reset_requests',
  'notification_preferences',
  'notifications',
  'admin_audit_log',
  'properties',
  'property_photos',
  'amenities',
  'rooms',
  'room_photos',
  'saved_listings',
  'property_invitations',
  'property_access',
  'roommate_profiles',
  'roommate_blocks',
  'roommate_reports',
  'roommate_requests',
  'roommate_room_proposals',
  'applications',
  'announcements',
  'announcement_properties',
  'conversations',
  'conversation_participants',
  'messages',
  'message_threads',
  'thread_messages',
  'message_attachments',
  'message_blocks',
  'message_reports',
  'paid_amenities',
  'tenancy_amenities',
  'utility_bills',
  'utility_bill_tenants',
  'utility_bill_events',
  'payments',
  'payment_submissions',
  'amenity_usage_logs',
] as const;

const TABLES_WITHOUT_ID = new Set([
  'platform_settings',
  'notification_preferences',
  'roommate_blocks',
]);

const BOOLEAN_COLUMNS: Record<string, Set<string>> = {
  users: new Set(['is_verified', 'email_verified']),
  conversation_participants: new Set(['is_active']),
  conversations: new Set(['is_system_thread']),
  messages: new Set(['has_attachment', 'is_read']),
  notification_preferences: new Set(['application_updates', 'messages', 'announcements']),
  notifications: new Set(['is_read']),
  paid_amenities: new Set(['is_metered', 'is_included', 'allow_boarder_request', 'is_active']),
  password_reset_requests: new Set(['is_used']),
  properties: new Set(['late_fee_enabled']),
  property_photos: new Set(['is_cover']),
  room_photos: new Set(['is_cover']),
  roommate_profiles: new Set(['show_photo', 'smoking_strict', 'is_active', 'is_discoverable']),
  utility_bill_tenants: new Set(['included', 'collected']),
};

const JSONB_COLUMNS: Record<string, Set<string>> = {
  admin_audit_log: new Set(['ids_json']),
  boarder_profiles: new Set(['search_preferences']),
  notifications: new Set(['metadata']),
  properties: new Set(['house_rules']),
  utility_bill_events: new Set(['details']),
  utility_bills: new Set(['room_ids']),
};

const TIMESTAMP_COLUMNS = new Set([
  'created_at',
  'updated_at',
  'deleted_at',
  'onboarding_dismissed_at',
  'onboarding_completed_at',
  'verification_reviewed_at',
  'uploaded_at',
  'read_at',
  'password_updated_at',
  'saved_at',
  'accepted_at',
  'rejected_at',
  'revoked_at',
  'granted_at',
  'removed_at',
  'hidden_at',
  'resolved_at',
  'responded_at',
  'ended_at',
  'confirmed_at',
  'approved_at',
  'last_read_at',
  'joined_at',
  'last_message_at',
  'landlord_deleted_at',
  'boarder_deleted_at',
  'reviewed_at',
  'cancelled_at',
  'published_at',
  'paid_date',
  'reminder_sent_at',
  'due_soon_reminded_at',
  'overdue_notified_at',
  'verified_at',
]);

// password_reset_requests stores created_at / updated_at as epoch integers, not timestamps.
const INTEGER_TIMESTAMP_TABLES = new Set(['password_reset_requests']);

export function convertCell(table: string, column: string, value: unknown): unknown {
  if (value === null || value === undefined) {
    return null;
  }

  if (BOOLEAN_COLUMNS[table]?.has(column)) {
    return Boolean(Number(value));
  }

  if (JSONB_COLUMNS[table]?.has(column)) {
    if (typeof value === 'string') {
      try {
        return JSON.stringify(JSON.parse(value));
      } catch {
        return JSON.stringify(value);
      }
    }
    return JSON.stringify(value);
  }

  if (
    TIMESTAMP_COLUMNS.has(column) &&
    !INTEGER_TIMESTAMP_TABLES.has(table) &&
    typeof value === 'string'
  ) {
    // Normalize SQLite "YYYY-MM-DD HH:MM:SS" to ISO-8601 UTC so Postgres timestamptz parses it unambiguously.
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) {
      return value.replace(' ', 'T') + 'Z';
    }
  }

  return value;
}

export interface SqlExecutor {
  query: (text: string, values?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
}

export interface MigrationReportRow {
  table: string;
  sqliteCount: number;
  pgCount: number;
}

/**
 * Import all 42 tables from an open SQLite database (e.g. loaded from `wrangler d1 export`)
 * into a Postgres client/PGlite executor inside a transaction, preserving IDs and resetting sequences.
 */
export async function migrateSqliteToPostgres(
  sqlite: DatabaseSync,
  pg: SqlExecutor,
  options: { dryRun?: boolean; truncate?: boolean } = {}
): Promise<MigrationReportRow[]> {
  const existingSqliteTables = new Set(
    (
      sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{
        name: string;
      }>
    ).map(r => r.name)
  );

  const report: MigrationReportRow[] = [];

  await pg.query('BEGIN');
  try {
    if (options.truncate) {
      const quoted = [...TABLE_ORDER]
        .reverse()
        .map(t => `"${t}"`)
        .join(', ');
      await pg.query(`TRUNCATE TABLE ${quoted} RESTART IDENTITY CASCADE`);
    }

    for (const table of TABLE_ORDER) {
      if (!existingSqliteTables.has(table)) {
        report.push({ table, sqliteCount: 0, pgCount: 0 });
        continue;
      }

      const rows = sqlite.prepare(`SELECT * FROM "${table}"`).all() as Record<string, unknown>[];

      if (rows.length > 0) {
        const columns = Object.keys(rows[0]);
        const colSql = columns.map(c => `"${c}"`).join(', ');
        const placeholders = columns.map((_, idx) => `$${idx + 1}`).join(', ');
        const insertSql = `INSERT INTO "${table}" (${colSql}) VALUES (${placeholders})`;

        for (const row of rows) {
          const values = columns.map(col => convertCell(table, col, row[col]));
          await pg.query(insertSql, values);
        }
      }

      if (!TABLES_WITHOUT_ID.has(table)) {
        await pg.query(
          `SELECT setval(pg_get_serial_sequence('public."${table}"', 'id'), COALESCE((SELECT MAX(id) FROM "${table}"), 1), (SELECT COUNT(*) > 0 FROM "${table}"))`
        );
      }

      const countRes = await pg.query(`SELECT COUNT(*)::int AS count FROM "${table}"`);
      const pgCount = Number(countRes.rows[0]?.count ?? 0);

      if (pgCount < rows.length) {
        throw new Error(
          `Row count mismatch on "${table}": SQLite had ${rows.length}, Postgres has ${pgCount}`
        );
      }

      report.push({ table, sqliteCount: rows.length, pgCount });
    }

    if (options.dryRun) {
      await pg.query('ROLLBACK');
    } else {
      await pg.query('COMMIT');
    }
  } catch (error) {
    await pg.query('ROLLBACK');
    throw error;
  }

  return report;
}

export function loadD1DumpIntoSqlite(dumpSql: string): DatabaseSync {
  const sqlite = new DatabaseSync(':memory:');
  // Filter out Cloudflare D1 internal tables/pragmas if present in export
  const cleaned = dumpSql
    .replace(/^\s*PRAGMA\s+defer_foreign_keys\s*=\s*TRUE\s*;/gim, '')
    .replace(/CREATE TABLE\s+(?:IF NOT EXISTS\s+)?["`]?_cf_KV["`]?[\s\S]*?;\s*/gi, '')
    .replace(/INSERT INTO\s+["`]?_cf_KV["`]?[\s\S]*?;\s*/gi, '')
    .replace(/CREATE TABLE\s+(?:IF NOT EXISTS\s+)?["`]?d1_migrations["`]?[\s\S]*?;\s*/gi, '')
    .replace(/INSERT INTO\s+["`]?d1_migrations["`]?[\s\S]*?;\s*/gi, '')
    .replace(/DELETE FROM sqlite_sequence;?/gi, '')
    .replace(/INSERT INTO\s+["`]?sqlite_sequence["`]?[\s\S]*?;\s*/gi, '');

  sqlite.exec('PRAGMA foreign_keys = OFF;');
  sqlite.exec(cleaned);
  return sqlite;
}

async function main() {
  const args = process.argv.slice(2);
  const inputIdx = args.indexOf('--input');
  const inputPath = inputIdx >= 0 ? args[inputIdx + 1] : undefined;
  const dryRun = args.includes('--dry-run');
  const truncate = args.includes('--truncate');
  const databaseUrl = process.env.DATABASE_URL;

  if (!inputPath || !databaseUrl) {
    console.error(
      'Usage: DATABASE_URL=postgres://... pnpm --filter @haven-space/api db:migrate:from-d1 -- --input <d1-dump.sql> [--dry-run] [--truncate]'
    );
    process.exit(1);
  }

  const dumpSql = readFileSync(inputPath, 'utf8');
  const sqlite = loadD1DumpIntoSqlite(dumpSql);

  const client = new Client({ connectionString: databaseUrl });
  await client.connect();

  try {
    const report = await migrateSqliteToPostgres(sqlite, client, { dryRun, truncate });
    console.log(dryRun ? 'DRY RUN (rolled back):' : 'MIGRATION COMMITTED:');
    console.table(report.filter(r => r.sqliteCount > 0 || r.pgCount > 0));
    const total = report.reduce((sum, r) => sum + r.sqliteCount, 0);
    console.log(`Total rows processed: ${total} across ${report.length} tables.`);
  } finally {
    await client.end();
    sqlite.close();
  }
}

const isMain =
  process.argv[1]?.endsWith('migrate-d1-to-pg.ts') ||
  process.argv[1]?.endsWith('migrate-d1-to-pg.mjs');
if (isMain) {
  main().catch(err => {
    console.error(err);
    process.exit(1);
  });
}
