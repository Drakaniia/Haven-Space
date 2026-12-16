import type { Context } from 'hono';

import type { Env } from '../../../env';
import { authenticateUser, signJwt, type AuthenticatedUser } from '../../../lib/auth';
import { requireD1 } from '../../../lib/d1';
import { jsonResponse } from '../../../lib/http';
import { type JsonRecord } from '../../../lib/validation';
import { type UserProfileRow } from '../repositories/account';
import { type UserAccountRow } from '../../users/repositories';

const accessTokenSeconds = 60 * 60;
const refreshTokenSeconds = 60 * 60 * 24 * 30;
export const passwordResetTtlSeconds = 15 * 60;
export const allowedAvatarTypes = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);

export function stringField(body: JsonRecord, field: string): string {
  const value = body[field];

  return typeof value === 'string' ? value.trim() : '';
}

export function booleanField(body: JsonRecord, field: string): boolean | null {
  const value = body[field];

  return typeof value === 'boolean' ? value : null;
}

/**
 * SQLite returns the sign-in flags as 0/1; the client only ever sees booleans.
 * The hash and Google ID themselves stay server-side.
 */
export function profilePayload(user: UserProfileRow): Record<string, unknown> {
  return {
    ...user,
    has_password: Boolean(user.has_password),
    google_connected: Boolean(user.google_connected),
  };
}

export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const email = value.trim();

  return email ? email.toLowerCase() : null;
}

export function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function validatePhilippinePhone(value: string): boolean {
  const clean = value.replace(/\D/g, '');

  return /^(63|0)?9\d{9}$/.test(clean);
}

function userPayload(user: UserAccountRow): Record<string, unknown> {
  return {
    user_id: Number(user.id),
    first_name: user.first_name,
    last_name: user.last_name,
    email: user.email,
    role: user.role,
    is_verified: Boolean(user.is_verified),
    account_status: user.account_status,
    verification_status:
      user.role === 'landlord' ? (user.is_verified ? 'approved' : 'pending') : null,
  };
}

export async function authTokens(user: UserAccountRow, secret?: string) {
  if (!secret) {
    throw new Error('JWT secret is not configured');
  }

  const payload = userPayload(user);
  const accessToken = await signJwt(payload, secret, accessTokenSeconds);
  const refreshToken = await signJwt(payload, secret, refreshTokenSeconds);

  return { accessToken, refreshToken };
}

function authCookie(name: string, value: string, maxAge: number, env: Env): string {
  const secure = env.APP_ENV === 'production' ? '; Secure' : '';

  return `${name}=${value}; Max-Age=${maxAge}; Path=/; HttpOnly; SameSite=Lax${secure}`;
}

export function authResponse(
  env: Env,
  body: unknown,
  accessToken: string,
  refreshToken: string,
  status = 200
): Response {
  const response = jsonResponse(body, status);
  response.headers.append(
    'Set-Cookie',
    authCookie('access_token', accessToken, accessTokenSeconds, env)
  );
  response.headers.append(
    'Set-Cookie',
    authCookie('refresh_token', refreshToken, refreshTokenSeconds, env)
  );

  return response;
}

export function clearAuthResponse(env: Env): Response {
  const response = jsonResponse({
    success: true,
    message: 'Logged out successfully',
  });

  response.headers.append('Set-Cookie', authCookie('access_token', '', 0, env));
  response.headers.append('Set-Cookie', authCookie('refresh_token', '', 0, env));

  return response;
}

export function resetCode(): string {
  const values = new Uint32Array(1);
  crypto.getRandomValues(values);

  return String(values[0] % 1_000_000).padStart(6, '0');
}

export async function requireUser(c: Context<{ Bindings: Env }>): Promise<AuthenticatedUser> {
  return authenticateUser(requireD1(c.env), c.req.raw, c.env.JWT_SECRET);
}
