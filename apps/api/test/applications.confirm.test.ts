import { describe, expect, it } from 'bun:test';

import app from '../src/index';
import { applicationDetail, boarderUser, createSequenceEnv } from './applications.fixtures';

describe('application read routes', () => {
  it('confirms an accepted boarder application with the PHP response shape', async () => {
    const capturedBinds: unknown[][] = [];
    const acceptedApplication = { ...applicationDetail, status: 'accepted' };
    const confirmedApplication = {
      ...applicationDetail,
      status: 'confirmed',
      payment_method: 'cash',
      confirmed_at: '2026-05-02 10:00:00',
    };
    const response = await app.request(
      'http://localhost/api/boarder/applications/20/confirm',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '7',
        },
        body: JSON.stringify({ payment_method: 'cash' }),
      },
      createSequenceEnv(
        [
          { first: boarderUser },
          { first: acceptedApplication },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
          // Schedule generation reads the tenancy; `null` means no schedule is
          // created here (the payments suite covers generation proper).
          { first: null },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 0, changes: 2 }, results: [] } },
          { first: confirmedApplication },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: confirmedApplication,
      message: 'Booking confirmed successfully',
      success: true,
    });
    expect(capturedBinds).toEqual([
      [7],
      [20],
      ['cash', 20],
      [20],
      [100],
      ['accepted', 7],
      ['cancelled', 7, 20, 'pending', 'accepted'],
      [20],
    ]);
  });

  it('returns PHP-compatible confirm validation errors', async () => {
    const missingPaymentResponse = await app.request(
      'http://localhost/api/boarder/applications/20/confirm',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '7',
        },
        body: JSON.stringify({}),
      },
      createSequenceEnv([{ first: boarderUser }])
    );
    const invalidIdResponse = await app.request(
      'http://localhost/api/boarder/applications/not-a-number/confirm',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '7',
        },
        body: JSON.stringify({ payment_method: 'cash' }),
      },
      createSequenceEnv([{ first: boarderUser }])
    );

    expect(missingPaymentResponse.status).toBe(400);
    expect(await missingPaymentResponse.json()).toEqual({ error: 'Payment method is required' });

    expect(invalidIdResponse.status).toBe(403);
    expect(await invalidIdResponse.json()).toEqual({ error: 'Application not found' });
  });

  it('rejects confirmation for missing, unauthorized, or non-accepted applications', async () => {
    const missingResponse = await app.request(
      'http://localhost/api/boarder/applications/404/confirm',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '7',
        },
        body: JSON.stringify({ payment_method: 'cash' }),
      },
      createSequenceEnv([{ first: boarderUser }, { first: null }])
    );
    const unauthorizedResponse = await app.request(
      'http://localhost/api/boarder/applications/20/confirm',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '7',
        },
        body: JSON.stringify({ payment_method: 'cash' }),
      },
      createSequenceEnv([
        { first: boarderUser },
        { first: { ...applicationDetail, boarder_id: 99 } },
      ])
    );
    const pendingResponse = await app.request(
      'http://localhost/api/boarder/applications/20/confirm',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '7',
        },
        body: JSON.stringify({ payment_method: 'cash' }),
      },
      createSequenceEnv([{ first: boarderUser }, { first: applicationDetail }])
    );

    expect(missingResponse.status).toBe(403);
    expect(await missingResponse.json()).toEqual({ error: 'Application not found' });

    expect(unauthorizedResponse.status).toBe(403);
    expect(await unauthorizedResponse.json()).toEqual({ error: 'Unauthorized' });

    expect(pendingResponse.status).toBe(403);
    expect(await pendingResponse.json()).toEqual({
      error: 'Only accepted applications can be confirmed',
    });
  });
});
