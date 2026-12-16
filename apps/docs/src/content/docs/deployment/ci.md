---
title: CI/CD Pipeline
description: GitHub Actions checks in .github/workflows/ci.yml.
---

`.github/workflows/ci.yml` runs on every `push` to `main` and every `pull_request` targeting `main`.

## Workflow: `Checks` (`Typechecks & build`)

Runs on `ubuntu-latest` with `pnpm` (`pnpm/action-setup@v4`) and Node.js `24`:

1. `pnpm install --frozen-lockfile`
2. `pnpm cf:api:typecheck` — Typechecks `@haven-space/api`
3. `pnpm cf:api:migrate:check` — Validates `apps/api/migrations/` filenames and applies the full migration chain to a throwaway local D1 (`.wrangler/ci-migrations`)
4. `pnpm --filter @haven-space/contracts typecheck` — Typechecks `@haven-space/contracts`
5. `pnpm web:typecheck` — Runs `wrangler types` and `tsc --noEmit` for `@haven-space/web`
6. `pnpm web:build` — Builds `@haven-space/web` in Worker mode

Formatting (`pnpm format`) is not enforced in CI; run it locally before committing.
