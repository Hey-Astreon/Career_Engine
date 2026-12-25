# Resume Optimizer, Drafter, Screening Grounding & StrideShield Details

On-demand reference for `ai-agent-automation`. Loaded when modifying `resumeOptimizer.ts`, `ats_validator.ts`, `drafter.ts`, `src/lib/outreachGenerator.ts`, `screeningHelper.ts`, `oracle/route.ts`, `strideShield.ts`, `astreShield.ts`, or `astreShield.dict.ts`.

---

## 1. Resume Optimizer & Anti-AI Slop (`src/lib/ai/resumeOptimizer.ts`)
- **Live `BANNED_AI_SLOP_REGEX` (`resumeOptimizer.ts:10`):**
  - Matches: `spearheaded`, `orchestrated`, `revolutionized`, `synergized`, `thrilled`, `passionate`, `cutting-edge`, `testament`, `rich tapestry`, `multifaceted`, `seamlessly`, `driving excellence`, `results-oriented`, `deep expertise in`, `utilize`, `utilizing`.
  - **Known regex/replacement drift:** `leveraged`, `dynamic`, and `self-healing` are **not** inside `BANNED_AI_SLOP_REGEX` (though `sanitizeAiSlop()` at `:28` replaces `leveraged` -> `Integrated`). Also `:26` currently replaces `spearheaded|orchestrated` with `"Engineered"` — run `sanitizeBcaHeadline()` / review bullets so BCA candidate copy stays clean of `"Engineer*"` wording.
- **Candidate-Aware Fallbacks (`generateDynamicOptimizedFallback`, `:231`):** Live code checks `const isAyushi = baseline.header.fullName.toLowerCase().includes("ayushi");` (not `profile.slug === "ayushi"`), preserving Full-Stack/UI/StridePilot vs Backend/Cloud/Scraper domain copy.
- **Skill Front-Loading:** Matched job keywords present in each category's `skillsText` are sorted to Positions 1-2 for recruiter F-scan primacy.

## 2. Typographic Delimiter Resilience in Cover Letters (`drafter.ts` & `src/lib/outreachGenerator.ts`)
- Project titles use typographic em-dashes (`"Stride — Autonomous Career Discovery & Application Platform (OCI, Docker, Redis)"`).
- Always split project titles with `.split(/\s+[—–-]\s+/)[0].trim()` (never literal `.split(" - ")[0]`) so only `"Stride"` enters prose.
- **Inside Stride candidate copy only** (`drafter.ts`, `src/lib/outreachGenerator.ts`, `screeningHelper.ts`): never reference retired/unrelated projects (`IDBI`, `FinSync`, `Axiom Gateway`, `Coco AI`) or prohibited `"Engineer"` candidate titles. *(Coco AI remains an active flagship project inside the StudentSuite hub.)*

## 3. Context-Aware Screening Question Grounding (`screeningHelper.ts` & `oracle/route.ts`)
- **Ban Static Hardcoded Screening Interceptors:** Never intercept screening questions in `content.js` with static hardcoded strings; evaluate dynamically via the Screening Q&A Vault or AI Oracle.
- **Strict Role-Domain Grounding:**
  - Space tech / Satellite / Systems / Low-Level / Security roles -> **Astra Vision** (Python code sandbox, subprocess runner with syscall/socket isolation, Tree-Sitter AST parser) and **Stride** (OCI ARM64 distributed pipelines, zero-downtime reliability).
  - Web / Full-Stack roles -> **Stride** (full-stack web platform, real-time client state, responsive UI) or **Alyra Lock** (client-side cryptography).
  - Never mention browser extension DOM reconciliation actuators on aerospace, hardware, or non-extension applications.
- **Anti-AI Buzzword Ban:** Avoid *"autonomous career operating system"*, *"multi-provider LLM failover cascade"*, *"distributed high-concurrency background engine"*. Use crisp, grounded developer prose.
- **Immediate Availability Invariant:** For start-date questions, offer earliest/immediate availability (e.g. *"Available immediately / Earliest available date (Flexible)"*).

## 4. StrideShield / AstreShield 4-Tier Fraud & Ghost Detection (`strideShield.ts` → `astreShield.ts`, `astreShield.dict.ts`)
- `src/lib/ai/strideShield.ts` re-exports everything from `./astreShield` and `./astreShield.dict`.
- **Pipeline:** Layer 1 **Lexical Integrity** (typos, Cyrillic/Greek homoglyphs, ALL CAPS) -> Layer 2 **Semantic Red Flags** (PII harvesting, advance fee/check scams, crypto/MLM, `@telegram`/WhatsApp) -> Layer 3 **Structural Credibility** (trusted ATS domain bonuses vs `.xyz`/`.top` TLDs & vague JDs) -> Layer 4 **AI Intent Analysis** (only on borderline `AMBER 40–74`).
- **Verdicts:** `GREEN (75–100)` | `AMBER (40–74)` | `RED (< 40)`.
- **Asymmetric Cost Function:** `Damage(False Red) >> Damage(False Green)`. Flagging a legitimate employer as a scam inflicts ~10x more harm than an `AMBER` caution.
- **Two-Signal Corroboration Law:** Every job starts at `100` pts; a single signal from one layer can **never** produce `RED (< 40)` — requires **>= 2 independent corroborating signals**.
- **Ghost Heuristics & UI Transparency:** Detects postings active `> 90 days`, repetitive re-posting, and extreme salary spreads (`$40k–$240k`). Each `ShieldFlag` records `signalId`, `label`, `impact`, `layer`, and `evidence`. Dim `RED` cards (`.shield-blocked-card`), never silently delete.
