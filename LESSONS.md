# Stride & StudyPilot — Curated Lessons Ledger (Max 30 Active Rules)

> Format: `- [Area] Symptom -> Root Cause -> Permanent Guard [verified:YYYY-MM | test:<path> | prose-only]`
> Optional Case-Study: `- [Area/Case] Constraint -> Failed Naive Path -> Winning Invariant [verified:YYYY-MM | test:<path> | prose-only]`

- [StudyPilot/MV3] Empty response after extension reload -> `chrome.runtime.lastError` masked invalidated context & ephemeral >30s `sendMessage` -> Pass long AI runs over keep-alive `chrome.runtime.connect` (`54s > 46s`), surface real `lastError`, auto-reinject open LMS tabs on `onInstalled`. `[verified:2026-12 | test:tests/studypilot-swarm.test.ts]`
- [StudyPilot/Cascade] Dual primary outage (`groq:429` + `gemini:503`) skipped backups -> `slots.slice(2)` sweep gated on `excludedTexts.length > 0` -> Unconditionally sweep remaining provider slots when both primaries fail; wait out brief `:429` cooldowns. `[verified:2026-12 | test:tests/studypilot-swarm.test.ts]`
- [StudyPilot/Quota] 24-URL AMIGO scrape burned RPM -> Official Semester-III PDFs already exist locally -> Use bundled 5-book BM25 index (`1,271` pages, `4,145` chunks) for 1-call grounded primary solve; escalate to Jury/Arbiter only when `!quoteVerified || confidence < 0.90 || marks >= 2`. `[prose-only]`
- [StudyPilot/State] HUD showed `PAUSED FOR REVIEW` while Mastermind launched Attempt 3 -> Duplicate stagnation checks diverged -> Share one `evaluatePauseState(attemptsHistory, stakes)` helper. `[prose-only]`
- [StudyPilot/Forms] Non-modal Moodle button failed silently on `.click()` -> Needed submit fallback -> Fall back to `form.requestSubmit(directBtn)` after 2.2s. `[prose-only]`
- [StudyPilot/Audit] `onlyMatchingSection: true` failed -> `t.sectionCode` unset in `getModuleLectureTargets`; hidden `<input>`/closed `.modal` matched in Sentry -> Populate `sectionCode`, exclude hidden/closed modal inputs, verify every checkbox/radio. `[prose-only]`
- [Docs] README counts & models drifted silently -> Hand-typed prose never re-derived -> Re-derive route/provider/test/model counts directly from source files in the same session. `[prose-only]`
- [DB/Tests] Automated tests could touch prod Turso -> `src/lib/db.ts` guards `VITEST === "true" || NODE_ENV === "test"` -> Always route tests to local `file:./prisma/dev.db` unless `TEST_USE_TURSO === "true"`. `[prose-only]`
- [Docs/Memory] `CAREER_ENGINE_MASTER_MEMORY_BACKUP.md` (266 lines; deep history moved to `docs/archive/CAREER_ENGINE_HISTORY_ARCHIVE.md`) -> Dumping archives blows token budgets -> Read this file + latest tail only (run `node scripts/archive-master-memory.cjs` when it grows large). `[prose-only]`
