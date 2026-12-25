---
name: studypilot-expert
description: >-
  Use for Stride StudyPilot (Stride/studypilot/) Amity Online (AMIGO) & Moodle MV3 extension, quizzes,
  7-agent swarm (Scribe, Scholar, Auditor, Sentry, Navigator, Inspector, Mastermind), BM25 textbooks,
  knowledge/index.json, build:studypilot, CSE433/CSIT* courses, Alt+Shift+S, or finite-attempt safety.
  Do NOT load for StridePilot job autofill or Coco AI.
---

# StudyPilot — 7-Agent Academic Copilot Skill

> **Location:** `Stride/studypilot/` (`Career_Engine.git`) | **Manifest:** `6.0.0` (Phase 149.2 hardened **v6.1** — 65/65 Vitest, 671/671 suite, live Edge E2E)
> **Activation Hotkey:** `Alt+Shift+S` | **Targets:** Amity Online (AMIGO) & Moodle
> **Shared gates (on demand):** `.agents/skills/suite-execution-kernel/references/ui-ux-qa.md` (HUD/popup a11y, focus, screenshots) and `.agents/skills/suite-execution-kernel/references/security-arch-gate.md` (auth/unauth API guard, `web_accessible_resources`, key handling).

## 1. The 7-Agent Swarm Architecture

| # | Agent | File | Responsibility |
| :-: | :--- | :--- | :--- |
| 1 | **Scribe** | `agent/scribe.js` | DOM perception: questions, options, negative-constraint & all/none traps, curriculum tree, grades |
| 2 | **Scholar** | `agent/scholar.js` | Inference relay to background jury with on-device Chrome AI (Gemini Nano) fallback |
| 3 | **Auditor** | `agent/auditor.js` | Maps AI outputs back to parsed DOM options, rejects invalid candidates, prevents retry collisions |
| 4 | **Sentry** | `agent/sentry.js` | Physical actuation: humanized pacing, radio clicks with checked-state verification, staged submit |
| 5 | **Navigator** | `agent/navigator.js` | Curriculum traversal & syllabus progression, skipping non-credit items |
| 6 | **Inspector** | `agent/inspector.js` | Pre-submission full-DOM verification, attempt/grade auditing, high-stakes gatekeeping |
| 7 | **Mastermind** | `agent/mastermind.js` | Constraint-satisfaction permutation solver used **only** on unlimited practice quizzes |

- **Orchestration & UI:** `content.js` orchestrates; `hud-ui.js` (`hud.shadow.css`) renders closed Shadow DOM HUD; `background.js` runs the service worker cascade; keys live in `chrome.storage` via `popup.html` / `popup.js`.

## 2. Non-Negotiable Safety Rules (Enforced in Code)
1. **No Auto-Submit on Finite-Attempt Assessments:** `allowAutoSubmit = Boolean(config.autoSubmit) && !isHighStakesAssessment`. Graded/module/end-term finite-attempt exams always require an explicit user click on *Finish attempt*.
2. **No Auto-Launch:** Never auto-click *Start attempt* on high-stakes assessments.
3. **Protect Banked Passing Grades:** Once a passing/highest score is recorded (`sp_quiz_outcome_<quizId>`, fallback `sp_v2_quiz_outcome_`), retries stay locked.
4. **Never Guess:** If the jury cannot ground an answer, return `{ selectedKey: null, failed: true }` rather than defaulting to `"a"`.
5. **Strict Radio Completeness:** Inspector blocks submission if any question radio group remains unchecked.
6. **No Blind Clicking in Recovery:** Missing-question recovery re-parses live DOM once and skips containers with zero parsed options.

## 3. Grounded AI Cascade & Textbook Knowledge Base
1. Retrieve textbook passages from `knowledge/*.json` via BM25 / phrase retriever (`knowledge/retriever.js`).
2. Primary solve with Groq (`openai/gpt-oss-120b`) when verbatim quote is verified and confidence `>= 0.90`.
3. **Actual provider slot order (`Stride/studypilot/background.js:1060-1064`):** `groq` (`10000ms`) -> `gemini` (`13000ms`) -> `cerebras` (`8500ms`) -> `nvidia` (`11000ms`) -> `gemini-lite` (`10000ms`).
4. Fail explicitly if every provider fails — never fabricate an answer.
5. Bundled Semester III textbook index (`knowledge/index.json`): **5 official PDFs, 1,271 pages, 4,145 chunks** (`CSE433`, `CSIT120`, `CSIT127`, `CSIT132`, `CSIT139`). Rebuild via `npm run build:studypilot:books` and package via `npm run build:studypilot`.
