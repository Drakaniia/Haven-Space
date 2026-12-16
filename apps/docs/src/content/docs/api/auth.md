---
title: Authentication & Middleware
description: JWT handling, Google OAuth, role authorization, and local simulation guard in apps/api.
---

Authentication and authorization in `apps/api` are implemented in `apps/api/src/lib/auth.ts` using Web Crypto (`crypto.subtle`) and `bcryptjs`.

## Token Transport & Verification

`authenticateUser(db, request, secret)` resolves the caller in order:

1. **Local Simulation** (only when `APP_ENV` is `local`, `test`, `development`, or `dev`): `X-User-ID` header or `?user_id=` query parameter.
2. **Bearer Token**: `Authorization: Bearer <token>` header.
3. **Cookie**: `access_token` cookie.

Tokens are HMAC-SHA256 JWTs verified with `timingSafeEqual`. If the resolved user's `account_status` is `suspended` or `banned`, `authenticateUser` throws a `403` `HttpError`.

### Authenticated User Shape

```ts
interface AuthenticatedUser {
  user_id: number;
  role: 'boarder' | 'landlord' | 'admin';
  is_verified: number;
  email_verified: number;
  account_status: string;
  verification_status?: string | null;
}
```

## Role Authorization

Routes enforce roles with `authorizeUser(db, request, roles, secret)`:

- **Boarder** (`role: 'boarder'`): Saved listings, applications, tenancy, payments, roommate finder, boarder messages.
- **Landlord** (`role: 'landlord'`): Dashboard, properties, rooms, boarders, announcements, payments. Write operations on listings, applications, and invitations additionally require a verified landlord (`verification_status` / `is_verified`).
- **Admin** (`role: 'admin'`): User moderation, landlord verification, property moderation, property access delegation, roommate reports, audit log, platform settings. Bootstrap admins are configured via `BOOTSTRAP_ADMIN_EMAILS`.

## Simulation Guard Middleware

In `apps/api/src/index.ts`, a global middleware rejects any request carrying `X-User-ID` or `?user_id=` with `401` whenever `APP_ENV` is not in `{'local', 'test', 'development', 'dev'}`.

## Google OAuth Flow

1. `GET /auth/google/authorize?action=&role=&redirect=` redirects (`302`) to Google OAuth.
2. `GET /auth/google/callback` exchanges the authorization code. Existing users receive auth cookies and redirect; new users are redirected to `/auth/choose` with a `pendingToken`.
3. `POST /auth/google/complete` accepts `{ pendingToken, role?, firstName?, lastName?, phoneNumber?, businessName? }` and issues `access_token` + `refresh_token` cookies and JSON payload.
