import { Database } from './sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Env, UploadThingDeleteFiles, UploadThingUploadFiles } from '../src/env';
import app from '../src/index';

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

const uploadedBatches: { names: string[]; metadata?: Record<string, unknown> }[] = [];
const deletedKeys: string[][] = [];

export function createEnv(db: Database, deleted: string[][] = []): Env {
  const uploadFiles: UploadThingUploadFiles = async (files, metadata) => {
    uploadedBatches.push({ names: files.map(file => file.name), metadata });

    return files.map(file => ({
      data: {
        key: `key-${file.name}`,
        name: file.name,
        size: file.size,
        ufsUrl: `https://utfs.io/f/key-${file.name}`,
      },
      error: null,
    }));
  };
  const deleteFiles: UploadThingDeleteFiles = async keys => {
    deleted.push(keys);
  };

  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost:4173',
    JWT_SECRET: 'test-secret',
    DB: createSqliteD1(db),
    UPLOADTHING_TOKEN: 'test-token',
    UPLOADTHING_UPLOAD_FILES: uploadFiles,
    UPLOADTHING_DELETE_FILES: deleteFiles,
  };
}

export function seedUsers(db: Database): void {
  db.exec(`
    INSERT INTO users (id, first_name, last_name, email, role, is_verified, email_verified, account_status)
    VALUES
      (1, 'Ada', 'Admin', 'admin@example.com', 'admin', 1, 1, 'active'),
      (2, 'Benny', 'Boarder', 'boarder@example.com', 'boarder', 1, 1, 'active'),
      (3, 'Lara', 'Landlord', 'landlord@example.com', 'landlord', 0, 1, 'pending_verification');
  `);
}

export function seedDocuments(db: Database, userId = 3): void {
  for (const documentType of [
    'government_id',
    'proof_of_ownership',
    'business_permit',
    'selfie_with_id',
  ]) {
    db.prepare(
      `
        INSERT INTO landlord_verification_documents (user_id, document_type, file_url, file_name)
        VALUES (?, ?, ?, ?)
      `
    ).run(userId, documentType, `https://utfs.io/f/${documentType}-key`, `${documentType}.jpg`);
  }
}

function uploadForm(
  documentType: string,
  fileName: string,
  options: { type?: string; size?: number } = {}
): FormData {
  const form = new FormData();
  form.append('document_type', documentType);
  form.append(
    'file',
    new File([new Uint8Array(options.size ?? 10)], fileName, {
      type: options.type ?? 'image/jpeg',
    })
  );

  return form;
}

export async function upload(
  env: Env,
  documentType: string,
  fileName: string,
  options: { type?: string; size?: number; userId?: string } = {}
): Promise<Response> {
  return app.request(
    'http://localhost/api/landlord/verification/documents',
    {
      method: 'POST',
      headers: { 'X-User-ID': options.userId ?? '3' },
      body: uploadForm(documentType, fileName, options),
    },
    env
  );
}

export interface VerificationResponse {
  data: {
    verification_status: string;
    note: string | null;
    reviewed_at: string | null;
    documents_complete: boolean;
    missing_documents: string[];
    documents: Array<{
      document_type: string;
      label: string;
      submitted: boolean;
      file_name: string | null;
    }>;
  };
}
