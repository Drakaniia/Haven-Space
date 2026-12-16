import { describe, expect, it } from 'bun:test';

import app from '../src/index';
import {
  applicationDetail,
  createSequenceEnv,
  landlordApplication,
  landlordUser,
} from './applications.fixtures';

describe('application read routes', () => {
  it('returns landlord applications with the PHP response shape', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/landlord/applications',
      { headers: { 'X-User-ID': '3' } },
      createSequenceEnv([{ first: landlordUser }, { all: [landlordApplication] }], capturedBinds)
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: [landlordApplication] });
    expect(capturedBinds).toEqual([[3], [3, 3]]);
  });

  it('updates application status for a verified landlord with the PHP response shape', async () => {
    const capturedBinds: unknown[][] = [];
    const acceptedApplication = { ...applicationDetail, status: 'accepted' };
    const response = await app.request(
      'http://localhost/api/landlord/applications/20/status',
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({ status: 'accepted' }),
      },
      createSequenceEnv(
        [
          { first: landlordUser },
          { first: applicationDetail },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
          { first: acceptedApplication },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: acceptedApplication,
      message: 'Status updated successfully',
    });
    expect(capturedBinds).toEqual([[3], [20], ['accepted', 20], [7], [20]]);
  });

  it('returns PHP-compatible status validation errors', async () => {
    const missingStatusResponse = await app.request(
      'http://localhost/api/landlord/applications/20/status',
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({}),
      },
      createSequenceEnv([{ first: landlordUser }])
    );
    const invalidStatusResponse = await app.request(
      'http://localhost/api/landlord/applications/20/status',
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({ status: 'confirmed' }),
      },
      createSequenceEnv([{ first: landlordUser }])
    );

    expect(missingStatusResponse.status).toBe(400);
    expect(await missingStatusResponse.json()).toEqual({ error: 'Status is required' });

    expect(invalidStatusResponse.status).toBe(400);
    expect(await invalidStatusResponse.json()).toEqual({ error: 'Invalid status: confirmed' });
  });

  it('returns PHP-compatible status update authorization errors', async () => {
    const missingResponse = await app.request(
      'http://localhost/api/landlord/applications/404/status',
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({ status: 'accepted' }),
      },
      createSequenceEnv([{ first: landlordUser }, { first: null }])
    );
    const unauthorizedResponse = await app.request(
      'http://localhost/api/landlord/applications/20/status',
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({ status: 'accepted' }),
      },
      createSequenceEnv([
        { first: landlordUser },
        { first: { ...applicationDetail, landlord_id: 99 } },
      ])
    );
    const processedResponse = await app.request(
      'http://localhost/api/landlord/applications/20/status',
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({ status: 'rejected' }),
      },
      createSequenceEnv([
        { first: landlordUser },
        { first: { ...applicationDetail, status: 'accepted' } },
      ])
    );
    const confirmedResponse = await app.request(
      'http://localhost/api/landlord/applications/20/status',
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({ status: 'accepted' }),
      },
      createSequenceEnv([
        { first: landlordUser },
        { first: { ...applicationDetail, status: 'confirmed' } },
      ])
    );
    const endedResponse = await app.request(
      'http://localhost/api/landlord/applications/20/status',
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({ status: 'rejected' }),
      },
      createSequenceEnv([
        { first: landlordUser },
        { first: { ...applicationDetail, status: 'ended' } },
      ])
    );

    expect(missingResponse.status).toBe(403);
    expect(await missingResponse.json()).toEqual({ error: 'Application not found' });

    expect(unauthorizedResponse.status).toBe(403);
    expect(await unauthorizedResponse.json()).toEqual({ error: 'Unauthorized' });

    expect(processedResponse.status).toBe(403);
    expect(await processedResponse.json()).toEqual({
      error: 'Application has already been processed',
    });

    expect(confirmedResponse.status).toBe(403);
    expect(await confirmedResponse.json()).toEqual({
      error: 'Application has already been processed',
    });

    expect(endedResponse.status).toBe(403);
    expect(await endedResponse.json()).toEqual({
      error: 'Application has already been processed',
    });
  });

  it('requires a verified landlord for application status updates', async () => {
    const response = await app.request(
      'http://localhost/api/landlord/applications/20/status',
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({ status: 'accepted' }),
      },
      createSequenceEnv([{ first: { ...landlordUser, is_verified: 0 } }])
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: 'Account verification required',
      code: 'VERIFICATION_REQUIRED',
      message:
        'Your account is pending verification. Write operations are not allowed until an admin approves your account.',
    });
  });
});
