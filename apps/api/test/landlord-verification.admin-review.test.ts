import { describe, expect, it } from 'bun:test';
import { Database } from 'bun:sqlite';

import app from '../src/index';
import {
  createEnv,
  runMigrations,
  seedDocuments,
  seedUsers,
  upload,
  type VerificationResponse,
} from './landlord-verification.fixtures';

describe('admin landlord verification review', () => {
  it('returns the document bundle with the landlord detail', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    seedUsers(sqlite);
    seedDocuments(sqlite, 3);
    sqlite
      .prepare(
        "DELETE FROM landlord_verification_documents WHERE document_type = 'business_permit'"
      )
      .run();
    const env = createEnv(sqlite);

    const response = await app.request(
      'http://localhost/api/admin/landlords?id=3',
      { headers: { 'X-User-ID': '1' } },
      env
    );
    const body = (await response.json()) as {
      data: {
        documents_complete: boolean;
        missing_documents: string[];
        documents: Array<{ document_type: string; file_name: string; file_url: string }>;
      };
    };

    expect(response.status).toBe(200);
    expect(body.data.documents_complete).toBe(false);
    expect(body.data.missing_documents).toEqual(['business_permit']);
    expect(body.data.documents).toEqual([
      expect.objectContaining({
        document_type: 'government_id',
        file_name: 'government_id.jpg',
        file_url: 'https://utfs.io/f/government_id-key',
      }),
      expect.objectContaining({ document_type: 'proof_of_ownership' }),
      expect.objectContaining({ document_type: 'selfie_with_id' }),
    ]);
  });

  it('refuses to approve a landlord with an incomplete bundle', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    seedUsers(sqlite);
    seedDocuments(sqlite, 3);
    sqlite
      .prepare("DELETE FROM landlord_verification_documents WHERE document_type = 'selfie_with_id'")
      .run();
    const env = createEnv(sqlite);

    const response = await app.request(
      'http://localhost/api/admin/landlords',
      {
        method: 'POST',
        headers: { 'X-User-ID': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify({ landlordId: 3, action: 'approve' }),
      },
      env
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: 'All four verification documents are required before approval',
    });
    expect(sqlite.prepare('SELECT is_verified FROM users WHERE id = 3').get()).toEqual({
      is_verified: 0,
    });
  });

  it('approves a complete bundle, notifying the landlord and recording the audit trail', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    seedUsers(sqlite);
    seedDocuments(sqlite, 3);
    const env = createEnv(sqlite);

    const response = await app.request(
      'http://localhost/api/admin/landlords',
      {
        method: 'POST',
        headers: { 'X-User-ID': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify({ landlordId: 3, action: 'approve' }),
      },
      env
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      message: 'Landlord verification updated successfully',
    });
    expect(
      sqlite.prepare('SELECT is_verified, account_status FROM users WHERE id = 3').get()
    ).toEqual({ is_verified: 1, account_status: 'active' });
    expect(
      sqlite
        .prepare(
          'SELECT verification_status, verification_reviewed_by FROM landlord_profiles WHERE user_id = 3'
        )
        .get()
    ).toEqual({ verification_status: 'approved', verification_reviewed_by: 1 });
    expect(sqlite.prepare('SELECT type FROM notifications WHERE user_id = 3').get()).toEqual({
      type: 'landlord_verification_approved',
    });
    expect(
      sqlite
        .prepare(
          "SELECT entity, action, ids_json FROM admin_audit_log WHERE entity = 'landlord_verification'"
        )
        .get()
    ).toEqual({ entity: 'landlord_verification', action: 'approve', ids_json: '[3]' });
  });

  it('rejects with a reason the landlord can read back', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    seedUsers(sqlite);
    seedDocuments(sqlite, 3);
    const env = createEnv(sqlite);

    const response = await app.request(
      'http://localhost/api/admin/landlords',
      {
        method: 'POST',
        headers: { 'X-User-ID': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          landlordId: 3,
          action: 'reject',
          reason: 'The business permit photo is blurry.',
        }),
      },
      env
    );

    expect(response.status).toBe(200);

    const state = await app.request(
      'http://localhost/api/landlord/verification',
      { headers: { 'X-User-ID': '3' } },
      env
    );
    const stateBody = (await state.json()) as VerificationResponse;

    expect(stateBody.data.verification_status).toBe('rejected');
    expect(stateBody.data.note).toBe('The business permit photo is blurry.');
    expect(sqlite.prepare('SELECT type FROM notifications WHERE user_id = 3').get()).toEqual({
      type: 'landlord_verification_rejected',
    });
  });

  it('requests documents without changing the bundle status', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    seedUsers(sqlite);
    const env = createEnv(sqlite);

    const response = await app.request(
      'http://localhost/api/admin/landlords',
      {
        method: 'POST',
        headers: { 'X-User-ID': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          landlordId: 3,
          action: 'request_documents',
          reason: 'Please upload a clearer ID photo.',
        }),
      },
      env
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ message: 'Verification documents requested' });
    expect(
      sqlite
        .prepare(
          'SELECT verification_status, verification_note FROM landlord_profiles WHERE user_id = 3'
        )
        .get()
    ).toEqual({
      verification_status: 'pending',
      verification_note: 'Please upload a clearer ID photo.',
    });
    expect(sqlite.prepare('SELECT is_verified FROM users WHERE id = 3').get()).toEqual({
      is_verified: 0,
    });
    expect(sqlite.prepare('SELECT type FROM notifications WHERE user_id = 3').get()).toEqual({
      type: 'landlord_verification_documents_requested',
    });
  });

  it('rejects an unknown action and non-admin callers', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    seedUsers(sqlite);
    seedDocuments(sqlite, 3);
    const env = createEnv(sqlite);

    const unknown = await app.request(
      'http://localhost/api/admin/landlords',
      {
        method: 'POST',
        headers: { 'X-User-ID': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify({ landlordId: 3, action: 'escalate' }),
      },
      env
    );

    expect(unknown.status).toBe(400);
    expect(await unknown.json()).toEqual({
      error: 'Invalid action. Use approve, reject or request_documents',
    });

    const asLandlord = await app.request(
      'http://localhost/api/admin/landlords?id=3',
      { headers: { 'X-User-ID': '3' } },
      env
    );

    expect(asLandlord.status).toBe(403);
    expect(await asLandlord.json()).toEqual({ error: 'Access denied. Admins only.' });
  });

  it('includes the landlord id on admin application rows', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    seedUsers(sqlite);
    sqlite.exec(`
      INSERT INTO properties (id, landlord_id, title, price, listing_moderation_status, status)
      VALUES (10, 3, 'Lara Boarding House', 4500, 'published', 'available');

      INSERT INTO rooms (id, property_id, landlord_id, title, price, status)
      VALUES (100, 10, 3, 'Single Room 1', 4500, 'available');

      INSERT INTO applications (id, boarder_id, landlord_id, room_id, message, status)
      VALUES (200, 2, 3, 100, 'I want this room.', 'pending');
    `);
    const env = createEnv(sqlite);

    const response = await app.request(
      'http://localhost/api/admin/applications',
      { headers: { 'X-User-ID': '1' } },
      env
    );
    const body = (await response.json()) as {
      data: { applications: Array<{ id: number; landlord_id: number; landlord_last: string }> };
    };

    expect(response.status).toBe(200);
    expect(body.data.applications[0]).toEqual(
      expect.objectContaining({ id: 200, landlord_id: 3, landlord_last: 'Landlord' })
    );
  });
});
