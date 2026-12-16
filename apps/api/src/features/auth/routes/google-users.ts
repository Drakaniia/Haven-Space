import type { Database } from '../../../db';
import type { Env } from '../../../env';
import {
  createGoogleUserAccount,
  findUserAccountByEmail,
  findUserAccountByGoogleId,
  findUserAccountById,
  promoteToAdmin,
  type UserAccountRow,
} from '../../users/repositories';
import { isBootstrapAdminEmail } from '../../../lib/bootstrap-admin';
import { normalizeEmail } from './helpers.js';

import {
  profileEmailVerified,
  splitGoogleName,
  type GoogleProfileResponse,
} from './google-oauth.js';

/**
 * Promote the account to admin when Google has just verified that the signer owns
 * a `BOOTSTRAP_ADMIN_EMAILS` address and the account carries that same email.
 * Call only after a Google sign-in; returns the (possibly updated) account.
 */
export async function withBootstrapAdmin(
  env: Env,
  db: Database,
  user: UserAccountRow,
  googleEmail: string
): Promise<UserAccountRow> {
  if (
    user.role === 'admin' ||
    !isBootstrapAdminEmail(env, googleEmail) ||
    normalizeEmail(user.email) !== normalizeEmail(googleEmail)
  ) {
    return user;
  }

  await promoteToAdmin(db, Number(user.id));

  return (await findUserAccountById(db, Number(user.id))) ?? user;
}

/** First Google sign-in of a bootstrap admin: create the admin account directly. */
export async function createBootstrapAdmin(
  db: Database,
  profile: GoogleProfileResponse,
  email: string
): Promise<UserAccountRow> {
  const googleId = profile.sub?.trim();

  if (!googleId) {
    throw new Error('Google did not return a usable profile');
  }

  const { firstName, lastName } = splitGoogleName(profile);
  const userId = await createGoogleUserAccount(db, {
    firstName,
    lastName,
    email,
    googleId,
    googlePicture: profile.picture ?? null,
    role: 'admin',
    accountStatus: 'active',
    isVerified: 1,
    emailVerified: 1,
    boarderStatus: null,
    phoneNumber: null,
  });
  const created = await findUserAccountById(db, userId);

  if (!created) {
    throw new Error('Unable to create the admin account');
  }

  return created;
}

export type GoogleUserResolution =
  | { kind: 'existing'; user: UserAccountRow }
  | { kind: 'link_required'; user: UserAccountRow }
  | { kind: 'new' };

/**
 * Resolve a Google profile against the user table WITHOUT creating or linking
 * anything. Account creation / Google-identity linking is deferred to the role
 * chooser (`POST /auth/google/complete`) so a brand-new email never silently
 * becomes a boarder and an existing email/password account is never silently
 * linked.
 */
export async function resolveGoogleUser(
  db: Database,
  profile: GoogleProfileResponse
): Promise<GoogleUserResolution> {
  const googleId = profile.sub?.trim();
  const email = normalizeEmail(profile.email);

  if (!googleId || !email) {
    throw new Error('Google did not return a usable profile');
  }

  if (!profileEmailVerified(profile)) {
    throw new Error('Google account email is not verified');
  }

  const byGoogleId = await findUserAccountByGoogleId(db, googleId);

  if (byGoogleId) {
    return { kind: 'existing', user: byGoogleId };
  }

  const byEmail = await findUserAccountByEmail(db, email);

  if (byEmail) {
    if (byEmail.google_id && byEmail.google_id !== googleId) {
      throw new Error('This email is already linked to another Google account');
    }

    return { kind: 'link_required', user: byEmail };
  }

  return { kind: 'new' };
}
