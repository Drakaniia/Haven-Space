import { hash } from 'bcryptjs';
import type { Context, Hono } from 'hono';

import type { Env } from '../../../env';
import { requireD1 } from '../../../lib/d1';
import { errorResponse, jsonResponse } from '../../../lib/http';
import { readJsonObject } from '../../../lib/validation';
import {
  findPasswordResetByCode,
  findPasswordResetByIdAndEmail,
  findPasswordUserByEmail,
  incrementPasswordResetAttempts,
  markPasswordResetUsed,
  upsertPasswordResetRequest,
  updatePasswordHash,
} from '../repositories/passwords';
import { isEmail, normalizeEmail, passwordResetTtlSeconds, resetCode, stringField } from './shared';

async function handleForgotPassword(c: Context<{ Bindings: Env }>) {
  const db = requireD1(c.env);
  const body = await readJsonObject(c.req.raw);
  const email = normalizeEmail(body.email);

  if (!email) {
    return errorResponse(400, 'Email is required');
  }

  if (!isEmail(email)) {
    return errorResponse(400, 'Invalid email format');
  }

  const user = await findPasswordUserByEmail(db, email);

  if (!user) {
    return jsonResponse(
      {
        error: 'No account found with this email address. Please check your email or sign up.',
        error_code: 'EMAIL_NOT_FOUND',
      },
      404
    );
  }

  const now = Math.floor(Date.now() / 1000);
  const code = resetCode();
  const requestId = await upsertPasswordResetRequest(db, {
    userId: Number(user.id),
    email,
    resetCode: code,
    expiresAt: now + passwordResetTtlSeconds,
    now,
  });
  const bodyOut: Record<string, unknown> = {
    message:
      user.google_id && !user.password_hash
        ? 'Password setup instructions sent to your email'
        : 'Reset code has been sent to your email',
    request_id: requestId,
  };

  if (user.google_id && !user.password_hash) {
    bodyOut.is_google_user = true;
    bodyOut.action = 'password_setup';
  }

  if (c.env.APP_ENV === 'test') {
    bodyOut.reset_code = code;
  }

  return jsonResponse(bodyOut);
}

async function handleVerifyResetCode(c: Context<{ Bindings: Env }>) {
  const db = requireD1(c.env);
  const body = await readJsonObject(c.req.raw);
  const email = normalizeEmail(body.email);
  const code = stringField(body, 'code');

  if (!email || !code) {
    return errorResponse(400, 'Email and code are required');
  }

  if (!isEmail(email)) {
    return errorResponse(400, 'Invalid email format');
  }

  if (!/^\d{6}$/.test(code)) {
    return errorResponse(400, 'Invalid code format');
  }

  const request = await findPasswordResetByCode(db, email, code);

  if (!request) {
    return errorResponse(404, 'Invalid or expired reset code');
  }

  if (request.expires_at < Math.floor(Date.now() / 1000)) {
    return errorResponse(400, 'Reset code has expired');
  }

  if (request.attempts >= 5) {
    return errorResponse(400, 'Too many attempts. Please request a new code');
  }

  await incrementPasswordResetAttempts(db, request.id);

  return jsonResponse({
    message: 'Reset code verified successfully',
    valid: true,
    user_id: request.user_id,
    request_id: request.id,
  });
}

async function handleResendResetCode(c: Context<{ Bindings: Env }>) {
  const db = requireD1(c.env);
  const body = await readJsonObject(c.req.raw);
  const email = normalizeEmail(body.email);

  if (!email) {
    return errorResponse(400, 'Email is required');
  }

  if (!isEmail(email)) {
    return errorResponse(400, 'Invalid email format');
  }

  const user = await findPasswordUserByEmail(db, email);

  if (!user) {
    return jsonResponse({ message: 'If this email exists, a reset code has been sent' });
  }

  const now = Math.floor(Date.now() / 1000);
  const code = resetCode();
  const requestId = await upsertPasswordResetRequest(db, {
    userId: Number(user.id),
    email,
    resetCode: code,
    expiresAt: now + passwordResetTtlSeconds,
    now,
  });
  const bodyOut: Record<string, unknown> = {
    message: 'A new reset code has been sent to your email',
    request_id: requestId,
  };

  if (c.env.APP_ENV === 'test') {
    bodyOut.reset_code = code;
  }

  return jsonResponse(bodyOut);
}

async function handleResetPassword(c: Context<{ Bindings: Env }>) {
  const db = requireD1(c.env);
  const body = await readJsonObject(c.req.raw);
  const email = normalizeEmail(body.email);
  const requestId = Number.parseInt(String(body.request_id ?? ''), 10);
  const newPassword = stringField(body, 'new_password');

  if (!email || !Number.isFinite(requestId) || requestId <= 0 || !newPassword) {
    return errorResponse(400, 'Email, request ID, and new password are required');
  }

  if (!isEmail(email)) {
    return errorResponse(400, 'Invalid email format');
  }

  if (newPassword.length < 8) {
    return errorResponse(400, 'Password must be at least 8 characters long');
  }

  const request = await findPasswordResetByIdAndEmail(db, requestId, email);

  if (!request) {
    return errorResponse(404, 'Invalid or expired reset request');
  }

  const now = Math.floor(Date.now() / 1000);

  if (request.expires_at < now) {
    return errorResponse(400, 'Reset request has expired');
  }

  const changes = await updatePasswordHash(db, request.user_id, await hash(newPassword, 10));

  if (changes === 0) {
    return errorResponse(404, 'User not found');
  }

  await markPasswordResetUsed(db, request.id, now);

  return jsonResponse({ message: 'Password has been reset successfully' });
}

export function registerPasswordResetRoutes(routes: Hono<{ Bindings: Env }>) {
  routes.post('/auth/forgot-password', handleForgotPassword);
  routes.post('/auth/verify-reset-code', handleVerifyResetCode);
  routes.post('/auth/resend-reset-code', handleResendResetCode);
  routes.post('/auth/reset-password', handleResetPassword);
}
