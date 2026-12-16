import { describe, expect, it } from 'vitest';

import {
  acceptPropertyInvitation,
  countLandlordCreatedData,
  createPropertyInvitation,
  createPropertyInvitationNotification,
  findActiveAccess,
  grantPropertyAccess,
} from '../src/features/property-access/repositories';
import { dbWithSeed, adminRequest, landlordRequest } from './property-access.fixtures';

describe('admin property-access routes', () => {
  it('sends an invitation and notifies the invitee', async () => {
    const { pg, db, close } = await dbWithSeed();

    try {
      const response = await adminRequest(db, '/api/admin/property-access/invitations', {
        method: 'POST',
        body: { landlordId: 4, propertyId: 10 },
      });

      expect(response.status).toBe(201);
      const body = (await response.json()) as {
        message: string;
        data: { invitation: { id: number; status: string; property_name: string } };
      };

      expect(body.message).toBe('Invitation sent');
      expect(body.data.invitation).toMatchObject({
        property_name: 'Haven Space Boarding House',
        status: 'pending',
      });

      const { rows: notifications } = await pg.query<{ type: string; user_id: number }>(
        "SELECT type, user_id FROM notifications WHERE type = 'property_invitation'"
      );

      expect(notifications).toHaveLength(1);
      expect(notifications[0].user_id).toBe(4);
    } finally {
      await close();
    }
  });

  it('rejects invalid invitations', async () => {
    const { db, close } = await dbWithSeed();

    try {
      const ownerInvite = await adminRequest(db, '/api/admin/property-access/invitations', {
        method: 'POST',
        body: { landlordId: 3, propertyId: 10 },
      });

      expect(ownerInvite.status).toBe(400);
      expect(await ownerInvite.json()).toMatchObject({
        error: 'This landlord already owns this property.',
      });

      const unverifiedInvite = await adminRequest(db, '/api/admin/property-access/invitations', {
        method: 'POST',
        body: { landlordId: 5, propertyId: 10 },
      });

      expect(unverifiedInvite.status).toBe(400);
      expect(await unverifiedInvite.json()).toMatchObject({
        error: 'Landlord must be verified and active to receive property access.',
      });

      const missingFields = await adminRequest(db, '/api/admin/property-access/invitations', {
        method: 'POST',
        body: { landlordId: 4 },
      });

      expect(missingFields.status).toBe(400);
    } finally {
      await close();
    }
  });

  it('rejects duplicate pending invitations and invitations to landlords with access', async () => {
    const ctx1 = await dbWithSeed();
    const ctx2 = await dbWithSeed();

    try {
      const first = await adminRequest(ctx1.db, '/api/admin/property-access/invitations', {
        method: 'POST',
        body: { landlordId: 4, propertyId: 10 },
      });

      expect(first.status).toBe(201);

      const duplicate = await adminRequest(ctx1.db, '/api/admin/property-access/invitations', {
        method: 'POST',
        body: { landlordId: 4, propertyId: 10 },
      });

      expect(duplicate.status).toBe(409);
      expect(await duplicate.json()).toMatchObject({
        error: 'This landlord already has a pending invitation to this property.',
      });

      await grantPropertyAccess(ctx2.db, {
        propertyId: 10,
        landlordId: 4,
        grantedBy: 1,
        invitationId: null,
      });

      const hasAccess = await adminRequest(ctx2.db, '/api/admin/property-access/invitations', {
        method: 'POST',
        body: { landlordId: 4, propertyId: 10 },
      });

      expect(hasAccess.status).toBe(409);
      expect(await hasAccess.json()).toMatchObject({
        error: 'This landlord already has access to this property.',
      });
    } finally {
      await ctx1.close();
      await ctx2.close();
    }
  });

  it('lists the property-access overview with authorized landlords and pending invitations', async () => {
    const { db, close } = await dbWithSeed();

    try {
      const invitationId = await createPropertyInvitation(db, {
        propertyId: 10,
        inviteeId: 4,
        invitedBy: 1,
      });
      await acceptPropertyInvitation(db, { invitationId, grantedBy: 1 });

      const response = await adminRequest(db, '/api/admin/property-access');
      const body = (await response.json()) as {
        data: {
          properties: Array<{
            id: number;
            title: string;
            owner: { id: number; name: string };
            authorized_landlords: Array<{ id: number; email: string }>;
            pending_invitations: Array<{ id: number; invitee_id: number }>;
          }>;
        };
      };

      expect(response.status).toBe(200);
      expect(body.data.properties).toHaveLength(1);
      expect(body.data.properties[0]).toMatchObject({
        id: 10,
        title: 'Haven Space Boarding House',
        owner: { id: 3, name: 'Lara Landlord One' },
        authorized_landlords: [{ id: 4, email: 'omar@example.com' }],
        pending_invitations: [],
      });

      const filtered = await adminRequest(db, '/api/admin/property-access?propertyId=10');
      const filteredBody = (await filtered.json()) as { data: { properties: unknown[] } };

      expect(filteredBody.data.properties).toHaveLength(1);
    } finally {
      await close();
    }
  });

  it('revokes a pending invitation and cleans up the notification', async () => {
    const { pg, db, close } = await dbWithSeed();

    try {
      const invitationId = await createPropertyInvitation(db, {
        propertyId: 10,
        inviteeId: 4,
        invitedBy: 1,
      });
      await createPropertyInvitationNotification(db, {
        inviteeId: 4,
        invitationId,
        propertyId: 10,
        propertyName: 'Haven Space Boarding House',
        invitedByName: 'Ada Admin',
      });

      const response = await adminRequest(
        db,
        `/api/admin/property-access/invitations/${invitationId}/revoke`,
        { method: 'POST' }
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ message: 'Invitation revoked' });
      expect(
        (
          await pg.query<{ status: string }>(
            'SELECT status FROM property_invitations WHERE id = $1',
            [invitationId]
          )
        ).rows[0].status
      ).toBe('revoked');
      expect(
        Number(
          (
            await pg.query<{ count: string }>(
              'SELECT COUNT(*) AS count FROM notifications WHERE user_id = 4 AND deleted_at IS NULL'
            )
          ).rows[0].count
        )
      ).toBe(0);

      const double = await adminRequest(
        db,
        `/api/admin/property-access/invitations/${invitationId}/revoke`,
        { method: 'POST' }
      );

      expect(double.status).toBe(409);
    } finally {
      await close();
    }
  });

  it('removes active access and notifies the landlord while keeping their data', async () => {
    const { pg, db, close } = await dbWithSeed();

    try {
      await grantPropertyAccess(db, {
        propertyId: 10,
        landlordId: 4,
        grantedBy: 1,
        invitationId: null,
      });

      const response = await adminRequest(db, '/api/admin/property-access/remove', {
        method: 'POST',
        body: { propertyId: 10, landlordId: 4 },
      });

      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        message: 'Access removed',
        data: { property_id: 10, landlord_id: 4 },
      });
      expect(await findActiveAccess(db, 10, 4)).toBeNull();

      const { rows: notifications } = await pg.query<{
        user_id: number;
        type: string;
        message: string;
        metadata: Record<string, unknown>;
      }>(
        "SELECT user_id, type, message, metadata FROM notifications WHERE type = 'property_access_removed'"
      );

      expect(notifications).toHaveLength(1);
      expect(notifications[0].user_id).toBe(4);
      expect(notifications[0].message).toBe(
        'Your access to "Haven Space Boarding House" has been removed.'
      );
      expect(notifications[0].metadata).toEqual({
        property_id: 10,
        property_name: 'Haven Space Boarding House',
      });
      expect(await countLandlordCreatedData(db, 10, 4)).toEqual({
        rooms: 1,
        tenants: 1,
        payments: 1,
        announcements: 1,
      });

      const again = await adminRequest(db, '/api/admin/property-access/remove', {
        method: 'POST',
        body: { propertyId: 10, landlordId: 4 },
      });

      expect(again.status).toBe(409);
    } finally {
      await close();
    }
  });

  it('returns landlord-created data counts for the removal warning', async () => {
    const { db, close } = await dbWithSeed();

    try {
      await grantPropertyAccess(db, {
        propertyId: 10,
        landlordId: 4,
        grantedBy: 1,
        invitationId: null,
      });

      const response = await adminRequest(
        db,
        '/api/admin/property-access/10/landlord-data?landlordId=4'
      );
      const body = (await response.json()) as {
        data: {
          landlord_id: number;
          landlord_name: string;
          property_name: string;
          created: { rooms: number; tenants: number; payments: number; announcements: number };
        };
      };

      expect(response.status).toBe(200);
      expect(body.data).toMatchObject({
        landlord_id: 4,
        landlord_name: 'Omar Landlord Two',
        property_name: 'Haven Space Boarding House',
        created: { rooms: 1, tenants: 1, payments: 1, announcements: 1 },
      });
    } finally {
      await close();
    }
  });

  it('returns the enriched audit history', async () => {
    const { db, close } = await dbWithSeed();

    try {
      const invitationId = await createPropertyInvitation(db, {
        propertyId: 10,
        inviteeId: 4,
        invitedBy: 1,
      });
      await acceptPropertyInvitation(db, { invitationId, grantedBy: 1 });

      const response = await adminRequest(db, '/api/admin/property-access/history?propertyId=10');
      const body = (await response.json()) as {
        data: {
          events: Array<{
            type: string;
            property_name: string;
            landlord_name: string;
            actor_name: string;
          }>;
        };
      };

      expect(response.status).toBe(200);
      expect(body.data.events.map(event => event.type)).toEqual([
        'invitation_sent',
        'invitation_accepted',
        'access_granted',
      ]);
      expect(body.data.events[0]).toMatchObject({
        property_name: 'Haven Space Boarding House',
        landlord_name: 'Omar Landlord Two',
        actor_name: 'Ada Admin',
      });
    } finally {
      await close();
    }
  });

  it('auto-revokes pending invitations and access when a landlord is suspended', async () => {
    const { pg, db, close } = await dbWithSeed();

    try {
      await createPropertyInvitation(db, { propertyId: 10, inviteeId: 4, invitedBy: 1 });
      await grantPropertyAccess(db, {
        propertyId: 10,
        landlordId: 4,
        grantedBy: 1,
        invitationId: null,
      });

      const response = await adminRequest(db, '/api/admin/users', {
        method: 'PATCH',
        body: { userId: 4, account_status: 'suspended' },
      });

      expect(response.status).toBe(200);
      expect(
        Number(
          (
            await pg.query<{ count: string }>(
              "SELECT COUNT(*) AS count FROM property_invitations WHERE status = 'pending' AND invitee_id = 4"
            )
          ).rows[0].count
        )
      ).toBe(0);
      expect(await findActiveAccess(db, 10, 4)).toBeNull();
    } finally {
      await close();
    }
  });

  it('denies non-admin access', async () => {
    const { db, close } = await dbWithSeed();

    try {
      const response = await landlordRequest(db, '/api/admin/property-access');

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: 'Access denied. Admins only.' });
    } finally {
      await close();
    }
  });
});
