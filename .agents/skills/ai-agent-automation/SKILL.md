---
name: ai-agent-automation
description: >-
  Use for Stride src/lib/ai/ LLM routing, 2-stage ATS scoring, resume tailoring, drafter/outreach,
  and StrideShield fraud detection. Do NOT load for Coco AI or StudyPilot model pipelines.
---

# 🤖 AI Agent Automation, Two-Stage Scoring & AstreShield Fraud Detection Mastery

This unified skill governs the entire `src/lib/ai/` intelligence layer: multi-LLM failover routing (`router.ts`), 2-stage ATS scoring (`scorer.ts`, `batchScorer.ts`), semantic resume optimization (`resumeOptimizer.ts`), cover letter & outreach drafting (`drafter.ts`, `outreachGenerator.ts`), screener Q&A (`screeningHelper.ts`), and 4-tier fraud/ghost-job interception (`astreShield.ts`, `astreShield.dict.ts`).

---

## 👥 PART 1: THE 4 SPECIALIZED AI AGENTS & MULTI-LLM ROUTING CASCADE

Stride partitions intelligence into 4 specialized agents backed by a 5-stage automatic failover cascade (`src/lib/ai/router.ts`):

```
[1. Groq: openai/gpt-oss-120b] ---------> (500+ tokens/sec, ~0.3s latency, 8,000ms timeout)
              |
              v (On rate limit / timeout / missing key)
[2. Google Gemini: gemini-3.8-flash] ---> (1M token context, deep reasoning, 12,000ms timeout)
              |
              v (On failover)
[3. Cerebras: qwen-3.8-27b] ------------> (Wafer-scale inference, 8,000ms timeout)
              |
              v (On failover)
[4. NVIDIA NIM: meta/llama-4-maverick] -> (Enterprise cloud fallback, 10,000ms timeout)
              |
              v (On complete network partition / offline mode)
[5. Local Deterministic Fallback] ------> (0ms latency, $0 cost, candidate-aware heuristics)
```

*(Verified directly against `Stride/src/lib/ai/router.ts`. Note: Coco AI uses a separate live-verified model chain in `coco-ai-expert`.)*

- **Temperature:** `0.2` across all providers for deterministic JSON structure.
- **Mandatory JSON Sanitizer (`cleanJsonResponse`):** Always strip markdown code fences (` ```json ... ``` `) before calling `JSON.parse()`.

---

## 🏎️ PART 2: TWO-STAGE SCORING & TITLE/SKILL MATCHING (`scorer.ts` & `batchScorer.ts`)

### 1. Stage 1: Deterministic Base Match (0ms Latency, \$0 Cost)
- Computes exact keyword overlap against `TECH_DICTIONARY` (`src/lib/ai/scorer.ts`), which includes modern stack keywords (`playwright`, `puppeteer`, `selenium`, `prisma`, `turso`, `libsql`, `zustand`, `redux`, `monaco`, `vitest`, `typescript`, `react`, `nextjs`, `nodejs`, `python`, `csharp`, `docker`, `redis`, etc.).
- **Display Label Law:** Map `"ai"` to `"AI Development"` (never `"AI Engineering"`).
- **Hyphenated & Style B Title Matching Law (`calculateDeterministicSignals`):**
  - Candidate headlines use Style B formatting (`"Software Developer — Backend & Cloud"`, `"Software Developer — Full-Stack & AI"`).
  - Title alignment checks MUST match `/full[- ]?stack/i` (both `"full stack"` and `"full-stack"`), `cloud`, `ai`, `frontend`, and `backend` so matching roles receive the full `100` title alignment score instead of dropping to `65`.

### 2. Stage 2: Composite Semantic Scoring (LLM Enhanced)
- Triggered for high-affinity postings or when inspecting a job in the drawer/match studio, returning grounded `strengths`, `gaps`, `pitch`, and composite score.

---

## ✍️ PART 3: RESUME OPTIMIZER, DRAFTER & ANTI-SLOP LAWS (`resumeOptimizer.ts` & `drafter.ts`)

### 1. Anti-AI Slop Sanitization (`BANNED_AI_SLOP_REGEX`)
- `resumeOptimizer.ts` enforces `BANNED_AI_SLOP_REGEX` and `sanitizeAiSlop()`, banning and auto-replacing:
  - `utilize` / `utilizing` $\rightarrow$ `use` / `using`
  - `spearheaded` $\rightarrow$ `built` / `led`
  - `leveraged` / `leveraging` $\rightarrow$ `used` / `using`
  - `passionate` / `dynamic` / `synergized` / `testament` / `self-healing` (in project bullets).
- **Candidate-Aware Fallbacks (`generateDynamicOptimizedFallback`):** Checks `isAyushi` (`profile.slug === "ayushi"` or `/ayushi/i.test(profile.name)`) so offline fallback summaries and bullets preserve Ayushi Bhabhi's Full-Stack/UI/AstrePilot domain vs. Brother Roushan's Backend/Cloud/Scraper domain.
- **Skill Front-Loading:** In `generateDynamicOptimizedFallback`, matched job keywords present in a skill category's `skillsText` are sorted to the front of that comma-separated list (Positions 1–2) to maximize recruiter F-scan primacy.

### 2. Typographic Delimiter Resilience in Cover Letters (`drafter.ts`)
- Project titles use typographic em-dashes (`"Stride — Autonomous Career Discovery & Application Platform (OCI, Docker, Redis)"`).
- Always split project titles with `.split(/\s+[—–-]\s+/)[0].trim()` (never literal `.split(" - ")[0]`) so only the clean project name (`"Stride"`) is interpolated into cover letter prose.
- **Inside Stride candidate cover letters/outreach only** (`drafter.ts`, `outreachGenerator.ts`, `screeningHelper.ts`): never reference retired/unrelated projects (`IDBI`, `FinSync`, `Axiom Gateway`, `Coco AI`) or prohibited `"Engineer"` candidate titles. *(Coco AI remains an active flagship project inside the StudentSuite hub.)*

### 3. Context-Aware Screening Question AI Grounding (`screeningHelper.ts` & `oracle/route.ts`)
- **Ban Static Hardcoded Screening Interceptors:** Never intercept screening questions in `content.js` with static hardcoded strings. All screening questions must be evaluated dynamically by the Screening Q&A Vault or AI Oracle.
- **Strict Role-Domain Grounding:** When applying for a role, map the company and role requirements to the most relevant candidate projects:
  - Space tech / Satellite / Systems / Low-Level / Security roles (e.g. Astranis Flight Software) $\rightarrow$ Highlight **Astra Vision** (Python code sandbox, subprocess runner with syscall and socket isolation, Tree-Sitter AST parser) and **Stride** (OCI ARM64 distributed pipelines, zero-downtime reliability).
  - Web / Full-Stack roles $\rightarrow$ Highlight **Stride** (full-stack web platform, real-time client state, responsive UI) or **Alyra Lock** (client-side cryptography).
  - NEVER mention browser extension DOM reconciliation actuators on aerospace, hardware, or non-extension applications.
- **Anti-AI Buzzword Ban:** Forbid corporate marketing jargon: "autonomous career operating system", "multi-provider LLM failover cascade", "distributed high-concurrency background engine". Speak with humble, crisp developer clarity.
- **Immediate Availability Invariant:** For internship/job start date questions, always offer earliest/immediate availability (e.g. "Available immediately / Earliest available date (Flexible)") rather than artificially deferring to remote future dates.

---

## 🛡️ PART 4: ASTRESHIELD 4-TIER FRAUD & GHOST JOB DETECTION (`astreShield.ts` & `astreShield.dict.ts`)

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

### 1. The Asymmetric Cost Function & Two-Signal Corroboration Law
$$\text{Damage}(\text{False Red}) \gg \text{Damage}(\text{False Green})$$
- Flagging a legitimate employer as a scam (`False Red`) inflicts $10\times$ more career damage than a cautious `AMBER` warning.
- **The Two-Signal Law:** Every job starts at `100` Trust Points. A single signal from any single layer can **NEVER** produce a `RED` (`< 40`) verdict on its own; `RED` requires at least **2 independent corroborating signals** across patterns.

### 2. Ghost Job Heuristics & UI Transparency
- Detects zombie postings active `> 90 days`, repetitive re-posting cycles, and nebulous JDs with unrealistic salary spreads (`\$40k–\$240k`).
- Every `ShieldFlag` cites its exact `signalId`, `label`, `impact`, `layer`, and `evidence` snippet. `RED` cards are visually dimmed (`.shield-blocked-card`), never silently deleted.
