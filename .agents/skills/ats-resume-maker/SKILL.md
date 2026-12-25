---
name: ats-resume-maker
description: >-
  Use for Stride /resume-maker, /resume-builder, CV formatting, src/lib/resumeBaseline.ts,
  canonical A4 PDF generation, generate-all-candidate-resumes, ats_validator, or recruiter/ATS
  resume checks. For cover letters/outreach prose load ai-agent-automation instead.
  Do NOT load for Coco AI, StudyPilot, or scraper tasks.
---

# Stride ATS Resume Maker — Core Invariants

> **CSS sheet snippet, F-scan model & Flexbox hanging-indent JSX:** Read [`references/a4-css-and-psychology.md`](references/a4-css-and-psychology.md) only when modifying layouts or print CSS.
> **Shared UI/UX & a11y gate (for `/resume-maker` editor UI & PDF links):** `.agents/skills/suite-execution-kernel/references/ui-ux-qa.md`.

## 1. Candidate Positioning & Zero Plagiarism
- **Style B Headlines:** Roushan = `Software Developer — Backend & Cloud`; Ayushi = `Software Developer — Full-Stack & AI`.
- **Enterprise Framing (Zero Flight-Risk):** Describe Stride as high-volume distributed data processing (*"Dockerized Playwright and Puppeteer pipelines harvest and deduplicate 14,000+ high-volume career listings daily using Turso SQLite and Redis"*), never consumer job-hunting.
- **Zero Shared Bullets (`sharedBullets === 0`):** Roushan owns OCI ARM64 scrapers, Turso SQLite WAL + Redis, C#/.NET + Python/FastAPI. Ayushi owns Next.js 16/React 19 UI studio, Gemini ATS scoring studio, Chrome MV3 StridePilot HUD, Web Crypto (`AES-GCM`, `PBKDF2`).
- **BCA Title Law:** Strictly **Developer** / **Architect** — never `"Engineer"`.

## 2. Hard A4 & Typography Bounds (`210mm x 297mm`)
- Single-page A4 strictly (`overflow: false`, bottom gap `9mm–15mm`, body `8.5pt`, `line-height: 1.29`, left-aligned summary — never `justify`).
- **Skills:** 6 colon-labeled categories, 5–6 items each, **`maxSkillLines === 1`**, commas only (no internal `•`), always include **Playwright & Puppeteer** in Web Scraping, front-load matched JD keywords to Positions 1–2.
- **Links:** `#2563eb`, `font-weight: 600`, `text-decoration: none !important`, pure ASCII (`Live Demo | GitHub`, zero Unicode arrows), single-line pinned header (`maxH3Lines === 1`, title + stack `<= 85` chars).
- **Bullets:** Google XYZ (`18–26` words, `<= 2` lines). Banned slop: `utilize`, `passionate`, `dynamic`, `spearhead`, `leverage`, `synergize`, `testament`, `self-healing`. Use concrete verbs: *Built, Designed, Implemented, Automated, Containerized, Reduced, Replaced, Verified, Hardened, Tuned.*
- **Education:** `Bachelor of Computer Applications (BCA) — Amity University Noida | Expected Graduation: 2027` (`2nd Year Undergraduate | Relevant Coursework: ...`), no duplicate availability text.

## 3. 4-Point Atomic Sync Pipeline (Inside `Stride/`)
1. `node scripts/generate-all-candidate-resumes.mjs` (updates PDFs + verifies `overflow: false`, `maxSkillLines: 1`, `maxBulletLines: 2`; validate structure with `src/lib/ai/ats_validator.ts`).
2. `Stride/src/lib/resumeBaseline.ts` (`ROUSHAN_MASTER_RESUME_BASELINE`, `AYUSHI_MASTER_RESUME_BASELINE`).
3. `Stride/prisma/seed.ts` & `Stride/scripts/seed-candidate-profiles.ts`.
4. `node scripts/sync-master-profiles.cjs` (syncs master candidate profiles, 6 projects, 6 virtual experiences to Turso Cloud — distinct from `npm run db:sync:turso` / `scripts/sync-to-turso.mjs`, which copies local `prisma/dev.db` -> Turso).
