# 🛠️ Scripts

Operational tooling for Stride: discovery execution, extension packaging, database maintenance and diagnostics. Everything runs from the repository root.

Most `.ts` files are executed with `tsx` (`npx tsx scripts/<file>.ts`); `.mjs`/`.cjs` run directly with `node`.

---

## 📦 Packaging (`npm run` aliases)

| Script | Command | Output |
| :--- | :--- | :--- |
| `package-extension.js` | `npm run build:extension` | `public/downloads/stridepilot-extension.zip` + `astrepilot-extension.zip` |
| `package-studypilot.js` | `npm run build:studypilot` | `public/downloads/studypilot-extension.zip` |
| `build-studypilot-books.mjs` | `npm run build:studypilot:books` | `studypilot/knowledge/*.json` from `Books semester 3/*.pdf` |
| `fonts/` | – | Font sources copied into extension bundles |

---

## 🚀 Discovery & ingestion

| Script | Purpose |
| :--- | :--- |
| `run-discovery-cli.ts` | Production entrypoint used by `.github/workflows/job-sync.yml`: runs all providers, ingests, prunes stale rows |
| `run-fresh-scrape.ts` | One-off fresh scrape with freshness/tier inspection output |
| `run_diagnostics.ts` | Runs every provider and prints per-provider results |
| `diagnose-full-pipeline.ts` | End-to-end check: DB seeding, resume PDFs, extension packaging, provider telemetry |
| `benchmark_feed_scores.ts` | Feed scoring benchmark |
| `test-cache-warming.ts` | Verifies Redis score-cache warming for the founder profiles |
| `test-candidate-match-scores.ts` | Match-score spot checks |
| `test-live-ai-cascade.js` | Exercises the live LLM cascade (Groq → Gemini → NVIDIA → Cerebras) |

---

## 🗄️ Database maintenance

All destructive scripts operate on Turso Cloud unless they import `src/lib/db`, and should be reviewed before running.

| Script | Purpose |
| :--- | :--- |
| `db-health-check.ts` | Profiles, projects and virtual experience counts |
| `audit_db_integrity.ts` | Opportunity/occurrence counts and expiry consistency |
| `merge-canonical-duplicates.ts` | Collapses duplicate `(companySlug, title, location)` opportunities |
| `backfill-opportunity-technologies.ts` | Recomputes extracted `technologies` with the scorer |
| `purge-stale-jobs.mjs` | Deletes expired postings from Turso |
| `purge_fake_data.ts` | Removes seeded test data |
| `archive-deadweight-providers.mjs` | Archives providers with zero yield |
| `sanitize_existing_hn_titles.mjs` | Cleans HackerNews posting titles |
| `migrate-turso-columns.mjs` | Adds missing Turso columns |
| `sync-to-turso.mjs` | `npm run db:sync:turso` — pushes local data to Turso |
| `sync-master-profiles.cjs` | Syncs the master candidate profiles |
| `verify-turso.cjs` | Verifies Turso credentials with auto-recovery from mis-swapped env values |
| `cleanup_test_users.mjs` | Deletes test users — **dry run by default**, requires `--confirm` |
| `seed-candidate-profiles.ts` | Seeds/refreshes candidate profiles |
| `generate-all-candidate-resumes.mjs` | Rebuilds candidate PDFs via Playwright and audits the text layer |

---

## 🔍 Extension verification

| Script | Purpose |
| :--- | :--- |
| `studypilot-healthcheck.cjs` | StudyPilot deep check: LLM reachability, dirty-JSON extraction, swarm collision, high-stakes lockout, practice-quiz retention |
| `verify_astrepilot_live_chrome.mjs` | Drives a live Chrome against real ATS forms with the StridePilot extension loaded |
| `verify-tracker-pipeline.ts` | Validates application export formats (CSV, TSV, XLS, semantic XML) and URL normalization |
| `astrepilot-measure/run.ts` | Batch autofill measurement harness using `forms.json`; results in `astrepilot-measure/output/` |

---

## 🧹 Misc

- `crop_new_logo.ps1` — PowerShell helper used once to crop the brand logo.
- `test-cache-warming.ts` and the `verify-*`/`test-*` scripts are diagnostics, not part of `npm test`; the Vitest suites live in `tests/`.
