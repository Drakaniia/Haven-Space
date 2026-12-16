import type { Context, Hono } from 'hono';

import type { Env } from '../../../env';
import { requireDb } from '../../../lib/db';
import { errorResponse, jsonResponse } from '../../../lib/http';
import { readJsonObject } from '../../../lib/validation';
import { insertAdminAuditLog } from '../repositories/admin-audit-log';
import {
  findRoommateReport,
  listRoommateReports,
  resolveRoommateReport,
  unhideRoommateProfile,
} from '../../roommates/repositories';
import { parsePositiveInt, requireAdmin } from './shared';

async function handleList(c: Context<{ Bindings: Env }>) {
  const db = requireDb(c.env);

  if (!(await requireAdmin(c))) {
    return errorResponse(403, 'Access denied. Admins only.');
  }

  const status = c.req.query('status') === 'resolved' ? 'resolved' : 'open';
  return jsonResponse({ data: await listRoommateReports(db, status) });
}

/** `{ action: 'dismiss' | 'hide' }` on an open report; both land in the audit log. */
async function handleResolve(c: Context<{ Bindings: Env }>) {
  const db = requireDb(c.env);
  const admin = await requireAdmin(c);

  if (!admin) {
    return errorResponse(403, 'Access denied. Admins only.');
  }

  const id = parsePositiveInt(c.req.param('id'));
  const body = await readJsonObject(c.req.raw);
  const action = body.action;

  if (!id) {
    return errorResponse(404, 'Report not found');
  }

  if (action !== 'dismiss' && action !== 'hide') {
    return errorResponse(422, "action must be 'dismiss' or 'hide'");
  }

  const report = await findRoommateReport(db, id);

  if (!report) {
    return errorResponse(404, 'Report not found');
  }

  if (
    !(await resolveRoommateReport(db, {
      id,
      reportedId: report.reported_id,
      adminId: admin.user_id,
      action,
    }))
  ) {
    return errorResponse(409, 'This report was already resolved');
  }

  await insertAdminAuditLog(
    db,
    admin.user_id,
    'roommate_report',
    [id, report.reported_id],
    action === 'hide' ? 'roommate_profile_hidden' : 'roommate_report_dismissed'
  );

  return jsonResponse({ data: { id, action } });
}

async function handleUnhide(c: Context<{ Bindings: Env }>) {
  const db = requireDb(c.env);
  const admin = await requireAdmin(c);

  if (!admin) {
    return errorResponse(403, 'Access denied. Admins only.');
  }

  const userId = parsePositiveInt(c.req.param('userId'));

  if (!userId || !(await unhideRoommateProfile(db, userId))) {
    return errorResponse(404, 'No hidden roommate profile for this user');
  }

  await insertAdminAuditLog(
    db,
    admin.user_id,
    'roommate_report',
    [userId],
    'roommate_profile_unhidden'
  );

  return jsonResponse({ data: { user_id: userId, hidden: false } });
}

export function registerRoommateReportRoutes(routes: Hono<{ Bindings: Env }>) {
  routes.get('/api/admin/roommate-reports', handleList);
  routes.post('/api/admin/roommate-reports/:id/resolve', handleResolve);
  routes.post('/api/admin/roommate-profiles/:userId/unhide', handleUnhide);
}
