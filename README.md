# Haven Space

Haven Space is a boarding house platform for boarders, landlords, and admins.

## Stack

| Layer    | Technology                                 |
| -------- | ------------------------------------------ |
| Frontend | TanStack Start (React) on Cloudflare Pages |
| API      | TypeScript Cloudflare Worker with Hono     |
| Database | PostgreSQL via Hyperdrive (Drizzle ORM)    |
| Uploads  | Cloudflare R2                              |
| Tooling  | pnpm, Wrangler, Vitest, Prettier           |

## Backend Status

The PHP `functions/` backend has been removed. The active API lives in [apps/api](./apps/api).

Uploads are stored in Cloudflare R2. The Worker binds two buckets: `PUBLIC_FILES` (listing photos,
avatars) served by `GET /files/public/*`, and `PRIVATE_FILES` (verification documents, payment
proofs, maintenance photos, message attachments) served by `GET /files/private/*` with a per-purpose
access check. UploadThing is no longer used. Files still hosted on UploadThing can be copied into R2
with `pnpm --filter @haven-space/api db:migrate:uploadthing-to-r2` (needs `DATABASE_URL` and
`API_ORIGIN`; dry run unless `--apply`).

## Setup

Install dependencies:

```bash
pnpm install
```

> One `pnpm install` at the root installs every workspace package (`apps/*`, `packages/*`)
> from the single root `pnpm-lock.yaml`. Shared tool versions are pinned in `pnpm-workspace.yaml` `catalog`.

Run the Worker API locally:

```bash
pnpm cf:api:dev
```

The local API default is `http://localhost:8000`.

Run the TanStack Start frontend locally:

```bash
pnpm web:dev
```

The local frontend URL is `http://localhost:3000`.

Apply database migrations and seed sample data (both use `DATABASE_URL`):

```bash
pnpm --filter @haven-space/api db:migrate
pnpm --filter @haven-space/api db:seed
```

Required Worker secrets:

```bash
cd apps/api
pnpm exec wrangler secret put JWT_SECRET --env=""
pnpm exec wrangler secret put GOOGLE_CLIENT_ID --env=""
pnpm exec wrangler secret put GOOGLE_CLIENT_SECRET --env=""
```

For Google auth, register both callback URLs as **Authorized redirect URIs** on the OAuth client
(`608119021847-prh01e77aid25pk175jd7o8pcm7ngequ.apps.googleusercontent.com`) in Google Cloud
Console → APIs & Services → Credentials:

```text
https://haven-space-api.ovpcasss.workers.dev/api/auth/google/callback
http://localhost:8000/api/auth/google/callback
```

## Frontend API URL

The frontend defaults to:

- local: `http://localhost:8000`
- production: `https://haven-space-api.ovpcasss.workers.dev` (set as the `API_BASE_URL` var in `apps/web/wrangler.jsonc`)

Override it without editing files:

```text
?apiBaseUrl=https://your-worker-url.example
```

The override is saved in `localStorage.havenSpaceApiBaseUrl`.

## CORS

The API Worker's `ALLOWED_ORIGINS` (or `APP_ORIGIN`) must include the frontend's origin so browser requests are accepted:

- local frontend: `http://localhost:3000`
- production frontend: `https://haven-space.pages.dev` (the `haven-space` Cloudflare Pages project)

## Legacy Design Reference

The legacy vanilla HTML/CSS/JS frontend previously in `client/` was removed in August 2026
(`client/` was git-ignored and deleted as part of the codebase audit — see `haven-space-audit.md`).
Design reference is now `apps/web` and `docs/assets/screenshot1.png`. The TanStack homepage and FAQ were rebuilt to match the legacy design.

## Scripts

| Command                 | Description                                                                             |
| ----------------------- | --------------------------------------------------------------------------------------- |
| `pnpm cf:api:dev`       | Run the Worker API locally                                                              |
| `pnpm cf:api:test`      | Run Worker API tests                                                                    |
| `pnpm cf:api:typecheck` | Typecheck Worker API code                                                               |
| `pnpm cf:api:deploy`    | Deploy the production API Worker                                                        |
| `pnpm web:dev`          | Run the TanStack Start frontend locally                                                 |
| `pnpm web:test`         | Run frontend tests                                                                      |
| `pnpm web:typecheck`    | Typecheck frontend code                                                                 |
| `pnpm web:build`        | Build the frontend output                                                               |
| `pnpm pages:build`      | Assemble the Cloudflare Pages bundle (`_worker.js` + assets) into `apps/web/dist/pages` |
| `pnpm web:deploy`       | Build and deploy the frontend to Cloudflare Pages (`haven-space`)                       |
| `pnpm deploy`           | Deploy API Worker and frontend to Cloudflare Pages                                      |
| `pnpm format`           | Format files with Prettier                                                              |

## Production Deploy

Deploy the full Cloudflare stack:

```bash
pnpm deploy
```

The frontend is built with Vite + `@cloudflare/vite-plugin` in Worker mode
(`apps/web/wrangler.jsonc`); `scripts/build/build-pages.mjs` then assembles a Cloudflare Pages
which is uploaded to the `haven-space` Pages project (production site:
`https://haven-space.pages.dev`). Run the pieces individually with
`pnpm web:build` / `pnpm pages:build` / `pnpm web:deploy`.

The `haven-space` Pages project uses Cloudflare's **git integration** (connected to this GitHub
repo): every pull request gets a Cloudflare preview build — a bot comment + check with a unique
preview URL, just like Vercel — and every push to `main` deploys to production. The project's git
`pnpm install --filter @haven-space/web... && pnpm --filter @haven-space/web build && node scripts/build/build-pages.mjs`,
output dir `apps/web/dist/pages`. Manual deploys (above) still work as a fallback. The GitHub
Actions workflow (`.github/workflows/ci.yml`) runs the typechecks and web build on every push to
`main` or `staging`, then deploys only the API Worker (`haven-space-api` or
`haven-space-api-staging`); it needs the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`
repository secrets.

Add the frontend origin to the API Worker's `ALLOWED_ORIGINS`/`APP_ORIGIN` as described under CORS above.

## Deferred Work

- Add production email delivery for password reset codes.
- Run a final browser/prod smoke pass when ready.
