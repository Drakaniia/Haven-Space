---
title: Scripts & Tooling
description: Root pnpm scripts and utility scripts in scripts/.
---

## Root `package.json` Scripts

### Development

| Script                            | Command                                                                   | Description                                  |
| --------------------------------- | ------------------------------------------------------------------------- | -------------------------------------------- |
| `pnpm dev`                        | `pnpm --parallel --filter @haven-space/web --filter @haven-space/api dev` | Run web (`:3000`) and API (`:8000`) together |
| `pnpm server` / `pnpm cf:api:dev` | `pnpm --filter @haven-space/api dev`                                      | Run API Worker locally on port `8000`        |
| `pnpm web:dev`                    | `pnpm --filter @haven-space/web dev`                                      | Run frontend dev server on port `3000`       |
| `pnpm docs:dev`                   | `pnpm --filter @haven-space/docs dev`                                     | Run Starlight docs locally                   |
| `pnpm db:setup`                   | `pnpm --filter @haven-space/api migrate:local`                            | Apply D1 migrations locally                  |

### Quality, Typechecks & Tests

| Script                      | Description                                                             |
| --------------------------- | ----------------------------------------------------------------------- |
| `pnpm web:typecheck`        | Runs `wrangler types` and `tsc --noEmit` in `apps/web`                  |
| `pnpm web:test`             | Runs `vitest run` in `apps/web`                                         |
| `pnpm cf:api:typecheck`     | Runs `tsc --noEmit` in `apps/api`                                       |
| `pnpm cf:api:test`          | Runs `vitest run` in `apps/api`                                         |
| `pnpm cf:api:migrate:check` | Validates migration filenames and applies chain to a throwaway local D1 |
| `pnpm format`               | Runs `prettier --write .`                                               |
| `pnpm format:check`         | Runs `prettier --check .`                                               |

### Build & Deploy

| Script                       | Description                                                                     |
| ---------------------------- | ------------------------------------------------------------------------------- |
| `pnpm web:build`             | Builds `@haven-space/web` in Worker mode (`vite build`)                         |
| `pnpm pages:build`           | Runs `scripts/build/build-pages.mjs` to assemble `apps/web/dist/pages`          |
| `pnpm web:deploy`            | Builds web, runs `build-pages.mjs`, deploys to Cloudflare Pages (`haven-space`) |
| `pnpm cf:api:deploy`         | Deploys `@haven-space/api` to production                                        |
| `pnpm cf:api:deploy:staging` | Deploys `@haven-space/api` to `staging`                                         |
| `pnpm docs:build`            | Builds `@haven-space/docs` static output into `apps/docs/dist`                  |
| `pnpm docs:deploy`           | Builds and deploys docs to Cloudflare Pages (`haven-space-docs`)                |
| `pnpm deploy`                | Deploys both API and web                                                        |

## Repository `scripts/` Directory

- **`scripts/build/build-pages.mjs`**: Assembles `apps/web/dist/pages` (`_worker.js`, merged `/assets`, `_routes.json`) from the Worker-mode `vite build` output for Cloudflare Pages advanced mode.
- **`scripts/setup/setup.ps1` & `setup.bat`**: Windows bootstrap scripts that check/install Git, Node.js, and pnpm, run `pnpm install`, and copy `apps/api/.dev.vars.example` to `apps/api/.dev.vars`.
- **`scripts/tools/check-migrations.mjs`**: Verifies `apps/api/migrations/` filenames match `NNNN_lower_snake_case.sql`, start at `0001` with contiguous numbering, and are non-empty.
- **`scripts/tools/backfill-next-due-date.mjs`**: Idempotent Node SQLite script (supports `--dry-run`, `--force`, `--db`) to backfill `applications.next_due_date` from move-in dates on confirmed tenancies.
- **`scripts/tools/md_to_pdf.py`**: Python (`markdown` + `reportlab`) converter for turning Markdown files into styled A4 PDFs.
- **`scripts/video/`**: Automated demo walkthrough pipeline (`run.ps1`, `seed-demo.sql`, `record_walkthrough.py`, `assemble_videos.py`) using Playwright and FFmpeg.
