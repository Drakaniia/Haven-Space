import type { Context } from 'hono';

import type { Env } from '../../../env';
import { authenticateUser, type AuthenticatedUser } from '../../../lib/auth';
import { requireDb } from '../../../lib/db';
import { errorResponse } from '../../../lib/http';
import { isJsonRecord, type JsonRecord } from '../../../lib/validation';

export async function readJsonBody(request: Request): Promise<JsonRecord | null> {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return null;
  }

  return isJsonRecord(body) ? body : null;
}

export function nonEmptyString(body: JsonRecord | null, field: string): string | null {
  const value = body?.[field];

  if (typeof value !== 'string') {
    return null;
  }

  const normalized = value.trim();
  return normalized ? normalized : null;
}

export function positiveInt(body: JsonRecord | null, field: string): number | null {
  const value = body?.[field];

  if (value === undefined || value === null || value === '') {
    return null;
  }

  const parsed = typeof value === 'number' ? value : Number.parseInt(String(value), 10);

  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function validDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

export async function requireLandlord(
  c: Context<{ Bindings: Env }>
): Promise<AuthenticatedUser | Response> {
  const user = await authenticateUser(requireDb(c.env), c.req.raw, c.env.JWT_SECRET);

  if (user.role !== 'landlord') {
    return errorResponse(403, 'Forbidden: You do not have permission to access this resource');
  }

  return user;
}
