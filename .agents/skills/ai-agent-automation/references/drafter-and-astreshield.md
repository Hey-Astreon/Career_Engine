# Resume Optimizer, Drafter, Screening Grounding & AstreShield Details

On-demand reference for `ai-agent-automation`. Loaded when modifying `resumeOptimizer.ts`, `drafter.ts`, `outreachGenerator.ts`, `screeningHelper.ts`, `oracle/route.ts`, `astreShield.ts`, or `astreShield.dict.ts`.

---

## 1. Resume Optimizer & Anti-AI Slop (`resumeOptimizer.ts`)
- **Banned Slop Regex (`BANNED_AI_SLOP_REGEX` & `sanitizeAiSlop()`):**
  - `utilize` / `utilizing` -> `use` / `using`
  - `spearheaded` -> `built` / `led`
  - `leveraged` / `leveraging` -> `used` / `using`
  - `passionate` / `dynamic` / `synergized` / `testament` / `self-healing` (in project bullets)
- **Candidate-Aware Fallbacks (`generateDynamicOptimizedFallback`):** Checks `isAyushi` (`profile.slug === "ayushi"` or `/ayushi/i.test(profile.name)`) so offline fallback summaries and bullets preserve Ayushi's Full-Stack/UI/AstrePilot domain vs. Brother Roushan's Backend/Cloud/Scraper domain.
- **Skill Front-Loading:** In `generateDynamicOptimizedFallback`, matched job keywords present in a skill category's `skillsText` are sorted to the front of that comma-separated list (Positions 1-2) to maximize recruiter F-scan primacy.

## 2. Typographic Delimiter Resilience in Cover Letters (`drafter.ts`)
- Project titles use typographic em-dashes (`"Stride — Autonomous Career Discovery & Application Platform (OCI, Docker, Redis)"`).
- Always split project titles with `.split(/\s+[—–-]\s+/)[0].trim()` (never literal `.split(" - ")[0]`) so only the clean project name (`"Stride"`) is interpolated into cover letter prose.
- **Inside Stride candidate cover letters/outreach only** (`drafter.ts`, `outreachGenerator.ts`, `screeningHelper.ts`): never reference retired/unrelated projects (`IDBI`, `FinSync`, `Axiom Gateway`, `Coco AI`) or prohibited `"Engineer"` candidate titles. *(Coco AI remains an active flagship project inside the StudentSuite hub.)*

## 3. Context-Aware Screening Question AI Grounding (`screeningHelper.ts` & `oracle/route.ts`)
- **Ban Static Hardcoded Screening Interceptors:** Never intercept screening questions in `content.js` with static hardcoded strings. All screening questions must be evaluated dynamically by the Screening Q&A Vault or AI Oracle.
- **Strict Role-Domain Grounding:** Map company and role requirements to the most relevant candidate projects:
  - Space tech / Satellite / Systems / Low-Level / Security roles (e.g. Astranis Flight Software) -> Highlight **Astra Vision** (Python code sandbox, subprocess runner with syscall and socket isolation, Tree-Sitter AST parser) and **Stride** (OCI ARM64 distributed pipelines, zero-downtime reliability).
  - Web / Full-Stack roles -> Highlight **Stride** (full-stack web platform, real-time client state, responsive UI) or **Alyra Lock** (client-side cryptography).
  - NEVER mention browser extension DOM reconciliation actuators on aerospace, hardware, or non-extension applications.
- **Anti-AI Buzzword Ban:** Forbid corporate marketing jargon: "autonomous career operating system", "multi-provider LLM failover cascade", "distributed high-concurrency background engine". Speak with humble, crisp developer clarity.
- **Immediate Availability Invariant:** For internship/job start date questions, always offer earliest/immediate availability (e.g. "Available immediately / Earliest available date (Flexible)") rather than artificially deferring to remote future dates.

## 4. AstreShield 4-Tier Fraud & Ghost Job Detection (`astreShield.ts` & `astreShield.dict.ts`)

```
[Job Posting Ingestion]
         │
         ▼
[Layer 1: Lexical Integrity] ------> (Typo density, Cyrillic/Greek homoglyphs, ALL CAPS abuse)
         │
         ▼
[Layer 2: Semantic Red Flags] -----> (PII harvesting, advance fee/check scams, crypto/MLM, @telegram/WhatsApp)
         │
         ▼
[Layer 3: Structural Credibility] -> (Trusted ATS domain bonuses vs. suspicious .xyz/.top TLDs & vague JDs)
         │
         ▼ (If borderline AMBER: 40–74)
[Layer 4: AI Intent Analysis] -----> (LLM deep contextual legitimacy audit)
         │
         ▼
[Final Trust Verdict: GREEN (75–100) | AMBER (40–74) | RED (< 40)]
```

- **Asymmetric Cost Function:** $\text{Damage}(\text{False Red}) \gg \text{Damage}(\text{False Green})$. Flagging a legitimate employer as a scam (`False Red`) inflicts $10\times$ more career damage than a cautious `AMBER` warning.
- **Two-Signal Corroboration Law:** Every job starts at `100` Trust Points. A single signal from any single layer can **NEVER** produce a `RED` (`< 40`) verdict on its own; `RED` requires at least **2 independent corroborating signals** across patterns.
- **Ghost Job Heuristics & UI Transparency:** Detects zombie postings active `> 90 days`, repetitive re-posting cycles, and nebulous JDs with unrealistic salary spreads (`$40k–$240k`). Every `ShieldFlag` cites its exact `signalId`, `label`, `impact`, `layer`, and `evidence` snippet. `RED` cards are visually dimmed (`.shield-blocked-card`), never silently deleted.
