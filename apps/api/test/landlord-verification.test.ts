import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { createTestDb } from './pg';
import { createMemoryR2 } from './memory-r2';
import {
  createEnv,
  seedUsers,
  upload,
  type VerificationResponse,
} from './landlord-verification.fixtures';

describe('landlord verification document routes', () => {
  it('returns all four slots in fixed order with placeholders for missing files', async () => {
    const { pg, db, close } = await createTestDb();

    try {
      await seedUsers(pg);
      const env = createEnv(db);

      const response = await app.request(
        'http://localhost/api/landlord/verification',
        { headers: { 'X-User-ID': '3' } },
        env
      );
      const body = (await response.json()) as VerificationResponse;

      expect(response.status).toBe(200);
      expect(body.data.verification_status).toBe('pending');
      expect(body.data.documents_complete).toBe(false);
      expect(body.data.documents.map(document => document.document_type)).toEqual([
        'government_id',
        'proof_of_ownership',
        'business_permit',
        'selfie_with_id',
      ]);
      expect(body.data.documents.map(document => document.label)).toEqual([
        'Valid government ID',
        'Proof of property ownership',
        'Business permit',
        'Selfie holding the ID',
      ]);
      expect(body.data.documents.every(document => document.submitted === false)).toBe(true);
      expect(body.data.missing_documents).toHaveLength(4);
    } finally {
      await close();
    }
  });

  it('uploads a document and reports the slot as submitted', async () => {
    const { pg, db, close } = await createTestDb();

    try {
      await seedUsers(pg);
      const env = createEnv(db);

      const response = await upload(env, 'government_id', 'id-front.jpg');
      const body = (await response.json()) as {
        message: string;
        data: { document_type: string; file_url: string; verification_status: string };
      };

      expect(response.status).toBe(200);
      expect(body.message).toBe('Document uploaded successfully');
      expect(body.data).toEqual(
        expect.objectContaining({
          document_type: 'government_id',
          file_url: expect.stringMatching(
            /^http:\/\/localhost\/files\/private\/verification\/3\/[0-9a-f-]+\.jpg$/
          ),
          verification_status: 'pending',
        })
      );

      const docRows = await pg.query(
        `
          SELECT file_name, file_type, file_size, deleted_at
          FROM landlord_verification_documents
          WHERE user_id = 3 AND document_type = 'government_id'
        `
      );
      expect(docRows.rows[0]).toEqual({
        file_name: 'id-front.jpg',
        file_type: 'image/jpeg',
        file_size: 10,
        deleted_at: null,
      });

      const state = await app.request(
        'http://localhost/api/landlord/verification',
        { headers: { 'X-User-ID': '3' } },
        env
      );
      const stateBody = (await state.json()) as VerificationResponse;

      expect(stateBody.data.documents[0]).toEqual(
        expect.objectContaining({ document_type: 'government_id', submitted: true })
      );
      expect(stateBody.data.missing_documents).toEqual([
        'proof_of_ownership',
        'business_permit',
        'selfie_with_id',
      ]);
    } finally {
      await close();
    }
  });

  it('rejects oversized files and PDFs in image-only slots', async () => {
    const { pg, db, close } = await createTestDb();

    try {
      await seedUsers(pg);
      const env = createEnv(db);

      const oversized = await upload(env, 'government_id', 'big.jpg', {
        size: 5 * 1024 * 1024 + 1,
      });

      expect(oversized.status).toBe(400);
      expect(await oversized.json()).toEqual({ error: 'File size must be less than 5MB' });

      const pdfId = await upload(env, 'government_id', 'id.pdf', { type: 'application/pdf' });

      expect(pdfId.status).toBe(400);
      expect(await pdfId.json()).toEqual({
        error: 'Invalid file type. Only JPEG, PNG and WebP are allowed',
      });

      const pdfPermit = await upload(env, 'business_permit', 'permit.pdf', {
        type: 'application/pdf',
      });

      expect(pdfPermit.status).toBe(200);
    } finally {
      await close();
    }
  });

  it('rejects invalid document types, missing files and non-landlord callers', async () => {
    const { pg, db, close } = await createTestDb();

    try {
      await seedUsers(pg);
      const env = createEnv(db);

      const invalidType = await upload(env, 'passport_scan', 'passport.jpg');

      expect(invalidType.status).toBe(400);
      expect(await invalidType.json()).toEqual({ error: 'Invalid document type' });

      const missingFileForm = new FormData();
      missingFileForm.append('document_type', 'government_id');
      const missingFile = await app.request(
        'http://localhost/api/landlord/verification/documents',
        { method: 'POST', headers: { 'X-User-ID': '3' }, body: missingFileForm },
        env
      );

      expect(missingFile.status).toBe(400);
      expect(await missingFile.json()).toEqual({ error: 'No valid file uploaded' });

      const boarder = await upload(env, 'government_id', 'id.jpg', { userId: '2' });

      expect(boarder.status).toBe(403);
    } finally {
      await close();
    }
  });

  it('keeps one live file per slot and deletes the replaced stored file', async () => {
    const { pg, db, close } = await createTestDb();

    try {
      await seedUsers(pg);
      const privateR2 = createMemoryR2();
      const env = createEnv(db, privateR2);

      await upload(env, 'government_id', 'id-first.jpg');
      const [firstKey] = privateR2.keys();
      await upload(env, 'government_id', 'id-second.jpg');

      const live = await pg.query<{ file_name: string }>(
        `
          SELECT file_name FROM landlord_verification_documents
          WHERE user_id = 3 AND document_type = 'government_id' AND deleted_at IS NULL
        `
      );

      expect(live.rows).toEqual([{ file_name: 'id-second.jpg' }]);
      expect(privateR2.deleted).toEqual([firstKey]);
      expect(privateR2.keys()).toHaveLength(1);
    } finally {
      await close();
    }
  });

  it('submits the bundle only once every slot holds a file', async () => {
    const { pg, db, close } = await createTestDb();

    try {
      await seedUsers(pg);
      const env = createEnv(db);

      await upload(env, 'government_id', 'id.jpg');
      await upload(env, 'proof_of_ownership', 'deed.jpg');
      await upload(env, 'business_permit', 'permit.jpg');

      const blocked = await app.request(
        'http://localhost/api/landlord/verification/submit',
        { method: 'POST', headers: { 'X-User-ID': '3' } },
        env
      );

      expect(blocked.status).toBe(400);
      expect(await blocked.json()).toEqual({
        error: 'Missing documents: Selfie holding the ID',
      });

      await upload(env, 'selfie_with_id', 'selfie.jpg');

      const submitted = await app.request(
        'http://localhost/api/landlord/verification/submit',
        { method: 'POST', headers: { 'X-User-ID': '3' } },
        env
      );

      expect(submitted.status).toBe(200);
      expect(await submitted.json()).toEqual({ message: 'Documents submitted for review' });

      const profileRow = await pg.query(
        'SELECT verification_status FROM landlord_profiles WHERE user_id = 3'
      );
      expect(profileRow.rows[0]).toEqual({ verification_status: 'submitted' });
    } finally {
      await close();
    }
  });

  it('removes a document and returns the bundle to pending', async () => {
    const { pg, db, close } = await createTestDb();

    try {
      await seedUsers(pg);
      const privateR2 = createMemoryR2();
      const env = createEnv(db, privateR2);

      await upload(env, 'government_id', 'id.jpg');
      const [key] = privateR2.keys();
      await app.request(
        'http://localhost/api/landlord/verification/submit',
        { method: 'POST', headers: { 'X-User-ID': '3' } },
        env
      );

      const missing = await app.request(
        'http://localhost/api/landlord/verification/documents/business_permit',
        { method: 'DELETE', headers: { 'X-User-ID': '3' } },
        env
      );

      expect(missing.status).toBe(404);
      expect(await missing.json()).toEqual({ error: 'Document not found' });

      const removed = await app.request(
        'http://localhost/api/landlord/verification/documents/government_id',
        { method: 'DELETE', headers: { 'X-User-ID': '3' } },
        env
      );
      const removedBody = (await removed.json()) as {
        message: string;
        data: { verification_status: string };
      };

      expect(removed.status).toBe(200);
      expect(removedBody.message).toBe('Document removed');
      expect(removedBody.data.verification_status).toBe('pending');
      expect(privateR2.deleted).toEqual([key]);
    } finally {
      await close();
    }
  });
});
