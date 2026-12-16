import { describe, expect, it } from 'vitest';

import {
  acceptPropertyInvitation,
  countLandlordCreatedData,
  createPropertyInvitation,
  createPropertyInvitationNotification,
  createPropertyAccessRemovedNotification,
  findActiveAccess,
  findInviteeLandlord,
  findPendingInvitation,
  findPropertyForAccess,
  grantPropertyAccess,
  listAccessiblePropertyIds,
  listAuthorizedLandlords,
  listInvitationsForInvitee,
  listPendingInvitationsForProperty,
  listPropertyAccessHistory,
  listPropertyAccessOverview,
  rejectPropertyInvitation,
  removePropertyAccess,
  revokeAllForLandlord,
  revokeAllForProperty,
  revokePropertyInvitation,
} from '../src/features/property-access/repositories';
import { dbWithSeed } from './property-access.fixtures';

describe('property invitations', () => {
  it('creates a pending invitation and finds it', async () => {
    const { db, close } = await dbWithSeed();

    try {
      const invitationId = await createPropertyInvitation(db, {
        propertyId: 10,
        inviteeId: 4,
        invitedBy: 1,
      });

      expect(invitationId).toBeGreaterThan(0);

      const pending = await findPendingInvitation(db, 10, 4);

      expect(pending).toMatchObject({
        id: invitationId,
        property_id: 10,
        invitee_id: 4,
        invited_by: 1,
        status: 'pending',
      });

      const invitee = await findInviteeLandlord(db, 4);

      expect(invitee).toMatchObject({ id: 4, role: 'landlord', is_verified: true });

      const unverified = await findInviteeLandlord(db, 5);

      expect(unverified?.is_verified).toBe(false);

      const property = await findPropertyForAccess(db, 10);

      expect(property).toMatchObject({ id: 10, landlord_id: 3 });

      const pendingList = await listPendingInvitationsForProperty(db, 10);

      expect(pendingList).toHaveLength(1);
      expect(pendingList[0]).toMatchObject({
        id: invitationId,
        invitee_id: 4,
        invitee_email: 'omar@example.com',
      });
    } finally {
      await close();
    }
  });

  it('lists invitations for an invitee with property and owner info', async () => {
    const { db, close } = await dbWithSeed();

    try {
      await createPropertyInvitation(db, { propertyId: 10, inviteeId: 4, invitedBy: 1 });

      const invitations = await listInvitationsForInvitee(db, 4);

      expect(invitations).toHaveLength(1);
      expect(invitations[0]).toMatchObject({
        property_id: 10,
        property_name: 'Haven Space Boarding House',
        owner_first_name: 'Lara',
        owner_last_name: 'Landlord One',
        status: 'pending',
      });
    } finally {
      await close();
    }
  });

  it('accepts an invitation and grants access', async () => {
    const { db, close } = await dbWithSeed();

    try {
      const invitationId = await createPropertyInvitation(db, {
        propertyId: 10,
        inviteeId: 4,
        invitedBy: 1,
      });

      const accessId = await acceptPropertyInvitation(db, {
        invitationId,
        grantedBy: 1,
      });

      expect(accessId).toBeGreaterThan(0);

      const access = await findActiveAccess(db, 10, 4);

      expect(access).toMatchObject({
        id: accessId,
        property_id: 10,
        landlord_id: 4,
        invitation_id: invitationId,
        removed_at: null,
      });

      const pending = await findPendingInvitation(db, 10, 4);

      expect(pending).toBeNull();

      expect(await listAccessiblePropertyIds(db, 4)).toEqual([10]);
      expect(await listAuthorizedLandlords(db, 10)).toMatchObject([
        { landlord_id: 4, email: 'omar@example.com' },
      ]);
    } finally {
      await close();
    }
  });

  it('rejects and revokes pending invitations', async () => {
    const { pg, db, close } = await dbWithSeed();

    try {
      const rejectedId = await createPropertyInvitation(db, {
        propertyId: 10,
        inviteeId: 4,
        invitedBy: 1,
      });
      const rejectedChanges = await rejectPropertyInvitation(db, rejectedId);

      expect(rejectedChanges).toBe(1);
      expect(
        (
          await pg.query<{ status: string; rejected_at: string | null }>(
            'SELECT status, rejected_at FROM property_invitations WHERE id = $1',
            [rejectedId]
          )
        ).rows[0].status
      ).toBe('rejected');
      expect(await findActiveAccess(db, 10, 4)).toBeNull();

      const revokedId = await createPropertyInvitation(db, {
        propertyId: 10,
        inviteeId: 4,
        invitedBy: 1,
      });
      const revokedChanges = await revokePropertyInvitation(db, revokedId, 1);

      expect(revokedChanges).toBe(1);
      const revokedRow = (
        await pg.query<{ status: string; revoked_by: number | null }>(
          'SELECT status, revoked_by FROM property_invitations WHERE id = $1',
          [revokedId]
        )
      ).rows[0];
      expect(revokedRow.status).toBe('revoked');
      expect(revokedRow.revoked_by).toBe(1);

      const doubleRevoke = await revokePropertyInvitation(db, revokedId, 1);

      expect(doubleRevoke).toBe(0);
    } finally {
      await close();
    }
  });

  it('removes active access but keeps the data with the property', async () => {
    const { db, close } = await dbWithSeed();

    try {
      const accessId = await grantPropertyAccess(db, {
        propertyId: 10,
        landlordId: 4,
        grantedBy: 1,
        invitationId: null,
      });

      expect(accessId).toBeGreaterThan(0);

      const changes = await removePropertyAccess(db, 10, 4, 1);

      expect(changes).toBe(1);
      expect(await findActiveAccess(db, 10, 4)).toBeNull();

      const counts = await countLandlordCreatedData(db, 10, 4);

      expect(counts).toEqual({ rooms: 1, tenants: 1, payments: 1, announcements: 1 });

      const again = await removePropertyAccess(db, 10, 4, 1);

      expect(again).toBe(0);
    } finally {
      await close();
    }
  });

  it('counts landlord-created data per property', async () => {
    const { db, close } = await dbWithSeed();

    try {
      const counts = await countLandlordCreatedData(db, 10, 4);

      expect(counts).toEqual({ rooms: 1, tenants: 1, payments: 1, announcements: 1 });

      const ownerCounts = await countLandlordCreatedData(db, 10, 3);

      expect(ownerCounts).toEqual({ rooms: 1, tenants: 0, payments: 1, announcements: 1 });
    } finally {
      await close();
    }
  });

  it('auto-revokes everything for a landlord and for a property', async () => {
    const { pg, db, close } = await dbWithSeed();

    try {
      await createPropertyInvitation(db, { propertyId: 10, inviteeId: 4, invitedBy: 1 });
      await grantPropertyAccess(db, {
        propertyId: 10,
        landlordId: 4,
        grantedBy: 1,
        invitationId: null,
      });

      await revokeAllForLandlord(db, 4, 1);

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

      await createPropertyInvitation(db, { propertyId: 10, inviteeId: 4, invitedBy: 1 });
      await grantPropertyAccess(db, {
        propertyId: 10,
        landlordId: 4,
        grantedBy: 1,
        invitationId: null,
      });

      await revokeAllForProperty(db, 10, 1);

      expect(
        Number(
          (
            await pg.query<{ count: string }>(
              "SELECT COUNT(*) AS count FROM property_invitations WHERE status = 'pending' AND property_id = 10"
            )
          ).rows[0].count
        )
      ).toBe(0);
      expect(await findActiveAccess(db, 10, 4)).toBeNull();
    } finally {
      await close();
    }
  });

  it('lists the audit history in chronological order', async () => {
    const { db, close } = await dbWithSeed();

    try {
      const invitationId = await createPropertyInvitation(db, {
        propertyId: 10,
        inviteeId: 4,
        invitedBy: 1,
      });
      await acceptPropertyInvitation(db, { invitationId, grantedBy: 1 });
      await removePropertyAccess(db, 10, 4, 1);

      const history = await listPropertyAccessHistory(db, { propertyId: 10 });

      const types = history.map(event => event.type);

      expect(types).toEqual([
        'invitation_sent',
        'invitation_accepted',
        'access_granted',
        'access_removed',
      ]);
      expect(history[0]).toMatchObject({
        type: 'invitation_sent',
        invitation_id: invitationId,
        property_id: 10,
        landlord_id: 4,
        actor_id: 1,
      });
      expect(history[history.length - 1]).toMatchObject({
        type: 'access_removed',
        landlord_id: 4,
        actor_id: 1,
      });
    } finally {
      await close();
    }
  });

  it('lists properties for the admin access overview', async () => {
    const { db, close } = await dbWithSeed();

    try {
      const overview = await listPropertyAccessOverview(db);

      expect(overview).toHaveLength(1);
      expect(overview[0]).toMatchObject({
        property_id: 10,
        property_title: 'Haven Space Boarding House',
        owner_id: 3,
        owner_first_name: 'Lara',
      });
    } finally {
      await close();
    }
  });

  it('creates invitation and removal notifications', async () => {
    const { pg, db, close } = await dbWithSeed();

    try {
      await createPropertyInvitationNotification(db, {
        inviteeId: 4,
        invitationId: 77,
        propertyId: 10,
        propertyName: 'Haven Space Boarding House',
        invitedByName: 'Ada Admin',
      });
      await createPropertyAccessRemovedNotification(db, {
        landlordId: 4,
        propertyId: 10,
        propertyName: 'Haven Space Boarding House',
      });

      const { rows } = await pg.query<{
        user_id: number;
        type: string;
        title: string;
        metadata: Record<string, unknown>;
      }>(
        'SELECT user_id, type, title, metadata FROM notifications WHERE user_id = 4 ORDER BY id ASC'
      );

      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({
        type: 'property_invitation',
        title: 'Property access invitation',
      });
      expect(rows[0].metadata).toMatchObject({
        invitation_id: 77,
        property_id: 10,
      });
      expect(rows[1]).toMatchObject({
        type: 'property_access_removed',
        title: 'Access removed',
      });
    } finally {
      await close();
    }
  });
});
