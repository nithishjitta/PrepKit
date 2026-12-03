# PrepKit — an interview prep kit that does its homework

Paste a job description, give the company's website and the number of days you have. PrepKit extracts what the posting actually asks for, **crawls the company site to find how they hire**, looks for public discussion of their interviews, and builds a kit: company brief, role breakdown, categorised question bank, flashcards and a day-by-day schedule. You can edit anything, regenerate one section without losing your work, and practise with spaced repetition.

**Creative feature — Weak-spot radar.** Practice confidence is rolled up from cards to the *job's requirements* through `requirement_ids`, so you see "I'm weak on PostgreSQL tuning (must-have)" rather than "I missed 4 cards". It exists because flashcard apps tell you what you forgot, not what the employer will care about.

## Stack
| Layer | Choice |
|---|---|
| Frontend | Next.js 14 (App Router) + Tailwind CSS, JavaScript |
| Backend | Node.js 20+ / Express, ES modules, JavaScript |
| Database | MongoDB (Mongoose) |
| Scraping | `undici` + `cheerio`, own crawler (no headless browser: free-tier friendly) |
| LLM | Any OpenAI-compatible endpoint with a free tier. Default **Groq `llama-3.3-70b-versatile`** (`LLM_MODEL_FAST` may point at a smaller model for extraction). Gemini's OpenAI-compatible endpoint also works — set `LLM_BASE_URL`/`LLM_MODEL` (check the provider's current model names). |
| Tests | Node's built-in test runner — zero extra dependencies |

## Setup
```bash
git clone <repo> && cd prepkit
npm install                 # one install for backend + frontend (npm workspaces)
cp .env.example .env        # set LLM_API_KEY (and JWT_SECRET / MONGODB_URI for the web app)
```

**Batch entry point** (needs only `LLM_API_KEY`; no database, no frontend):
```bash
npm run evaluate -- --input cases.json --output kits.json
# optional: --concurrency 2   --case-timeout 240
```
Input/Output follow Appendix B. The CLI calls the same `runKitPipeline()` as the web app. A case is `failed` only when no kit can be built (invalid input, extraction impossible because the LLM is down); an unreachable company site, a missing hiring page, a thin JD or no public discussion all yield `ok` with the gaps recorded in `kit.notes`, `kit.research` and `kit.source`. The file is rewritten after every case, so a crash still leaves valid partial output. The CLI allows localhost company sites (`ALLOW_PRIVATE_HOSTS=true` by default there only).

Offline demo / CI with no key: `LLM_PROVIDER=mock npm run evaluate -- --input examples-cases.json --output /tmp/kits.json` (start the fake company sites first with `npm run fixtures --workspace backend`, served on :8099).

**Web app, locally**
```bash
# terminal 1 (needs a MongoDB, e.g. docker run -p 27017:27017 mongo)
npm run dev:backend         # :4000
# terminal 2
npm run dev:frontend        # :3000, proxies /api to BACKEND_URL
npm test                    # backend test suite
```

**Deployed** (free tiers): MongoDB Atlas M0 → backend on Render (`render.yaml` included; set `NODE_ENV=production`, `MONGODB_URI`, `JWT_SECRET`, `LLM_*`) → frontend on Vercel with root directory `frontend` and `BACKEND_URL=https://<backend>.onrender.com`. The frontend rewrites `/api/*` to the backend, so the session cookie is first-party: no CORS and no third-party-cookie problems. Free Render instances sleep; the first request after idle is slow.

### Environment variables
See `.env.example` — every variable is commented there. Secrets (`LLM_API_KEY`, `JWT_SECRET`, `MONGODB_URI`) are only read server-side and never sent to the browser.

## Architecture
```
frontend (Next.js)  ──/api proxy──▶  Express routes ─▶ services/kitService ─▶ MongoDB
                                                        │  (jobs queue, CAS edits, dedupe)
                                                        ▼
                          generation/pipeline  ◀── also called by  cli/evaluate
                           ├ extraction/        requirements (LLM, then code grounds + classifies)
                           ├ retrieval/         fetcher · robots · crawler · discussion · html
                           ├ generation/        questions · coverage-loop · regenerate
                           ├ schedule/          allocate (pure arithmetic)
                           ├ kit/               coverage · validate · ops · state · ids
                           ├ practice/          SM-2-lite · weak-spot radar
                           └ llm/               client (TPM/RPM budget, retry, JSON repair) · prompts · mock
```
Retrieval, extraction, generation, scheduling and persistence are separate modules; everything except `services/` and `routes/` is pure or I/O-injected, which is what makes it testable without a network.

## Pipeline: what each step is responsible for
1. **Extract requirements** (LLM). The model must quote verbatim `evidence`. *Code* then (a) drops anything not grounded in the posting (substring or ≥85 % token overlap), (b) de-duplicates, (c) assigns ids `r1…`, and (d) **overrides must/nice from the posting's own wording** — the line's cues ("bonus", "a plus"…) and the nearest heading ("Nice to have:"). Inventing requirements is penalised twice: by the prompt and by code.
2. **Crawl the company site** (no LLM). Fetch the start page; collect links + `sitemap.xml`; score every link by path *and* anchor text against hiring/about vocabulary (nothing hard-coded to a path); fetch the top hiring and about candidates; from hiring-ish pages follow links to a second depth (this is how `/company/careers/` → `how-we-interview` is found). Pages are classified by *content* (`interview`, `take-home`, `system design`…), not URL. Each failure is recorded in `research.skipped` and the crawl continues.
3. **Public discussion**. Hacker News comments via the free Algolia API, filtered to comments that name the company and talk about interviewing. Marked anecdotal.
4. **Hiring-process analysis** (LLM, only if pages/comments exist). Output: stages with types. `found` is true only if a stage is explicitly described.
5. **Company brief** (LLM from fetched pages). With no pages the brief is written by code and says so; nothing is fabricated.
6. **Questions — one separately-instructed call per category** (and per ≤6-requirement chunk): technical / behavioural / system-design / company-fit. Code decides which categories exist from requirement kinds, seniority and the hiring process (a published system-design round, or architecture requirements, adds `system-design`; company-fit is only generated when there is company information). The hiring process is injected into the prompts, so a take-home/system-design company yields a different kit from a silent one.
7. **Coverage check and second pass** (code → LLM → code). See below.
8. **Schedule** (pure code). 9. **Validation** against the Appendix A structure + referential rules before saving or returning.

### The second pass
`checkCoverage()` is plain code over `requirement_ids`. Gaps are grouped by category and sent back to the model (1 question per gap). Then we check again. **Two gap passes maximum**: if a model skipped a requirement twice, a third identical ask rarely helps and burns scarce tokens-per-minute. Whatever is still uncovered gets a clearly labelled **template question written by code** (`origin: "fallback"`, shown as "template" in the UI, noted in `kit.notes`) so a must-have never ships uncovered. `coverage.passes` = number of coverage checks run; `coverage.history` records what was uncovered at each.

### Schedule allocation (`schedule/allocate.js`)
Pure arithmetic. Each question gets minutes by difficulty (8/12/18, integers). Questions are sorted by priority score (must-have ≫ nice, then difficulty, system-design bump). With *d* days, the first *d−1* days are "new material" (the final day is review-only so nothing new lands the night before), filled sequentially against a per-day minute target, which front-loads hard/must-have material while guaranteeing every day has at least one item. If there are more days than questions (e.g. 60 days, 20 questions) the surplus days become **spaced-review days** that rotate through the question list. 1-day → everything on day 1. Invariants (exact day count, integer minutes, valid ids, every must-have scheduled) are checked by `scheduleViolations()` and tested.

### Generated / edited / pinned state — the hard problem
Every question and flashcard carries `origin` (`generated | fallback | user`), `edited` and `pinned`. An item is **protected** if `origin==="user" || edited || pinned`. Rules:
- Editing content sets `edited`; moving a question to *another category* sets `pinned` (the user placed it there deliberately); adding sets `origin:"user"`.
- Regenerating a category deletes only **unprotected generated** items of that category and merges new ones in.
- **Regeneration is two-phase.** Phase 1 (slow, LLM) works from a snapshot and prepares new items. Phase 2 (`commit`) is synchronous and runs inside a **compare-and-swap loop on the latest persisted kit** (`rev`). So edits made *while the model was thinking* are honoured too — tested explicitly.
- Ids come from monotonic per-kit counters and are renumbered against the latest counters at commit, so ids are never reused and schedule/practice history never silently points at a different item.
- Edits are **operations** (`updateQuestion`, `moveQuestion`…) applied atomically per request, never whole-kit PUTs, so two tabs or a regeneration finishing mid-edit cannot overwrite each other.
- A hand-edited brief or schedule is protected too: regenerating them returns `409 WOULD_OVERWRITE_EDITS` unless the user confirms.
- If regeneration produces nothing usable, the kit is left untouched and the section shows the error.

### Practice
SM-2-lite spaced repetition (confidence 1–5; <3 resets the card). A plain confidence sort only reorders one sitting; intervals decide what is worth showing *days* later, which matters for 5–60-day windows. Next-session order: due cards least-confident first → never-seen → not yet due. Keyboard: Space to reveal, 1–5 to rate.

## Handling untrusted input and failure
- **Prompt injection**: pasted JDs and every crawled page are wrapped in `<untrusted_*>` tags with a system rule to treat them as data; instruction-looking sentences on crawled pages are stripped (sentence-level, so neighbouring content survives) and counted in `notes`; all model output is schema-validated, grounded against the JD, and rendered as text. The model has no tools to abuse.
- **SSRF**: URL validation, scheme/credential/port checks, redirects re-validated hop by hop, and the DNS result is checked **at connect time** in the HTTP agent (closes DNS-rebinding). Private/loopback addresses are blocked in production.
- **Content**: only HTML/plain-text pages (XML for sitemaps, JSON for the discussion API); bodies are capped (default 1.5 MB, truncated) with a timeout.
- **Politeness**: robots.txt honoured (RFC 9309 semantics, `Crawl-delay`; unreachable robots.txt ⇒ disallow), per-host delay, exponential backoff on 429/5xx/network errors, honouring `Retry-After`; 4xx never retried.
- **LLM limits**: a sliding-window budget for *tokens* and requests per minute (free tiers limit TPM), `Retry-After` honoured on 429, backoff on 5xx/network, and a repair round (error fed back to the model) for invalid or schema-failing JSON. A failing category call degrades to the coverage pass and templates rather than failing the kit.
- **Edge cases**: invalid/404/timeout URL → kit from the JD with an honest brief + `COMPANY_UNREACHABLE` note; no hiring page → `NO_HIRING_PAGE`, no process-driven questions; two-line JD → `THIN_JD`, 0 invented requirements, empty-but-valid schedule of the requested length; no discussion → noted; same JD+company+days twice → one kit (unique index on a hash, race-safe); 1-day and 60-day schedules covered by tests; double-trigger of a regeneration → `409 ALREADY_RUNNING`.
- **Long-running generation**: `POST /kits` returns immediately (202) and a bounded in-process queue runs the job; progress per step is persisted and polled by the UI; jobs interrupted by a restart are marked `failed/INTERRUPTED` (one-click retry) and queued ones are re-queued.

## Sources used
Company sites you point it at (robots.txt respected, `PrepKitBot` user agent), their `sitemap.xml`, and Hacker News comments via `hn.algolia.com`'s public API. Reddit, Glassdoor, Blind and LinkedIn are deliberately **not** used: they block automated access and their terms forbid scraping.

## Design decisions & trade-offs
- **Code owns the decisions the brief reserves for it**: coverage gaps, scheduling, requirement ids, must/nice (overriding the model), validation.
- **Flashcards come with the questions** (one call), saving ~25 % of tokens versus a separate flashcard call; the cost is that they inherit the question's wording.
- **Polling, not websockets/SSE**: simpler and robust on free hosts; 1.5 s while generating.
- **In-process queue**: right for one free-tier instance; swapping for a durable queue (BullMQ) is the first scaling step. CAS edits already work across instances.
- Questions can be reordered with ↑/↓ and a category select (keyboard-accessible) rather than drag-and-drop.

## Known limitations
- Hiring pages rendered only by client-side JavaScript are invisible to a non-browser crawler (the sitemap helps partially).
- Discussion search is Hacker-News-only; most companies have little there, which is reported honestly.
- English-language heuristics for link scoring and must/nice cues.
- The schedule uses fixed minutes per difficulty; it does not model the user's daily availability.
- Print uses the browser's print dialog (the `Print` button hides controls); there is no dedicated PDF export.
