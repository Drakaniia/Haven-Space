---
title: Frontend (TanStack Start)
description: Architecture of apps/web using TanStack Start, React 19, React Query, and Tailwind CSS v4.
---

The frontend (`@haven-space/web`) lives in `apps/web` and uses **TanStack Start** with SSR, file-based routing, **TanStack Query** for client state, and **Tailwind CSS v4**.

## Vite & Cloudflare Configuration

`apps/web/vite.config.ts` runs on port `3000` with four plugins:

- `cloudflare({ viteEnvironment: { name: 'ssr' } })`
- `tanstackStart()`
- `react()`
- `tailwindcss()`

The app builds in Worker mode (`apps/web/wrangler.jsonc`, `main: "@tanstack/react-start/server-entry"`) and is packaged for Cloudflare Pages by `scripts/build/build-pages.mjs`.

## Directory Structure

### `apps/web/src/routes/`

File-based TanStack Router routes stay thin and compose feature components:

- **Public**: `/`, `/for-landlords`, `/find-a-room`, `/rooms/$id`, `/maps`, `/haven-ai`, `/pitch`, `/legal/*`
- **Auth**: `/auth/login`, `/auth/signup`, `/auth/signup/landlord`, `/auth/choose`, `/auth/choose-role`, `/auth/forgot-password`, `/auth/reset-password`, `/auth/verify-email`
- **Onboarding**: `/onboarding`, `/onboarding/boarder`, `/onboarding/landlord`
- **Boarder** (`<Protected role="boarder">`): `/boarder`, `/boarder/tenancy`, `/boarder/applications/*`, `/boarder/confirm-booking`, `/boarder/announcements`, `/boarder/house-rules`, `/boarder/messages/*`, `/boarder/payments/*`, `/boarder/roommates/*`, `/boarder/settings`
- **Landlord** (`<Protected role="landlord">`): `/landlord`, `/landlord/activity`, `/landlord/announcements`, `/landlord/applications`, `/landlord/boarders`, `/landlord/calendar`, `/landlord/invitations`, `/landlord/properties/*`, `/landlord/listings/*`, `/landlord/messages/*`, `/landlord/payments/*`, `/landlord/verification`, `/landlord/settings`
- **Admin** (`<Protected role="admin">`): `/admin` (tabbed via `?tab=` across `overview`, `users`, `properties`, `applications`, `landlords`, `roommate-reports`, `property-access`, `audit`, `settings`)

### `apps/web/src/features/<domain>/`

Each domain slice encapsulates components, hooks, pure logic, and its API client (`<domain>.api.ts`):

- `admin`, `ai`, `auth`, `boarder`, `calendar`, `home`, `landlord`, `messages`, `notifications`, `onboarding`, `payments`, `properties`, `roommates`, `rooms`, `settings`, `tenancy`.

### `apps/web/src/shared/`

Technical kernel with no business logic:

- `api/config.ts`: `getApiBaseUrl()` resolves `http://localhost:8000` locally or `https://haven-space-api.ovpcasss.workers.dev` in production (with `?apiBaseUrl=` override).
- `api/http.ts`: `apiFetch`, `ApiRequestError`, `bearer`, `jsonOptions` (auto-clears rejected `401` sessions).
- `layout/`: `RoleShell`, `Sidebar`, `Topbar`, `RestrictionBanner`, `UserMenu`, `PublicLayout`, `PublicNavbar`, `LegalLayout`, `Footer`.
- `navigation/nav.ts` & `routes.ts`: Role navigation definitions (`BOARDER_NAV`, `BOARDER_LIMITED_NAV`, `LANDLORD_NAV`, `ADMIN_NAV`) and route helpers.
- `ui/`: Reusable primitives (`Avatar`, `Button`, `Card`, `ConfirmDialog`, `DataTable`, `Drawer`, `EmptyState`, `ErrorState`, `Field`, `Icon`, `Modal`, `PageHeader`, `Skeleton`, `Spinner`, `StatusBadge`, `Toast`, `Toggle`).
