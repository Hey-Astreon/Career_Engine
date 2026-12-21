# 🤖 Antigravity Agent Core

Optional Python service that gives Stride autonomous, browser-driving agents. Built on the **Google Antigravity Python SDK** (`google-antigravity`) and exposed as a FastAPI gateway that the Next.js app calls.

Python 3.12+ is expected (`runtime.txt`).

---

## 🧩 Services (`services/`)

| Module | Purpose | Endpoint |
| :--- | :--- | :--- |
| `oracle_service.py` | Grounded screening-question answers from candidate profile + JD (STAR, no invented facts) | `POST /oracle/answer` |
| `self_healer.py` | Diagnoses broken scrapers, inspects live DOM and drafts selector patches | `POST /healer/diagnose`, `POST /healer/heal` |
| `headless_applier.py` | Playwright form filling with human-in-the-loop review mode and screenshot audits | `POST /applier/fill` |
| `resume_tailorer.py` | STAR / Google X-Y-Z resume bullets tailored to a job description | `POST /tailor/bullets` |
| `stealth_scraper.py` | Headless job harvesting for providers without a public API | `POST /scraper/harvest` |
| `main.py` | FastAPI app, CORS, request/response models, `GET /` and `GET /health` | – |
| `config.py` | Agent system instructions and `LocalAgentConfig` / `CapabilitiesConfig` per agent | – |

Agent behaviour lives in `config.py`, not in the Next.js prompts, so instructions stay in one place per agent.

---

## 🚀 Local setup

```bash
cd python_agents
python -m venv .venv
# Windows: .venv\Scripts\activate  |  Unix: source .venv/bin/activate
pip install -r requirements.txt
playwright install chromium
cd ..
```

From the repository root:

```bash
npm run agent:gateway    # uvicorn python_agents.main:app --port 8000 --reload
npm run agent:heal ASTRA # standalone self-healer run
npm run agent:apply -- <URL>
npm run agent:tailor
```

The gateway reads the project root `.env` (`config.py` calls `load_dotenv` on it), so the same LLM keys used by the web app are picked up automatically.

Quick check: `GET http://localhost:8000/health` should return a healthy JSON payload. `python_agents/test_sdk_ping.py` verifies SDK authentication.

---

## ☁️ Deployment

`python_agents/Dockerfile` builds the agent image; `.github/workflows/cd.yml` publishes it to GHCR and `docker-compose.prod.yml` runs it as the `stride_agent` container behind Caddy at `agent.astrework.app`. The Next.js side reaches it through `AGENT_GATEWAY_URL`.
