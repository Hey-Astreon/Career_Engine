---
name: cloud-cicd-infrastructure
description: >-
  Use for Stride OCI deployment, Dockerfile, Caddyfile, docker-compose.prod.yml, Redis, Watchtower,
  Prisma 7 + Turso LibSQL (src/lib/db.ts), vitest DB isolation, verify-turso, prisma db push,
  next.config.ts bundling, or .github/workflows/job-sync.yml.
  Do NOT load for Coco AI, StudyPilot, Supabase, or UI tasks.
---

# OCI ARM64, Prisma 7 + Turso LibSQL & GitHub Actions CI/CD

Governs `Caddyfile`, `docker-compose.prod.yml`, `Dockerfile`, `prisma/schema.prisma`, `src/lib/db.ts`, `next.config.ts`, `.github/workflows/`, and `scripts/verify-turso.cjs`.

> **Shared security/Docker/CI gate:** `.agents/skills/suite-execution-kernel/references/security-arch-gate.md`.

## 1. OCI Ampere A1 ARM64 & Caddy Reverse Proxy
- **Target Hardware (When Provisioned):** 4 ARM64 OCPUs, 24 GB RAM, 200 GB NVMe, Ubuntu 24.04 LTS (`ap-mumbai-1`; production domain `https://astrework.app`). *(Dec 2026: `VM.Standard.A1.Flex` free-tier capacity hit "Out of capacity" — verify instance state before assuming `137.23.43.128` is live.)*
- **ARM64 Chromium Law:** Point Puppeteer/Playwright to system Chromium via `process.env.PUPPETEER_EXECUTABLE_PATH` and set `shm_size: '2gb'` in Docker to prevent renderer crashes.
- **Next.js Standalone Bundling (`next.config.ts`):** Keep `@libsql/client` and `@prisma/adapter-libsql` in `serverExternalPackages` so Webpack/Turbopack never bundles native LibSQL binaries into broken server chunks.
- **Network Policy (`Caddyfile` vs current `docker-compose.prod.yml`):** Target public ingress is `80/TCP`, `443/TCP+UDP` (Caddy HTTP/3 + Let's Encrypt), and restricted `22/TCP` (`ufw` + `fail2ban`), with Next.js (`:3000`), FastAPI (`:8000`), and Redis 7 (`:6379`, `--maxmemory 1024mb --maxmemory-policy allkeys-lru`) internal-only. **Current drift (Track 0):** `docker-compose.prod.yml:8-9` still publishes `"3000:3000"` on all interfaces, Redis lacks `requirepass`, and Watchtower mounts `/var/run/docker.sock` tracking mutable `:latest`.

## 2. Prisma 7 + Turso Cloud LibSQL & Vitest Isolation (`src/lib/db.ts`)
- **Production / Cloud Sync:** Turso Cloud (`libsql://astrework-db-hey-astreon.aws-ap-south-1.turso.io`) via `TURSO_DATABASE_URL` + `TURSO_AUTH_TOKEN`.
- **Vitest Isolation Law:**
  ```ts
  const isTestEnv = process.env.VITEST === "true" || process.env.NODE_ENV === "test";
  const rawTursoUrl = isTestEnv && process.env.TEST_USE_TURSO !== "true"
    ? undefined
    : process.env.TURSO_DATABASE_URL?.trim();
  ```
  Automated tests (`npx vitest run`) always route to local SQLite (`file:./prisma/dev.db`) unless `TEST_USE_TURSO === "true"` is explicitly passed.
- **Essential Commands (distinct sync scripts!):**
  - Push local SQLite schema: `npx prisma db push --url file:./prisma/dev.db` *(Prisma 7 `db push` rejects `--skip-generate`)*
  - Regenerate client: `npx prisma generate`
  - Sync **local `prisma/dev.db` → Turso**: `npm run db:sync:turso` (`scripts/sync-to-turso.mjs`)
  - Sync **master candidate profiles/projects/virtual experiences → Turso**: `node scripts/sync-master-profiles.cjs`

## 3. GitHub Actions 3-Hour Cron & Watchtower CD (`.github/workflows/job-sync.yml`)
1. **`node scripts/verify-turso.cjs`:** Checks `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN`, auto-swaps accidentally inverted URL vs `eyJ...` JWT values in memory, normalizes `https://` -> `libsql://`, pings `SELECT 1`, and writes repaired vars to `$GITHUB_ENV`. *(Track 0: sanitize newlines / use randomized `<<EOF` delimiter on `GITHUB_ENV` writes.)*
2. **`npx tsx scripts/run-discovery-cli.ts`:** Runs the 13 providers into Turso Cloud within the 10m cap.
3. **Watchtower (`--interval 60 --cleanup --include-stopped`):** Polls `ghcr.io/hey-astreon/career_engine:latest` every 60s on the OCI VM. *(Track 0: pin SHA actions, tighten `ci.yml` `contents: read`, add `concurrency:` to `job-sync.yml`.)*
