---
title: Local Setup
description: How to install dependencies, configure local secrets, migrate D1, and run Haven Space locally.
---

## Prerequisites

- **Node.js 24** (matches `.github/workflows/ci.yml`)
- **pnpm 12** (`packageManager: "pnpm@12.3.4"`)
- **Git**

On Windows, you can run `scripts/setup/setup.ps1` (or `scripts/setup/setup.bat`) to install Git, Node.js, and pnpm, run `pnpm install`, and initialize `apps/api/.dev.vars`.

## 1. Install Dependencies

```bash
pnpm install
```

The repository is a `pnpm` workspace with shared tool versions (`typescript`, `wrangler`, `@cloudflare/workers-types`, `vitest`) pinned in `pnpm-workspace.yaml` under `catalog:`.

## 2. Configure API Environment Variables

Wrangler reads local secrets from `apps/api/.dev.vars`. Copy the example file if it does not exist yet and fill in your local values:

```bash
cp apps/api/.dev.vars.example apps/api/.dev.vars
cp apps/api/.env.example apps/api/.env
```

`apps/api/.env` holds `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE`, the Postgres that `wrangler dev` uses for the `HYPERDRIVE` binding. It must live in `.env`, not `.dev.vars`: Wrangler reads it from its own process environment, and `pnpm cf:api:dev` fails with "you should use a local Postgres connection string" without it.

Key bindings expected by `apps/api/src/env.ts`:

| Variable               | Purpose                                                                    |
| ---------------------- | -------------------------------------------------------------------------- |
| `JWT_SECRET`           | HMAC-SHA256 signing secret for access and refresh tokens                   |
| `GOOGLE_CLIENT_ID`     | Google OAuth 2.0 client ID                                                 |
| `GOOGLE_CLIENT_SECRET` | Google OAuth 2.0 client secret                                             |
| `GOOGLE_REDIRECT_URI`  | OAuth callback URL                                                         |
| `APP_ENV`              | Set to `local` or `development` locally (controls CORS & simulation guard) |

## 3. Initialize Local D1 Database

Apply all migrations (`apps/api/migrations/0001`–`0028`) to the local Wrangler D1 instance:

```bash
pnpm db:setup
```

This runs `pnpm --filter @haven-space/api migrate:local` (`wrangler d1 migrations apply haven-space --local`).

Migration `0015_seed_sample_listings.sql` seeds 3 demo landlords (password `Landlord123!`), 6 addresses, 6 properties, rooms, and amenities so the public catalog works immediately after setup.

## 4. Start Development Servers

Run both the TanStack Start frontend (`http://localhost:3000`) and the Hono API Worker (`http://localhost:8000`) in parallel:

```bash
pnpm dev
```

Or run each workspace app individually:

| Command           | Service                                       | URL                     |
| ----------------- | --------------------------------------------- | ----------------------- |
| `pnpm web:dev`    | TanStack Start frontend (`@haven-space/web`)  | `http://localhost:3000` |
| `pnpm cf:api:dev` | Hono API Worker (`@haven-space/api`)          | `http://localhost:8000` |
| `pnpm docs:dev`   | Starlight documentation (`@haven-space/docs`) | `http://localhost:4321` |

When running locally in the browser, `apps/web/src/shared/api/config.ts` resolves the API base URL to `http://localhost:8000` (and supports a `?apiBaseUrl=` query override).
