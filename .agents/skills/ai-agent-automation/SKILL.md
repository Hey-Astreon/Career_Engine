---
name: ai-agent-automation
description: >-
  Use for Stride src/lib/ai/ LLM routing, 2-stage ATS scoring, resume tailoring, drafter/outreach,
  and StrideShield fraud detection. Do NOT load for Coco AI or StudyPilot model pipelines.
---

# AI Agent Automation, Two-Stage Scoring & AstreShield

Governs Stride's `src/lib/ai/` layer: multi-LLM failover (`router.ts`), 2-stage ATS scoring (`scorer.ts`, `batchScorer.ts`), resume optimization (`resumeOptimizer.ts`), drafting/outreach (`drafter.ts`, `outreachGenerator.ts`), screener Q&A (`screeningHelper.ts`), and 4-tier fraud detection (`astreShield.ts`, `astreShield.dict.ts`).

> **Slop regex, drafter delimiters, screening grounding & full AstreShield cascade/heuristics:** Read [`references/drafter-and-astreshield.md`](references/drafter-and-astreshield.md) only when modifying those subsystems.

## 1. Multi-LLM Routing Cascade (`src/lib/ai/router.ts`)
1. **Groq:** `openai/gpt-oss-120b` (500+ tok/s, ~0.3s, `8,000ms` timeout)
2. **Google Gemini:** `gemini-3.8-flash` (1M ctx, `12,000ms` timeout)
3. **Cerebras:** `qwen-3.8-27b` (`8,000ms` timeout)
4. **NVIDIA NIM:** `meta/llama-4-maverick` (`10,000ms` timeout)
5. **Local Deterministic Fallback:** `0ms`, `$0`, candidate-aware heuristics

*(Distinct from Coco AI's model chain in `coco-ai-expert`.)*
- **Temperature:** `0.2` across all providers for deterministic JSON.
- **JSON Sanitizer (`cleanJsonResponse`):** Always strip `` ```json ... ``` `` fences before `JSON.parse()`.

## 2. Two-Stage Scoring (`scorer.ts` & `batchScorer.ts`)
- **Stage 1 (Deterministic, `0ms`, `$0`):** Exact keyword overlap against `TECH_DICTIONARY` (`playwright`, `puppeteer`, `selenium`, `prisma`, `turso`, `libsql`, `zustand`, `redux`, `monaco`, `vitest`, `typescript`, `react`, `nextjs`, `nodejs`, `python`, `csharp`, `docker`, `redis`, etc.).
- **Display Label Law:** Map `"ai"` to `"AI Development"` (never `"AI Engineering"`).
- **Style B Title Matching (`calculateDeterministicSignals`):** Headlines use Style B (`"Software Developer — Backend & Cloud"`, `"Software Developer — Full-Stack & AI"`). Match `/full[- ]?stack/i`, `cloud`, `ai`, `frontend`, and `backend` so aligned roles score `100` instead of `65`.
- **Stage 2 (LLM Semantic):** Runs on high-affinity postings or match studio inspection, returning grounded `strengths`, `gaps`, `pitch`, and composite score.

## 3. Core Guardrails Summary (Details in `references/`)
- **Anti-Slop & Front-Loading (`resumeOptimizer.ts`):** Run `sanitizeAiSlop()`, keep `isAyushi` candidate-aware offline fallbacks, and sort matched job keywords to Positions 1-2 of each `skillsText` category.
- **Cover Letters & Screening (`drafter.ts`, `screeningHelper.ts`):** Split em-dash project titles via `.split(/\s+[—–-]\s+/)[0].trim()`; no retired/unrelated projects (`IDBI`, `FinSync`, `Axiom Gateway`, `Coco AI`) or `"Engineer"` titles inside Stride candidate copy; no hardcoded `content.js` screening interceptors; ground projects strictly to role domain; offer immediate/flexible start dates.
- **AstreShield (`astreShield.ts`):** 4 layers (`Lexical` -> `Semantic` -> `Structural` -> `AI Intent` on `AMBER 40-74`). Start at `100` pts; **Two-Signal Law** forbids a single signal from producing `RED (< 40)`; dim `RED` cards (`.shield-blocked-card`) with full `ShieldFlag` evidence — never silently delete.
