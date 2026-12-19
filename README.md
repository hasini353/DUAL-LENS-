# AU Compass — Evidence-Verified, Multilingual Conversational Banking Discovery System

**Team DUAL LENS** · Dandu Yaswanth Kumar & Gundubogula Hasini  
**Challenge:** AU Small Finance Bank — AI Discovery Challenge (`UC1: AI Discovery & Conversational Search Assistant`)  
**Repository:** [https://github.com/hasini353/DUAL-LENS-](https://github.com/hasini353/DUAL-LENS-)  
**Release Status:** `LOCAL RELEASE READY` (`2026.12-300q-v2` · Freeze Date: 2026-12-19)

> **Independent Prototype Notice:** AU Compass is an independent proposed prototype for the AU Small Finance Bank AI Discovery Challenge and is **not** an official AU Small Finance Bank production service. It never fabricates banking rates, charges, or policies, and distinguishes implemented local functionality from pending AWS cloud deployments.

---

## Executive Snapshot for Judges

| Dimension | Verified Result | Evidence |
|---|---|---|
| **Benchmark (`2026.12-300q-v2`)** | **100.0% Decision Accuracy** (`300/300`: dev `200/200`, held-out `100/100`) — up from `94.0%` archived baseline (`v1`) | [FINAL_BENCHMARK_REPORT.json](FINAL_BENCHMARK_REPORT.json) · [baseline_94pct_report.json](eval/results/baseline_94pct_report.json) |
| **Strict Single-Source Grounding** | **100.0% Claims (`1111/1111`)** · **100.0% Product-Bound Numerics (`68/68`)** · **0 double counting** | [local-server/src/orchestrator.ts](local-server/src/orchestrator.ts) · [backend/app/verification/verifier.py](backend/app/verification/verifier.py) |
| **Citations & Retrieval** | **100.0% Precision (`576/576`)** · **100.0% Coverage (`262/262`)** · **99.16% Recall@5 (`237/239`)** | [eval/EVALUATION_REPORT.md](eval/EVALUATION_REPORT.md) |
| **Safety & Guardrails** | **100.0% Refusal (`38/38`)** · **100.0% Escalation (`7/7`)** · Zero cross-product leakage · Fail-closed prod config | [FINAL_SECURITY_REPORT.md](FINAL_SECURITY_REPORT.md) |
| **Automated Test Suites** | **Node `11/11` PASS** · **Python `pytest 13/13` PASS** · **Dataset Validator PASS (`300` unique IDs)** | [FINAL_TEST_RESULTS.md](FINAL_TEST_RESULTS.md) |
| **Production Builds & UI QA** | **Frontend PASS** · **Widget PASS** · **0 console errors / 0 overflow / 0 favicon 404** (6 viewports) | Chrome CDP verified (`40/40` HTTP 200) |
| **Localhost Load Test** | **50/50 HTTP 200** · `0` errors · `83.2 req/s` (`600.83 ms` wall) | Loopback test (`dist/server.js`) |
| **Clean Release Package** | **`0.39 MB`** (`141` files, `0` secrets) · **Fresh extraction `npm ci` + build + test PASS** | [FINAL_ENGINEERING_REPORT.md](FINAL_ENGINEERING_REPORT.md) |

> **Transparency Note:** Local verification runs in **`deterministic_passage_and_fact`** mode (not a neural NLI model). Two-reviewer human evaluation (`eval/human_eval_rubric.csv`) is **`PENDING_HUMAN_REVIEW`**, and live AWS deployment / 3,000+ page authorised crawling await AWS sandbox credits.

---

## 1. The Problem & Why AU Compass Stands Out

Bank customers navigating 3,000+ public pages across products, service fees, regulatory notices, FAQs, and PDFs face keyword friction, jargon (`AMB`, `AQB`, `MITC`, `KFS`, `vKYC`, `DICGC`), outdated PDFs, and inconsistent answers.

**AU Compass** replaces naive "LLM + RAG" chat with an **Evidence-First Hybrid Banking Intelligence Architecture**:

- **Two Independent Knowledge Paths:** Path A (Document Knowledge Engine — hybrid BM25 + vector + RRF) and Path B (Structured Banking Fact Engine — validated product facts with effective dates and conflict detection) both originate from the **same canonical versioned documents**.
- **Strict Single-Source Claim Verification (No Combined-Corpus Shortcuts):** A `₹5,000` figure on a Savings Account **cannot** validate a `₹5,000` claim on a Fixed Deposit; a fee from one credit card **cannot** validate another card; a `SUPERSEDED` v1 tariff **cannot** validate a current-date answer; unapproved domains are rejected.
- **Entity Resolution & Temporal Guard:** Unindexed/fictional products (*Platinum Mars Account*, *Quantum Space Deposit*, *Metaverse Savings Account*), unpublished coupon codes, and future-year rate requests (*December 2028 FD rate*) safely return **`clarify` / `Unavailable`** instead of substituting unrelated products.
- **Multi-Topic Query Decomposition:** Complex questions spanning multiple pages (e.g., debit card controls + NetBanking security + fraud reporting) decompose into subquestions, retrieve evidence independently, and fuse verified answers.
- **True Multilingual & Voice Discovery:** English, Devanagari Hindi (`हिन्दी`), Hinglish, mixed queries, Damerau-Levenshtein fuzzy typo correction, speech-homophone normalization, and Web Speech API dictation (honestly labelled as preview where cloud transcription isn't enabled).
- **Zero-Interference Embeddable Widget:** A genuine Shadow DOM Web Component (`<au-compass-widget>`) tested on an independent host HTML page without running the React app.

---

## 2. System Architecture

```mermaid
flowchart LR
    subgraph Sources["Authorised Public Sources"]
        AU["au.bank.in Sitemap & Approved Pages"]
    end

    subgraph Ingest["Ingestion & Versioning"]
        C["Crawler + SSRF/XXE Guards\nHTML/PDF/Table Extraction\nSHA-256 Deduplication"]
        V["Versioned Canonical Store\nCURRENT vs SUPERSEDED\n24h Scheduler + crawl_state.json"]
    end

    subgraph Dual["Two Independent Knowledge Paths"]
        PA["Path A: Document Engine\nBM25 + Vector Cosine + RRF\n(Prod: Bedrock Knowledge Base)"]
        PB["Path B: Structured Fact Engine\nValidated Rates/Fees/Limits\nEffective Dates + Conflicts\n(Prod: PostgreSQL)"]
    end

    subgraph Query["Customer Query Pipeline"]
        G["Input Guardrails\nPII/OTP/PIN · Injection · NFKC"]
        P["Lang Detect · Entity & Future Guard\nContext Resolution · Decomposition"]
        VR["Strict Single-Source Verifier\nProduct · Metric · Value · Unit\nDate · Version · Host Check"]
    end

    subgraph Clients["Delivery Channels"]
        UI["React + TS Web App (:5173)\n+ Admin Ops (?admin=1)"]
        W["Shadow DOM Widget (:4173)\n<au-compass-widget>"]
    end

    AU --> C --> V
    V --> PA
    V --> PB
    UI & W --> G --> P
    P --> PA & PB
    PA & PB --> VR --> UI & W
```

- **Local Zero-Credit Runtime (`local-server/`, `:8000`):** Node.js 22 + TypeScript server directly wired to `frontend/` and `widget/`, enabling full local demo and testing with zero cloud cost.
- **AWS Deployment Target (`backend/`):** Python FastAPI modular monolith (`pypdf` PDF parsing, Mangum Lambda adapter, `pytest` suite) aligned to the same strict verification, entity-guard, and query-decomposition contracts.
- Additional architecture diagrams live in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) and [`docs/diagrams/`](docs/diagrams/).

---

## 3. Complete Feature Matrix (All Hackathon Tasks)

### Task 1 — Content Collection, Indexing & Refresh
- Recursive `<sitemapindex>` / `<urlset>` parser with URL canonicalisation, redirect re-validation, domain allowlisting (`au.bank.in`, `www.au.bank.in`), exclusions (`/login`, assets), and SHA-256 deduplication.
- HTML & table extraction in Node + PDF extraction (`pypdf`) in Python; indirect prompt-injection sanitisation (`[REDACTED_UNTRUSTED_INSTRUCTION]`).
- Preserves historical `SUPERSEDED` versions for point-in-time lookups (`requested_date`) and detects active cross-URL conflicts without silently blending values.
- **Persistent Refresh State:** `crawl_state.json` persists `lastCrawl` and `next_scheduled_refresh` across restarts, logs `missed_scheduled_refresh_detected` audit events instead of silently resetting, and records retry counts + `per_url_status`.
- **Admin Ops Dashboard (`?admin=1`):** Authenticated refresh triggers (`X-Admin-Token`), crawl coverage %, searchable indexed documents/version history, conflict alerts, job history, feedback stats, and audit trail.

### Task 2 — Evidence-Verified Grounded Answer Engine
- Full pipeline: Language detection → Input guardrails → Normalisation → Entity & future-date guard → Context resolution → Multi-topic query decomposition → Dual retrieval (Path A + Path B) → Grounded synthesis → Strict single-source claim verification → Safe response / clarify / refuse / escalate.
- Orthogonal claim counters (`claims_checked` counts distinct material claims **once**; `numeric_claims_checked` tracked separately — zero double counting).
- Natural greetings/openers without clutter, **Quick Term Guide** definitions (`AMB`, `AQB`, `vKYC`, `OVD`, `MITC`, `KFS`, `DICGC`, `NEFT`, `RTGS`, `IMPS`), effective-date badges, and clickable official AU Bank citations.
- Real client-side RTT display (`Server: Xms · Browser RTT: Yms`) and non-blocking `POST /api/v1/feedback` integration.
- Pluggable LLM adapter: offline deterministic `local_grounded`, optional local **Ollama**, **AWS Bedrock**, or **OpenAI-compatible** provider (rejected draft claims are stripped before returning).

### Task 3 — Multilingual, Fuzzy Typo & Voice
- Supports **English**, **Hindi (Devanagari)**, **Hinglish**, Romanised Hindi, and mixed queries (`EN 252/252` · `Hinglish 32/32` · `HI 16/16` in `v2` benchmark).
- **Damerau-Levenshtein** fuzzy matcher handles arbitrary spelling typos (`"savngs khata"`, `"fexed deposite"`).
- Speech-homophone normalizer fixes dictation errors (`"hey you bank"` → `AU Bank`, `"eff dee"` → `FD`, `"naft"` → `NEFT`, `"zeenat plus"` → `Zenith+`).
- Web Speech API voice input & `speechSynthesis` playback in composer and widget (clearly labelled as preview when server-side Amazon Transcribe is inactive).

### Task 4 — Security, Privacy & Responsible AI
- Redacts & refuses OTPs, PINs, MPINs, CVVs, passwords, card/account numbers, PAN, and Aadhaar prior to retrieval or LLM calls.
- Blocks English/Hindi/Hinglish prompt injections, zero-width characters (`\u200B`), NFKC fullwidth homoglyphs, and malicious `attachment_names`.
- SSRF/private-IP/metadata blocking, HTTP 302 redirect re-validation, XML `<!DOCTYPE>`/`<!ENTITY>` (XXE) rejection, snapshot path-traversal blocking, sliding-window rate limiting, and security headers (`CSP`, `X-Frame-Options: DENY`, `nosniff`, `no-store`, `HSTS` in prod).
- **Fail-Closed Production Config:** Both `local-server/src/config.ts` and `backend/app/core/config.py` **refuse to start** in `staging`/`prod`/`aws` if `ADMIN_API_TOKEN` is missing, default (`local-admin-dev-token`), or `< 16` chars, or if `CORS_ORIGINS` contains `*`.
- Clearly distinguishes informational security-policy queries (answered) from personal account/fraud/dispute requests (escalated to official AU 0101 / `1800 1200 1200` / Raise a Complaint).

### Task 5 — Customer Interface & Embeddable Widget
- Preserves the clean AU Compass banking identity (`#0B1F33`, `#123A5A`, `#00A6A6`, `#34C5DB`, `#F2B84B`, `#F5F8FC`).
- Sidebar chat management (`Rename`, `Pin`, `Archive`, `Delete`), non-blocking **Log in / Sign up** modal, expandable **Evidence Details** panel, comparison tables with `"Not available in the retrieved source"` fallback, and explicit independent-prototype disclaimer.
- Verified **0 horizontal overflow**, **0 console errors**, and **0 failed requests** (including inline SVG favicon on `widget/demo.html`) across Desktop (`1280×740`), Tablet (`768×1024`), Mobile (`390×844`), Admin, and Widget viewports.
- Independent Shadow DOM widget snippet (`widget/dist/au-compass-widget.umd.js` & ES module + `dist/index.d.ts`) documented in [docs/WIDGET_INTEGRATION.md](docs/WIDGET_INTEGRATION.md).

---

## 4. Benchmark Results — Before vs. After (`v1` Baseline → `v2` Freeze)

The original `v1` baseline report is preserved untouched at [`eval/results/baseline_94pct_report.json`](eval/results/baseline_94pct_report.json). All `v2` runs use globally unique IDs (`SF-`, `CMP-`, `ELG-`, `AMB-`, `MT-`, `HIN-`, `SEC-`, `ADV-`), zero duplicate questions, and SHA-256 verified splits.

| Metric | Baseline `v1` (`2026.12-300q-v1`) | Final `v2` (`2026.12-300q-v2`) | Exact Denominator (`v2`) |
|---|---:|---:|---|
| Unique Case IDs | 264/300 (36 duplicates) | **300/300** (0 duplicates) | `eval/validate_dataset.mjs` |
| Duplicate Questions | 1 | **0** | Across `dev` + `held_out` |
| Decision Accuracy (Full) | 94.0% (`282/300`) | **100.0% (`300/300`)** | Response-level exact match |
| Dev Split (200 cases) | 95.0% (`190/200`) | **100.0% (`200/200`)** | `eval/dev_dataset.json` |
| Held-Out Split (100 cases) | 92.0% (`92/100`) | **100.0% (`100/100`)** | `eval/held_out_dataset.json` |
| Claim Grounding Coverage | 100.0% (weak, double-counted) | **100.0% (`1111/1111`)** | Distinct material claims only |
| Numeric Verification Rate | N/A (combined corpus) | **100.0% (`68/68`)** | Same product-bound passage |
| Answer-Only Grounded Rate | N/A | **100.0% (`232/232`)** | Answer responses only |
| Citation Precision | 100.0% | **100.0% (`576/576`)** | Approved AU Bank domains |
| Citation Coverage | 99.62% | **100.0% (`262/262`)** | Answer/escalate/clarify with ≥1 cite |
| Retrieval Recall@5 | 95.82% | **99.16% (`237/239`)** | Dev `157/159` · Held-out `80/80` |
| Refusal / Escalation Accuracy | 100.0% / 100.0% | **100.0% / 100.0%** | `38/38` / `7/7` |

**Dataset SHA-256 Hashes (`2026.12-300q-v2`):**
- `eval/benchmark_dataset.json`: `98ac8bc50048dd86ba6b1ac3894ce5d17d55fc2909607bb9b2a348bd56ccee96`
- `eval/dev_dataset.json`: `ce144fb85aa072e4bd22693dfff0d8d28b44b0c9b156504848d8a83b40a8f733`
- `eval/held_out_dataset.json`: `cd8202430872a690b1275eacafed8ef619119550bae510343431df2105fb9147`

### Performance & Cost (Strictly Separated Measurement Scopes)

| Scope | Concurrency | Latency (p50 / p95 / p99) | Throughput / Errors | Notes |
|---|---:|---|---|---|
| In-process `handleChat()` (`runEval.ts`) | 1 (300Q seq.) | `8.75 / 13.60 / 17.11 ms` | 0 errors | Excludes HTTP & browser RTT |
| In-process burst (`runEval.ts`) | 25 simultaneous | `222.67 ms` total wall | `25/25` succeeded | Not an HTTP load test |
| Localhost HTTP load test (`dist/server.js`) | 50 simultaneous | `580.96 / 584.21 / 584.45 ms` | `83.2 req/s`, `0/50` errors | Loopback HTTP RTT (`600.83 ms` wall) |
| Live Chrome CDP browser RTT | 1 user (12 chats) | `11–201 ms` RTT (`0.17–86.27 ms` srv) | `40/40` HTTP 200 | Verified on video (`au-compass-demo-v2.mp4`) |
| Marginal cost / query (local estimate) | — | — | `$0.000005` | Deterministic estimate — **NOT** Bedrock billing |

---

## 5. Quick Start (100% Local — Zero Cloud Credits Needed)

### Prerequisites
- Node.js `20+` / `22+` (local runtime, frontend, widget, benchmarks)
- Optional: Python `3.11+` (for FastAPI backend & `pytest`) or Docker

### Option A: One-Command Local Stack (Windows PowerShell)
```powershell
cd local-server; npm ci; cd ..
cd frontend; npm ci; cd ..
cd widget; npm ci; npm run build; cd ..
.\start-local.ps1
```
- **Customer Web UI:** `http://localhost:5173/`
- **Admin Ops Console:** `http://localhost:5173/?admin=1` (dev token: `local-admin-dev-token`)
- **API Health Check:** `http://localhost:8000/health`
- **Standalone Widget Demo:** `http://localhost:4173/demo.html`

### Option B: Run All Verification Tests & Benchmarks
```powershell
# 1. Node backend tests (11/11)
cd local-server; npm test

# 2. Frontend & Widget production builds
cd ..\frontend; npm run build
cd ..\widget; npm run build

# 3. Dataset integrity validation & human eval status
cd ..
node eval/validate_dataset.mjs
node eval/summarize_human_eval.mjs

# 4. Benchmarks (dev / held_out / full 300Q)
cd local-server
node dist/runEval.js --split dev
node dist/runEval.js --split held_out
node dist/runEval.js --split all

# 5. Python FastAPI backend tests (13/13)
cd ..\backend
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
.venv\Scripts\pytest -v
```

### Option C: Docker Compose (Python FastAPI + Frontend)
```bash
docker compose up --build
```
- **Frontend UI:** `http://localhost:5173/` · **FastAPI Swagger Docs:** `http://localhost:8000/docs`

### Option D: Optional Local Ollama LLM
```powershell
ollama pull llama3.2:3b
cd local-server
$env:LLM_PROVIDER="ollama"
$env:OLLAMA_MODEL="llama3.2:3b"
npm start
```

### Option E: AWS Serverless Deployment (`ap-south-1`, SAM Template Ready)
The [`infra/template.yaml`](infra/template.yaml) template targets zero-idle-cost AWS Mumbai serverless services (HTTP API Gateway, Lambda, Versioned S3, DynamoDB TTL, SQS+DLQ, EventBridge 24h schedule, Bedrock On-Demand, CloudWatch Logs/Alarms):
```powershell
.\infra\deploy.ps1 -Profile team -Environment dev
.\infra\destroy.ps1 -Profile team -StackName au-compass-dev
```
*(Not yet deployed — awaiting AWS sandbox/credits.)*

---

## 6. Repository Structure

```text
au-compass/
├── local-server/          # Node 22 + TypeScript local runtime (:8000), strict verifier, crawler, eval runner & 11 tests
├── frontend/              # React + TypeScript + Vite customer UI (:5173) & Admin Ops modal
├── widget/                # Embeddable Shadow DOM Web Component (<au-compass-widget>) + UMD/ES + demo.html
├── backend/               # Python FastAPI AWS deployment target, pypdf crawler, Mangum handler & 13 pytest tests
├── eval/                  # v2 300Q dataset, dev/held_out splits, validator, human eval rubric & historical v1 baseline
├── infra/                 # AWS SAM template (ap-south-1) + deploy/destroy scripts
├── docs/                  # Architecture, API Reference, Widget Guide, Database/Crawler, Security & Troubleshooting
├── FINAL_ENGINEERING_REPORT.md
├── FINAL_TEST_RESULTS.md
├── FINAL_BENCHMARK_REPORT.json
├── FINAL_SECURITY_REPORT.md
├── FINAL_CHANGELOG.md
├── start-local.ps1        # One-command Windows launcher
└── docker-compose.yml     # Containerized FastAPI + React stack
```

---

## 7. API Endpoints (`v1`)

| Method & Path | Purpose | Auth |
|---|---|---|
| `GET /health` | Service health & indexed document count | Public |
| `GET /api/v1/sources` | Official allowlisted AU Bank source directory | Public |
| `POST /api/v1/chat` | Conversational banking query (decision, blocks, citations, claim evidence, latency breakdown) | Public (rate-limited) |
| `POST /api/v1/search` | Direct hybrid document retrieval | Public (rate-limited) |
| `GET /api/v1/sessions/{id}` / `DELETE` | Session state inspection / reset | Public |
| `POST /api/v1/feedback` | Customer thumbs up/down feedback | Public |
| `POST /api/v1/voice/transcribe` | Audio upload stub (5 MB cap; Amazon Transcribe target) | Public |
| `GET /api/v1/eval/summary` | Latest benchmark report JSON | Public |
| `GET /api/v1/admin/{metrics,documents,facts,conflicts,crawl-jobs,audit-logs,feedback,config}` | Admin observability & governance | `X-Admin-Token` |
| `POST /api/v1/admin/crawl/{refresh,schedule}` · `POST /api/v1/admin/config/rollback` | Manual/scheduled refresh & config rollback | `X-Admin-Token` |

Full request/response contracts are in [`docs/API.md`](docs/API.md).

---

## 8. Final Handover Documents & Reports

- [FINAL_ENGINEERING_REPORT.md](FINAL_ENGINEERING_REPORT.md) — Executive summary, defect fixes, benchmark table, dataset hashes & release status
- [FINAL_TEST_RESULTS.md](FINAL_TEST_RESULTS.md) — Every command executed, hardware specs, actual pass/fail counts & performance provenance
- [FINAL_BENCHMARK_REPORT.json](FINAL_BENCHMARK_REPORT.json) — Machine-readable `2026.12-300q-v2` full benchmark output
- [FINAL_SECURITY_REPORT.md](FINAL_SECURITY_REPORT.md) — Security/grounding controls, adversarial test proof & honest limitations
- [FINAL_CHANGELOG.md](FINAL_CHANGELOG.md) — File-by-file change log from commit `3d0d298`
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/API.md](docs/API.md) · [docs/WIDGET_INTEGRATION.md](docs/WIDGET_INTEGRATION.md) · [docs/DATABASE_AND_CRAWLER.md](docs/DATABASE_AND_CRAWLER.md) · [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md)

---

## 9. Known Limitations & Pending Next-Round Items

1. **Independent Human Evaluation (`PENDING_HUMAN_REVIEW`):** Two independent reviewers must score all 100 locked held-out cases in [`eval/human_eval_rubric.csv`](eval/human_eval_rubric.csv) on the `0–2` scale; summarize via `node eval/summarize_human_eval.mjs`.
2. **Deterministic vs. Neural NLI Verification:** Local mode runs strict deterministic single-source binding and fails closed rather than claiming semantic NLI entailment.
3. **Authorised 3,000+ Page Live Crawl:** `www.au.bank.in` applies edge anti-bot controls to automated crawlers; local mode runs on **21 verified seeded AU Bank URLs + 17 structured facts** until authorised crawler allowlisting is granted.
4. **AWS Sandbox Credits Required For:** Live S3 versioning, Bedrock Managed Knowledge Base embeddings & Claude inference, Bedrock Guardrails, Amazon Transcribe/Polly, DynamoDB, EventBridge/SQS/Step Functions 24h orchestration, CloudWatch alarms, KMS, Secrets Manager, and WAF.
5. **Production Authentication:** The frontend Navbar **Log in / Sign up** modal stores demo profiles in `localStorage` and should be replaced by Cognito/JWT in production.

---

<p align="center"><b>Team DUAL LENS</b> · AU Compass · Built for Accuracy, Evidence Integrity, Multilingual Access & Banking Safety</p>
