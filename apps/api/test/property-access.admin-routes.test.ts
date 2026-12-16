import { describe, expect, it } from 'bun:test';

import {
  acceptPropertyInvitation,
  countLandlordCreatedData,
  createPropertyInvitation,
  createPropertyInvitationNotification,
  findActiveAccess,
  grantPropertyAccess,
} from '../src/features/property-access/repositories';
import {
  createSqliteD1,
  dbWithSeed,
  adminRequest,
  landlordRequest,
} from './property-access.fixtures';

describe('admin property-access routes', () => {
  it('sends an invitation and notifies the invitee', async () => {
    const sqlite = dbWithSeed();

    const response = await adminRequest(sqlite, '/api/admin/property-access/invitations', {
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

    const notifications = sqlite
      .prepare("SELECT type, user_id FROM notifications WHERE type = 'property_invitation'")
      .all() as Array<{ type: string; user_id: number }>;

    expect(notifications).toHaveLength(1);
    expect(notifications[0].user_id).toBe(4);
  });

  it('rejects invalid invitations', async () => {
    const sqlite = dbWithSeed();

    const ownerInvite = await adminRequest(sqlite, '/api/admin/property-access/invitations', {
      method: 'POST',
      body: { landlordId: 3, propertyId: 10 },
    });

    expect(ownerInvite.status).toBe(400);
    expect(await ownerInvite.json()).toMatchObject({
      error: 'This landlord already owns this property.',
    });

    const unverifiedInvite = await adminRequest(sqlite, '/api/admin/property-access/invitations', {
      method: 'POST',
      body: { landlordId: 5, propertyId: 10 },
    });

    expect(unverifiedInvite.status).toBe(400);
    expect(await unverifiedInvite.json()).toMatchObject({
      error: 'Landlord must be verified and active to receive property access.',
    });

    const missingFields = await adminRequest(sqlite, '/api/admin/property-access/invitations', {
      method: 'POST',
      body: { landlordId: 4 },
    });

    expect(missingFields.status).toBe(400);
  });

  it('rejects duplicate pending invitations and invitations to landlords with access', async () => {
    const sqlite = dbWithSeed();

    const first = await adminRequest(sqlite, '/api/admin/property-access/invitations', {
      method: 'POST',
      body: { landlordId: 4, propertyId: 10 },
    });

    expect(first.status).toBe(201);

    const duplicate = await adminRequest(sqlite, '/api/admin/property-access/invitations', {
      method: 'POST',
      body: { landlordId: 4, propertyId: 10 },
    });

    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toMatchObject({
      error: 'This landlord already has a pending invitation to this property.',
    });

    const sqlite2 = dbWithSeed();
    const db = createSqliteD1(sqlite2);
    await grantPropertyAccess(db, {
      propertyId: 10,
      landlordId: 4,
      grantedBy: 1,
      invitationId: null,
    });

    const hasAccess = await adminRequest(sqlite2, '/api/admin/property-access/invitations', {
      method: 'POST',
      body: { landlordId: 4, propertyId: 10 },
    });

    expect(hasAccess.status).toBe(409);
    expect(await hasAccess.json()).toMatchObject({
      error: 'This landlord already has access to this property.',
    });
  });

  it('lists the property-access overview with authorized landlords and pending invitations', async () => {
    const sqlite = dbWithSeed();
    const db = createSqliteD1(sqlite);
    const invitationId = await createPropertyInvitation(db, {
      propertyId: 10,
      inviteeId: 4,
      invitedBy: 1,
    });
    await acceptPropertyInvitation(db, { invitationId, grantedBy: 1 });

    const response = await adminRequest(sqlite, '/api/admin/property-access');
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

    const filtered = await adminRequest(sqlite, '/api/admin/property-access?propertyId=10');
    const filteredBody = (await filtered.json()) as { data: { properties: unknown[] } };

    expect(filteredBody.data.properties).toHaveLength(1);
  });

  it('revokes a pending invitation and cleans up the notification', async () => {
    const sqlite = dbWithSeed();
    const db = createSqliteD1(sqlite);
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
      sqlite,
      `/api/admin/property-access/invitations/${invitationId}/revoke`,
      { method: 'POST' }
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ message: 'Invitation revoked' });
    expect(
      (
        sqlite
          .prepare('SELECT status FROM property_invitations WHERE id = ?')
          .get(invitationId) as { status: string }
      ).status
    ).toBe('revoked');
    expect(
      sqlite
        .prepare(
          'SELECT COUNT(*) AS count FROM notifications WHERE user_id = 4 AND deleted_at IS NULL'
        )
        .get() as { count: number }
    ).toEqual({ count: 0 });

    const double = await adminRequest(
      sqlite,
      `/api/admin/property-access/invitations/${invitationId}/revoke`,
      { method: 'POST' }
    );

    expect(double.status).toBe(409);
  });

  it('removes active access and notifies the landlord while keeping their data', async () => {
    const sqlite = dbWithSeed();
    const db = createSqliteD1(sqlite);
    await grantPropertyAccess(db, {
      propertyId: 10,
      landlordId: 4,
      grantedBy: 1,
      invitationId: null,
    });

    const response = await adminRequest(sqlite, '/api/admin/property-access/remove', {
      method: 'POST',
      body: { propertyId: 10, landlordId: 4 },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      message: 'Access removed',
      data: { property_id: 10, landlord_id: 4 },
    });
    expect(await findActiveAccess(db, 10, 4)).toBeNull();

    const notifications = sqlite
      .prepare(
        "SELECT user_id, type, message, metadata FROM notifications WHERE type = 'property_access_removed'"
      )
      .all() as Array<{ user_id: number; type: string; message: string; metadata: string }>;

    expect(notifications).toHaveLength(1);
    expect(notifications[0].user_id).toBe(4);
    expect(notifications[0].message).toBe(
      'Your access to "Haven Space Boarding House" has been removed.'
    );
    expect(JSON.parse(notifications[0].metadata)).toEqual({
      property_id: 10,
      property_name: 'Haven Space Boarding House',
    });
    expect(await countLandlordCreatedData(db, 10, 4)).toEqual({
      rooms: 1,
      tenants: 1,
      payments: 1,
      announcements: 1,
    });

    const again = await adminRequest(sqlite, '/api/admin/property-access/remove', {
      method: 'POST',
      body: { propertyId: 10, landlordId: 4 },
    });

    expect(again.status).toBe(409);
  });

  it('returns landlord-created data counts for the removal warning', async () => {
    const sqlite = dbWithSeed();
    await grantPropertyAccess(createSqliteD1(sqlite), {
      propertyId: 10,
      landlordId: 4,
      grantedBy: 1,
      invitationId: null,
    });

    const response = await adminRequest(
      sqlite,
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
  });

  it('returns the enriched audit history', async () => {
    const sqlite = dbWithSeed();
    const db = createSqliteD1(sqlite);
    const invitationId = await createPropertyInvitation(db, {
      propertyId: 10,
      inviteeId: 4,
      invitedBy: 1,
    });
    await acceptPropertyInvitation(db, { invitationId, grantedBy: 1 });

    const response = await adminRequest(sqlite, '/api/admin/property-access/history?propertyId=10');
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
  });

  it('auto-revokes pending invitations and access when a landlord is suspended', async () => {
    const sqlite = dbWithSeed();
    const db = createSqliteD1(sqlite);
    await createPropertyInvitation(db, { propertyId: 10, inviteeId: 4, invitedBy: 1 });
    await grantPropertyAccess(db, {
      propertyId: 10,
      landlordId: 4,
      grantedBy: 1,
      invitationId: null,
    });

    const response = await adminRequest(sqlite, '/api/admin/users', {
      method: 'PATCH',
      body: { userId: 4, account_status: 'suspended' },
    });

    expect(response.status).toBe(200);
    expect(
      sqlite
        .prepare(
          "SELECT COUNT(*) AS count FROM property_invitations WHERE status = 'pending' AND invitee_id = 4"
        )
        .get() as { count: number }
    ).toEqual({ count: 0 });
    expect(await findActiveAccess(db, 10, 4)).toBeNull();
  });

  it('denies non-admin access', async () => {
    const sqlite = dbWithSeed();

    const response = await landlordRequest(sqlite, '/api/admin/property-access');

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'Access denied. Admins only.' });
  });
});
