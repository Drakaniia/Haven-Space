# Haven Space Project Context

Haven Space is a boarding house platform connecting boarders and landlords, with an admin management layer. It is built as a modern serverless application leveraging the Cloudflare ecosystem.

## Project Overview

- **Frontend:** TanStack Start (React) with SSR, file-based routing, and Tailwind CSS, running on Cloudflare Pages (`haven-space` project, `https://haven-space.pages.dev`).
  - **Hosting:** Cloudflare Pages. The app builds in Worker mode (`apps/web/wrangler.jsonc`); `scripts/build/build-pages.mjs` assembles the Pages bundle (`apps/web/dist/pages`: `_worker.js` + assets + `_routes.json`).
  - **Architecture:** Server functions (`createServerFn`) for data fetching, React Query for client state, `Protected` + `RoleShell` for role-based shells.
- **Backend:** RESTful API built with TypeScript and [Hono](https://hono.dev/).
  - **Hosting:** Cloudflare Workers.
  - **Database:** PostgreSQL via Cloudflare Hyperdrive (`pg` + Drizzle ORM; PGlite for Vitest).
  - **Authentication:** JWT-based (stored in cookies/localStorage) with bcrypt password hashing and Google OAuth support.
- **Uploads:** Cloudflare R2 (`PUBLIC_FILES` and `PRIVATE_FILES` bindings). Public files are served by `GET /files/public/*`; private files by `GET /files/private/*`, which checks access per upload purpose (`features/files/access.ts`).
- **Tooling:** [pnpm](https://pnpm.io/) workspaces with Node.js (and Vitest for tests). [Wrangler](https://developers.cloudflare.com/workers/wrangler/) for Cloudflare development and deployment.

## Project Structure

The repo is a pnpm workspace (`apps/*` = deployables, `packages/*` = shared libraries) with one
root `pnpm-lock.yaml`. Shared tool versions (`typescript`, `wrangler`, `@cloudflare/workers-types`, `vitest`) are
pinned once in `pnpm-workspace.yaml` `catalog`.

- `/apps/web`: TanStack Start frontend.
  - `/src/routes`: File-based TanStack routes (public, auth, boarder, landlord, admin). Framework-mandated; route files stay thin and compose feature components.
  - `/src/features/<domain>`: One slice per domain (`admin`, `auth`, `payments`, `rooms`, …): `components/`, the domain's API client (`<domain>.api.ts`), hooks and pure logic.
  - `/src/shared`: Technical kernel with no business logic: `ui/` (primitives), `layout/` (shells, navbar, sidebar), `api/` (`http.ts`, `config.ts`), `navigation/` (`nav.ts`, `routes.ts`).
  - `/src/styles`: Single Tailwind CSS entry.
- `/apps/api`: Cloudflare Worker API.
  - `/src/index.ts`: Composition root (mounts every feature's routes, Hyperdrive DB middleware, cron handler).
  - `/src/db`: Drizzle PostgreSQL schema (`schema/`), Hyperdrive `Pool` factory, and `Database` type.
  - `/src/features/<domain>`: One slice per domain: `routes/` (Hono route definitions) and `repositories/` (Drizzle data access).
  - `/src/lib`: Technical kernel (auth, validation, HTTP helpers, DB accessor, R2 storage).
  - `/drizzle`: Drizzle PostgreSQL migrations.
  - `/scripts`: Standalone Postgres seed (`seed-pg.ts`) and D1-to-Postgres data migration (`migrate-d1-to-pg.ts`) scripts.
- `/packages/contracts` (`@haven-space/contracts`): API wire types (snake_case JSON shapes) and their
  enum value lists, shared by web and api. Import per domain (`@haven-space/contracts/payments`);
  there is no root barrel.
- `/scripts`: Build scripts (`build/build-pages.mjs` assembles the Cloudflare Pages bundle, `setup/` holds install helpers, `tools/` holds utilities).
- `/docs`: Detailed project documentation (design, schemas, manuals).
- `.github/workflows/ci.yml`: CI checks on every push to and pull request into `main` or `staging` — typechecks (api, contracts, web), the D1 migration check, and the web build. The web app is deployed by the Cloudflare Pages git integration (bot previews on pull requests, production on push to `main`). The `deploy-api` job deploys the API Worker after the checks pass on a push to `main` (`haven-space-api`) or `staging` (`haven-space-api-staging`); it does not run database migrations, so apply them before merging.

## Key Commands

### Setup

```bash
pnpm install
```

### Development

- **Run Frontend:** `pnpm web:dev` (TanStack Start dev server at `http://localhost:3000`)
- **Run API:** `pnpm cf:api:dev` (Starts Worker local dev server at `http://localhost:8000`)
- **Database Migrations:** `pnpm --filter @haven-space/api db:migrate` (uses `DATABASE_URL`)
- **Seed Sample Data:** `pnpm --filter @haven-space/api db:seed` (uses `DATABASE_URL`)

### Testing & Quality

- **Typecheck Frontend:** `pnpm web:typecheck`
- **Test Frontend:** `pnpm web:test`
- **Typecheck API:** `pnpm cf:api:typecheck`
- **Test API:** `pnpm cf:api:test`
- **Format Code:** `pnpm format`

### Deployment

- **Full Deploy:** `pnpm deploy` (Deploys both the API Worker and the frontend)
- **Deploy API:** `pnpm cf:api:deploy`
- **Deploy Frontend:** `pnpm web:deploy` (builds the app, runs `scripts/build/build-pages.mjs`, then `wrangler pages deploy` to the `haven-space` project)
- **Pages bundle only:** `pnpm pages:build` (assemble `apps/web/dist/pages` from the Worker-mode build)

The `haven-space` Pages project uses Cloudflare's **git integration** (connected to this GitHub
repo): every pull request gets a Cloudflare preview build with a comment + check, and every push
to `main` deploys to production — no `wrangler pages deploy` in CI needed. The Pages project's
git build settings are: build command
`pnpm install --filter @haven-space/web... && pnpm --filter @haven-space/web build && node scripts/build/build-pages.mjs`,
output dir `apps/web/dist/pages` (assembled by `scripts/build/build-pages.mjs`). CI requires the
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` repository secrets for the API Worker deploy.

### Branch Flow (feature → `staging` → `main`)

- `main` is production. Do not open feature PRs against `main`.
- `staging` is the production clone used for verification. Branch features from `staging` and
  open PRs into `staging`.
- After the change is verified on staging, open a `staging` → `main` PR to promote it to production.
- `main` is branch-protected: changes land only through a PR, the `Typechecks & build` check
  must pass on an up-to-date branch, and force pushes and deletion are blocked.
- A hotfix PR merged straight into `main` must be merged back into `staging` right after.
- Pushes to `staging` get a Cloudflare Pages branch preview at `https://staging.haven-space.pages.dev`.
- CI deploys the staging API Worker (`haven-space-api-staging`) on every push to `staging`; deploy it by hand with `pnpm cf:api:deploy:staging`.
  It uses the `haven-space-db-staging` Hyperdrive config, which points at the `staging` branch of
  the PlanetScale `haven-space-db` database (a point-in-time clone of production `main`, so it
  holds real user data). Never point staging at the production database. To refresh the clone,
  recreate the PlanetScale branch with `pscale branch create haven-space-db staging --from main
  --restore-point <UTC time ≥5 min ago>`, create a role with `pscale role create`, then run
  `wrangler hyperdrive update aa511ae6497448518e44ad3fa73b3ae6 --connection-string=<new URL>`.

## Development Conventions

### Backend

- **Hono & TypeScript:** Use Hono for routing. Strictly type environment bindings and request/response payloads.
- **Repository Pattern:** Keep database logic in `apps/api/src/features/<domain>/repositories`. Routes should call repository methods rather than querying Drizzle directly.
- **Error Handling:** Use `HttpError` and `jsonResponse`/`responseFromError` helpers from `lib/http` for consistent API responses.
- **Validation:** Validate incoming JSON using helpers in `lib/validation`.

### Frontend

- **File-based routes:** Add pages as `.tsx` files under `apps/web/src/routes`; regenerate the route tree with `pnpm web:build`.
- **Server functions:** Fetch API data with `createServerFn` from `@tanstack/react-start`; keep mutations in each feature's `apps/web/src/features/<domain>/<domain>.api.ts`. Response/request types come from `@haven-space/contracts/<domain>` — add or change a wire type there, not in an app.
- **Role shells:** Wrap role pages in `<Protected role="...">` + `<RoleShell>`; configure nav in `apps/web/src/shared/navigation/nav.ts`.
- **UI primitives:** Reuse `shared/ui/*` (Card, DataTable, Modal, Button, Field).

### General

- **Naming:** Use `camelCase` for JavaScript/TypeScript variables and functions, `snake_case` for database columns and API response fields (where matching DB schema).
- **Commits:** Follow conventional commit messages.
- **File-Router Nesting:** `apps/web/src/routes/` uses TanStack file-router directory-per-segment convention; nesting depth >4 there is intentional and exempt from the 4-level audit threshold. Enforce ≤4 only for non-routes trees (`apps/web/src/features/`, `apps/web/src/shared/`, `apps/api/src/`).
