import { describe, expect, it } from 'vitest';

import app from '../src/index';
import {
  createPropertyInvitation,
  findActiveAccess,
  grantPropertyAccess,
} from '../src/features/property-access/repositories';
import { dbWithSeed, createEnv, adminRequest, landlordRequest } from './property-access.fixtures';

describe('owner-only delete and shared-access removal', () => {
  it('denies property deletion to a shared landlord with 403 owner_only_delete', async () => {
    const { db, close } = await dbWithSeed();

    try {
      await grantPropertyAccess(db, {
        propertyId: 10,
        landlordId: 4,
        grantedBy: 1,
        invitationId: null,
      });

      const delRes = await landlordRequest(db, '/api/landlord/properties?id=10', {
        method: 'DELETE',
      });

      expect(delRes.status).toBe(403);
      expect(await delRes.json()).toEqual({
        error: 'Only the property owner can delete this property.',
        code: 'owner_only_delete',
      });

      const detailRes = await landlordRequest(db, '/api/landlord/properties?id=10');
      expect(detailRes.status).toBe(200);
    } finally {
      await close();
    }
  });

  it('closes active shares and revokes pending invitations when the owner deletes a property', async () => {
    const { pg, db, close } = await dbWithSeed();

    try {
      await grantPropertyAccess(db, {
        propertyId: 10,
        landlordId: 4,
        grantedBy: 1,
        invitationId: null,
      });
      const invitationId = await createPropertyInvitation(db, {
        propertyId: 10,
        inviteeId: 5,
        invitedBy: 1,
      });

      const delRes = await app.request(
        'http://localhost/api/landlord/properties?id=10',
        { method: 'DELETE', headers: { 'X-User-ID': '3' } },
        createEnv(db)
      );

      expect(delRes.status).toBe(200);
      expect(await findActiveAccess(db, 10, 4)).toBeNull();

      const accessRow = (
        await pg.query<{ removed_at: string | null; removed_by: number | null }>(
          'SELECT removed_at, removed_by FROM property_access WHERE property_id = 10 AND landlord_id = 4'
        )
      ).rows[0];
      expect(accessRow.removed_at).not.toBeNull();
      expect(accessRow.removed_by).toBe(3);

      const invRow = (
        await pg.query<{ status: string; revoked_by: number | null }>(
          'SELECT status, revoked_by FROM property_invitations WHERE id = $1',
          [invitationId]
        )
      ).rows[0];
      expect(invRow).toEqual({ status: 'revoked', revoked_by: 3 });

      const inviteeList = await landlordRequest(db, '/api/landlord/properties');
      const listBody = (await inviteeList.json()) as { data: { properties: unknown[] } };
      expect(listBody.data.properties).toHaveLength(0);

      await pg.query(
        'UPDATE users SET is_verified = true, email_verified = true, account_status = $1 WHERE id = 5',
        ['active']
      );
      const acceptOld = await app.request(
        `http://localhost/api/landlord/invitations/${invitationId}/accept`,
        { method: 'POST', headers: { 'X-User-ID': '5' } },
        createEnv(db)
      );
      expect(acceptOld.status).toBe(409);
    } finally {
      await close();
    }
  });

  it('allows the owner to remove a shared landlord, notifies with actor and reason, and records history', async () => {
    const { pg, db, close } = await dbWithSeed();

    try {
      await grantPropertyAccess(db, {
        propertyId: 10,
        landlordId: 4,
        grantedBy: 1,
        invitationId: null,
      });

      const removeRes = await app.request(
        'http://localhost/api/landlord/properties/10/access/4/remove',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '3' },
          body: JSON.stringify({ reason: '  We ended our arrangement.  ' }),
        },
        createEnv(db)
      );

      expect(removeRes.status).toBe(200);
      expect(await removeRes.json()).toEqual({
        message: 'Access removed',
        data: { property_id: 10, landlord_id: 4 },
      });

      const accessRow = (
        await pg.query<{ removed_at: string | null; removed_by: number | null }>(
          'SELECT removed_at, removed_by FROM property_access WHERE property_id = 10 AND landlord_id = 4'
        )
      ).rows[0];
      expect(accessRow.removed_at).not.toBeNull();
      expect(accessRow.removed_by).toBe(3);

      const inviteeList = await landlordRequest(db, '/api/landlord/properties');
      const listBody = (await inviteeList.json()) as { data: { properties: unknown[] } };
      expect(listBody.data.properties).toHaveLength(0);

      const notification = (
        await pg.query<{ message: string; metadata: Record<string, unknown> }>(
          "SELECT message, metadata FROM notifications WHERE user_id = 4 AND type = 'property_access_removed'"
        )
      ).rows[0];
      expect(notification.message).toBe(
        'Lara Landlord One removed your access to "Haven Space Boarding House". Your rooms, tenants and payments stay with the property. Reason: We ended our arrangement.'
      );
      expect(notification.metadata).toEqual({
        property_id: 10,
        property_name: 'Haven Space Boarding House',
        removed_by_name: 'Lara Landlord One',
        reason: 'We ended our arrangement.',
      });

      const historyRes = await adminRequest(db, '/api/admin/property-access/history?propertyId=10');
      const historyBody = (await historyRes.json()) as {
        data: { events: Array<{ type: string; actor_id: number; actor_name: string }> };
      };
      const removalEvent = historyBody.data.events.find(e => e.type === 'access_removed');
      expect(removalEvent).toMatchObject({
        type: 'access_removed',
        actor_id: 3,
        actor_name: 'Lara Landlord One',
      });
    } finally {
      await close();
    }
  });

  it('enforces removal guards for non-owner, missing share, self-removal, and double removal', async () => {
    const { db, close } = await dbWithSeed();

    try {
      await grantPropertyAccess(db, {
        propertyId: 10,
        landlordId: 4,
        grantedBy: 1,
        invitationId: null,
      });

      const nonOwnerRes = await landlordRequest(db, '/api/landlord/properties/10/access/4/remove', {
        method: 'POST',
        body: {},
      });
      expect(nonOwnerRes.status).toBe(403);
      expect(await nonOwnerRes.json()).toEqual({
        error: 'Only the property owner can manage shared access.',
        code: 'owner_only',
      });

      const selfRes = await app.request(
        'http://localhost/api/landlord/properties/10/access/3/remove',
        { method: 'POST', headers: { 'X-User-ID': '3' } },
        createEnv(db)
      );
      expect(selfRes.status).toBe(409);
      expect(await selfRes.json()).toEqual({
        error: 'You cannot remove your own access.',
        code: 'cannot_remove_owner',
      });

      const notSharedRes = await app.request(
        'http://localhost/api/landlord/properties/10/access/5/remove',
        { method: 'POST', headers: { 'X-User-ID': '3' } },
        createEnv(db)
      );
      expect(notSharedRes.status).toBe(409);
      expect(await notSharedRes.json()).toEqual({
        error: 'This landlord does not have active access to this property.',
        code: 'not_shared',
      });

      const first = await app.request(
        'http://localhost/api/landlord/properties/10/access/4/remove',
        { method: 'POST', headers: { 'X-User-ID': '3' } },
        createEnv(db)
      );
      expect(first.status).toBe(200);

      const second = await app.request(
        'http://localhost/api/landlord/properties/10/access/4/remove',
        { method: 'POST', headers: { 'X-User-ID': '3' } },
        createEnv(db)
      );
      expect(second.status).toBe(409);
      expect(await second.json()).toEqual({
        error: 'This landlord does not have active access to this property.',
        code: 'not_shared',
      });
    } finally {
      await close();
    }
  });
});
