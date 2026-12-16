import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { grantPropertyAccess } from '../src/features/property-access/repositories';
import { dbWithSeed, createEnv, landlordRequest } from './property-access.fixtures';

describe('access-aware landlord properties list', () => {
  it('shows shared properties to authorized landlords with role shared', async () => {
    const { db, close } = await dbWithSeed();

    try {
      await grantPropertyAccess(db, {
        propertyId: 10,
        landlordId: 4,
        grantedBy: 1,
        invitationId: null,
      });

      const response = await landlordRequest(db, '/api/landlord/properties');
      const body = (await response.json()) as {
        data: {
          properties: Array<{
            id: number;
            name: string;
            role: string;
            shared_landlord_count: number;
          }>;
        };
      };

      expect(response.status).toBe(200);
      expect(body.data.properties).toHaveLength(1);
      expect(body.data.properties[0]).toMatchObject({
        id: 10,
        name: 'Haven Space Boarding House',
        role: 'shared',
        shared_landlord_count: 1,
      });
    } finally {
      await close();
    }
  });

  it('counts active shares on the list for owner and shared landlords and returns 0 when none', async () => {
    const { db, close } = await dbWithSeed();

    try {
      const noSharesRes = await app.request(
        'http://localhost/api/landlord/properties',
        { headers: { 'X-User-ID': '3' } },
        createEnv(db)
      );
      const noSharesBody = (await noSharesRes.json()) as {
        data: { properties: Array<{ shared_landlord_count: number }> };
      };
      expect(noSharesBody.data.properties[0].shared_landlord_count).toBe(0);

      await grantPropertyAccess(db, {
        propertyId: 10,
        landlordId: 4,
        grantedBy: 1,
        invitationId: null,
      });
      await grantPropertyAccess(db, {
        propertyId: 10,
        landlordId: 5,
        grantedBy: 1,
        invitationId: null,
      });

      for (const userId of ['3', '4', '5']) {
        const res = await app.request(
          'http://localhost/api/landlord/properties',
          { headers: { 'X-User-ID': userId } },
          createEnv(db)
        );
        const body = (await res.json()) as {
          data: { properties: Array<{ shared_landlord_count: number }> };
        };
        expect(res.status).toBe(200);
        expect(body.data.properties[0].shared_landlord_count).toBe(2);
      }
    } finally {
      await close();
    }
  });

  it('shows owned properties with role owner to the primary landlord', async () => {
    const { db, close } = await dbWithSeed();

    try {
      const response = await app.request(
        'http://localhost/api/landlord/properties',
        { headers: { 'X-User-ID': '3' } },
        createEnv(db)
      );
      const body = (await response.json()) as {
        data: { properties: Array<{ id: number; role: string }> };
      };

      expect(response.status).toBe(200);
      expect(body.data.properties).toHaveLength(1);
      expect(body.data.properties[0]).toMatchObject({ id: 10, role: 'owner' });
    } finally {
      await close();
    }
  });

  it('does not leak properties the landlord has no access to', async () => {
    const { db, close } = await dbWithSeed();

    try {
      const response = await app.request(
        'http://localhost/api/landlord/properties',
        { headers: { 'X-User-ID': '5' } },
        createEnv(db)
      );
      const body = (await response.json()) as { data: { properties: unknown[] } };

      expect(response.status).toBe(200);
      expect(body.data.properties).toHaveLength(0);
    } finally {
      await close();
    }
  });
});

describe('access-aware landlord property detail', () => {
  it('lets the owner see the read-only authorized landlords list', async () => {
    const { db, close } = await dbWithSeed();

    try {
      await grantPropertyAccess(db, {
        propertyId: 10,
        landlordId: 4,
        grantedBy: 1,
        invitationId: null,
      });

      const response = await app.request(
        'http://localhost/api/landlord/properties?id=10',
        { headers: { 'X-User-ID': '3' } },
        createEnv(db)
      );
      const body = (await response.json()) as {
        data: {
          role: string;
          owner?: unknown;
          authorized_landlords: Array<{ id: number; email: string; granted_at: string }>;
        };
      };

      expect(response.status).toBe(200);
      expect(body.data.role).toBe('owner');
      expect(body.data.owner).toBeUndefined();
      expect(body.data.authorized_landlords).toHaveLength(1);
      expect(body.data.authorized_landlords[0]).toMatchObject({
        id: 4,
        email: 'omar@example.com',
      });
    } finally {
      await close();
    }
  });

  it('lets a shared landlord view the detail with owner identity and without the authorized list', async () => {
    const { db, close } = await dbWithSeed();

    try {
      await grantPropertyAccess(db, {
        propertyId: 10,
        landlordId: 4,
        grantedBy: 1,
        invitationId: null,
      });

      const response = await landlordRequest(db, '/api/landlord/properties?id=10');
      const body = (await response.json()) as {
        data: {
          role: string;
          owner?: { id: number; name: string; email: string };
          authorized_landlords?: unknown;
        };
      };

      expect(response.status).toBe(200);
      expect(body.data.role).toBe('shared');
      expect(body.data.owner).toEqual({
        id: 3,
        name: 'Lara Landlord One',
        email: 'lara@example.com',
      });
      expect(body.data.authorized_landlords).toBeUndefined();
    } finally {
      await close();
    }
  });

  it('keeps the detail hidden from landlords without access', async () => {
    const { db, close } = await dbWithSeed();

    try {
      const response = await app.request(
        'http://localhost/api/landlord/properties?id=10',
        { headers: { 'X-User-ID': '5' } },
        createEnv(db)
      );

      expect(response.status).toBe(404);
    } finally {
      await close();
    }
  });
});
