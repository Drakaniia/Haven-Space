import { sql } from 'drizzle-orm';
import { Hono } from 'hono';

import type { DepositArrangement } from '@haven-space/contracts/deposits';

import type { Database } from '../../../db';
import type { Env } from '../../../env';
import { requireDb } from '../../../lib/db';
import { errorResponse, jsonResponse } from '../../../lib/http';
import { readJsonObject, type JsonRecord } from '../../../lib/validation';
import { findLandlordRoomProperty } from '../../landlord/repositories/landlord-rooms';
import { requireLandlord } from '../../landlord/routes/shared';
import { requireBoarder, routeId } from '../../payments/routes/shared';
import {
  getAccountDetail,
  landlordCanAccessAccount,
  listBoarderAccounts,
  listLandlordAccounts,
} from '../repositories/accounts';
import { DepositError } from '../repositories/balance';
import { appendLedgerEntry, disputeEntry, entryCategory } from '../repositories/ledger';
import { getDepositLimits, getDepositPolicy, saveDepositPolicy } from '../repositories/policy';
import { closeElapsedSettlements, submitSettlement } from '../repositories/settlement';

/**
 * Deposit and advance-rent routes (issue #103). Landlord routes are scoped by property access
 * (owner or co-manager); boarder routes by `boarder_id` from the token. Admins read the RA 9653
 * limits through the existing admin settings routes.
 */
const depositRoutes = new Hono<{ Bindings: Env }>();

function fail(error: unknown): Response {
  if (error instanceof DepositError) {
    return errorResponse(error.status, error.message, { code: error.code });
  }
  throw error;
}

const str = (body: JsonRecord, key: string) =>
  typeof body[key] === 'string' ? (body[key] as string).trim() : '';
const optStr = (body: JsonRecord, key: string) => str(body, key) || null;
const cents = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0;
const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);

async function actorName(db: Database, userId: number): Promise<string> {
  const row = (
    await db.execute(sql`SELECT btrim(first_name || ' ' || last_name) AS name FROM users WHERE id = ${userId}`)
  ).rows[0] as { name: string } | undefined;
  return row?.name || 'Landlord';
}

// ---------------------------------------------------------------- landlord ----

depositRoutes.get('/api/landlord/deposit-policies/:propertyId', async c => {
  const db = requireDb(c.env);
  const user = await requireLandlord(c);
  if (user instanceof Response) return user;
  const propertyId = routeId(c.req.param('propertyId'));
  if (!propertyId || !(await findLandlordRoomProperty(db, propertyId, user.user_id))) {
    return errorResponse(404, 'Property not found');
  }
  return jsonResponse({
    success: true,
    data: { policy: await getDepositPolicy(db, propertyId), limits: await getDepositLimits(db) },
  });
});

depositRoutes.put('/api/landlord/deposit-policies/:propertyId', async c => {
  const db = requireDb(c.env);
  const user = await requireLandlord(c);
  if (user instanceof Response) return user;
  const propertyId = routeId(c.req.param('propertyId'));
  if (!propertyId || !(await findLandlordRoomProperty(db, propertyId, user.user_id))) {
    return errorResponse(404, 'Property not found');
  }
  const body = await readJsonObject(c.req.raw);
  try {
    const policy = await saveDepositPolicy(
      db,
      propertyId,
      {
        arrangement: str(body, 'arrangement') as DepositArrangement,
        security_deposit_cents: cents(body.security_deposit_cents),
        advance_rent_cents: cents(body.advance_rent_cents),
        description: str(body, 'description'),
        rental_period_months:
          typeof body.rental_period_months === 'number' && body.rental_period_months > 0
            ? Math.floor(body.rental_period_months)
            : null,
        deposit_refundable: body.deposit_refundable !== false,
        refund_conditions: str(body, 'refund_conditions'),
        permitted_deductions: Array.isArray(body.permitted_deductions)
          ? body.permitted_deductions.filter((d): d is string => typeof d === 'string')
          : [],
        allow_deposit_application: body.allow_deposit_application === true,
        additional_terms: str(body, 'additional_terms'),
      },
      user.user_id
    );
    return jsonResponse({ success: true, data: { policy } });
  } catch (error) {
    return fail(error);
  }
});

depositRoutes.get('/api/landlord/deposits', async c => {
  const db = requireDb(c.env);
  const user = await requireLandlord(c);
  if (user instanceof Response) return user;
  await closeElapsedSettlements(db);
  const accounts = await listLandlordAccounts(
    db,
    user.user_id,
    routeId(c.req.query('propertyId')) ?? undefined
  );
  return jsonResponse({ success: true, data: { accounts } });
});

depositRoutes.get('/api/landlord/deposits/:accountId', async c => {
  const db = requireDb(c.env);
  const user = await requireLandlord(c);
  if (user instanceof Response) return user;
  await closeElapsedSettlements(db);
  const account = await getAccountDetail(db, routeId(c.req.param('accountId')) ?? 0, {
    landlordId: user.user_id,
  });
  if (!account) return errorResponse(404, 'Deposit account not found');
  return jsonResponse({ success: true, data: { account } });
});

depositRoutes.post('/api/landlord/deposits/:accountId/entries', async c => {
  const db = requireDb(c.env);
  const user = await requireLandlord(c);
  if (user instanceof Response) return user;
  const accountId = routeId(c.req.param('accountId'));
  if (!accountId || !(await landlordCanAccessAccount(db, accountId, user.user_id))) {
    return errorResponse(404, 'Deposit account not found');
  }
  const body = await readJsonObject(c.req.raw);
  const category = entryCategory(body.category);
  const entryDate = str(body, 'entry_date');
  if (!category) return errorResponse(400, 'Pick a valid category');
  if (!isDate(entryDate)) return errorResponse(400, 'Enter a valid date');
  try {
    const result = await appendLedgerEntry(
      db,
      accountId,
      {
        category,
        entry_type: str(body, 'entry_type') as never,
        amount_cents: typeof body.amount_cents === 'number' ? body.amount_cents : 0,
        entry_date: entryDate,
        description: str(body, 'description'),
        source_entry_id: routeId(String(body.source_entry_id ?? '')),
        related_payment_id: routeId(String(body.related_payment_id ?? '')),
        period_start: optStr(body, 'period_start'),
        period_end: optStr(body, 'period_end'),
        evidence_url: optStr(body, 'evidence_url'),
        refund_method: optStr(body, 'refund_method'),
        idempotency_key: str(body, 'idempotency_key'),
      },
      { userId: user.user_id, name: await actorName(db, user.user_id) }
    );
    return jsonResponse({ success: true, data: result }, result.duplicate ? 200 : 201);
  } catch (error) {
    return fail(error);
  }
});

depositRoutes.post('/api/landlord/deposits/:accountId/settlement', async c => {
  const db = requireDb(c.env);
  const user = await requireLandlord(c);
  if (user instanceof Response) return user;
  const accountId = routeId(c.req.param('accountId'));
  if (!accountId || !(await landlordCanAccessAccount(db, accountId, user.user_id))) {
    return errorResponse(404, 'Deposit account not found');
  }
  const body = await readJsonObject(c.req.raw);
  try {
    await submitSettlement(
      db,
      accountId,
      { userId: user.user_id, name: await actorName(db, user.user_id) },
      {
        notes: optStr(body, 'notes'),
        evidence_url: optStr(body, 'evidence_url'),
        refund_method: optStr(body, 'refund_method'),
      }
    );
    return jsonResponse({ success: true, message: 'Settlement submitted for the boarder to review' });
  } catch (error) {
    return fail(error);
  }
});

// ----------------------------------------------------------------- boarder ----

depositRoutes.get('/api/boarder/deposits', async c => {
  const db = requireDb(c.env);
  const user = await requireBoarder(c);
  await closeElapsedSettlements(db);
  return jsonResponse({
    success: true,
    data: { accounts: await listBoarderAccounts(db, user.user_id) },
  });
});

depositRoutes.get('/api/boarder/deposits/:accountId', async c => {
  const db = requireDb(c.env);
  const user = await requireBoarder(c);
  await closeElapsedSettlements(db);
  const account = await getAccountDetail(db, routeId(c.req.param('accountId')) ?? 0, {
    boarderId: user.user_id,
  });
  if (!account) return errorResponse(404, 'Deposit account not found');
  return jsonResponse({ success: true, data: { account } });
});

depositRoutes.post('/api/boarder/deposits/entries/:entryId/dispute', async c => {
  const db = requireDb(c.env);
  const user = await requireBoarder(c);
  const entryId = routeId(c.req.param('entryId'));
  if (!entryId) return errorResponse(404, 'Entry not found');
  const body = await readJsonObject(c.req.raw);
  try {
    await disputeEntry(db, entryId, user.user_id, str(body, 'reason'));
    return jsonResponse({ success: true, message: 'Dispute recorded' });
  } catch (error) {
    return fail(error);
  }
});

export default depositRoutes;
