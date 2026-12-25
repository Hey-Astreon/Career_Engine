---
name: astrepilot-and-tracker
description: >-
  Use for StridePilot/AstrePilot Chrome extension (Stride/extension/), QuickApply, autofill pillars
  (UCDE comboboxes, synthetic PDF upload, multi-step state machine, Q&A vault), /applications tracker,
  Days Silent, /api/autopilot, /outreach follow-up studio, or CSV/TSV/XML/Excel spreadsheet exports.
  Do NOT load for StudyPilot (AMIGO/Moodle) or Coco AI.
---

# StridePilot / AstrePilot Extension & Application Tracker

Governs `Stride/extension/`, autofill engines (`src/lib/autopilot/`), backend APIs (`src/app/api/autopilot/`), `/applications` (`src/app/(workspace)/applications/`), and the 4-in-1 export suite (`src/lib/exportEngine.ts`).

> **Shared gates (on demand):** `.agents/skills/suite-execution-kernel/references/ui-ux-qa.md` (HUD/tracker UX, a11y, screenshots) and `.agents/skills/suite-execution-kernel/references/security-arch-gate.md` (auth/CORS/XSS/manifest scope).

## 1. Manifest V3 & Shadow DOM Architecture (`extension/`)
- **`background.js` (Service Worker):** 90-day HMAC-SHA256 pairing token vault (`chrome.storage.local`) + CORS/CSP-immune binary PDF streaming bridge (`/api/resume/...`).
- **`content.js` (Host Scanner & Multi-Realm Actuator):** `window.__ASTREPILOT_CLEANUP__` + `mountPromise` race locks, cross-realm `el.ownerDocument.defaultView` property setters, synced `STANDALONE_PROFILES` fallback (Style B titles, Patna, BCA).
- **`hud-ui.js` / `hud.shadow.css`:** Isolated Shadow Root hosted on **`#stridepilot-root`** (`extension/hud-ui.js:229`, with `data-legacy-id="astrepilot-root"`). 6-stage state machine: `IDLE -> DETECTING -> MATCHED -> AUTOFILLING -> REVIEW_REQUIRED -> SUBMITTED`.
- **Security & Location Invariants:**
  1. Escape all dynamic strings via `esc()` before `innerHTML`.
  2. Strip parenthetical tags (`profile.location.replace(/\s*\([^)]*\)/g, "").trim()`) in `/api/autopilot/profile/route.ts` before splitting comma-delimited locations so `country` resolves to `"India"`.
  3. Rebuild `public/downloads/astrepilot-extension.zip` via `node scripts/package-extension.js` after editing `extension/*`.

## 2. The 4 Autonomous Autofill Pillars (`src/lib/autopilot/` & `extension/`)
- **Pillar A — UCDE Combobox Engine:** Handles 6 patterns: `NATIVE`, `REACT_SELECT` (`.select__control`), `RADIX / SHADCN` (`[role="combobox"]`), `HEADLESS_UI` (`[id*="headlessui-combobox"]`), `WORKDAY` (`[data-automation-id="promptOption"]`), and WAI-ARIA keyboard fallback (`ArrowDown -> type -> Enter`).
  1. **Anti-False-Positive Verification:** Never trust internal `<input class="select__input">.value`. Verify committed `.select__single-value` / `[class*="singleValue"]` (non-empty, non-placeholder) or committed hidden input; never write raw text into combobox filter inputs.
  2. **Non-Destructive Semantic Matching:** Match exact/stripped/domain fallbacks (`Bachelor's`, `Computer Science`, `Summer 2027`, `None of the above`, `Asian`) on the **full initial option pool** before `typeSearchString`. Reset/clear immediately if search returns 0 options.
  3. **CDP Hardware Escalation:** If synthetic DOM events fail in React 18/19 portals, escalate to `cdpInput('CLICK', { x, y })` (`isTrusted: true`).
  4. **Dependent Field Pass 2:** Wait 300–500ms DOM quiet period after prerequisite answers (e.g., Hispanic/Latino -> Race) and re-actuate newly mounted comboboxes.
  5. **EEOC Sovereignty Law:** Indian subcontinent candidates map strictly to **Asian**, never **"American Indian or Alaskan Native"**.
- **Pillar B — Synthetic PDF Upload (`syntheticUploadEngine.ts`):** `background.js` streams `/api/resume/download/latest` as base64 -> `content.js` builds W3C `File` via `DataTransfer`, sets `input.files`, dispatches `input`/`change`/`DragEvent('drop')`; falls back to disk download if sandboxed.
- **Pillar C — Multi-Step State Machine (`multiStepEngine.ts`):** `classifyCurrentStep` separates `isNextStepButton` vs `isSubmitApplicationButton`. `ap_nav_session` (`sessionStorage`) tracks `cumulativeFieldsFilled <= cumulativeFieldsTotal`. `watchForStepTransition` debounces `MutationObserver` (`300ms`, `4000ms` cap).
- **Pillar D — Screening Q&A Vault (`qaVaultEngine.ts` & `qaVaultSeed.ts`):** Candidate-scoped patterns (`MOTIVATION`, `TECHNICAL`, `BEHAVIORAL`, `LOGISTICS`, `COMPENSATION`, `GENERAL`), sub-5ms token/Jaccard/N-gram match, interpolates `{{COMPANY}}`/`{{ROLE}}`, surfaces `[💾 Save to Vault]` and `ScreeningVaultCard.tsx` (`/settings`).

## 3. Application Tracker & 4-in-1 Export Engine (`/applications` & `exportEngine.ts`)
- **2-Stage Confirmation:** Autofill logs `status = "APPLIED"`, `confirmed = false` (`POST /api/autopilot/log`, amber badge + `[✓ Confirm]`). Only human click (`[🎉 Mark as Submitted]` / `[✓ Confirm]`) calls `POST /api/autopilot/confirm` (`confirmed = true`).
- **Canonical URL Deduplication (`normalizeApplicationUrl`):** Strips hashes + `utm_*`, `gh_src`, `gh_jid`, `lever-source`, `ref`, `fbclid`, `gclid`, `token`, `session_id`; deduplicates on `(profileId, canonicalUrl)` and 48h `(profileId, company, title)`.
- **Days Silent & Follow-up Studio:** `Math.floor((Date.now() - appliedDate) / 86400000)`. `status === "APPLIED" && daysSilent >= 5` triggers amber alert + `[⚡ Nudge]` opening 3-tone studio (`nudge`, `project_update`, `referral`).
- **Exports (`/api/applications/export`):** (1) **CSV** with UTF-8 BOM (`\uFEFF`) + formula-injection prefix (`'` before `=`, `+`, `-`, `@`), (2) **Excel XML 2003 (`.xls`)** SpreadsheetML (`#0071E3` headers, `#F8FAFC` zebra, `<ss:Comment>`, `<ss:HRef>`), (3) **Semantic XML**, (4) **Clipboard TSV**.

## 4. Pre-Completion Autofill Checklist
1. Cross-realm `el.ownerDocument.defaultView` used for prototype setters.
2. Async chains wrapped in defensive `try/catch` with guaranteed resolution.
3. Header/footer search inputs excluded from applicant form slots.
4. Deterministic element identity (no random IDs).
5. Login/gatekeeper screens (`<= 2` inputs) segregated from `"APPLIED"` logs.
6. SPA `pushState` / `replaceState` / `MutationObserver` transitions handled.
7. Manual escape hatch visible (`[↻ Re-Scan]`).
