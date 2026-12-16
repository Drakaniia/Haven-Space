import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';

import { migrateSqliteToPostgres, type SqlExecutor } from '../scripts/migrate-d1-to-pg';
import { seedSampleListings } from '../scripts/seed-pg';
import { addresses, amenities, properties, rooms, users } from '../src/db';
import { createTestDb, type TestDbContext } from './pg';

describe('D1-to-Postgres migration & seed scripts', () => {
  let ctx: TestDbContext | null = null;

  afterEach(async () => {
    if (ctx) {
      await ctx.close();
      ctx = null;
    }
  });

  it('migrates SQLite rows into Postgres preserving IDs, types, and sequences', async () => {
    ctx = await createTestDb();

    const sqlite = new DatabaseSync(':memory:');
    sqlite.exec(`
      CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        first_name TEXT NOT NULL,
        last_name TEXT NOT NULL,
        email TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL,
        is_verified INTEGER NOT NULL,
        email_verified INTEGER NOT NULL,
        account_status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE addresses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        address_line_1 TEXT NOT NULL,
        city TEXT NOT NULL,
        province TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE properties (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        landlord_id INTEGER NOT NULL,
        address_id INTEGER,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        house_rules TEXT,
        late_fee_enabled INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      INSERT INTO users (id, first_name, last_name, email, password_hash, role, is_verified, email_verified, account_status, created_at, updated_at)
      VALUES (42, 'Ana', 'Cruz', 'ana@example.com', 'hash', 'landlord', 1, 0, 'active', '2026-01-15 10:30:00', '2026-01-15 10:30:00');

      INSERT INTO addresses (id, address_line_1, city, province, created_at, updated_at)
      VALUES (7, '123 Main St', 'Manila', 'Metro Manila', '2026-01-15 10:30:00', '2026-01-15 10:30:00');

      INSERT INTO properties (id, landlord_id, address_id, title, description, house_rules, late_fee_enabled, created_at, updated_at)
      VALUES (99, 42, 7, 'Casa Ana', 'Nice place', '["No smoking","Quiet after 10pm"]', 1, '2026-01-15 10:30:00', '2026-01-15 10:30:00');
    `);

    const executor: SqlExecutor = {
      query: (text, values) =>
        ctx!.pg.query(text, values) as Promise<{ rows: Record<string, unknown>[] }>,
    };

    // Dry-run rolls back cleanly
    const dryReport = await migrateSqliteToPostgres(sqlite, executor, { dryRun: true });
    expect(dryReport.find(r => r.table === 'users')?.sqliteCount).toBe(1);
    expect(await ctx.db.select().from(users)).toHaveLength(0);

    // Real run commits and resets sequences
    const report = await migrateSqliteToPostgres(sqlite, executor, { truncate: true });
    expect(report.find(r => r.table === 'users')?.pgCount).toBe(1);
    expect(report.find(r => r.table === 'properties')?.pgCount).toBe(1);

    const [migratedUser] = await ctx.db.select().from(users);
    expect(migratedUser.id).toBe(42);
    expect(migratedUser.is_verified).toBe(true);
    expect(migratedUser.email_verified).toBe(false);

    const [migratedProp] = await ctx.db.select().from(properties);
    expect(migratedProp.id).toBe(99);
    expect(migratedProp.late_fee_enabled).toBe(true);
    expect(migratedProp.house_rules).toEqual(['No smoking', 'Quiet after 10pm']);

    // Next auto-generated user ID must be > 42
    const [nextUser] = await ctx.db
      .insert(users)
      .values({ email: 'next@example.com', first_name: 'Next', last_name: 'User' })
      .returning();
    expect(nextUser.id).toBeGreaterThan(42);

    sqlite.close();
  });

  it('seeds sample listings idempotently', async () => {
    ctx = await createTestDb();

    await seedSampleListings(ctx.db);
    await seedSampleListings(ctx.db);

    expect(await ctx.db.select().from(users)).toHaveLength(3);
    expect(await ctx.db.select().from(addresses)).toHaveLength(6);
    expect(await ctx.db.select().from(properties)).toHaveLength(6);
    expect(await ctx.db.select().from(rooms)).toHaveLength(33);
    expect((await ctx.db.select().from(amenities)).length).toBeGreaterThan(20);
  });
});
