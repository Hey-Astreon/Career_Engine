<div align="center">

# ✨ Stride

### Autonomous Remote Career Intelligence & Application Operating System

[![Next.js 16](https://img.shields.io/badge/Next.js-16.3.0%20(Turbopack)-black?style=for-the-badge&logo=next.js)](https://nextjs.org/)
[![React 19](https://img.shields.io/badge/React-19.2.8-blue?style=for-the-badge&logo=react)](https://react.dev/)
[![TypeScript 5.9](https://img.shields.io/badge/TypeScript-5.9%20(Strict)-blue?style=for-the-badge&logo=typescript)](https://www.typescriptlang.org/)
[![Prisma 7](https://img.shields.io/badge/Prisma-7%20(LibSQL)-2D3748?style=for-the-badge&logo=prisma)](https://www.prisma.io/)
[![Live Production](https://img.shields.io/badge/Live%20Production-astrework.app-success?style=for-the-badge)](https://astrework.app)

**Stride** is a high-density AI Career Operating System: it discovers remote opportunities, deduplicates and scores them, tailors application kits, and drives portal autofill through a companion browser extension.

🌐 **Live deployment:** [https://astrework.app](https://astrework.app)

</div>

---

## 📦 What lives in this repository

| Path | What it is | README |
| :--- | :--- | :--- |
| `src/` | Next.js 16 App Router web application (21 pages, 50 API route handlers) | this file |
| `studypilot/` | **Stride StudyPilot** — MV3 Chrome extension, 7-agent academic copilot for Amity Online / Moodle | [`studypilot/README.md`](studypilot/README.md) |
| `extension/` | **StridePilot** — MV3 Chrome extension for job-portal autofill and screening answers | [`extension/README.md`](extension/README.md) |
| `python_agents/` | Google Antigravity Python agent core (FastAPI gateway on :8000) | [`python_agents/README.md`](python_agents/README.md) |
| `scripts/` | Discovery CLI, packaging, sync and diagnostic tooling | [`scripts/README.md`](scripts/README.md) |
| `tests/` | Vitest suites (65 spec files) | [`tests/README.md`](tests/README.md) |
| `prisma/` | Prisma 7 schema (23 models) and candidate seed data | – |
| `docs/`, `stride-brand-kit-v3/` | System docs, interview vaults, brand kit | – |

---

## 🌟 Core pillars

### 1. 🌐 Discovery pipeline — 13 active providers

`src/lib/providers/registry.ts` runs concurrent scrapers via `Promise.allSettled()` with per-provider watchdog timeouts and failure isolation:

- **Active cron scrapers (13):** LinkedIn, Simplify, Himalayas, Jobicy, BuiltIn, HackerNews (Who is Hiring), Ashby, Linux Foundation LFX Mentorship, NoDesk, InternList, Astra, Wellfound, Jobright
- **Direct ATS resolvers / normalizers:** Greenhouse, Lever, Recruitee, SmartRecruiters, Workable, RemoteOK, Remotive, Arbeitnow, HiringCafe, micro1
- **Ingestion guarantees:** SHA-256 URL hashing plus semantic tuple keys (`src/lib/providers/dedup.ts`), rolling posting-age freshness windows, and early-career tier scoring

### 2. 🎯 Match Studio & 2-stage scoring

- **Stage 1 (deterministic):** experience bounds, posting recency and keyword overlap across the whole feed in milliseconds.
- **Stage 2 (semantic):** composite fit analysis through the multi-provider cascade in `src/lib/ai/router.ts`:
  - Groq `openai/gpt-oss-120b` (primary)
  - Google Gemini `gemini-3.8-flash`
  - Cerebras `qwen-3.8-27b`
  - NVIDIA NIM `meta/llama-4-maverick`
- **Caching:** evaluated scores persist in LibSQL for instant re-reads (`src/lib/cache/`).

### 3. 👤 Candidate profiles & tailored resume assets

- One account = one candidate profile, enforced server-side on every candidate-scoped route (`403` for third parties, `404` for non-owned records).
- Resume variant selector maps a job description to a locked PDF variant; `/api/resume/download` streams it inline or as an attachment with path-traversal guards.
- Resume studio at `/resume-maker` and `/resume-builder` produces single-page A4 output with real text-layer extractability checks (`src/lib/resumeBaseline.ts`).

### 4. 🚀 StridePilot extension

Manifest V3 assistant for job portals: closed Shadow DOM HUD, ATS detection, deterministic combobox engine, synthetic resume upload, multi-step form state machine, screening-answer vault and 2-stage submission confirmation. See [`extension/README.md`](extension/README.md).

### 5. 📚 StudyPilot academic copilot

A separate MV3 extension for Amity Online (AMIGO) and Moodle courses: textbook-grounded question solving, a 7-agent swarm, curriculum progression, and a hard safety gate that never auto-submits finite-attempt assessments. See [`studypilot/README.md`](studypilot/README.md).

### 6. 🔒 Security & multi-tenant isolation

- Session-based auth (`getServerSession`) plus `CRON_SECRET` gating on expensive sync/scrape endpoints.
- Strict `userId` alignment on resume, kit, tracker and AI routes.
- Ownership checks on resume variant read/update/compare and follow-up drafts.
- Destructive maintenance scripts are dry-run by default and require `--confirm`.

### 7. ⏰ Autonomous sync scheduling

- `.github/workflows/job-sync.yml` runs `scripts/run-discovery-cli.ts` every 3 hours (`0 */3 * * *`) and on manual dispatch, straight against Turso Cloud.
- `src/lib/scheduler.ts` batches inserts (`BATCH_SIZE = 20`) and exposes provider health telemetry through the dashboard.
- `.github/workflows/ci.yml` (push / PR) runs prisma generate → local test DB seed → lint → tests (`--fileParallelism=false`) → production build; `.github/workflows/cd.yml` builds and pushes ARM64 images to GHCR.

### 8. 🤖 Antigravity Python agent core

`python_agents/main.py` exposes a FastAPI gateway (:8000) with an oracle service, self-healing scraper, headless Playwright form applier and resume tailorer. See [`python_agents/README.md`](python_agents/README.md).

---

## 🛠️ Technology stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | Next.js 16 (App Router + Turbopack), React 19, Tailwind CSS v4, Framer Motion, Lucide icons |
| **Backend** | Next.js route handlers / server components, Node.js |
| **Database & ORM** | LibSQL / SQLite (WAL), Prisma 7 `@prisma/adapter-libsql`, Turso Cloud in production |
| **AI / LLM** | Groq, Google Gemini, Cerebras, NVIDIA NIM with cascading failover |
| **Agents** | Google Antigravity Python SDK, FastAPI, Playwright, Pydantic |
| **State** | Zustand, React context, SWR-style fetches |
| **Scraping / parsing** | Cheerio, Puppeteer, Playwright, `pdf-parse` |
| **Testing** | Vitest (+ `@vitest/coverage-v8`), Playwright |

---

## 🚀 Quick start

### 1. Clone & install

```bash
git clone https://github.com/Hey-Astreon/Career_Engine.git
cd Career_Engine
npm install
```

### 2. Environment

Create `.env` in the project root (see `.env.example`):

```env
DATABASE_URL="file:./prisma/dev.db"
NEXTAUTH_SECRET="your-nextauth-secret"
NEXTAUTH_URL="http://localhost:3000"

GROQ_API_KEY="..."
GEMINI_API_KEY="..."
CEREBRAS_API_KEY="..."
NVIDIA_NIM_API_KEY="..."

# Production only
TURSO_DATABASE_URL="libsql://..."
TURSO_AUTH_TOKEN="..."
```

### 3. Database

```bash
npx prisma db push --skip-generate
npx tsx prisma/seed.ts
```

### 4. Run

```bash
npm run dev            # http://localhost:3000
npm run build          # prisma generate + extension packaging + next build
npm run start          # production server
```

### 5. Extensions

```bash
npm run build:extension       # packages extension/  → public/downloads/
npm run build:studypilot      # packages studypilot/  → public/downloads/studypilot-extension.zip
npm run build:studypilot:books # rebuilds studypilot/knowledge/*.json from the source PDFs
```

Load either unpacked folder (`extension/` or `studypilot/`) from `chrome://extensions` with Developer mode enabled.

### 6. Python agent core (optional)

```bash
cd python_agents
python -m venv .venv
# Windows: .venv\Scripts\activate  |  Unix: source .venv/bin/activate
pip install -r requirements.txt
playwright install chromium
cd ..
npm run agent:gateway   # FastAPI on :8000
```

### 7. Verify

```bash
npm test               # vitest run — all suites under tests/
npx tsc --noEmit       # typecheck
npm run build          # production build
```

---

## ☁️ Production deployment

Live at **[https://astrework.app](https://astrework.app)** on Oracle Cloud Always-Free ARM Ampere A1 (4 OCPUs / 24 GB RAM) with Caddy (automatic TLS + HTTP/3), Turso LibSQL Cloud and Watchtower continuous deployment.

- **Container mesh (`docker-compose.prod.yml`):** `stridepilot_web` (:3000), `stride_agent` (:8000), `stride_redis` (Redis 7 LRU), `caddy`, `watchtower`
- **ARM64 law:** Puppeteer/Playwright must use system Chromium via `PUPPETEER_EXECUTABLE_PATH`, with `shm_size: '2gb'`
- **CD:** `.github/workflows/cd.yml` pushes `career_engine` and `career_engine-agent` images to GHCR on `main`
- **Cloud DB sync:** `npm run db:sync:turso`

| Variable | Purpose |
| :--- | :--- |
| `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN` | Remote LibSQL connection |
| `GROQ_API_KEY` / `GEMINI_API_KEY` / `CEREBRAS_API_KEY` / `NVIDIA_NIM_API_KEY` | LLM cascade |
| `NEXTAUTH_SECRET` / `NEXTAUTH_URL` | Session encryption and base URL |
| `CRON_SECRET` | Protects pipeline trigger endpoints |
| `AGENT_GATEWAY_URL` | Internal agent URL (`http://agent:8000`) |

---

## 🏛️ Directory structure

```text
Career_Engine/
├── src/
│   ├── app/                     # App Router: (public), (auth), (onboarding), (workspace), api/
│   ├── components/              # Shell, header, profile switcher, drawers, cards
│   ├── lib/
│   │   ├── ai/                  # Router, scorer, batch scorer, drafter, StrideShield
│   │   ├── providers/           # 13 active providers + ATS adapters, dedup, normalize
│   │   ├── autopilot/           # Extension autofill engines
│   │   └── scheduler.ts         # Discovery scheduler singleton
│   └── store/                   # Zustand candidate context
├── studypilot/                  # StudyPilot MV3 extension (agents/, knowledge/)
├── extension/                   # StridePilot MV3 extension
├── python_agents/               # Antigravity agent core (FastAPI)
├── prisma/                      # Schema (23 models) + seed
├── tests/                       # Vitest suites
├── scripts/                     # Discovery CLI, packaging, diagnostics
├── docs/                        # Setup notes + interview vaults
└── public/                      # Static assets and downloadable extension zips
```

---

## 👨‍💻 Founders & architects

- **Roushan Kumar** ([@Hey-Astreon](https://github.com/Hey-Astreon)) — *Lead Systems Architect & Core Developer*
- **Ayushi Raj** ([@Ayushi507](https://github.com/Ayushi507)) — *AI Systems & Product Developer*

---

<div align="center">
  <sub>Built with precision, brotherhood, and relentless dedication for the modern remote software developer.</sub>
</div>
