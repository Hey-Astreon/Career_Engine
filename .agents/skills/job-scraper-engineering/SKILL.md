---
name: job-scraper-engineering
description: >-
  Use for Stride job scrapers (src/lib/providers/), provider names (LinkedIn, Simplify, Himalayas,
  Jobicy, BuiltIn, HackerNews, Ashby, LFX, NoDesk, Intern-List, Astra, Wellfound, Jobright),
  normalize.ts, registry.ts, scheduler.ts, pruneStaleJobs, dedup hashes, anti-bot,
  Playwright/Puppeteer, 48h freshness window, circuit breakers, or run-discovery-cli.ts.
  Do NOT load for UI, resume, or Coco AI tasks.
---

# Job Scraper Architecture: Multi-Engine Harvesters, Dedup & Circuit Breakers

Governs `src/lib/providers/`, `src/lib/scheduler.ts`, `scripts/run-discovery-cli.ts`, and `.github/workflows/job-sync.yml`.

> **Shared security/SSRF/concurrency gate:** `.agents/skills/suite-execution-kernel/references/security-arch-gate.md`.

## 1. 4-Level Multi-Engine Scraping Hierarchy
1. **Level 1 — Internal REST / GraphQL API** *(preferred: zero headless overhead, structured JSON, e.g. `/swan/mini-sites/list`)*.
2. **Level 2 — Lightweight HTTP / Cheerio** *(rotated Chrome UA & `sec-ch-ua` headers)*.
3. **Level 3 — Headless Playwright / Puppeteer** *(CSR/SPA fallback, `45s` timeout, system Chromium on ARM64 via `process.env.PUPPETEER_EXECUTABLE_PATH`, close in `finally { await browser.close(); }`)*.
4. **Level 4 — Stealthed Automation / Selenium** *(strict Cloudflare/Datadome, randomized delays)*.

- **Deterministic Unit Tests:** Provider tests (`tests/*-provider.test.ts`) mock external `axios`/`fetch` so Vitest runs deterministically offline.

## 2. The 13 Active Production Providers (`src/lib/providers/registry.ts`)

| # | Key (`PlatformSource`) | Source | Strategy |
| :-: | :--- | :--- | :--- |
| 1 | `LINKEDIN` | LinkedIn Jobs | Guest search endpoint with stealth UA rotation |
| 2 | `SIMPLIFY` | Simplify | Curated New Grad & Internship extractor |
| 3 | `HIMALAYAS` | Himalayas | Direct JSON API for worldwide remote roles |
| 4 | `JOBICY` | Jobicy | REST API with remote developer tag filter |
| 5 | `BUILTIN` | BuiltIn | Venture-backed startup scraper (remote US/Global) |
| 6 | `HACKERNEWS` | Hacker News | Monthly thread parser (regex contact & salary) |
| 7 | `ASHBY` | Ashby ATS Directory | Multi-tenant ATS scanner for developer roles |
| 8 | `LFX_MENTORSHIP` | Linux Foundation | Open-source mentorship harvester + stipend |
| 9 | `NODESK` | NoDesk | Direct feed filtering 100% remote software roles |
| 10 | `INTERN_LIST` | Intern-List.com | Batch queries against embedded mini-site API |
| 11 | `ASTRA` | Astra Security / Dev | Remote security & software developer feed |
| 12 | `WELLFOUND` | Wellfound (AngelList) | Startup remote harvester (equity & salary) |
| 13 | `JOBRIGHT` | JobRight AI Minisites | High-throughput JSON batch minisite queries |

## 3. Deduplication & Normalization (`dedup.ts` & `normalize.ts`)
1. **Canonical URL Hash (`generateUrlHash`):** Strips `utm_source`, `utm_medium`, `ref`, `gh_src`, `lever-source`, `fbclid`, `gclid`; normalizes to `https://`; removes trailing slashes/hashes; SHA-256 hashes.
2. **Semantic Tuple Key (`computeDeduplicationKey`):** `slugify(companyName) + "::" + slugify(cleanTitle) + "::" + locationScope` (prevents cross-board duplicates within 14 days).
3. **Title Colon-Truncation (`sanitizeRoleTitle` in `normalize.ts`):** Titles `> 60` chars containing `:` truncate to the segment *after* the last colon. Place core role keywords (`Software Developer`, `Backend Intern`) after the colon or use parentheses/hyphens so `isStrictlyRemoteDeveloperRole` accepts them.

## 4. Freshness Windows, Pruning & Concurrency Reality
- **48h Occurrence Staleness (`src/lib/providers/registry.ts:195`):** `STALE_OCCURRENCE_THRESHOLD_HOURS = 48`. Jobs `< 24h` get Early-Bird boost (`+15`). Occurrences unseen for `> 48h` transition inactive.
- **Posting Expiration (`src/lib/scheduler.ts:22`):** `pruneStaleJobs(prismaDb = db)` expires `jobPosting` rows with `postedAt > 7d` (or `null` `postedAt` with `createdAt > 3d`) and senior-title violations matched by `SENIOR_OR_NUMBERED_REGEX` (`scheduler.ts:20`).
- **Zero-Discovery Circuit Breaker:** If a provider returns `jobsDiscovered === 0` or errors, abort freshness pruning for that provider completely so transient blocks never wipe active jobs.
- **Fault Isolation & Concurrency (`registry.ts:337,426-432`):** `Promise.allSettled` isolates per-provider crashes. **`tupleLocks` is per-invocation in-memory only** — there is **NO** cross-process Redis/DB mutex or global `isSyncRunning` flag in `registry.ts` today; avoid assuming multi-worker exclusion until a Redis/DB lease (`SET NX EX`) is added.
