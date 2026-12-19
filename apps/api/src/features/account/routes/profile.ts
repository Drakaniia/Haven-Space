import { eligibility, deleteClearedAccount } from '../repositories/deletion';
import { verifyJwt } from '../../../lib/auth';
import { clearAuthResponse } from './shared';
import { compare, hash } from 'bcryptjs';
import type { Context, Hono } from 'hono';

import type { Env } from '../../../env';
import { requireDb } from '../../../lib/db';
import { errorResponse, jsonResponse } from '../../../lib/http';
import { storeFiles } from '../../../lib/storage';
import { readJsonObject } from '../../../lib/validation';
import {
  findNotificationPreferences,
  saveNotificationPreferences,
} from '../repositories/notification-preferences';
import type { NotificationPreferences } from '@haven-space/contracts/auth';
import {
  findUserProfileById,
  updateUserAvatarUrl,
  updateUserProfile,
} from '../repositories/account';
import { findPasswordUserById, updatePasswordHash } from '../repositories/passwords';
import { determineBoarderStatus } from '../../users/repositories';
import {
  allowedAvatarTypes,
  booleanField,
  profilePayload,
  requireUser,
  stringField,
  validatePhilippinePhone,
} from './shared';

async function handleProfile(c: Context<{ Bindings: Env }>) {
  const db = requireDb(c.env);
  const authUser = await requireUser(c);
  const user = await findUserProfileById(db, authUser.user_id);

  if (!user) {
    return errorResponse(404, 'User not found');
  }

  if (user.role === 'boarder') {
    user.boarder_status = await determineBoarderStatus(db, Number(user.id));
  }

  return jsonResponse({ user: profilePayload(user) });
}

async function handleUpdateProfile(c: Context<{ Bindings: Env }>) {
  const db = requireDb(c.env);
  const authUser = await requireUser(c);
  const body = await readJsonObject(c.req.raw);
  const firstName = stringField(body, 'first_name');
  const lastName = stringField(body, 'last_name');
  const phoneNumber = stringField(body, 'phone_number') || null;
  const city = stringField(body, 'city') || null;
  const province = stringField(body, 'province') || null;

  if (!firstName || !lastName) {
    return errorResponse(400, 'First name and last name are required');
  }

  if (phoneNumber && !validatePhilippinePhone(phoneNumber)) {
    return errorResponse(400, 'Invalid Philippine mobile number format');
  }

  await updateUserProfile(db, authUser.user_id, authUser.role, {
    firstName,
    lastName,
    phoneNumber,
    city,
    province,
  });

  const updated = await findUserProfileById(db, authUser.user_id);

  return jsonResponse({
    message: 'Profile updated successfully',
    user: updated ? profilePayload(updated) : updated,
  });
}

async function handleAvatarUpload(c: Context<{ Bindings: Env }>) {
  const db = requireDb(c.env);
  const authUser = await requireUser(c);
  const form = await c.req.formData();
  const entry = form.get('avatar') as unknown;

  if (
    !entry ||
    typeof entry === 'string' ||
    typeof (entry as { size?: unknown }).size !== 'number' ||
    typeof (entry as { type?: unknown }).type !== 'string'
  ) {
    return errorResponse(400, 'No valid file uploaded');
  }

  const file = entry as File;

  if (file.size > 2 * 1024 * 1024) {
    return errorResponse(400, 'File size must be less than 2MB');
  }

  if (!allowedAvatarTypes.has(file.type)) {
    return errorResponse(400, 'Invalid file type. Only JPEG, PNG, GIF, and WebP are allowed');
  }

  const [{ url: avatarUrl }] = await storeFiles(c.env, c.req.url, [file], {
    visibility: 'public',
    purpose: 'avatar',
    ownerId: authUser.user_id,
  });

  await updateUserAvatarUrl(db, authUser.user_id, avatarUrl);
  const updated = await findUserProfileById(db, authUser.user_id);

  return jsonResponse({
    message: 'Avatar uploaded successfully',
    avatar_url: avatarUrl,
    user: updated ? profilePayload(updated) : undefined,
  });
}

async function handleChangePassword(c: Context<{ Bindings: Env }>) {
  const db = requireDb(c.env);
  const authUser = await requireUser(c);
  const body = await readJsonObject(c.req.raw);
  const currentPassword = stringField(body, 'current_password');
  const newPassword = stringField(body, 'new_password');

  if (!currentPassword || !newPassword) {
    return errorResponse(400, 'Current password and new password are required');
  }

  if (newPassword.length < 8) {
    return errorResponse(400, 'New password must be at least 8 characters');
  }

  const user = await findPasswordUserById(db, authUser.user_id);

  if (!user) {
    return errorResponse(404, 'User not found');
  }

  if (!user.password_hash && user.google_id) {
    return errorResponse(400, 'Google accounts cannot change password here');
  }

  if (!user.password_hash || !(await compare(currentPassword, user.password_hash))) {
    return errorResponse(401, 'Current password is incorrect');
  }

  await updatePasswordHash(db, authUser.user_id, await hash(newPassword, 10));

  return jsonResponse({ message: 'Password updated successfully' });
}

async function handleGetNotificationPreferences(c: Context<{ Bindings: Env }>) {
  const db = requireDb(c.env);
  const authUser = await requireUser(c);

  return jsonResponse({
    preferences: await findNotificationPreferences(db, authUser.user_id),
  });
}

async function handleUpdateNotificationPreferences(c: Context<{ Bindings: Env }>) {
  const db = requireDb(c.env);
  const authUser = await requireUser(c);
  const body = await readJsonObject(c.req.raw);
  const applicationUpdates = booleanField(body, 'application_updates');
  const messages = booleanField(body, 'messages');
  const announcements = booleanField(body, 'announcements');

  if (applicationUpdates === null || messages === null || announcements === null) {
    return errorResponse(400, 'Invalid notification preferences');
  }

  const preferences: NotificationPreferences = {
    application_updates: applicationUpdates,
    messages,
    announcements,
  };

  return jsonResponse({
    preferences: await saveNotificationPreferences(db, authUser.user_id, preferences),
  });
}

export function registerProfileRoutes(routes: Hono<{ Bindings: Env }>) {
  routes.get('/api/users/deletion', async c => {
    const user = await requireUser(c);
    if (user.role === 'admin')
      return errorResponse(403, 'Admins cannot delete their accounts here');
    return jsonResponse(await eligibility(requireDb(c.env), user));
  });
  routes.post('/api/users/deletion', async c => {
    const db = requireDb(c.env);
    const user = await requireUser(c);
    if (user.role === 'admin')
      return errorResponse(403, 'Admins cannot delete their accounts here');
    const body = await readJsonObject(c.req.raw);
    if (body.confirm !== true) return errorResponse(400, 'Confirm account deletion');
    const credentials = await findPasswordUserById(db, user.user_id);
    if (!credentials) return errorResponse(401, 'Sign in again');
    const proof =
      body.proof && typeof body.proof === 'string' && c.env.JWT_SECRET
        ? await verifyJwt(body.proof, c.env.JWT_SECRET)
        : null;
    const google =
      credentials.google_id &&
      proof?.type === 'delete_account' &&
      proof.account === user.user_id &&
      proof.google === credentials.google_id;
    if (
      !google &&
      !(
        credentials.password_hash &&
        typeof body.password === 'string' &&
        (await compare(body.password, credentials.password_hash))
      )
    )
      return errorResponse(403, 'Confirm your password or verify your Google account again');
    await deleteClearedAccount(db, user, credentials);
    return clearAuthResponse(c.env);
  });
  routes.get('/api/users/profile', handleProfile);
  routes.put('/api/users/profile', handleUpdateProfile);
  routes.patch('/api/users/profile', handleUpdateProfile);
  routes.post('/api/users/avatar', handleAvatarUpload);
  routes.post('/auth/change-password', handleChangePassword);
  routes.get('/api/users/notification-preferences', handleGetNotificationPreferences);
  routes.put('/api/users/notification-preferences', handleUpdateNotificationPreferences);
}
