# 📚 Stride StudyPilot

Manifest V3 Chrome extension that acts as an academic copilot on **Amity Online (AMIGO)** and **Moodle** courses. It reads quiz pages, grounds answers in the bundled semester textbooks, verifies selections before anything is submitted, and tracks curriculum completion.

Extension version: **6.0.0** (`manifest.json`). Shortcut: `Alt+Shift+S`.

---

## 🧠 The 7-agent swarm

| # | Agent | File | Responsibility |
| :-: | :--- | :--- | :--- |
| 1 | **Scribe** | `agent/scribe.js` | DOM perception: questions, options, traps (negative constraints, "all/none of the above"), curriculum tree, grade extraction |
| 2 | **Scholar** | `agent/scholar.js` | Inference relay to the background jury, falling back to on-device Chrome AI (Gemini Nano) |
| 3 | **Auditor** | `agent/auditor.js` | Maps AI answers back to real parsed options, rejects invalid candidates, enforces anti-collision on retries |
| 4 | **Sentry** | `agent/sentry.js` | Physical actuation: humanized pacing, radio clicks with checked-state verification, staged submission |
| 5 | **Navigator** | `agent/navigator.js` | Curriculum traversal and syllabus progression, skipping non-credit items |
| 6 | **Inspector** | `agent/inspector.js` | Pre-submission full-DOM verification, attempt/grade auditing, high-stakes gatekeeping |
| 7 | **Mastermind** | `agent/mastermind.js` | Constraint-satisfaction permutation solver used only on unlimited practice quizzes |

Orchestration lives in `content.js`; the UI is `hud-ui.js` (closed Shadow DOM, draggable card ↔ pill); the service worker is `background.js`.

---

## 🛡️ Safety rules (non-negotiable)

These are enforced in code, not by prompt:

1. **No auto-submit on finite-attempt assessments.** `content.js` computes `allowAutoSubmit = Boolean(config.autoSubmit) && !isHighStakesAssessment`. Module assessments, graded assessments, end-term exams and anything with a limited attempt count require an explicit click from the user on *Finish attempt*.
2. **No auto-launch.** StudyPilot will not click "Start attempt" on a high-stakes assessment; the HUD tells the user to review and submit manually.
3. **Passing grade is never risked for a retry.** Once a passing/highest score is banked the outcome is recorded as accepted, and retries stay locked.
4. **No guessing.** If the jury cannot ground an answer, the result is `{ selectedKey: null, failed: true }` — the extension fails loudly instead of defaulting to option "a".
5. **No submission with unchecked questions.** The Inspector blocks submission if any radio in any question container is unchecked.
6. **No blind clicking during recovery.** Missing-question recovery re-parses the live DOM once and skips questions with zero parsed options.

Attempt counts, grades and the high-stakes flag are persisted under canonical `sp_quiz_outcome_<quizId>` storage keys (legacy `sp_v2_quiz_outcome_` is read as a fallback).

---

## 🔀 AI cascade

`background.js` performs a textbook-grounded primary solve, then escalates only when needed:

1. Retrieve the best passages from `knowledge/*.json` with the BM25 / phrase retriever (`knowledge/retriever.js`).
2. Primary solve with Groq `openai/gpt-oss-120b` when a verbatim quote is verified and confidence ≥ 0.90.
3. Otherwise run a cross-family second opinion plus a Devil's Advocate arbiter (Groq → Gemini → NVIDIA NIM → Cerebras).
4. If every provider fails, return a failed result — never a fabricated answer.

API keys are entered in the extension popup and stored in `chrome.storage`.

---

## 📖 Bundled textbook knowledge base

`knowledge/index.json` indexes the Semester III PDFs into chunked JSON:

| Code | Title | Pages | Chunks |
| :--- | :--- | ---: | ---: |
| CSIT139 | Computational Statistics | 241 | 729 |
| CSE433 | Green computing | 209 | 872 |
| CSIT132 | Introduction to Data Base Management Systems | 225 | 630 |
| CSIT127 | Network Basics | 343 | 1217 |
| CSIT120 | Object Oriented Programming Using Java | 253 | 697 |

Rebuild the index from source PDFs:

```bash
npm run build:studypilot:books   # node scripts/build-studypilot-books.mjs
```

---

## 🚀 Install & develop

```bash
# 1. Package a zip into public/downloads/studypilot-extension.zip
npm run build:studypilot

# 2. Or load unpacked
#    chrome://extensions → Developer mode → Load unpacked → select this folder
```

1. Open the popup to add Groq / Gemini / Cerebras / NVIDIA NIM keys and pick a pacing mode.
2. Navigate to an AMIGO course or Moodle quiz.
3. Press `Alt+Shift+S` (or use the popup) to open the HUD.
4. For practice quizzes, use the solve button; for graded/module assessments, review the answers and submit manually.

---

## ✅ Tests & diagnostics

```bash
# Agent-level unit tests (no browser needed)
npx vitest run tests/studypilot-swarm.test.ts

# Deep health check: provider reachability, JSON extraction, swarm collision logic,
# high-stakes lockout and practice-quiz checkmark retention
node scripts/studypilot-healthcheck.cjs

# Syntax sanity for every extension script
for f in studypilot/*.js studypilot/agent/*.js studypilot/knowledge/*.js; do node --check "$f"; done
```

Coverage focuses on the pure agent modules (`scribe`, `scholar`, `auditor`, `sentry`, `navigator`, `inspector`, `mastermind`), which export via UMD so they can be required in Node. `content.js`, `hud-ui.js` and `background.js` depend on `chrome` APIs and are browser-verified instead.

---

## ⚠️ Known limitation

Moodle can suppress per-question feedback ("Review not permitted"). Without feedback, no offline answer key can be derived from a past attempt, so StudyPilot's accuracy is bounded by textbook grounding plus cross-model consensus — not by memorised answers. Run high-stakes assessments in review mode and submit manually.
