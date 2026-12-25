<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# STRIDE / CAREER ENGINE — PROJECT RULES

> Inherits root `../AGENTS.md` (identity, Hindi/Hinglish care for **Ayushi**, execution contract, token budget, BCA Developer Title Law). Use this file for **Stride & StudyPilot-specific invariants only**.

## Architectural & Security Invariants
1. **Stack & Standalone Bundling (`next.config.ts`):** Next.js 16 (Turbopack), React 19, TypeScript 5.9, Prisma 7 (`@prisma/adapter-libsql`). Keep `@libsql/client` and `@prisma/adapter-libsql` in `serverExternalPackages`. Canonical redirect: `astrework.vercel.app` $\rightarrow$ `https://astrework.app/:path*`.
2. **Database & Vitest Isolation (`src/lib/db.ts`):** Tests (`VITEST === "true" || NODE_ENV === "test"`) MUST route to local SQLite (`file:./prisma/dev.db`) unless `TEST_USE_TURSO === "true"`. Never run `prisma db push --skip-generate` in Prisma 7 (`npx prisma db push --url file:./prisma/dev.db`).
3. **OCI ARM64 Chromium:** System Chromium via `PUPPETEER_EXECUTABLE_PATH` with `shm_size: '2gb'`. Note `ap-mumbai-1` `VM.Standard.A1.Flex` free-tier capacity may be unavailable.
4. **Scrapers & Resumes:** 13 active providers (`src/lib/providers/registry.ts`), SHA-256 + semantic dedup, 48h freshness, zero-discovery circuit breaker. Resumes strictly 1-page A4 (`210mm x 297mm`, `8.5pt` floor, `#2563eb` non-underlined ASCII links).
5. **Strict 1-Account = 1-Profile:** `playboxstation460@gmail.com` $\rightarrow$ `roushan` ONLY; `ayushi29507@gmail.com` $\rightarrow$ `ayushi` ONLY. Third parties receive `403 Forbidden` across candidate routes. Never cross-list teammate profiles.
6. **Git Remote Routing:** Do NOT hardcode `Hey-Astreon` on `StudentSuite-Ayushi`. On `StudentSuite-Roushan`, push to `Hey-Astreon/Career_Engine.git` as `Hey-Astreon`; on `StudentSuite-Ayushi`, ask **Ayushi** for her repo URL and author as `Ayushi507 <ayushi29507@gmail.com>`.
7. **Memory Discipline (Token Saver):** Read [`LESSONS.md`](LESSONS.md) + the latest phase tail of `CAREER_ENGINE_MASTER_MEMORY_BACKUP.md` (266 lines; deep history archived in `docs/archive/CAREER_ENGINE_HISTORY_ARCHIVE.md`). After major tasks, log 1 concise lesson line in `LESSONS.md` + append the mission report to `CAREER_ENGINE_MASTER_MEMORY_BACKUP.md` (and `../MASTER_MEMORY.md` when in `StudentSuite-*`).

## Skills Map (`.agents/skills/` — Keep Synced With Hub Root)
`career-agent-expert` · `ats-resume-maker` · `astrework-ui-design-system` · `job-scraper-engineering` · `ai-agent-automation` · `astrepilot-and-tracker` · `cloud-cicd-infrastructure` · `studypilot-expert`
