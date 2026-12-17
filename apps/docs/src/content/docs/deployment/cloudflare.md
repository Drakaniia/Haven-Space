---
title: Cloudflare Deployment
description: Deploying the API Worker, TanStack Start web app, and Starlight docs to Cloudflare.
---

## 1. API Worker (`@haven-space/api`)

Configured in `apps/api/wrangler.jsonc`:

- **Production Worker**: `haven-space-api`
- **Staging Worker**: `haven-space-api-staging`
- **D1 Database**: `haven-space` (`database_id: "bc45d25b-7e79-4418-9f8c-b53b206ffc44"`)
- **Cron Trigger**: `"0 17 * * *"` (daily billing job at 17:00 UTC / 01:00 Asia/Manila)

Deploy commands:

```bash
# Apply remote D1 migrations first
pnpm --filter @haven-space/api migrate:remote

# Deploy to production
pnpm cf:api:deploy

# Deploy to staging
pnpm cf:api:deploy:staging
```

Required Worker secrets (`wrangler secret put <NAME>`): `JWT_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `GEMINI_API_KEY`.

## 2. Web Frontend (`@haven-space/web`)

The TanStack Start app builds in Worker mode (`apps/web/wrangler.jsonc`, `API_BASE_URL: "https://haven-space-api.ovpcasss.workers.dev"`). `scripts/build/build-pages.mjs` assembles `apps/web/dist/pages`:

- `_worker.js` (Worker entry)
- `/assets/*` (client static assets)
- `_routes.json`

### Cloudflare Pages Git Integration

The `haven-space` Cloudflare Pages project is connected to GitHub:

- **Build command**:
  ```bash
  pnpm install --filter @haven-space/web... && pnpm --filter @haven-space/web build && node scripts/build/build-pages.mjs
  ```
- **Output directory**: `apps/web/dist/pages`

Every pull request receives a preview deployment, and every push to `main` deploys to production.

### Manual Deploy

```bash
pnpm web:deploy
```

## 3. Documentation Site (`@haven-space/docs`)

`@haven-space/docs` outputs a static Astro Starlight bundle to `apps/docs/dist`:

```bash
# Build static output
pnpm docs:build

# Build and deploy to Cloudflare Pages (haven-space-docs)
pnpm docs:deploy
```

For Cloudflare Pages git integration on a separate docs project, set:

- **Build command**: `pnpm install --filter @haven-space/docs... && pnpm --filter @haven-space/docs build`
- **Output directory**: `apps/docs/dist`
