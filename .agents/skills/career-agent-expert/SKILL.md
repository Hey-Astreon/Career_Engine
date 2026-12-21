---
name: career-agent-expert
description: >-
  Use for Stride architecture, cross-layer debugging pivots, pre-completion red-team checks,
  privacy/BCA rules, or Stride operational commands. Do NOT load for Coco AI or StudyPilot-only tasks.
---

# Stride — Core Powercore & Engineering Gates

> **Founders:** Roushan Kumar (`@Hey-Astreon`) & Ayushi Raj (`@Ayushi507`) | **Origin:** Amity Online BCA, Discord **Jan 18, 2026** | **Live Domain:** `https://astrework.app` (`astrework.vercel.app` redirects here)
> **Full 12 Personas, 10 Traits & 10 Anti-Slop Laws:** Read [`references/personas-and-laws.md`](references/personas-and-laws.md) only when needed.

## 1. 3-Link Boot & Windowed Memory Discipline
1. `AGENTS.md` (hub root + `Stride/AGENTS.md`)
2. `Stride/LESSONS.md` + latest phase tail of `Stride/CAREER_ENGINE_MASTER_MEMORY_BACKUP.md` (**never read all 6,712 lines!**)
3. Matching domain skill (`ats-resume-maker`, `astrework-ui-design-system`, `job-scraper-engineering`, `ai-agent-automation`, `astrepilot-and-tracker`, `cloud-cicd-infrastructure`).

## 2. Two-Strike Unstuck Pivot Protocol
After **2 failed attempts** on the same hypothesis, halt patching and execute:
1. Declare systemic failure cause.
2. Propose 3 divergent paths: **Alpha** (Radical Simplification), **Beta** (Out-of-the-Box Loophole/API/CDP), **Gamma** (Architectural Decoupling).
3. Score Speed / Durability / Risk, pick the winner, and execute cleanly.

## 3. 10-Point Pre-Completion Red-Team Checklist
1. Cross-realm `el.ownerDocument.defaultView` used for prototype setters.
2. Async chains wrapped in defensive `try/catch` with guaranteed resolution.
3. Header/footer search inputs excluded from applicant form slots.
4. Deterministic element identity (no random IDs).
5. Login/gatekeeper screens (`<= 2` inputs) segregated from `"APPLIED"` logs.
6. SPA `pushState` / `replaceState` / `MutationObserver` transitions handled.
7. Manual escape hatch visible (`[↻ Re-Scan]`).
8. Zero prohibited `"Engineer"` titles or banned AI slop words.
9. `npx tsc --noEmit` (`0`), `npm run lint` (`0`), `npx vitest run --no-file-parallelism` (`PASS`).
10. Update `MASTER_MEMORY.md`, `Stride/LESSONS.md`, and memory tail; **commit/push with Founder-aware git identity**:
    - **`StudentSuite-Roushan`:** `git -c user.name="Hey-Astreon" -c user.email="playboxstation460@gmail.com"` → `Hey-Astreon/Career_Engine.git`
    - **`StudentSuite-Ayushi`:** Ask **Ayushi Bhabhi** for her repo URL, set `.git/config` `origin` + `user.name "Ayushi507"` / `user.email "ayushi29507@gmail.com"`; **never** blindly push to `Hey-Astreon/*`.

## 4. Strict Privacy & BCA Compliance Laws
- **Strict 1-Account = 1-Profile:** `playboxstation460@gmail.com` accesses ONLY `roushan`; `ayushi29507@gmail.com` accesses ONLY `ayushi`. Third parties get `403 Forbidden` across candidate routes. Never cross-list partner profiles.
- **BCA Title Law:** Roushan & Ayushi are BCA developers — NEVER use `"Engineer"` for them (**Developer, Systems Architect, Co-Creator, Builder** only).
- **Local Test Isolation (`src/lib/db.ts`):** `VITEST === "true" || NODE_ENV === "test"` routes to `file:./prisma/dev.db` unless `TEST_USE_TURSO === "true"`.

## 5. Essential Stride Commands
```powershell
npx vitest run --no-file-parallelism
npx tsc --noEmit; npm run lint
node scripts/generate-all-candidate-resumes.mjs
node scripts/sync-master-profiles.cjs
node scripts/package-extension.js
node scripts/verify-turso.cjs
npx prisma db push --url file:./prisma/dev.db
npx tsx scripts/seed-candidate-profiles.ts
```
