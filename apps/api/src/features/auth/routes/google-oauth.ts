import type { Context } from 'hono';
import type { Env } from '../../../env';
import {
  googleStateCookieName,
  googleStateSeconds,
  googlePendingSeconds,
  googleTokenEndpoint,
  googleUserInfoEndpoint,
} from './helpers.js';
import { googleRedirectUri, requireGoogleConfig } from './helpers.js';
import { safeRedirectPath, type OAuthAction, type OAuthRole } from './helpers.js';
import { signJwt, verifyJwt, cookieValue } from '../../../lib/auth';

export interface GoogleStatePayload {
  type?: string;
  action?: string;
  role?: string;
  origin?: string;
  nonce?: string;
  redirect?: string;
  exp?: number;
}

export interface GoogleTokenResponse {
  access_token?: string;
  token_type?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

export interface GoogleProfileResponse {
  sub?: string;
  email?: string;
  email_verified?: boolean | string;
  given_name?: string;
  family_name?: string;
  name?: string;
  picture?: string;
  error?: string;
  error_description?: string;
}

export interface GooglePendingPayload {
  type?: string;
  googleId?: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  picture?: string | null;
  action?: string;
  origin?: string;
  link?: boolean;
  exp?: number;
}

export async function createGoogleState(
  secret: string,
  input: {
    action: OAuthAction;
    role: OAuthRole;
    origin: string;
    nonce: string;
    redirect?: string | null;
  }
): Promise<string> {
  const redirect = safeRedirectPath(input.redirect);

  return await signJwt(
    {
      type: 'google_oauth_state',
      action: input.action,
      role: input.role,
      origin: input.origin,
      nonce: input.nonce,
      ...(redirect ? { redirect } : {}),
    },
    secret,
    googleStateSeconds
  );
}

export async function verifiedGoogleState(
  c: Context<{ Bindings: Env }>,
  state: string | null
): Promise<GoogleStatePayload | null> {
  if (!state || !c.env.JWT_SECRET) {
    return null;
  }

  const payload = await verifyJwt(state, c.env.JWT_SECRET);

  if (
    !payload ||
    payload.type !== 'google_oauth_state' ||
    typeof payload.nonce !== 'string' ||
    typeof payload.origin !== 'string'
  ) {
    return null;
  }

  const cookieNonce = cookieValue(c.req.raw, googleStateCookieName);

  if (!cookieNonce || cookieNonce !== payload.nonce) {
    return null;
  }

  return payload;
}

export async function googleTokens(c: Context<{ Bindings: Env }>, code: string): Promise<string> {
  const { clientId, clientSecret } = requireGoogleConfig(c);
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code,
    grant_type: 'authorization_code',
    redirect_uri: googleRedirectUri(c),
  });

  const response = await fetch(googleTokenEndpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
  });
  const data = (await response.json()) as GoogleTokenResponse;

  if (!response.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || 'Google token exchange failed');
  }

  return data.access_token;
}

export async function googleProfile(accessToken: string): Promise<GoogleProfileResponse> {
  const response = await fetch(googleUserInfoEndpoint, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const data = (await response.json()) as GoogleProfileResponse;

  if (!response.ok) {
    throw new Error(data.error_description || data.error || 'Google profile request failed');
  }

  return data;
}

export function profileEmailVerified(profile: GoogleProfileResponse): boolean {
  return profile.email_verified === true || profile.email_verified === 'true';
}

export function splitGoogleName(profile: GoogleProfileResponse): {
  firstName: string;
  lastName: string;
} {
  const given = profile.given_name?.trim() ?? '';
  const family = profile.family_name?.trim() ?? '';

  if (given || family) {
    return {
      firstName: given || 'Google',
      lastName: family || 'User',
    };
  }

  const parts = (profile.name || profile.email || 'Google User').trim().split(/\s+/);

  return {
    firstName: parts[0] || 'Google',
    lastName: parts.slice(1).join(' ') || 'User',
  };
}

export async function createGooglePendingToken(
  secret: string | undefined,
  input: {
    googleId: string;
    email: string;
    firstName: string;
    lastName: string;
    picture: string | null;
    action: OAuthAction;
    origin: string;
    link: boolean;
    redirect?: string | null;
  }
): Promise<string> {
  if (!secret) {
    throw new Error('JWT secret is not configured');
  }

  const redirect = safeRedirectPath(input.redirect);

  return await signJwt(
    {
      type: 'google_pending',
      googleId: input.googleId,
      email: input.email,
      firstName: input.firstName,
      lastName: input.lastName,
      picture: input.picture,
      action: input.action,
      origin: input.origin,
      link: input.link,
      ...(redirect ? { redirect } : {}),
    },
    secret,
    googlePendingSeconds
  );
}

export function pendingSessionRedirect(origin: string, token: string): string {
  const url = new URL('/auth/choose-role', origin.endsWith('/') ? origin : `${origin}/`);
  url.hash = `google-pending=${encodeURIComponent(token)}`;

  return url.toString();
}
