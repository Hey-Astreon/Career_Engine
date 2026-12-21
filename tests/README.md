# ✅ Tests

Vitest suites covering providers, AI scoring, autofill engines, tracker/export, security boundaries and the StudyPilot agent swarm. All specs are `tests/**/*.test.ts` (`vitest.config.ts`), run in a Node environment with the `@` alias pointing at `src/`.

```bash
npm test                                  # all suites
npx vitest run tests/studypilot-swarm.test.ts
npx vitest run tests/scorer.test.ts tests/dedup.test.ts
npx vitest run --coverage
```

---

## 🗄️ Database isolation

`src/lib/db.ts` routes tests to the local SQLite file (`file:./prisma/dev.db`) when `VITEST === "true"` or `NODE_ENV === "test"`, unless `TEST_USE_TURSO=true` is explicitly set. Suite-level DB tests therefore mutate the local dev database, not Turso Cloud:

```bash
npx prisma db push --skip-generate     # ensure dev.db matches the schema first
TEST_USE_TURSO=true npm test           # only if you really mean to hit Turso
```

CI runs `npx vitest run --fileParallelism=false` for exactly this reason. If a DB suite reports `PrismaClientKnownRequestError: Operation has timed out`, it is contention from running the whole suite in parallel — run the DB suites on their own:

```bash
npx vitest run tests/harvester_wellfound_jobright.test.ts tests/api-autopilot-vault.test.ts
```

---

## 🗺️ What each area covers

| Area | Suites |
| :--- | :--- |
| **Providers & ingestion** | `providers-d3`, `providers-d3-3`, `providers-d4`, `astra-provider`, `simplify-provider`, `internlist-provider`, `lfx-provider`, `nodesk-provider`, `harvester_wellfound_jobright`, `sfd-universal-discovery`, `normalize`, `dedup`, `freshness`, `provider_diagnostics`, `provider-diagnostics`, `provider-endpoint-telemetry` |
| **AI & scoring** | `scorer`, `feed-scores`, `resume_optimizer`, `anti_slop_resume`, `match-description`, `jd-aware-context-engine`, `outreach-generator`, `api-resume-tailor`, `screening-procedural-guardrail` |
| **StridePilot extension engines** | `universal-combobox-engine`, `multi-step-form-engine`, `multi-tab-sync-engine`, `universal-write-actuator`, `resume-synthetic-upload`, `ats_drivers`, `ats-icims-driver`, `astrepilot_icims_driver`, `astrepilot-combobox-and-brain`, `astrepilot-v3-e2e-matrix`, `astrepilot-wellfound`, `resume-download-and-autofill` |
| **StudyPilot swarm** | `studypilot-swarm` — Scribe parsing/traps, Auditor option mapping and zero-option safety, attempt-row counting, grade extraction, high-stakes detection, Mastermind constraint solving |
| **Tracker & exports** | `application-export-engine`, `application-followup`, `autopilot-application-sync` |
| **API routes** | `api-autopilot-analyze-form`, `api-autopilot-check-status`, `api-autopilot-credentials`, `api-autopilot-token`, `api-autopilot-vault`, `api-diagnostics-heal` |
| **Security & data integrity** | `candidate_context_privacy`, `vault-crypto`, `qa-vault-engine`, `timestamp-truth`, `audit_integrity`, `dashboard-stats`, `cache-lifecycle`, `redis-cache`, `form-schema-cache`, `scheduler-engine` |
| **Content audits** | `candidate_resumes_audit`, `astranis-deep-audit`, `d3-5-audit`, `job-presentation-filters` |

`tests/fixtures/` holds shared HTML/JSON fixtures used by the parser suites.

---

## 🧪 Conventions when adding a suite

- Import the module under test directly (`@/lib/...`, or `require("../studypilot/agent/...")` for the UMD agent modules).
- Mock network calls; never hit live LLM or job-board endpoints from `npm test`.
- Assert on real returned shapes rather than re-implementing the logic in the test.
- Browser-only code (`studypilot/content.js`, `extension/content.js`, service workers) depends on `chrome` APIs and is verified manually, not imported by Vitest.
