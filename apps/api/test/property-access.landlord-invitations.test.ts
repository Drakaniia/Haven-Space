import { describe, expect, it } from 'vitest';

import app from '../src/index';
import {
  acceptPropertyInvitation,
  createPropertyInvitation,
  createPropertyInvitationNotification,
  findActiveAccess,
} from '../src/features/property-access/repositories';
import { dbWithSeed, createEnv, adminRequest, landlordRequest } from './property-access.fixtures';

describe('landlord invitation routes', () => {
  it("lists the caller's invitations with property and owner info", async () => {
    const { db, close } = await dbWithSeed();

    try {
      await createPropertyInvitation(db, { propertyId: 10, inviteeId: 4, invitedBy: 1 });

      const response = await landlordRequest(db, '/api/landlord/invitations');
      const body = (await response.json()) as {
        data: {
          invitations: Array<{
            id: number;
            property_id: number;
            property_name: string;
            owner_name: string;
            status: string;
          }>;
        };
      };

      expect(response.status).toBe(200);
      expect(body.data.invitations).toHaveLength(1);
      expect(body.data.invitations[0]).toMatchObject({
        property_id: 10,
        property_name: 'Haven Space Boarding House',
        owner_name: 'Lara Landlord One',
        status: 'pending',
      });
    } finally {
      await close();
    }
  });

  it('accepts a pending invitation and grants access', async () => {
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

      const response = await landlordRequest(
        db,
        `/api/landlord/invitations/${invitationId}/accept`,
        { method: 'POST' }
      );
      const body = (await response.json()) as {
        message: string;
        data: { access: { property_id: number; property_name: string; role: string } };
      };

      expect(response.status).toBe(200);
      expect(body).toEqual({
        message: 'Invitation accepted',
        data: {
          access: {
            property_id: 10,
            property_name: 'Haven Space Boarding House',
            role: 'shared',
          },
        },
      });

      const access = await findActiveAccess(db, 10, 4);

      expect(access).toMatchObject({ property_id: 10, landlord_id: 4, granted_by: 1 });

      const notificationCount = Number(
        (
          await pg.query<{ count: string }>(
            'SELECT COUNT(*) AS count FROM notifications WHERE user_id = 4 AND deleted_at IS NULL'
          )
        ).rows[0].count
      );

      expect(notificationCount).toBe(0);
    } finally {
      await close();
    }
  });

  it('rejects a pending invitation', async () => {
    const { pg, db, close } = await dbWithSeed();

    try {
      const invitationId = await createPropertyInvitation(db, {
        propertyId: 10,
        inviteeId: 4,
        invitedBy: 1,
      });

      const response = await landlordRequest(
        db,
        `/api/landlord/invitations/${invitationId}/reject`,
        { method: 'POST' }
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ message: 'Invitation rejected' });
      expect(
        (
          await pg.query<{ status: string }>(
            'SELECT status FROM property_invitations WHERE id = $1',
            [invitationId]
          )
        ).rows[0].status
      ).toBe('rejected');
      expect(await findActiveAccess(db, 10, 4)).toBeNull();
    } finally {
      await close();
    }
  });

  it('blocks accepting or rejecting invitations addressed to someone else', async () => {
    const { db, close } = await dbWithSeed();

    try {
      const invitationId = await createPropertyInvitation(db, {
        propertyId: 10,
        inviteeId: 3,
        invitedBy: 1,
      });

      const accept = await landlordRequest(db, `/api/landlord/invitations/${invitationId}/accept`, {
        method: 'POST',
      });

      expect(accept.status).toBe(404);
      expect(await accept.json()).toEqual({ error: 'Invitation not found' });

      const reject = await landlordRequest(db, `/api/landlord/invitations/${invitationId}/reject`, {
        method: 'POST',
      });

      expect(reject.status).toBe(404);
    } finally {
      await close();
    }
  });

  it('blocks acting on a non-pending invitation', async () => {
    const { db, close } = await dbWithSeed();

    try {
      const invitationId = await createPropertyInvitation(db, {
        propertyId: 10,
        inviteeId: 4,
        invitedBy: 1,
      });
      await acceptPropertyInvitation(db, { invitationId, grantedBy: 1 });

      const response = await landlordRequest(
        db,
        `/api/landlord/invitations/${invitationId}/accept`,
        { method: 'POST' }
      );

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        error: 'This invitation can no longer be accepted.',
      });
    } finally {
      await close();
    }
  });

  it('blocks unverified landlords from accepting', async () => {
    const { db, close } = await dbWithSeed();

    try {
      const invitationId = await createPropertyInvitation(db, {
        propertyId: 10,
        inviteeId: 5,
        invitedBy: 1,
      });

      const response = await app.request(
        `http://localhost/api/landlord/invitations/${invitationId}/accept`,
        { method: 'POST', headers: { 'X-User-ID': '5' } },
        createEnv(db)
      );

      expect(response.status).toBe(403);
    } finally {
      await close();
    }
  });

  it('denies non-landlord roles', async () => {
    const { db, close } = await dbWithSeed();

    try {
      const response = await adminRequest(db, '/api/landlord/invitations');

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        error: 'Forbidden: You do not have permission to access this resource',
      });
    } finally {
      await close();
    }
  });
});
