---
name: career-agent-expert
description: >-
  Use for Stride product architecture, 1-Account=1-Profile privacy/BCA compliance laws,
  memory boot/windowed reads, Stride operational commands, or cross-domain Stride questions.
  For focused tasks load the matching domain skill instead. Do NOT exclude shared hard laws
  when advising on Stride/StudyPilot/Coco AI cross-cutting checks.
---

# Stride — Core Product Rules, Privacy Laws & Ops Commands

> **Live Domain:** `https://astrework.app` (`astrework.vercel.app` redirects here) | **Scope:** `Stride/` (`Career_Engine.git`)
> **Hard verification laws, anti-sycophancy rule, 7-step journey & topology:** Read [`references/personas-and-laws.md`](references/personas-and-laws.md) only when needed.

## 1. 3-Link Boot & Windowed Memory Discipline
1. Hub root `AGENTS.md` + `Stride/AGENTS.md` (single canonical Frontier 5-Step Contract and Two-Strike rule live in root `AGENTS.md`).
2. `Stride/LESSONS.md` + latest phase tail of `Stride/CAREER_ENGINE_MASTER_MEMORY_BACKUP.md` (**266 lines**; older phases archived under `Stride/docs/archive/CAREER_ENGINE_HISTORY_ARCHIVE.md`).
3. Load only the matching domain skill: `ats-resume-maker`, `astrework-ui-design-system`, `job-scraper-engineering`, `ai-agent-automation`, `astrepilot-and-tracker`, or `cloud-cicd-infrastructure`.

## 2. Pre-Completion Verification Gates
- **Code checks:** `npx tsc --noEmit` (`0`), `npm run lint` (`0`), targeted `vitest` file first, then `npx vitest run --no-file-parallelism` when scope warrants.
- **Content checks:** Zero prohibited `"Engineer"` titles on BCA candidate/owner copy and zero banned AI slop words (`sanitizeAiSlop()`).
- **Shared gates (on demand):** `.agents/skills/suite-execution-kernel/references/ui-ux-qa.md` (UI/HUD) and `.agents/skills/suite-execution-kernel/references/security-arch-gate.md` (API/auth/DB/IPC).
- **Autofill checklist:** Moved to `astrepilot-and-tracker` so API/DB/scraper tasks skip extension-only checks.
- **Memory & Git Gate:** Update `MASTER_MEMORY.md`, `Stride/LESSONS.md`, and memory tail after verified milestones. **Only commit or push when explicitly requested by the user**, using the workspace-scoped identity:
  - **`StudentSuite-Roushan`:** `git -c user.name="Hey-Astreon" -c user.email="playboxstation460@gmail.com"` → `Hey-Astreon/Career_Engine.git`
  - **`StudentSuite-Ayushi`:** Confirm her own GitHub repo URL first, set `.git/config` `origin` + `user.name "Ayushi507"` / `user.email "ayushi29507@gmail.com"`; never push blindly to `Hey-Astreon/*`.

## 3. Strict Privacy & BCA Compliance Laws
- **Strict 1-Account = 1-Profile:** `playboxstation460@gmail.com` accesses ONLY `roushan`; `ayushi29507@gmail.com` accesses ONLY `ayushi`. Third parties get `403 Forbidden` across candidate routes. Never cross-list teammate profiles.
- **BCA Title Law:** Workspace owner and teammate are BCA developers — never apply `"Engineer"` to them (**Developer, Systems Architect, Co-Creator, Builder** only).
- **Local Test Isolation (`src/lib/db.ts`):** `VITEST === "true" || NODE_ENV === "test"` routes to `file:./prisma/dev.db` unless `TEST_USE_TURSO === "true"`.

## 4. Essential Stride Commands
```powershell
npx vitest run --no-file-parallelism
npx tsc --noEmit; npm run lint
node scripts/generate-all-candidate-resumes.mjs
node scripts/sync-master-profiles.cjs
npm run db:sync:turso
node scripts/package-extension.js
node scripts/verify-turso.cjs
npx prisma db push --url file:./prisma/dev.db
npx tsx scripts/seed-candidate-profiles.ts
```
