import type { Hono } from 'hono';

import type { Env } from '../../../env';
import { requireD1 } from '../../../lib/d1';
import { errorResponse, jsonResponse } from '../../../lib/http';
import { readJsonObject, type JsonRecord } from '../../../lib/validation';
import { findLandlordRoomProperty } from '../../landlord/repositories/landlord-rooms';
import {
  UtilityBillError,
  cancelBill,
  findBillForLandlord,
  isUtilityCategory,
  listEligibleTenants,
  manilaToday,
  markRefunded,
  pesosToCents,
  publishBill,
  saveDraft,
  type BillFieldsInput,
  type BillTenantInput,
} from '../repositories';
import {
  getBillDetail,
  listBillsForBoarder,
  listBillsForLandlord,
} from '../repositories/utility-bill-detail';
import {
  changePublishedBill,
  type BillChangeInput,
} from '../repositories/utility-bill-corrections';
import {
  isoDate,
  landlordUser,
  requireBoarder,
  routeId,
  trimmed,
  uploadProofFromRequest,
} from './shared';

/**
 * Utility bills (issue #100). Owners and accepted co-managers manage a property's
 * bills (`findBillForLandlord` / `findLandlordRoomProperty` both apply the property
 * access clause); boarders only ever read their own share.
 */

function fail(error: unknown): Response {
  if (error instanceof UtilityBillError) {
    return errorResponse(error.status, error.message, { code: error.code });
  }
  throw error;
}

function parseIds(value: unknown): number[] {
  return Array.isArray(value)
    ? [...new Set(value.map(item => routeId(String(item))).filter((id): id is number => id !== null))]
    : [];
}

function parseTenants(value: unknown): BillTenantInput[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  return value
    .filter((item): item is JsonRecord => Boolean(item) && typeof item === 'object')
    .map(item => ({
      boarder_id: Number(item.boarder_id),
      included: item.included !== false,
      exclusion_reason: typeof item.exclusion_reason === 'string' ? item.exclusion_reason : null,
      amount: item.amount === undefined ? undefined : Number(item.amount),
      collected: item.collected === true,
    }))
    .filter(item => Number.isInteger(item.boarder_id) && item.boarder_id > 0);
}

/** Validate the draft fields. Every field is required so a draft is always previewable. */
function parseFields(body: JsonRecord, propertyId: number): BillFieldsInput | string {
  const category = trimmed(body, 'category');
  const title = trimmed(body, 'title');
  const periodStart = isoDate(trimmed(body, 'period_start'));
  const periodEnd = isoDate(trimmed(body, 'period_end'));
  const dueDate = isoDate(trimmed(body, 'due_date'));
  const totalCents = pesosToCents(body.total ?? 0);
  const allocation = trimmed(body, 'allocation_method') || 'equal';
  const collection = trimmed(body, 'collection_mode') || 'app';
  if (!isUtilityCategory(category)) return 'Pick a bill category';
  if (!title || title.length > 120) return 'Give the bill a title (120 characters max)';
  if (!periodStart || !periodEnd || periodStart > periodEnd) return 'Enter a valid billing period';
  if (!dueDate) return 'Enter a due date';
  if (totalCents === null) return 'Enter a valid total amount';
  if (allocation !== 'equal' && allocation !== 'manual') return 'Pick an allocation method';
  if (collection !== 'app' && collection !== 'manual') return 'Pick a collection method';
  return {
    property_id: propertyId,
    category,
    title,
    description: trimmed(body, 'description') || null,
    total_cents: totalCents,
    period_start: periodStart,
    period_end: periodEnd,
    due_date: dueDate,
    room_ids: parseIds(body.room_ids),
    allocation_method: allocation,
    collection_mode: collection,
    image_url: trimmed(body, 'image_url') || null,
  };
}

function parseChange(body: JsonRecord): BillChangeInput | string {
  const change: BillChangeInput = {};
  if (body.title !== undefined) {
    const title = trimmed(body, 'title');
    if (!title || title.length > 120) return 'Give the bill a title (120 characters max)';
    change.title = title;
  }
  if (body.description !== undefined) change.description = trimmed(body, 'description') || null;
  if (body.image_url !== undefined) change.image_url = trimmed(body, 'image_url') || null;
  if (body.category !== undefined) {
    const category = trimmed(body, 'category');
    if (!isUtilityCategory(category)) return 'Pick a bill category';
    change.category = category;
  }
  if (body.due_date !== undefined) {
    const due = isoDate(trimmed(body, 'due_date'));
    if (!due) return 'Enter a due date';
    change.due_date = due;
  }
  if (body.total !== undefined) {
    const cents = pesosToCents(body.total);
    if (cents === null || cents <= 0) return 'Enter a valid total amount';
    change.total_cents = cents;
  }
  if (body.allocation_method !== undefined) {
    const allocation = trimmed(body, 'allocation_method');
    if (allocation !== 'equal' && allocation !== 'manual') return 'Pick an allocation method';
    change.allocation_method = allocation;
  }
  change.tenants = parseTenants(body.tenants);
  return change;
}

export function registerUtilityBillRoutes(router: Hono<{ Bindings: Env }>) {
  router.get('/api/landlord/utility-bills', async c => {
    const db = requireD1(c.env);
    const user = await landlordUser(c);
    if (user instanceof Response) return user;
    const propertyId = routeId(c.req.query('propertyId'));
    const bills = await listBillsForLandlord(db, user.user_id, propertyId);
    return jsonResponse({ success: true, data: { bills } });
  });

  // Wizard step 3: who lived in the scope during the period (mid-period tenants flagged).
  router.get('/api/landlord/properties/:propertyId/utility-bill-tenants', async c => {
    const db = requireD1(c.env);
    const user = await landlordUser(c);
    if (user instanceof Response) return user;
    const propertyId = routeId(c.req.param('propertyId'));
    if (!propertyId || !(await findLandlordRoomProperty(db, propertyId, user.user_id))) {
      return errorResponse(404, 'Property not found');
    }
    const start = isoDate(c.req.query('periodStart') ?? '');
    const end = isoDate(c.req.query('periodEnd') ?? '');
    if (!start || !end || start > end) {
      return errorResponse(400, 'Enter a valid billing period');
    }
    const roomIds = parseIds((c.req.query('roomIds') ?? '').split(',').filter(Boolean));
    const tenants = await listEligibleTenants(db, propertyId, roomIds, start, end);
    return jsonResponse({ success: true, data: { tenants } });
  });

  router.post('/api/landlord/properties/:propertyId/utility-bills', async c => {
    const db = requireD1(c.env);
    const user = await landlordUser(c);
    if (user instanceof Response) return user;
    const propertyId = routeId(c.req.param('propertyId'));
    if (!propertyId || !(await findLandlordRoomProperty(db, propertyId, user.user_id))) {
      return errorResponse(404, 'Property not found');
    }
    const body = await readJsonObject(c.req.raw);
    const fields = parseFields(body, propertyId);
    if (typeof fields === 'string') return errorResponse(400, fields);
    try {
      const id = await saveDraft(db, null, fields, parseTenants(body.tenants) ?? [], user.user_id);
      const bill = await findBillForLandlord(db, id, user.user_id);
      return jsonResponse({ success: true, data: await getBillDetail(db, bill!) }, 201);
    } catch (error) {
      return fail(error);
    }
  });

  router.get('/api/landlord/utility-bills/:billId', async c => {
    const db = requireD1(c.env);
    const user = await landlordUser(c);
    if (user instanceof Response) return user;
    const bill = await findBillForLandlord(db, routeId(c.req.param('billId')) ?? 0, user.user_id);
    if (!bill) return errorResponse(404, 'Bill not found');
    return jsonResponse({ success: true, data: await getBillDetail(db, bill) });
  });

  // Drafts: free overwrite. Published: correction, previewed with `dry_run: true` first.
  router.patch('/api/landlord/utility-bills/:billId', async c => {
    const db = requireD1(c.env);
    const user = await landlordUser(c);
    if (user instanceof Response) return user;
    const bill = await findBillForLandlord(db, routeId(c.req.param('billId')) ?? 0, user.user_id);
    if (!bill) return errorResponse(404, 'Bill not found');
    const body = await readJsonObject(c.req.raw);
    try {
      if (bill.status === 'draft') {
        const fields = parseFields(body, bill.property_id);
        if (typeof fields === 'string') return errorResponse(400, fields);
        await saveDraft(db, bill.id, fields, parseTenants(body.tenants) ?? [], user.user_id);
      } else {
        const change = parseChange(body);
        if (typeof change === 'string') return errorResponse(400, change);
        const dryRun = body.dry_run === true;
        const changes = await changePublishedBill(db, bill, change, user.user_id, dryRun);
        if (dryRun) {
          return jsonResponse({ success: true, data: { changes } });
        }
      }
      const fresh = await findBillForLandlord(db, bill.id, user.user_id);
      return jsonResponse({ success: true, data: await getBillDetail(db, fresh!) });
    } catch (error) {
      return fail(error);
    }
  });

  router.delete('/api/landlord/utility-bills/:billId', async c => {
    const db = requireD1(c.env);
    const user = await landlordUser(c);
    if (user instanceof Response) return user;
    const bill = await findBillForLandlord(db, routeId(c.req.param('billId')) ?? 0, user.user_id);
    if (!bill) return errorResponse(404, 'Bill not found');
    if (bill.status !== 'draft') {
      return errorResponse(409, 'Only drafts can be deleted; cancel a published bill instead');
    }
    await db.prepare('DELETE FROM utility_bills WHERE id = ?').bind(bill.id).run();
    return jsonResponse({ success: true, message: 'Draft deleted' });
  });

  router.post('/api/landlord/utility-bills/:billId/publish', async c => {
    const db = requireD1(c.env);
    const user = await landlordUser(c);
    if (user instanceof Response) return user;
    const bill = await findBillForLandlord(db, routeId(c.req.param('billId')) ?? 0, user.user_id);
    if (!bill) return errorResponse(404, 'Bill not found');
    const body = await readJsonObject(c.req.raw);
    const collectedOn = isoDate(trimmed(body, 'collected_on')) ?? manilaToday();
    try {
      await publishBill(db, bill, user.user_id, collectedOn);
      const fresh = await findBillForLandlord(db, bill.id, user.user_id);
      return jsonResponse({ success: true, data: await getBillDetail(db, fresh!) });
    } catch (error) {
      return fail(error);
    }
  });

  router.post('/api/landlord/utility-bills/:billId/cancel', async c => {
    const db = requireD1(c.env);
    const user = await landlordUser(c);
    if (user instanceof Response) return user;
    const bill = await findBillForLandlord(db, routeId(c.req.param('billId')) ?? 0, user.user_id);
    if (!bill) return errorResponse(404, 'Bill not found');
    const body = await readJsonObject(c.req.raw);
    const reason = trimmed(body, 'reason');
    if (!reason) return errorResponse(400, 'Give a reason for cancelling');
    try {
      await cancelBill(db, bill, user.user_id, reason);
      const fresh = await findBillForLandlord(db, bill.id, user.user_id);
      return jsonResponse({ success: true, data: await getBillDetail(db, fresh!) });
    } catch (error) {
      return fail(error);
    }
  });

  router.post('/api/landlord/utility-bills/:billId/tenants/:boarderId/refunded', async c => {
    const db = requireD1(c.env);
    const user = await landlordUser(c);
    if (user instanceof Response) return user;
    const bill = await findBillForLandlord(db, routeId(c.req.param('billId')) ?? 0, user.user_id);
    if (!bill) return errorResponse(404, 'Bill not found');
    try {
      const amount = await markRefunded(db, bill, routeId(c.req.param('boarderId')) ?? 0, user.user_id);
      return jsonResponse({ success: true, data: { amount } });
    } catch (error) {
      return fail(error);
    }
  });

  // The bill photo goes through the same image checks and UploadThing path as receipts;
  // the URL comes back for the draft/correction form to save as `image_url`.
  router.post('/api/landlord/properties/:propertyId/utility-bill-image', async c => {
    const db = requireD1(c.env);
    const user = await landlordUser(c);
    if (user instanceof Response) return user;
    const propertyId = routeId(c.req.param('propertyId'));
    if (!propertyId || !(await findLandlordRoomProperty(db, propertyId, user.user_id))) {
      return errorResponse(404, 'Property not found');
    }
    const uploaded = await uploadProofFromRequest(c, { userId: user.user_id, chargeId: propertyId });
    if (uploaded instanceof Response) return uploaded;
    return jsonResponse({ success: true, data: { image_url: uploaded.proofUrl } });
  });

  router.get('/api/boarder/utility-bills', async c => {
    const db = requireD1(c.env);
    const user = await requireBoarder(c);
    const bills = await listBillsForBoarder(db, user.user_id);
    return jsonResponse({ success: true, data: { bills } });
  });
}
