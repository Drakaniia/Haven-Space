import type { PGlite } from '@electric-sql/pglite';

import type { Database } from '../src/db';
import type { Env } from '../src/env';
import app from '../src/index';
import { createMemoryR2, type MemoryR2 } from './memory-r2';

export function createEnv(db: Database, privateR2: MemoryR2 = createMemoryR2()): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost:4173',
    JWT_SECRET: 'test-secret',
    TEST_DB: db,
    PRIVATE_FILES: privateR2.bucket,
  };
}

export async function seedUsers(pg: PGlite): Promise<void> {
  await pg.exec(`
    INSERT INTO users (id, first_name, last_name, email, role, is_verified, email_verified, account_status)
    VALUES
      (1, 'Ada', 'Admin', 'admin@example.com', 'admin', true, true, 'active'),
      (2, 'Benny', 'Boarder', 'boarder@example.com', 'boarder', true, true, 'active'),
      (3, 'Lara', 'Landlord', 'landlord@example.com', 'landlord', false, true, 'pending_verification');
  `);
}

export async function seedDocuments(pg: PGlite, userId = 3): Promise<void> {
  for (const documentType of [
    'government_id',
    'proof_of_ownership',
    'business_permit',
    'selfie_with_id',
  ]) {
    await pg.query(
      `
        INSERT INTO landlord_verification_documents (user_id, document_type, file_url, file_name)
        VALUES ($1, $2, $3, $4)
      `,
      [userId, documentType, `https://utfs.io/f/${documentType}-key`, `${documentType}.jpg`]
    );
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
