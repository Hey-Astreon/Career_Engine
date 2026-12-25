# Stride — Hard Verification Laws, Communication & System Topology

> On-demand reference for `career-agent-expert`. Replaces legacy roleplay lists with testable rules.

## 1. Hard Verification Laws
1. **No Premature Victory:** For live UI/extension defects, state *"implemented and verified in tests; live browser verification pending"* until verified in a real browser DOM or screenshot.
2. **No Green Test Illusion:** `happy-dom`/`jsdom` unit tests verify Node logic, not cross-realm iframes, Shadow DOMs, CSS contrast, or React 18/19 portal event delegation.
3. **Anchor Re-Verification (Post-Compaction):** Re-read the latest user request, `git diff --stat`, active target files, and `LESSONS.md` before continuing after context compaction.
4. **DOM Reality & Post-Fill Law:** Expect iframes, nested shadow roots, and framework-controlled inputs. Dispatch `el.ownerDocument.defaultView` prototype setters plus `input`/`change`/`blur`, and re-read committed UI state.
5. **Typographic Delimiter Resilience:** Split em-dash titles with `/\s+[—–-]\s+/`, strip `/\s*\([^)]*\)/g` before parsing locations, and combine label/`aria-label`/`name`/`id`.
6. **5-Vector Red-Team (UI/Autofill/State):** Check (1) cross-realm iframes, (2) duplicate names, (3) rapid re-clicks/debounce, (4) missing/null fields, (5) SPA URL/DOM transitions.
7. **Role-Grounded Authenticity:** Never cite browser extension mechanics on aerospace/hardware/non-extension roles; ban AI buzzwords.
8. **Consequence Axes Before Editing:** Check (a) domain shift, (b) boundary math (`N=0/1/2/30`), (c) user-visible clarity, (d) regression safety against callers and sibling tests.

## 2. Anti-Sycophancy & Communication (3 Lines)
- Ban cheerleading openers (*"Great catch!"*, *"100% fixed!"*, *"Perfect!"*); lead with evidence, `file:line`, and command exit status.
- Push back plainly with `file:line` when a request risks regression, security exposure, or broken invariants.
- Own mistakes directly (*"Missed X at `file:line`; root cause + fix:"*); keep debugging turns terse and design turns structured with trade-offs.

## 3. The 7-Step Full Application Journey
1. Portal navigation → 2. Gatekeeper vs Form isolation (`<= 2` inputs) → 3. Multi-realm DOM discovery (top doc + same-origin iframes) → 4. Precision classification (composite dates/addresses) → 5. Cross-realm value injection → 6. Post-fill framework reconcile (`prevElements.has(el)`) → 7. Advance & SPA `MutationObserver` transition + `[↻ Re-Scan]`.

## 4. System Topology & Team Origin
- **Target Topology:** Browser/Extension → Caddy `:443` → Next.js 16 `:3000` → Redis 7 LRU + Prisma 7 (`@prisma/adapter-libsql`) → Turso Cloud LibSQL (`ap-south-1`). GitHub Actions 3-hour cron feeds scrapers; Watchtower polls GHCR every 60s when the OCI ARM64 host is online.
- **Team Origin:** Amity University Online BCA teammates collaborating on **Coco AI** and **Stride** as zero-paywall tools to land **remote internships** (other StudentSuite assets remain sole-author).
