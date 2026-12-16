import type { Context, Hono } from 'hono';

import type { Env } from '../../../env';
import { authenticateUser } from '../../../lib/auth';
import { requireDb } from '../../../lib/db';
import { errorResponse, jsonResponse } from '../../../lib/http';
import { isJsonRecord, readJsonObject } from '../../../lib/validation';
import { z } from 'zod';
import {
  ensureBoarderProfile,
  hasAcceptedApplication,
  updateBoarderOnboardingAction,
  updateBoarderOnboardingData,
  updateLandlordOnboardingData,
  ensureLandlordProfile,
} from '../repositories/onboarding';
import { stringField } from './shared';

async function handleOnboardingStatus(c: Context<{ Bindings: Env }>) {
  const db = requireDb(c.env);
  const user = await authenticateUser(db, c.req.raw, c.env.JWT_SECRET);

  if (user.role !== 'boarder') {
    return errorResponse(403, 'Access denied. Boarders only.');
  }

  if (!(await hasAcceptedApplication(db, user.user_id))) {
    return jsonResponse({
      show_onboarding: false,
      reason: 'no_accepted_application',
    });
  }

  const profile = await ensureBoarderProfile(db, user.user_id);
  const checklist = {
    application_accepted: true,
    payment_method_added: false,
    profile_completed: Boolean(profile.bio && profile.occupation),
    house_rules_read: false,
  };
  const allCompleted = checklist.payment_method_added && checklist.profile_completed;

  return jsonResponse({
    show_onboarding: !allCompleted && !profile.onboarding_completed_at,
    checklist,
    onboarding_completed: Boolean(profile.onboarding_completed_at),
    dismissed_at: profile.onboarding_dismissed_at,
  });
}

async function handleUpdateOnboarding(c: Context<{ Bindings: Env }>) {
  const db = requireDb(c.env);
  const user = await authenticateUser(db, c.req.raw, c.env.JWT_SECRET);

  if (user.role !== 'boarder') {
    return errorResponse(403, 'Access denied. Boarders only.');
  }

  const body = await readJsonObject(c.req.raw);
  const action = stringField(body, 'action');

  if (!action) {
    return errorResponse(400, 'Action is required');
  }

  if (
    ![
      'mark_payment_method_added',
      'mark_profile_completed',
      'mark_house_rules_read',
      'dismiss',
      'complete',
    ].includes(action)
  ) {
    return errorResponse(400, 'Invalid action');
  }

  await ensureBoarderProfile(db, user.user_id);
  await updateBoarderOnboardingAction(db, user.user_id, action);

  return jsonResponse({
    success: true,
    message: 'Onboarding status updated',
  });
}

const BOARDER_ONBOARDING_STEPS = ['profile', 'preferences'] as const;
const LANDLORD_ONBOARDING_STEPS = ['profile', 'property', 'verification'] as const;

const BOARDER_ONBOARDING_SCHEMA = z.object({
  bio: z.string().optional(),
  occupation: z.string().optional(),
  moveInDate: z.string().optional(),
  emergencyContactName: z.string().optional(),
  emergencyContactPhone: z.string().optional(),
  searchPreferences: z.record(z.string(), z.unknown()).optional(),
});

const LANDLORD_ONBOARDING_SCHEMA = z.object({
  businessName: z.string().optional(),
  description: z.string().optional(),
  bio: z.string().optional(),
  contactNumber: z.string().optional(),
  city: z.string().optional(),
  province: z.string().optional(),
  totalRooms: z.number().int().nonnegative().optional(),
  availableRooms: z.number().int().nonnegative().optional(),
  stripeConnectId: z.string().optional(),
  verificationStatus: z.string().optional(),
});
async function handleOnboardingDataUpdate(c: Context<{ Bindings: Env }>) {
  const db = requireDb(c.env);
  const user = await authenticateUser(db, c.req.raw, c.env.JWT_SECRET);

  if (user.role !== 'boarder' && user.role !== 'landlord') {
    return errorResponse(403, 'Access denied. Boarders and landlords only.');
  }

  const schema = user.role === 'boarder' ? BOARDER_ONBOARDING_SCHEMA : LANDLORD_ONBOARDING_SCHEMA;
  const steps = user.role === 'boarder' ? BOARDER_ONBOARDING_STEPS : LANDLORD_ONBOARDING_STEPS;

  const body = await readJsonObject(c.req.raw);
  const step = stringField(body, 'step');

  if (!step || !(steps as readonly string[]).includes(step)) {
    return errorResponse(400, `Invalid step. Expected one of: ${steps.join(', ')}`);
  }

  const raw = body['data'];
  if (!isJsonRecord(raw)) {
    return errorResponse(400, 'A data object is required for onboarding steps');
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return errorResponse(400, 'Invalid onboarding data');
  }

  if (user.role === 'boarder') {
    await ensureBoarderProfile(db, user.user_id);
    await updateBoarderOnboardingData(db, user.user_id, step, parsed.data);
  } else {
    await ensureLandlordProfile(db, user.user_id);
    await updateLandlordOnboardingData(db, user.user_id, step, parsed.data);
  }

  return jsonResponse({
    success: true,
    message: 'Onboarding step saved',
  });
}

export function registerOnboardingRoutes(routes: Hono<{ Bindings: Env }>) {
  routes.get('/api/boarder/onboarding-status', handleOnboardingStatus);
  routes.post('/api/boarder/update-onboarding', handleUpdateOnboarding);
  routes.post('/api/boarder/update-onboarding-data', handleOnboardingDataUpdate);
  routes.post('/api/landlord/update-onboarding-data', handleOnboardingDataUpdate);
}
