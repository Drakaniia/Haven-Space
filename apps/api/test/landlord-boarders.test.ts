import { describe, expect, it } from 'bun:test';

import app from '../src/index';
import type { LandlordBoarderRow } from '../src/features/landlord/repositories/landlord-boarders';
import {
  boarderRow,
  boarderUser,
  createSequenceEnv,
  landlordUser,
  paidPaymentRow,
  propertyRow,
} from './landlord-boarders.fixtures';

describe('landlord boarder routes', () => {
  it('returns landlord boarders with the PHP response shape and  alias', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/landlord/boarders?propertyId=10',
      {
        headers: {
          'X-User-ID': '3',
        },
      },
      createSequenceEnv(
        [
          { first: landlordUser },
          { first: propertyRow },
          // Lazy leave finalization before the list.
          { all: [] },
          { all: [boarderRow] },
          // Real ledger snapshot for the tenancy (spec `payments-feature` F5).
          { all: [paidPaymentRow] },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      success: true,
      data: {
        boarders: [
          {
            id: 7,
            application_id: 20,
            first_name: 'Bea',
            last_name: 'Santos',
            email: 'bea@example.com',
            phone: null,
            avatar_url: null,
            room_id: 11,
            room_title: 'Room 1',
            rent: 4500,
            deposit: 1000,
            move_in_date: '2026-05-01 09:00:00',
            application_message: 'I am interested.',
            status: 'active',
            leave_request_status: 'none',
            leave_request_date: null,
            intended_leave_date: null,
            leave_request_reason: null,
            payment_status: 'paid',
            payment_due_day: 20,
            last_payment_date: '2026-06-19',
            outstanding_amount: 0,
            approved_at: null,
            approved_by_name: null,
          },
        ],
        total_count: 1,
      },
    });
    expect(capturedBinds).toEqual([[3], [10, 3, 3], [3, 3], [10], [20]]);
  });

  it('maps pending and approved leave requests to leaving statuses', async () => {
    const pendingRow: LandlordBoarderRow = { ...boarderRow, leave_request_status: 'pending' };
    const approvedRow: LandlordBoarderRow = { ...boarderRow, leave_request_status: 'approved' };

    const response = await app.request(
      'http://localhost/api/landlord/boarders?propertyId=10',
      {
        headers: {
          'X-User-ID': '3',
        },
      },
      createSequenceEnv([
        { first: landlordUser },
        { first: propertyRow },
        { all: [] },
        { all: [pendingRow, approvedRow] },
        { all: [] },
      ])
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      data: { boarders: Array<{ application_id: number; status: string }> };
    };
    expect(body.data.boarders.map(b => b.status)).toEqual(['leaving', 'leaving_approved']);
  });

  it('returns an empty boarder list from the clean route alias', async () => {
    const response = await app.request(
      'http://localhost/api/landlord/boarders?propertyId=10',
      {
        headers: {
          'X-User-ID': '3',
        },
      },
      createSequenceEnv([{ first: landlordUser }, { first: propertyRow }, { all: [] }, { all: [] }])
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      success: true,
      data: {
        boarders: [],
        total_count: 0,
      },
    });
  });

  it('returns PHP-compatible validation and property errors', async () => {
    const missingPropertyId = await app.request(
      'http://localhost/api/landlord/boarders',
      {
        headers: {
          'X-User-ID': '3',
        },
      },
      createSequenceEnv([{ first: landlordUser }])
    );
    const missingProperty = await app.request(
      'http://localhost/api/landlord/boarders?propertyId=404',
      {
        headers: {
          'X-User-ID': '3',
        },
      },
      createSequenceEnv([{ first: landlordUser }, { first: null }])
    );

    expect(missingPropertyId.status).toBe(400);
    expect(await missingPropertyId.json()).toEqual({ error: 'propertyId is required' });
    expect(missingProperty.status).toBe(404);
    expect(await missingProperty.json()).toEqual({ error: 'Property not found' });
  });

  it('requires a landlord role for landlord boarders', async () => {
    const response = await app.request(
      'http://localhost/api/landlord/boarders?propertyId=10',
      {
        headers: {
          'X-User-ID': '7',
        },
      },
      createSequenceEnv([{ first: boarderUser }])
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: 'Forbidden: You do not have permission to access this resource',
    });
  });
});
