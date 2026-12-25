---
name: astrework-ui-design-system
description: >-
  Use for Stride UI (astrework.app), Tailwind styling, src/app/globals.css tokens, .ce-* dashboard
  layout, JobDrawer, keyboard shortcuts, Framer Motion landing animations, or a11y/WCAG checks.
  Do NOT load for Coco AI, StudyPilot HUD, or resume A4 print layout.
---

# Stride UI Design System, Workspace Geometry & Landing Choreography

Governs `src/app/globals.css`, `src/app/layout.tsx`, `src/app/(workspace)/*`, and `src/app/(public)/page.tsx`.

> **Shared UI/UX, 5-state, a11y & rendered-UI verification gate:** Read `.agents/skills/suite-execution-kernel/references/ui-ux-qa.md` when editing visible UI.

## 1. Core Color Tokens & Verified Contrast Status (`src/app/globals.css`)
- **Live light mode (`:root`):** `--canvas: #f7f9fc`, `--surface: #ffffff`, `--surface-muted: #f1f5fa`, `--ink: #142033`, `--ink-soft: #35435a`, `--muted: #728096`, `--line: #e2e8f0`, `--line-strong: #d3dce8`, `--blue: #1d5fd1` / `--blue-soft: #eaf1ff`, `--green: #13875c` / `--green-soft: #e9f8f1`, `--red: #bd3b3b` / `--red-soft: #fff0f0`, `--amber: #a96500` / `--amber-soft: #fff6e5`, `--shadow: 0 18px 45px rgba(26, 43, 70, 0.06)`.
- **Dark mode status:** **NOT implemented** (`0` `[data-theme='dark']` rules in `globals.css`; only 1 stray `dark:` class at `src/app/(workspace)/applications/page.tsx:396`). Do not assume dark mode works without implementing theme toggle + tokens first.
- **WCAG Contrast Audit (Track 0 fixes pending):** Only `--ink`/`--surface` (`16.35:1`) meets AAA; several live tokens **fail AA `4.5:1`**: `--muted`/`--surface` (`4.0:1`), `--muted`/`--canvas` (`3.8:1`), `--muted`/`--surface-muted` (`3.66:1`), `--green`/`--green-soft` (`4.12:1`), `--amber`/`--amber-soft` (`4.3:1`). Darken these tokens before claiming AA compliance.
- **Hardcoded / Focus Debt:** `:focus-visible` (`globals.css:29`) omits `textarea` and `[role="button"]`; `.ce-nav-link` (`globals.css:40`) hardcodes `#5c6a7f`; `.ce-dashboard-flow` CSS `order` (`globals.css:54-58`) diverges DOM/tab order from visual order; `.ce-main` uses `overflow: hidden` at `<=620px` (`globals.css:93` — prefer `overflow-x: clip`).

## 2. Typography, Buttons & Glassmorphism Ceiling
- **Font Trio (`src/app/layout.tsx:7-13`):** Primary UI `Inter` (`--font-inter`), Display `Plus_Jakarta_Sans` (`--font-display`), Monospace `JetBrains_Mono` (`--font-mono`). *(Note: `Outfit`/`Inter Display` are NOT loaded in Stride.)*
- **Monospace badges:** `.ce-chip` / eyebrows currently use `7px–9px` uppercase tracked labels — avoid adding sub-`10px` body/interactive text.
- **Buttons:** `.ce-button-primary` (`var(--ink)`, `#fff`, `6px` radius, `11px`, `min-height: 36px`, hover `var(--blue)`), `.ce-button-secondary` (`1px solid var(--line-strong)` on `var(--surface)`), `.ce-button-quiet` (`transparent`, `var(--muted)`, hover `var(--surface-muted)`).
- **Blur Ceiling:** Keep `backdrop-filter <= blur(16px)` on sticky headers and `<= blur(5px)` on `.ce-drawer-backdrop` for 60 FPS scrolling.

## 3. Workspace Geometry, Badges & Hotkeys (`src/app/(workspace)/`)
- **Shell:** Fixed `.ce-rail` (`242px`) | Sticky `.ce-header` (`72px`) + fluid `.ce-workspace` (`calc(100% - 242px)`) containing `.ce-main` (`1460px` max) and slide-over `.ce-drawer` (`JobDrawer`).
- **CLS Limit:** `CLS < 0.02`; loading skeletons must match final card heights.
- **Unified KPI Bar:** Segmented `divide-x divide-[var(--line)] border border-[var(--line)] rounded-lg bg-[var(--surface)]` instead of isolated colored-border cards.
- **Shield & Feed Badges:** `.ce-chip-green` (High match / Remote Worldwide), `.ce-chip-blue` (Fresh `<24h`), `.ce-chip-amber` (Caution), `.ce-chip-red` (Ineligible / Scam). `.shield-blocked-card` dims (`opacity: .55; filter: grayscale(.35);`) — **never silently hide** blocked jobs.
- **Keyboard Registry:** Guard hotkeys against `['INPUT', 'TEXTAREA', 'SELECT']` targets: `Cmd/Ctrl+K` Command Palette, `Alt+Shift+A` Quick Apply / HUD, `J`/`K` next/prev job, `Space` open `.ce-drawer`, `Escape` close drawer/modal/palette.
- **Breakpoints:** `<=920px` collapses `.ce-rail` to horizontal top bar (`.ce-workspace` `width: 100%; margin-left: 0`); `<=620px` turns `.ce-drawer` into bottom sheet (`max-height: 92dvh; border-radius: 10px 10px 0 0`).

## 4. Public Landing Page & Motion (`src/app/(public)/page.tsx`)
- **Conversion Flow:** Agony anchor headline -> autonomous solution sub-headline -> live metrics (`/api/public/metrics`, `Cache-Control: public, s-maxage=300, stale-while-revalidate=600`). Do **not** ship fabricated hardcoded counts (`useLiveMetrics` fallback `2840/21` at `page.tsx:29` needs neutral/loading state).
- **Motion Constants (live values):** `fadeUp` uses `duration: 0.65, ease: [0.22, 1, 0.36, 1]` (`page.tsx:18`); `stagger` uses `staggerChildren: 0.1` (`page.tsx:24`). **`useReducedMotion()` is currently missing across `Stride/src/`** (only CSS `prefers-reduced-motion` exists in `globals.css:94`); add `useReducedMotion()` / `<MotionConfig reducedMotion="user">` when touching Framer Motion.
- **Bundle Discipline:** Avoid Three.js/heavy 3D canvas bloat; preserve fast FCP and `overflow-x: clip` from `320px+`.
- **Resilience / Copy:** Standardize UI naming on `Stride*` (currently mixed `Astre*`/`Stride*`), avoid raw `err.message` leaks, and add App Router `loading.tsx`/`error.tsx` boundaries as routes are updated.
