import type { Context, Hono } from 'hono';

import type { Env } from '../../../env';
import { cookieValue, verifyJwt } from '../../../lib/auth';
import { requireD1 } from '../../../lib/d1';
import { errorResponse } from '../../../lib/http';
import { findUserAccountById } from '../../users/repositories';
import { authResponse, authTokens, clearAuthResponse } from './shared';

async function handleRefreshToken(c: Context<{ Bindings: Env }>) {
  const db = requireD1(c.env);
  const token = cookieValue(c.req.raw, 'refresh_token');

  if (!token) {
    return errorResponse(401, 'No refresh token provided');
  }

  if (!c.env.JWT_SECRET) {
    return errorResponse(500, 'JWT secret is not configured');
  }

  const payload = await verifyJwt(token, c.env.JWT_SECRET);

  if (!payload) {
    return errorResponse(401, 'Invalid or expired refresh token');
  }

  const userId = Number(payload.user_id);

  if (!Number.isFinite(userId) || userId <= 0) {
    return errorResponse(401, 'Invalid refresh token');
  }

  const user = await findUserAccountById(db, userId);

  if (!user) {
    return errorResponse(401, 'User not found');
  }

  if (user.account_status !== 'active') {
    return errorResponse(403, 'Account is not active');
  }

  const { accessToken, refreshToken } = await authTokens(user, c.env.JWT_SECRET);

  return authResponse(
    c.env,
    {
      success: true,
      message: 'Token refreshed successfully',
      access_token: accessToken,
    },
    accessToken,
    refreshToken
  );
}

export function registerSessionRoutes(routes: Hono<{ Bindings: Env }>) {
  routes.post('/auth/refresh-token', handleRefreshToken);
  routes.post('/auth/logout', c => clearAuthResponse(c.env));
}
