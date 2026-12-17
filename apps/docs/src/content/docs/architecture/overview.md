---
title: System Overview
description: High-level architecture of the Haven Space monorepo and Cloudflare stack.
---

Haven Space is a boarding house platform connecting boarders, landlords, and platform administrators. It is organized as a `pnpm` monorepo (`apps/*` and `packages/*`) deployed on Cloudflare.

## Workspace Layout

```text
haven-space/
├── apps/
│   ├── web/          # @haven-space/web — TanStack Start SSR frontend (Cloudflare Pages)
│   ├── api/          # @haven-space/api — Hono REST API & cron worker (Cloudflare Workers + D1)
│   └── docs/         # @haven-space/docs — Astro Starlight documentation (Cloudflare Pages)
├── packages/
│   └── contracts/    # @haven-space/contracts — Shared snake_case wire types & enum lists
└── scripts/          # Build, setup, migration check, and tooling scripts
```

## Runtime & Infrastructure

| Layer         | Technology                                                | Hosting / Service                      |
| ------------- | --------------------------------------------------------- | -------------------------------------- |
| Frontend      | TanStack Start, React 19, TanStack Query, Tailwind CSS v4 | Cloudflare Pages (`haven-space`)       |
| Backend API   | Hono, TypeScript, Web Crypto JWT, Zod                     | Cloudflare Workers (`haven-space-api`) |
| Database      | SQLite via D1 (`haven-space`)                             | Cloudflare D1                          |
| File Uploads  | Cloudflare R2 bindings                                    | R2                                     |
| AI Assistant  | Gemini API (`/api/ai/chat`)                               | Google Gemini                          |
| Documentation | Astro + Starlight                                         | Cloudflare Pages (`haven-space-docs`)  |

## Core Architectural Principles

1. **Shared Wire Contracts**: All request/response JSON shapes live in `@haven-space/contracts` using `snake_case` fields matching D1 columns. Both `apps/web` and `apps/api` import per-domain subpaths (e.g. `@haven-space/contracts/payments`).
2. **Feature-Sliced Apps**: Both `apps/web/src/features/<domain>` and `apps/api/src/features/<domain>` organize business logic by domain (`admin`, `auth`, `payments`, `rooms`, `roommates`, etc.), keeping shared technical kernels (`shared/` on web, `lib/` on API) free of business logic.
3. **Edge-First Execution**: Authentication uses Web Crypto HMAC-SHA256 JWTs (`crypto.subtle`) and `bcryptjs`, avoiding Node-only runtime dependencies in the Worker.
