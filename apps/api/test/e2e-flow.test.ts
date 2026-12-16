import { afterEach, describe, expect, it } from 'vitest';
import { hash } from 'bcryptjs';

import app from '../src/index';
import { authHeaders, createEnv, createTestDb, listingPayload } from './e2e-flow.fixtures';

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const close = cleanups.pop();
    if (close) {
      await close();
    }
  }
});

describe('phase 7 flow smoke test', () => {
  it('covers landlord approval, listing visibility, and boarder application flow', async () => {
    const { pg, db, close } = await createTestDb();
    cleanups.push(close);
    const env = createEnv(db);

    const landlordSignup = await app.request(
      'http://localhost/auth/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firstName: 'Lara',
          lastName: 'Owner',
          email: 'lara.owner@example.com',
          password: 'StrongPass123',
          role: 'landlord',
          businessName: 'Flow Rentals',
          businessDescription: 'Managed rooms for students',
          phoneNumber: '09171234567',
          city: 'Manila',
          province: 'Metro Manila',
          experienceLevel: 'new',
        }),
      },
      env
    );
    const landlordSignupBody = (await landlordSignup.json()) as {
      access_token: string;
      user: { id: number; account_status: string; verification_status: string };
    };

    expect(landlordSignup.status).toBe(200);
    // Created right away, like a Google landlord; verification comes later.
    expect(landlordSignupBody.user.account_status).toBe('active');
    expect(landlordSignupBody.user.verification_status).toBe('pending');

    const blockedListing = await app.request(
      'http://localhost/api/landlord/listings',
      {
        method: 'POST',
        headers: authHeaders(landlordSignupBody.access_token),
        body: JSON.stringify(listingPayload),
      },
      env
    );

    expect(blockedListing.status).toBe(403);
    expect(await blockedListing.json()).toEqual({
      error: 'Email verification required',
      message: 'Please verify your email address before accessing landlord features.',
    });

    const adminPasswordHash = await hash('AdminPass123', 10);
    await pg.query(
      `
        INSERT INTO users (
          first_name,
          last_name,
          email,
          password_hash,
          role,
          is_verified,
          email_verified,
          account_status
        )
        VALUES ($1, $2, $3, $4, 'admin', true, true, 'active')
      `,
      ['Ada', 'Admin', 'admin@example.com', adminPasswordHash]
    );

    const adminLogin = await app.request(
      'http://localhost/auth/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@example.com', password: 'AdminPass123' }),
      },
      env
    );
    const adminLoginBody = (await adminLogin.json()) as { access_token: string };

    expect(adminLogin.status).toBe(200);

    // Approval now requires all four verification documents on file. Uploads have
    // their own coverage in landlord-verification.test.ts, so seed a complete bundle
    // here to keep this smoke test focused on the approval hand-off.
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
        [
          landlordSignupBody.user.id,
          documentType,
          `https://utfs.io/f/${documentType}-key`,
          `${documentType}.jpg`,
        ]
      );
    }

    const pendingLandlords = await app.request(
      'http://localhost/api/admin/landlords?status=pending',
      {
        headers: { Authorization: `Bearer ${adminLoginBody.access_token}` },
      },
      env
    );
    const pendingLandlordsBody = (await pendingLandlords.json()) as {
      data: Array<{ id: number; email: string }>;
    };

    expect(pendingLandlords.status).toBe(200);
    expect(pendingLandlordsBody.data.map(landlord => landlord.email)).toContain(
      'lara.owner@example.com'
    );

    const approval = await app.request(
      'http://localhost/api/admin/landlords',
      {
        method: 'POST',
        headers: authHeaders(adminLoginBody.access_token),
        body: JSON.stringify({ landlordId: landlordSignupBody.user.id, action: 'approve' }),
      },
      env
    );

    expect(approval.status).toBe(200);
    expect(await approval.json()).toEqual({
      message: 'Landlord verification updated successfully',
    });

    const landlordMe = await app.request(
      'http://localhost/auth/me',
      {
        headers: { Authorization: `Bearer ${landlordSignupBody.access_token}` },
      },
      env
    );
    const landlordMeBody = (await landlordMe.json()) as {
      user: { account_status: string; verification_status: string; is_verified: boolean };
    };

    expect(landlordMe.status).toBe(200);
    expect(landlordMeBody.user.account_status).toBe('active');
    expect(landlordMeBody.user.verification_status).toBe('approved');
    expect(landlordMeBody.user.is_verified).toBe(true);

    const listing = await app.request(
      'http://localhost/api/landlord/listings',
      {
        method: 'POST',
        headers: authHeaders(landlordSignupBody.access_token),
        body: JSON.stringify(listingPayload),
      },
      env
    );
    const listingBody = (await listing.json()) as { data: { id: number; room_ids: number[] } };

    expect(listing.status).toBe(201);
    expect(listingBody.data.id).toBeGreaterThan(0);
    expect(listingBody.data.room_ids).toHaveLength(1);

    /** Two axes gate visibility now (`edit-listing-property-info` D17/R13). */
    async function publicTitles(): Promise<string[]> {
      const response = await app.request(
        'http://localhost/api/rooms/public?search=Flow%20House',
        {},
        env
      );
      const body = (await response.json()) as {
        data: { properties: Array<{ id: number; title: string }> };
      };

      expect(response.status).toBe(200);

      return body.data.properties.map(property => property.title);
    }

    // A new listing is a draft (`edit-listing-property-info` D4/R14) — boarders
    // cannot see it before the landlord publishes it and an admin approves it.
    expect(await publicTitles()).not.toContain('Flow House');

    const publish = await app.request(
      `http://localhost/api/landlord/listings/${listingBody.data.id}`,
      {
        method: 'PUT',
        headers: authHeaders(landlordSignupBody.access_token),
        body: JSON.stringify({ status: 'available' }),
      },
      env
    );

    expect(publish.status).toBe(200);

    // Still invisible: the landlord's Published is a request for review, and the
    // listing was created awaiting moderation.
    expect(await publicTitles()).not.toContain('Flow House');

    const moderation = await app.request(
      'http://localhost/api/admin/properties',
      {
        method: 'POST',
        headers: authHeaders(adminLoginBody.access_token),
        body: JSON.stringify({ propertyId: listingBody.data.id, action: 'publish' }),
      },
      env
    );

    expect(moderation.status).toBe(200);

    // Both conditions met — now boarders can find it.
    expect(await publicTitles()).toContain('Flow House');

    const publicRooms = await app.request(
      'http://localhost/api/rooms/public?search=Flow%20House',
      {},
      env
    );
    const publicRoomsBody = (await publicRooms.json()) as {
      data: { properties: Array<{ id: number; title: string }> };
    };

    expect(publicRooms.status).toBe(200);
    expect(publicRoomsBody.data.properties.some(property => property.title === 'Flow House')).toBe(
      true
    );

    // Unpublishing now genuinely hides an approved listing (`edit-listing-property-info`
    // D17) — before this pass the public queries ignored the landlord's status.
    const unpublish = await app.request(
      `http://localhost/api/landlord/listings/${listingBody.data.id}`,
      {
        method: 'PUT',
        headers: authHeaders(landlordSignupBody.access_token),
        body: JSON.stringify({ status: 'hidden' }),
      },
      env
    );

    expect(unpublish.status).toBe(200);
    expect(await publicTitles()).not.toContain('Flow House');

    // …and publishing it again is instant: the admin's approval survives the round
    // trip rather than resetting to pending review (D11).
    const republish = await app.request(
      `http://localhost/api/landlord/listings/${listingBody.data.id}`,
      {
        method: 'PUT',
        headers: authHeaders(landlordSignupBody.access_token),
        body: JSON.stringify({ status: 'available' }),
      },
      env
    );

    expect(republish.status).toBe(200);
    expect(await publicTitles()).toContain('Flow House');

    const boarderSignup = await app.request(
      'http://localhost/api/auth/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firstName: 'Benny',
          lastName: 'Boarder',
          email: 'benny.boarder@example.com',
          password: 'StrongPass123',
          role: 'boarder',
        }),
      },
      env
    );
    const boarderSignupBody = (await boarderSignup.json()) as {
      access_token: string;
      user: { boarder_status: string };
    };

    expect(boarderSignup.status).toBe(200);
    expect(boarderSignupBody.user.boarder_status).toBe('new');

    const application = await app.request(
      'http://localhost/api/boarder/applications',
      {
        method: 'POST',
        headers: authHeaders(boarderSignupBody.access_token),
        body: JSON.stringify({
          room_id: listingBody.data.room_ids[0],
          landlord_id: landlordSignupBody.user.id,
          message: 'I would like to apply for this room.',
        }),
      },
      env
    );
    const applicationBody = (await application.json()) as {
      success: boolean;
      data: { status: string };
    };

    expect(application.status).toBe(201);
    expect(applicationBody.success).toBe(true);
    expect(applicationBody.data.status).toBe('pending');

    const boarderApplications = await app.request(
      'http://localhost/api/boarder/applications',
      {
        headers: { Authorization: `Bearer ${boarderSignupBody.access_token}` },
      },
      env
    );
    const boarderApplicationsBody = (await boarderApplications.json()) as {
      data: Array<{ status: string; property_title: string }>;
    };

    expect(boarderApplications.status).toBe(200);
    expect(boarderApplicationsBody.data).toHaveLength(1);
    expect(boarderApplicationsBody.data[0].status).toBe('pending');
    expect(boarderApplicationsBody.data[0].property_title).toBe('Flow House');

    const boarderLoginAfterApply = await app.request(
      'http://localhost/auth/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'benny.boarder@example.com',
          password: 'StrongPass123',
        }),
      },
      env
    );
    const boarderLoginAfterApplyBody = (await boarderLoginAfterApply.json()) as {
      user: { boarder_status: string };
    };

    expect(boarderLoginAfterApply.status).toBe(200);
    expect(boarderLoginAfterApplyBody.user.boarder_status).toBe('applied_pending');
  });
});
