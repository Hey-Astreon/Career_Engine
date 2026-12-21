# 🚀 StridePilot Extension

Manifest V3 Chrome extension that autofills job-application forms, answers screening questions with the Stride backend, and tracks the application.

Version **3.0.0**. Shortcut: `Alt+Shift+A`. Dashboard: [astrework.app](https://astrework.app).

---

## 🗂️ File map

| File | Role |
| :--- | :--- |
| `manifest.json` | MV3 manifest — `storage`, `activeTab`, `tabs`, `scripting`, `debugger`, `downloads`; content script on `<all_urls>` (`all_frames`), worker, `Alt+Shift+A` command |
| `background.js` | Service worker: shortcut handling, ATS portal detection + `ATS` tab badge, config sync between popup and content scripts |
| `content.js` | Field scanning, HUD mount, autofill execution, screens the page with Stride APIs |
| `hud-ui.js` | Presentation layer only — closed Shadow DOM card ↔ pill, draggable, no scan/network logic |
| `hud.css` / `hud.shadow.css` | Host-page CSS and inside-shadow styling |
| `popup.html/.js/.css` | Login, ATS radar, StrideShield badge, quick sync and settings |
| `styles/tokens.css`, `fonts/` | Design tokens, Inter + JetBrains Mono |
| `resumes/` | Candidate PDFs used for synthetic upload |
| `dev/` | `hud-preview.html` and `testbench.html` for local UI work |

---

## 🧩 How autofill works

1. **Detection** — `background.js` matches the active URL against known ATS hosts (Greenhouse, Lever, Workday, Ashby, SmartRecruiters, BambooHR, Jobvite, Workable, Recruitee, Breezy, iCIMS, LinkedIn Jobs, Indeed, plus generic `/careers/` paths) and badges the tab.
2. **Scan** — `content.js` classifies inputs: comboboxes, selects, radios/checkboxes, dates, file inputs, long-form questions.
3. **Actuation** — universal combobox engine (type-ahead + keyboard/pointer synthetic events), native value setters with `input`/`change` dispatch, synthetic resume upload into `input[type=file]`, and a multi-step wizard state machine for paginated forms.
4. **Screening answers** — unknown free-text questions hit Stride's `/api/autopilot/answer` (session-scoped to the logged-in candidate); the local Smart Q&A vault is used first so repeat questions are instant and consistent.
5. **Confirmation** — two-stage confirmation before anything is submitted, and the tracker records canonical-URL deduplicated applications.

All dynamic text rendered into the HUD is escaped with `esc()` before insertion into the DOM.

---

## 🔐 Auth & data

- The popup logs in against the Stride web app and stores the session token in `chrome.storage`.
- One account maps to exactly one candidate profile; the extension never displays another candidate's data.
- Host permission is `<all_urls>` because ATS portals live on arbitrary domains — the extension only acts when the user toggles the HUD.

---

## 🛠️ Build & install

```bash
# From the repository root
npm run build:extension
# → public/downloads/stridepilot-extension.zip
# → public/downloads/astrepilot-extension.zip (same payload, legacy name)

# Or load unpacked
# chrome://extensions → Developer mode → Load unpacked → select extension/
```

`npm run build` also repackages the extension before `next build`, so the download buttons in Settings always serve a fresh zip.

---

## 🔍 Manual verification

1. Load the unpacked extension and log in from the popup.
2. Open `extension/dev/testbench.html` (or any supported ATS apply page).
3. Press `Alt+Shift+A` — the HUD should mount in a closed Shadow DOM and list the detected fields.
4. Run autofill and confirm every field is populated, the resume is attached, and nothing submits without confirmation.

Local UI work can be done without the extension using `extension/dev/hud-preview.html`.

Automated coverage for the engine logic lives in the repository's Vitest suites (`tests/universal-combobox-engine.test.ts`, `tests/multi-step-form-engine.test.ts`, `tests/resume-synthetic-upload.test.ts`, `tests/universal-write-actuator.test.ts`, `tests/astrepilot-v3-e2e-matrix.test.ts`).
