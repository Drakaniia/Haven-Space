import { Database } from './sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Env } from '../src/env';

export function runMigrations(db: Database): void {
  const migrationDir = join(import.meta.dirname, '..', 'migrations');
  const migrationNames = readdirSync(migrationDir)
    // Skip seed migrations (demo data) — tests build their own fixtures.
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
      } as unknown as D1PreparedStatement),
  } as unknown as D1Database;
}

export function createEnv(db: Database): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost:4173',
    JWT_SECRET: 'test-secret',
    DB: createSqliteD1(db),
  };
}

export function authHeaders(token: string): HeadersInit {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

export const listingPayload = {
  propertyName: 'Flow House',
  propertyType: 'apartment',
  genderPreference: 'any',
  propertyDescription: 'End-to-end flow listing',
  propertyPrice: 5500,
  propertyDeposit: 1500,
  propertyRooms: 1,
  propertyCapacity: 1,
  propertyAddress: '100 Flow Street',
  propertyCity: 'Manila',
  propertyProvince: 'Metro Manila',
  propertyLatitude: 14.5995,
  propertyLongitude: 120.9842,
  propertyAdvance: '1 month',
  propertyMinStay: '1-month',
  propertyRules: 'No smoking',
  amenities: ['WiFi'],
  rooms: [{ name: 'Flow Room 1', capacity: 1, roomType: 'single' }],
};
