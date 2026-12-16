---
title: Error Handling & Validation
description: HTTP response helpers, error codes, and request validation in apps/api.
---

## HTTP Helpers (`apps/api/src/lib/http.ts`)

All route handlers return standardized JSON responses via `jsonResponse`, `errorResponse`, and `responseFromError`.

- **`HttpError`**: Thrown by repositories, auth helpers, and route handlers with an HTTP status code, machine-readable `code`, and human-readable `message`.
- **`app.onError`**: In `apps/api/src/index.ts`, unexpected non-`HttpError` exceptions are logged and converted by `responseFromError`.
- **`isSchemaStaleError`**: Detects SQLite errors (`no such column`, `no such table`, `has no column named`) and maps them to `503` with `code: 'database_schema_stale'`.
- **`requireD1(env)`** (`apps/api/src/lib/d1.ts`): Throws `500 database_not_configured` if `env.DB` is missing.

## JSON Validation (`apps/api/src/lib/validation.ts`)

JSON endpoints use `readJsonObject(request)`:

1. Requires `Content-Type` containing `application/json` (otherwise throws `415`).
2. Parses the body and verifies it is a plain JSON object via `isJsonRecord` (otherwise throws `400`).

## File Uploads (`apps/api/src/lib/uploadthing.ts`)

File uploads (avatars, listing/room photos, message attachments, landlord verification documents, utility bill images, payment proofs) use `multipart/form-data` and are stored via **UploadThing** (`UTApi` with `UPLOADTHING_TOKEN`).

In tests, `env.UPLOADTHING_UPLOAD_FILES` and `env.UPLOADTHING_DELETE_FILES` can be injected to mock UploadThing without network calls.
