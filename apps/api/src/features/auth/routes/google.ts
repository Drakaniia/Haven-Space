import type { Context } from 'hono';
import type { Env } from '../../../env';
import { requireDb } from '../../../lib/db';
import { errorResponse } from '../../../lib/http';
import { readJsonObject } from '../../../lib/validation';
import {
  createLandlordProfile,
  createGoogleUserAccount,
  findUserAccountByEmail,
  findUserAccountByGoogleId,
  findUserAccountById,
  updateGoogleIdentity,
  type UserAccountRow,
} from '../../users/repositories';
import { isBootstrapAdminEmail } from '../../../lib/bootstrap-admin';
import {
  accessTokenSeconds,
  refreshTokenSeconds,
  googleStateCookieName,
  googleStateSeconds,
  googleAuthEndpoint,
} from './helpers.js';
import {
  authCookie,
  authResponse,
  authTokens,
  clearGoogleStateHeaders,
  configuredOrigins,
  frontendOrigin,
  googleRedirectUri,
  googleStateCookie,
  randomToken,
  redirectResponse,
  requireGoogleConfig,
  userHashPayload,
  resolvePostAuthPath,
  oauthAction,
  oauthRole,
  authErrorRedirect,
} from './helpers.js';
import { normalizeEmail, safeRedirectPath, stringField } from './helpers.js';
import { signJwt, verifyJwt } from '../../../lib/auth';

import {
  createGooglePendingToken,
  createGoogleState,
  googleProfile,
  googleTokens,
  pendingSessionRedirect,
  splitGoogleName,
  verifiedGoogleState,
} from './google-oauth.js';
import { createBootstrapAdmin, resolveGoogleUser, withBootstrapAdmin } from './google-users.js';
import { formatUserResponse, validatePhilippinePhone } from './user-response.js';

export async function handleGoogleAuthorize(c: Context<{ Bindings: Env }>): Promise<Response> {
  const action = oauthAction(c.req.query('action'));
  const role = oauthRole(c.req.query('role'));
  const origin = frontendOrigin(c);
  const redirect = safeRedirectPath(c.req.query('redirect'));
  let clientId: string;
  let jwtSecret: string;

  try {
    const config = requireGoogleConfig(c);
    clientId = config.clientId;
    jwtSecret = config.jwtSecret;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Google OAuth is not configured';
    return authErrorRedirect(c, origin, action, message);
  }

  const nonce = randomToken();
  const state = await createGoogleState(jwtSecret, {
    action,
    role,
    origin,
    nonce,
    redirect,
  });
  const url = new URL(googleAuthEndpoint);
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', googleRedirectUri(c));
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid profile email');
  url.searchParams.set('state', state);
  url.searchParams.set('include_granted_scopes', 'true');
  url.searchParams.set('prompt', 'select_account');

  const headers = new Headers();
  headers.append(
    'Set-Cookie',
    googleStateCookie(c.req.url, googleStateCookieName, nonce, googleStateSeconds)
  );

  return redirectResponse(url.toString(), headers);
}

export async function handleGoogleCallback(c: Context<{ Bindings: Env }>): Promise<Response> {
  const state = await verifiedGoogleState(c, c.req.query('state') ?? null);
  const fallbackOrigin = frontendOrigin(c);
  const origin =
    state?.origin && configuredOrigins(c.env).includes(state.origin)
      ? state.origin
      : fallbackOrigin;
  const action = oauthAction(state?.action);

  if (c.req.query('error')) {
    const message =
      c.req.query('error') === 'access_denied'
        ? 'Google login was cancelled.'
        : c.req.query('error_description') || 'Google login failed. Please try again.';
    return authErrorRedirect(c, origin, action, message);
  }

  if (!state) {
    return authErrorRedirect(c, origin, action, 'Google login session expired. Please try again.');
  }

  const code = c.req.query('code');

  if (!code) {
    return authErrorRedirect(c, origin, action, 'Google did not return an authorization code.');
  }

  try {
    const db = requireDb(c.env);
    const googleAccessToken = await googleTokens(c, code);
    const profile = await googleProfile(googleAccessToken);
    let resolution = await resolveGoogleUser(db, profile);
    // resolveGoogleUser has already rejected a missing or unverified email.
    const googleEmail = normalizeEmail(profile.email) ?? '';

    // A bootstrap admin's first sign-in skips the boarder/landlord chooser.
    if (resolution.kind === 'new' && isBootstrapAdminEmail(c.env, googleEmail)) {
      resolution = {
        kind: 'existing',
        user: await createBootstrapAdmin(db, profile, googleEmail),
      };
    }

    if (resolution.kind === 'existing') {
      const user = await withBootstrapAdmin(c.env, db, resolution.user, googleEmail);

      if (['suspended', 'banned'].includes(user.account_status)) {
        return authErrorRedirect(
          c,
          origin,
          action,
          'This account is suspended or banned. Contact support if you believe this is a mistake.'
        );
      }

      if (
        state.redirect === '/auth/verify-deletion' &&
        user.role !== 'admin' &&
        user.google_id &&
        c.env.JWT_SECRET
      ) {
        const proof = await signJwt(
          { type: 'delete_account', account: Number(user.id), google: user.google_id },
          c.env.JWT_SECRET,
          300
        );
        return redirectResponse(
          new URL('/' + user.role + '/settings#deletion=' + proof, origin).toString(),
          clearGoogleStateHeaders(c)
        );
      }
      const { accessToken, refreshToken } = await authTokens(user, c.env.JWT_SECRET);
      const formattedUser = await formatUserResponse(db, user);
      const redirectPath = resolvePostAuthPath(formattedUser, state?.redirect);
      const redirectUrl = new URL(redirectPath, `${origin}/`);
      // Carried so the frontend's global OAuth hash handler can send the user
      // back to the page they started from (e.g. /haven-ai) instead of the
      // default role home.
      redirectUrl.searchParams.set('redirect', redirectPath);
      redirectUrl.hash = `auth=${userHashPayload(formattedUser, accessToken, refreshToken)}`;

      const headers = clearGoogleStateHeaders(c);
      headers.append(
        'Set-Cookie',
        authCookie('access_token', accessToken, accessTokenSeconds, c.env)
      );
      headers.append(
        'Set-Cookie',
        authCookie('refresh_token', refreshToken, refreshTokenSeconds, c.env)
      );

      return redirectResponse(redirectUrl.toString(), headers);
    }

    // Brand-new email (or an existing email not yet linked to Google): do NOT
    // create an account or link identities here. Hand the user a short-lived
    // pending session and send them to the role chooser, which completes the
    // flow via POST /auth/google/complete.
    const googleId = profile.sub?.trim();
    const email = normalizeEmail(profile.email);

    if (!googleId || !email) {
      throw new Error('Google did not return a usable profile');
    }

    const { firstName, lastName } = splitGoogleName(profile);
    const pendingToken = await createGooglePendingToken(c.env.JWT_SECRET, {
      googleId,
      email,
      firstName,
      lastName,
      picture: profile.picture ?? null,
      action,
      origin,
      link: resolution.kind === 'link_required',
      redirect: safeRedirectPath(state?.redirect),
    });

    return redirectResponse(
      pendingSessionRedirect(origin, pendingToken),
      clearGoogleStateHeaders(c)
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Google login failed. Please try again.';

    return authErrorRedirect(c, origin, action, message);
  }
}

export async function handleGoogleComplete(c: Context<{ Bindings: Env }>): Promise<Response> {
  const db = requireDb(c.env);
  const body = await readJsonObject(c.req.raw);
  const pendingToken = stringField(body, 'pendingToken');

  if (!pendingToken || !c.env.JWT_SECRET) {
    return errorResponse(401, 'Invalid or expired Google session. Please try again.');
  }

  const payload = await verifyJwt(pendingToken, c.env.JWT_SECRET);

  if (
    !payload ||
    payload.type !== 'google_pending' ||
    typeof payload.googleId !== 'string' ||
    typeof payload.email !== 'string'
  ) {
    return errorResponse(401, 'Invalid or expired Google session. Please try again.');
  }

  const googleId = payload.googleId;
  const email = payload.email;

  const complete = async (account: UserAccountRow, newlyCreated = false): Promise<Response> => {
    // The pending token only exists after Google verified `email`.
    const user = await withBootstrapAdmin(c.env, db, account, email);

    if (['suspended', 'banned'].includes(user.account_status)) {
      return errorResponse(
        403,
        'This account is suspended or banned. Contact support if you believe this is a mistake.'
      );
    }

    const { accessToken, refreshToken } = await authTokens(user, c.env.JWT_SECRET);
    const formattedUser = await formatUserResponse(db, user, newlyCreated);

    return authResponse(
      c.env,
      {
        success: true,
        access_token: accessToken,
        refresh_token: refreshToken,
        user: formattedUser,
      },
      accessToken,
      refreshToken
    );
  };

  // Already linked to this Google account (e.g. a replayed or reused pending
  // token): treat as a normal login and skip creation/linking.
  const [byGoogleId, byEmail] = await Promise.all([
    findUserAccountByGoogleId(db, googleId),
    findUserAccountByEmail(db, email),
  ]);

  if (byGoogleId) {
    return await complete(byGoogleId);
  }

  if (byEmail) {
    if (byEmail.google_id && byEmail.google_id !== googleId) {
      return errorResponse(409, 'This email is already linked to another Google account');
    }

    if (payload.link !== true) {
      return errorResponse(
        409,
        'An account already exists for this email. Please log in or link your Google account.'
      );
    }

    await updateGoogleIdentity(db, Number(byEmail.id), {
      googleId,
      googlePicture: typeof payload.picture === 'string' ? payload.picture : null,
    });
    const linked = await findUserAccountById(db, Number(byEmail.id));

    if (!linked) {
      return errorResponse(500, 'Unable to load linked Google account');
    }

    return await complete(linked);
  }

  // Brand-new email: create the account for the chosen role. Google's email
  // verification is trusted (email_verified = 1). Landlords start unverified
  // (is_verified = 0) and land on the dashboard with a pending banner; boarders
  // are created as status 'new'.
  const role = stringField(body, 'role');

  if (role !== 'boarder' && role !== 'landlord') {
    return errorResponse(400, 'Invalid role');
  }

  const phoneNumber = stringField(body, 'phoneNumber');

  // Same rule as the email/password landlord sign-up: optional, valid if given.
  if (role === 'landlord' && phoneNumber && !validatePhilippinePhone(phoneNumber)) {
    return errorResponse(400, 'Invalid Philippine mobile number format');
  }

  const firstName =
    stringField(body, 'firstName') ||
    (typeof payload.firstName === 'string' && payload.firstName ? payload.firstName : 'Google');
  const lastName =
    stringField(body, 'lastName') ||
    (typeof payload.lastName === 'string' && payload.lastName ? payload.lastName : 'User');

  const created = await createGoogleUserAccount(db, {
    firstName,
    lastName,
    email,
    googleId,
    googlePicture: typeof payload.picture === 'string' ? payload.picture : null,
    role,
    accountStatus: 'active',
    isVerified: role === 'landlord' ? 0 : 1,
    emailVerified: 1,
    boarderStatus: role === 'boarder' ? 'new' : null,
    phoneNumber: phoneNumber || null,
  });

  if (role === 'landlord') {
    await createLandlordProfile(db, {
      userId: created.id,
      boardingHouseName: stringField(body, 'businessName'),
      boardingHouseDescription: stringField(body, 'businessDescription'),
      city: stringField(body, 'city'),
      province: stringField(body, 'province'),
    });
  }

  return await complete(created, true);
}
