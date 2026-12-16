import { describe, expect, it } from 'vitest';
import { Database } from './sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import app from '../src/index';
import type { Env } from '../src/env';

/**
 * Publish / unpublish (issue #99) is SQL-level behaviour — ownership, shared
 * access, the room requirement and the public-listing filter — so it runs
 * against a real SQLite database rather than the sequence fake.
 */
function runMigrations(db: Database): void {
  const migrationDir = join(import.meta.dirname, '..', 'migrations');
  const migrationNames = readdirSync(migrationDir)
    .filter(name => name.endsWith('.sql') && !name.includes('seed'))
    .sort();

  for (const name of migrationNames) {
    db.exec(readFileSync(join(migrationDir, name), 'utf8'));
  }
}

function createSqliteD1(db: Database): D1Database {
  return {
    prepare: (sql: string) =>
      ({
        bind: (...values: unknown[]) => {
          const statement = db.prepare(sql);

          return {
            first: async <T>() => (statement.get(...values) ?? null) as T | null,
            all: async <T>() => ({ results: statement.all(...values) as T[] }),
            run: async () => {
              const result = statement.run(...values);

              return {
                success: true,
                meta: {
                  last_row_id: Number(result.lastInsertRowid ?? 0),
                  changes: Number(result.changes ?? 0),
                },
                results: [],
              };
            },
          };
        },
      }) as unknown as D1PreparedStatement,
  } as unknown as D1Database;
}

// Users: 1 owner, 2 boarder, 3 other landlord, 4 co-manager, 5 admin.
function seed(): { db: Database; env: Env } {
  const db = new Database(':memory:');
  runMigrations(db);
  const users: Array<[string, string]> = [
    ['owner', 'landlord'],
    ['boarder', 'boarder'],
    ['stranger', 'landlord'],
    ['comanager', 'landlord'],
    ['admin', 'admin'],
  ];

  for (const [name, role] of users) {
    db.exec(
      `INSERT INTO users (first_name, last_name, email, password_hash, role, is_verified, email_verified)
       VALUES ('${name}', 'Test', '${name}.publication@example.com', 'x', '${role}', 1, 1)`
    );
  }

  db.exec(
    `INSERT INTO addresses (address_line_1, city, province) VALUES ('1 Mabini St', 'Manila', 'Metro Manila')`
  );
  db.exec(
    `INSERT INTO properties (landlord_id, address_id, title, description, status, listing_moderation_status)
     VALUES (1, 1, 'Pine House', 'Near campus', 'available', 'published')`
  );
  db.exec(
    `INSERT INTO rooms (property_id, landlord_id, room_number, room_type, title, price, capacity, occupied, status)
     VALUES (1, 1, 'Room 1', 'shared', 'Shared Room - Room 1', 3000, 2, 0, 'available')`
  );
  db.exec(`INSERT INTO property_access (property_id, landlord_id, granted_by) VALUES (1, 4, 1)`);

  return {
    db,
    env: {
      APP_ENV: 'test',
      APP_ORIGIN: 'http://localhost',
      JWT_SECRET: 'test-secret',
      DB: createSqliteD1(db),
    },
  };
}

function request(env: Env, userId: number, path: string, method: string, body?: unknown) {
  return app.request(
    `http://localhost${path}`,
    {
      method,
      headers: { 'Content-Type': 'application/json', 'X-User-ID': String(userId) },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    env
  );
}

const setPublication = (env: Env, userId: number, status: string) =>
  request(env, userId, '/api/landlord/listings/1/publication', 'PATCH', { status });

const apply = (env: Env) =>
  request(env, 2, '/api/boarder/applications', 'POST', {
    room_id: 1,
    message: 'Please consider me.',
  });

async function publicTitles(env: Env): Promise<string[]> {
  const response = await app.request('http://localhost/api/rooms/public', {}, env);
  const body = (await response.json()) as { data: { properties: Array<{ title: string }> } };

  return body.data.properties.map(property => property.title);
}

function propertyStatus(db: Database): string {
  return (db.prepare('SELECT status FROM properties WHERE id = 1').get() as { status: string })
    .status;
}

describe('listing publication (issue #99)', () => {
  it('unpublishing hides the listing and blocks new applications but keeps existing ones', async () => {
    const { db, env } = seed();

    expect(await publicTitles(env)).toEqual(['Pine House']);
    expect((await apply(env)).status).toBe(201);

    expect((await setPublication(env, 1, 'hidden')).status).toBe(200);
    expect(propertyStatus(db)).toBe('hidden');
    expect(await publicTitles(env)).toEqual([]);

    // The earlier application and the room are untouched.
    expect(db.prepare('SELECT status FROM applications').all()).toEqual([{ status: 'pending' }]);
    expect(db.prepare('SELECT status, deleted_at FROM rooms').all()).toEqual([
      { status: 'available', deleted_at: null },
    ]);

    // A direct API call cannot apply to the unpublished property.
    db.exec('DELETE FROM applications');
    const blocked = await apply(env);
    expect(blocked.status).toBe(400);
    expect(await blocked.json()).toEqual({
      error: 'This property is not accepting applications right now',
    });
  });

  it('republishing restores visibility and applications without touching moderation', async () => {
    const { db, env } = seed();

    await setPublication(env, 1, 'hidden');
    expect((await setPublication(env, 1, 'available')).status).toBe(200);

    expect(await publicTitles(env)).toEqual(['Pine House']);
    expect((await apply(env)).status).toBe(201);
    expect(
      db.prepare('SELECT listing_moderation_status FROM properties WHERE id = 1').get()
    ).toEqual({ listing_moderation_status: 'published' });
  });

  it('lets a co-manager and an admin toggle, but not a stranger or a boarder', async () => {
    const { db, env } = seed();

    expect((await setPublication(env, 3, 'hidden')).status).toBe(403);
    expect((await setPublication(env, 2, 'hidden')).status).toBe(403);
    expect(propertyStatus(db)).toBe('available');

    expect((await setPublication(env, 4, 'hidden')).status).toBe(200);
    expect(propertyStatus(db)).toBe('hidden');

    const adminResponse = await request(env, 5, '/api/admin/properties/1/publication', 'PATCH', {
      status: 'available',
    });
    expect(adminResponse.status).toBe(200);
    expect(propertyStatus(db)).toBe('available');

    // Landlords cannot reach the admin route.
    expect(
      (await request(env, 3, '/api/admin/properties/1/publication', 'PATCH', { status: 'hidden' }))
        .status
    ).toBe(403);
  });

  it('leaves drafts to the editor and refuses to publish a listing with no rooms', async () => {
    const { db, env } = seed();

    db.exec("UPDATE properties SET status = 'draft' WHERE id = 1");
    expect((await setPublication(env, 1, 'available')).status).toBe(409);
    expect(propertyStatus(db)).toBe('draft');

    db.exec("UPDATE properties SET status = 'hidden' WHERE id = 1");
    db.exec('UPDATE rooms SET deleted_at = CURRENT_TIMESTAMP WHERE id = 1');
    expect((await setPublication(env, 1, 'available')).status).toBe(409);
    expect(propertyStatus(db)).toBe('hidden');

    expect((await setPublication(env, 1, 'draft')).status).toBe(400);
  });
});
