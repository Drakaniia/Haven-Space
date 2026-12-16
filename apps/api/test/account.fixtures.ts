import { hash } from 'bcryptjs';
import { Database } from './sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Env, UploadThingUploadResult } from '../src/env';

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

export function createEnv(
  db: Database,
  uploadFiles?: (files: File[]) => Promise<UploadThingUploadResult[]>
): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost:4173',
    JWT_SECRET: 'test-secret',
    DB: createSqliteD1(db),
    UPLOADTHING_UPLOAD_FILES: uploadFiles,
  };
}

export async function seedAccountData(db: Database): Promise<void> {
  const boarderHash = await hash('OldPass123', 10);
  const landlordHash = await hash('LandlordPass123', 10);

  db.run(
    `
      INSERT INTO users (
        id,
        first_name,
        last_name,
        email,
        password_hash,
        role,
        is_verified,
        email_verified,
        account_status,
        boarder_status,
        phone_number,
        avatar_url,
        created_at
      )
      VALUES
        (2, 'Benny', 'Boarder', 'boarder@example.com', ?, 'boarder', 1, 1, 'active', 'new', '09171234567', NULL, '2026-05-02 08:00:00'),
        (3, 'Lara', 'Landlord', 'landlord@example.com', ?, 'landlord', 1, 1, 'active', NULL, NULL, NULL, '2026-05-03 08:00:00')
    `,
    [boarderHash, landlordHash]
  );

  db.exec(`
    INSERT INTO addresses (id, address_line_1, city, province, latitude, longitude)
    VALUES (5, '100 Flow Street', 'Manila', 'Metro Manila', 14.5995, 120.9842);

    INSERT INTO properties (id, landlord_id, address_id, title, price, listing_moderation_status, status)
    VALUES (10, 3, 5, 'Accepted House', 6500, 'published', 'available');

    INSERT INTO rooms (id, property_id, landlord_id, title, price, status)
    VALUES (100, 10, 3, 'Accepted Room', 6500, 'available');

    INSERT INTO applications (id, boarder_id, landlord_id, room_id, message, status)
    VALUES (200, 2, 3, 100, 'I want this room.', 'accepted');
  `);
}
