---
name: ai-agent-automation
description: >-
  Use for Stride src/lib/ai/ LLM routing, 2-stage ATS scoring, resume tailoring, drafter/cover letter,
  outreach, screeningHelper, oracle, ats_validator, and StrideShield/AstreShield fraud detection.
  Do NOT load for Coco AI or StudyPilot model pipelines.
---

# AI Agent Automation, Two-Stage Scoring & StrideShield / AstreShield

Governs `src/lib/ai/` (`router.ts`, `scorer.ts`, `batchScorer.ts`, `resumeOptimizer.ts`, `ats_validator.ts`, `drafter.ts`, `screeningHelper.ts`, `astreShield.ts`, `astreShield.dict.ts`, `strideShield.ts` re-export shim) plus `src/lib/outreachGenerator.ts` (outside `ai/`).

> **Slop regex, drafter delimiters, screening grounding & shield layers:** Read [`references/drafter-and-astreshield.md`](references/drafter-and-astreshield.md) only when modifying those subsystems.
> **Shared security/AI-safety gate:** `.agents/skills/suite-execution-kernel/references/security-arch-gate.md` (prompt-injection delimiters, header API keys, rate/cost ceilings, schema validation).

## 1. Multi-LLM Routing Cascade (`src/lib/ai/router.ts`)
1. **Groq:** `openai/gpt-oss-120b` (500+ tok/s, `8,000ms` timeout)
2. **Google Gemini:** `gemini-3.8-flash` (1M ctx, `12,000ms` timeout)
3. **Cerebras:** `qwen-3.8-27b` (`8,000ms` timeout)
4. **NVIDIA NIM:** `meta/llama-4-maverick` (`12,000ms` timeout, `router.ts:136`)
5. **Local Deterministic Fallback:** `0ms`, `$0`, candidate-aware heuristics

*(Distinct from Coco AI and StudyPilot model chains — never cross-copy model IDs blindly.)*
- **Temperature:** `0.2` for deterministic JSON across providers.
- **JSON Sanitizer (`cleanJsonResponse`):** Always strip `` ```json ... ``` `` fences before `JSON.parse()`.

## 2. Two-Stage Scoring & Validation (`scorer.ts`, `batchScorer.ts`, `ats_validator.ts`)
- **Stage 1 (Deterministic, `0ms`, `$0`):** Exact keyword overlap against `TECH_DICTIONARY` (`playwright`, `puppeteer`, `selenium`, `prisma`, `turso`, `libsql`, `zustand`, `redux`, `monaco`, `vitest`, `typescript`, `react`, `nextjs`, `nodejs`, `python`, `csharp`, `docker`, `redis`, etc.).
- **Display Label Law:** Map `"ai"` to `"AI Development"` (never `"AI Engineering"`).
- **Style B Title Matching (`calculateDeterministicSignals`):** Headlines use Style B (`"Software Developer — Backend & Cloud"`, `"Software Developer — Full-Stack & AI"`). Match `/full[- ]?stack/i`, `cloud`, `ai`, `frontend`, and `backend` so aligned roles score `100` instead of `65`.
- **Stage 2 (LLM Semantic):** Runs on high-affinity postings or match studio inspection, returning grounded `strengths`, `gaps`, `pitch`, and composite score.
- **ATS Validation (`ats_validator.ts`):** Structural/format audit helper alongside `resumeOptimizer.ts`.

## 3. Core Guardrails Summary (Details in `references/`)
- **Anti-Slop & Front-Loading (`resumeOptimizer.ts`):** Run `sanitizeAiSlop()`, keep `isAyushi` candidate-aware offline fallbacks (`resumeOptimizer.ts:231`), and sort matched job keywords to Positions 1-2 of each `skillsText` category.
- **Cover Letters, Outreach & Screening (`drafter.ts`, `src/lib/outreachGenerator.ts`, `screeningHelper.ts`, `oracle/route.ts`):** Split em-dash titles via `.split(/\s+[—–-]\s+/)[0].trim()`; no retired/unrelated projects (`IDBI`, `FinSync`, `Axiom Gateway`, `Coco AI`) or `"Engineer"` candidate titles inside Stride copy; no hardcoded `content.js` screening interceptors; ground projects strictly to role domain; offer immediate/flexible start dates.
- **StrideShield / AstreShield (`strideShield.ts` → `astreShield.ts`):** 4 layers (`Lexical` -> `Semantic` -> `Structural` -> `AI Intent` on `AMBER 40-74`). Start at `100` pts; **Two-Signal Law** forbids a single signal from producing `RED (< 40)`; dim `RED` cards (`.shield-blocked-card`) with `ShieldFlag` evidence — never silently delete.
