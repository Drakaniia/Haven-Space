---
title: Backend (Hono Worker)
description: Architecture of apps/api using Hono, Cloudflare Workers, D1 repositories, and scheduled cron jobs.
---

The backend (`@haven-space/api`) lives in `apps/api` and runs on **Cloudflare Workers** using **Hono** and **Cloudflare D1**.

## Entry Point (`apps/api/src/index.ts`)

`src/index.ts` is the composition root:

1. **CORS Middleware**: Allows configured `APP_ORIGIN` / `ALLOWED_ORIGINS`, `*.haven-space.pages.dev`, and `localhost` when `APP_ENV !== 'production'`. Permits `Authorization`, `Content-Type`, `X-User-ID`, and `X-USER-ID` headers with `credentials: true`.
2. **Simulation Guard Middleware**: Rejects `X-User-ID` headers or `?user_id=` query parameters with `401` unless `APP_ENV` is in `{'local', 'test', 'development', 'dev'}`.
3. **Route Mounting**: Mounts all 16 feature route modules at `/`: `systemRoutes`, `authRoutes`, `accountRoutes`, `roomsRoutes`, `propertiesRoutes`, `boarderRoutes`, `applicationRoutes`, `landlordRoutes`, `adminRoutes`, `notificationRoutes`, `messageRoutes`, `tenancyRoutes`, `paymentsRoutes`, `announcementRoutes`, `aiRoutes`, `roommateRoutes`.
4. **Error & 404 Handlers**: Returns JSON `404` on unmatched routes and delegates errors to `responseFromError`.
5. **Scheduled Cron (`scheduled`)**: Runs daily at `"0 17 * * *"` (17:00 UTC / 01:00 Asia/Manila) and executes `runBillingJob(env.DB)` from `features/payments/repositories`.

## Feature-Sliced Structure

Each feature under `apps/api/src/features/<domain>/` separates HTTP handling from SQL queries:

- `routes/`: Hono route definitions, auth/role checks, and request validation.
- `repositories/`: D1 data access functions. Routes call repository methods rather than querying `env.DB` directly.

## Technical Kernel (`apps/api/src/lib/`)

| Module               | Responsibility                                                                          |
| -------------------- | --------------------------------------------------------------------------------------- |
| `auth.ts`            | HMAC-SHA256 JWT (`signJwt`, `verifyJwt`), `authenticateUser`, `authorizeUser`           |
| `bootstrap-admin.ts` | Parses `BOOTSTRAP_ADMIN_EMAILS` via `isBootstrapAdminEmail`                             |
| `d1.ts`              | `requireD1(env)` guard throwing `500 database_not_configured` if `DB` binding is absent |
| `http.ts`            | `HttpError`, `jsonResponse`, `errorResponse`, `responseFromError`, `isSchemaStaleError` |
| `storage.ts`         | `storeFiles`, `deleteStoredFileByUrl`, `parseFileKey`, `parseFileUrl`                   |
| `validation.ts`      | `isJsonRecord`, `readJsonObject` (enforces JSON `Content-Type` and object shape)        |
