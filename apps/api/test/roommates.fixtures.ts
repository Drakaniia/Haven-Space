import { expect } from 'vitest';
import { Database } from './sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Env } from '../src/env';
import app from '../src/index';

function runMigrations(db: Database): void {
  const dir = join(import.meta.dirname, '..', 'migrations');
  for (const name of readdirSync(dir)
    .filter(n => n.endsWith('.sql') && !n.includes('seed'))
    .sort()) {
    db.exec(readFileSync(join(dir, name), 'utf8'));
  }
}

function createSqliteD1(db: Database): D1Database {
  const bound = (sql: string, values: unknown[]) => {
    const statement = db.prepare(sql);
    const run = () => {
      const result = statement.run(...(values as never[]));
      return {
        success: true,
        meta: {
          last_row_id: Number(result.lastInsertRowid ?? 0),
          changes: Number(result.changes ?? 0),
        },
        results: [],
      };
    };
    return {
      first: async <T>() => (statement.get(...(values as never[])) ?? null) as T | null,
      all: async <T>() => ({ results: statement.all(...(values as never[])) as T[] }),
      run: async () => run(),
      runSync: run,
    };
  };
  return {
    prepare: (sql: string) => ({ bind: (...values: unknown[]) => bound(sql, values) }),
    batch: async (statements: Array<{ runSync: () => unknown }>) =>
      db.transaction(() => statements.map(statement => statement.runSync()))(),
  } as unknown as D1Database;
}

export function setup(): { sqlite: Database; env: Env } {
  const sqlite = new Database(':memory:');
  runMigrations(sqlite);
  sqlite.exec(`
    INSERT INTO users (id, first_name, last_name, email, password_hash, role, is_verified, email_verified, account_status)
    VALUES
      (1, 'Ada', 'Admin', 'admin@example.com', 'h', 'admin', 1, 1, 'active'),
      (2, 'Ana', 'One', 'a@example.com', 'h', 'boarder', 1, 1, 'active'),
      (3, 'Lara', 'Landlord', 'l@example.com', 'h', 'landlord', 1, 1, 'active'),
      (4, 'Bea', 'Two', 'b@example.com', 'h', 'boarder', 1, 1, 'active'),
      (5, 'Carl', 'Three', 'c@example.com', 'h', 'boarder', 1, 1, 'active'),
      (6, 'Dina', 'Four', 'd@example.com', 'h', 'boarder', 1, 1, 'active');
    INSERT INTO addresses (id, address_line_1, city, province) VALUES (5, '1 St', 'Manila', 'NCR');
    INSERT INTO properties (id, landlord_id, address_id, title, price, deposit, listing_moderation_status, status, gender_preference)
    VALUES (10, 3, 5, 'Flow House', 6500, 1500, 'published', 'available', 'female'),
           (11, 3, 5, 'Boys House', 4000, 1000, 'published', 'available', 'male');
    INSERT INTO rooms (id, property_id, landlord_id, room_number, title, price, deposit, capacity, occupied, status)
    VALUES (100, 10, 3, 'A1', 'A1', 5000, 1500, 2, 0, 'available'),
           (101, 10, 3, 'A2', 'A2', 5000, 1500, 2, 1, 'available'),
           (110, 11, 3, 'B1', 'B1', 4000, 1000, 4, 0, 'available');
  `);
  return {
    sqlite,
    env: {
      APP_ENV: 'test',
      APP_ORIGIN: 'http://localhost',
      JWT_SECRET: 's',
      DB: createSqliteD1(sqlite),
    } as unknown as Env,
  };
}

export const call = (env: Env, method: string, path: string, user: string, body?: object) =>
  app.request(
    `http://localhost${path}`,
    {
      method,
      headers: { 'Content-Type': 'application/json', 'X-User-ID': user },
      body: body ? JSON.stringify(body) : undefined,
    },
    env
  );

export const json = async (response: Response) => (await response.json()) as any;

export const baseProfile = {
  display_name: 'Ana',
  birth_date: '2000-05-01',
  gender: 'female',
  occupation_type: 'student',
  school_or_workplace: 'UP Manila',
  preferred_city: 'Manila',
  budget_min: 3000,
  budget_max: 6000,
  preferred_roommate_gender: 'female',
  move_in_date: '2027-01-15',
  preferred_room_type: 'shared',
  max_roommates: 1,
  sleep_schedule: 'early',
  cleanliness: 'very',
  smoking: 'non_smoker',
  smoking_strict: true,
  environment: 'quiet',
  social: 'balanced',
  other_habits: '',
  about_me: 'Nursing student.',
};

export async function createProfile(env: Env, user: string, overrides: object = {}) {
  const response = await call(env, 'PUT', '/api/roommates/profile', user, {
    ...baseProfile,
    ...overrides,
  });
  expect(response.status).toBe(200);
}

/** Ana (2) and Bea (4) both female, compatible; returns their connection id. */
export async function connectAnaAndBea(env: Env): Promise<number> {
  await createProfile(env, '2');
  await createProfile(env, '4', { display_name: 'Bea' });
  const sent = await json(
    await call(env, 'POST', '/api/roommates/requests', '2', { receiver_id: 4 })
  );
  expect(
    (await call(env, 'POST', `/api/roommates/requests/${sent.data.id}/accept`, '4')).status
  ).toBe(200);
  return sent.data.id;
}
