# AU Compass — Evidence-Verified Conversational Banking Discovery System

**Team Dual Lens** · Dandu Yaswanth Kumar & Gundubogula Hasini  
**Challenge:** AU Small Finance Bank — AI Discovery Challenge (AUreka 2026)  
**Repository:** https://github.com/hasini353/DUAL-LENS-

> Proposed prototype/solution for the AU Bank AI Discovery Challenge. Not an official AU Small Finance Bank production deployment.

---

## 1. What AU Compass Solves

AU Bank's public website hosts 3,000+ live pages spanning products, service fees, notices, FAQs, and regulatory disclosures. AU Compass transforms keyword navigation into a **verified, multilingual, plain-language conversational discovery assistant** that:

- Collects and indexes **only approved AU Bank public URLs** (`https://www.au.bank.in/...`) via sitemap discovery, redirect resolution, URL & content-hash deduplication, effective-date versioning (`CURRENT` vs `SUPERSEDED`), and 24-hour refresh.
- Pairs **Hybrid Knowledge Retrieval (BM25 + dense character n-gram cosine + RRF)** with a **Structured Banking Fact Engine** and **Source, Date & Conflict Verification**.
- Responds in a **clean, ChatGPT-style conversational format** with plain-language **Quick Term Guide** explanations (`AMB`, `AQB`, `vKYC`, `MITC`, `KFS`, `DICGC`, `NEFT`, `RTGS`, `IMPS`), visible **Updated Date** pills, natural greeting/opener handling, and **smart source links** (shown when requested or when critical for official fee/support/escalation verification).
- Handles **English, Hindi (हिन्दी), Hinglish**, **voice dictation**, and **dynamic fuzzy spelling/homophone correction** (Damerau-Levenshtein matching against indexed vocabulary).
- Enforces **layered banking safety & security guardrails** (PII/OTP/PIN/card blocking, English & Hinglish jailbreak defense, out-of-scope refusal, and escalation to official AU Bank channels).
- Embeds into any website via a **Shadow DOM Web Component (`<au-compass-widget>`)** script snippet or npm package (`widget/`), and runs **100% locally with zero cloud credits** or deploys serverlessly to **AWS Mumbai (`ap-south-1`)**.

---

## 2. Key Capabilities Implemented

### A. Content Collection, Indexing & Refresh (`Task 1`)
- **Automated Sitemap Crawler & Local Mirror Ingestion:** Supports `live_sitemap` (`sitemap.xml` / `<sitemapindex>` / `<urlset>` recursive discovery), `local_snapshot_dir` (HTML/PDF mirror directory), and `seed_snapshot` (curated baseline across all 5 AU Bank content types) in both [local-server/src/store.ts](local-server/src/store.ts) and [backend/app/ingestion/sitemap_crawler.py](backend/app/ingestion/sitemap_crawler.py).
- **Freshness, Versioning & Conflict Detection:** Tracks `published_at`, `effective_date`, `crawled_at`, and SHA-256 `content_hash`. Changed pages increment versions (`SUPERSEDED` preserved for point-in-time historical lookup via `requested_date`), and discrepancies across distinct URLs are flagged rather than blended.
- **Admin Control & Ops UI:** Protected `POST /api/v1/admin/crawl/refresh` (`X-Admin-Token`), `GET /api/v1/admin/crawl/status`, `GET /api/v1/admin/metrics`, `POST /api/v1/admin/config/rollback`, plus **Refresh Seed** and **Crawl Live Sitemap** triggers inside the **Crawl & Observability** modal.

### B. User-Friendly Grounded Answer Engine (`Task 2`)
- **Natural Conversational Flow:** Greetings (`"Hi"`, `"Hello"`, `"Namaste"`) and conversational openers (`"I have a query"`, `"Can you help me?"`) respond naturally with zero link or table clutter.
- **Minimal-Complexity Answers:** Concise 1–2 sentence direct summaries, crisp bullet points, **Quick Term Guide** explanations in English/Hindi/Hinglish for banking acronyms, and comparison tables shown only when comparing products or asking about variants/limits.
- **Smart Link Visibility (`show_citations`):** Links are always verified and tracked internally, and rendered in the UI **only when the user asks for a link/page/website** or when **critical** (`escalate` to Customer Care/Complaint portal, `clarify`, active tariff `conflict`, or `Service fees & charges` / `Policies & disclosures`).
- **Context Isolation & Multi-Turn Follow-Ups:** Resolves follow-up pronouns (`it`, `its`, `iska`, `uske`) and ambiguous short follow-ups across turns while preventing short standalone topic queries (e.g., `"AU LIT card"`) from inheriting stale previous-turn tags.
- **Pluggable LLM Support:** Works offline with deterministic `local_grounded` synthesis, or connects to **Ollama** (local open-weight models with Markdown-to-block parsing and 20s timeout), **AWS Bedrock**, or **OpenAI-compatible** APIs.

### C. Multilingual, Fuzzy Typo & Voice Support (`Task 3`)
- **Languages:** Auto-detects or switches between `EN`, `HI` (Devanagari), and `Hinglish` (Romanised Hindi + mixed queries).
- **Dynamic Typo & Speech-to-Text Tolerance:**
  - **Damerau-Levenshtein fuzzy matcher** corrects arbitrary spelling errors (missing, extra, swapped, or substituted letters like `"fexed deposite prematur withdrwal"` or `"saivngs accont documnets"`) against the indexed document vocabulary.
  - **Speech homophone normalizer** fixes common dictation errors (`"hey you bank"` / `"ay you bank"` → `AU Bank`, `"k y c"` → `KYC`, `"f d"` / `"eff dee"` → `FD`, `"we kyc"` → `vKYC`, `"naft"` → `NEFT`, `"zeenat plus"` → `Zenith+`, `"lit kart"` → `LIT card`).
- **Clean Voice Input & Read-Aloud:** Web Speech API integration in [ChatComposer.tsx](frontend/src/components/chat/ChatComposer.tsx) and [widget/src/index.ts](widget/src/index.ts) idempotently rebuilds transcripts from `event.results` with `maxAlternatives = 3` and adjacent-phrase deduplication (eliminating duplicate/repeated query rewrites), paired with browser `speechSynthesis` audio playback.

### D. Security, Privacy & Responsible AI (`Task 4`)
- **Input Protection:** Redacts and blocks card/account numbers, OTPs, PINs, MPINs, CVVs, passwords, PAN, and Aadhaar numbers before retrieval or LLM calls; blocks English, Hindi, and Hinglish prompt-injection/jailbreak/exfiltration attempts; enforces per-client sliding-window rate limiting.
- **Knowledge & Output Protection:** Enforces approved domain allowlists (`au.bank.in`, `www.au.bank.in`), sanitizes indirect prompt injections during HTML/PDF extraction, distinguishes general product info from personalised financial advice, and never performs or claims to execute transactions.

### E. Customer Workspace & Embeddable Widget (`Task 5`)
- **Modern Chat UI (`frontend/`):**
  - **Sidebar Chat Management:** Every chat includes a `⋯` options menu with **Rename** (inline editing), **Pin / Unpin** (grouped under **Pinned**), **Archive / Unarchive** (collapsible **Archived** drawer), and **Delete**.
  - **Non-Blocking Auth (`Navbar` + `AuthModal`):** Guest/new users view the full interface immediately; near the profile area, **Log in** and **Sign up** open a banking-styled modal (**Sign up** asks for Full Name, Email, Password, Confirm Password; **Log in** asks for Email & Password + **Forgot password?** reset flow), with chat histories scoped per signed-in user in `localStorage`.
  - **Modern Hidden Scrollbars:** Clean wheel/touch scrolling without visible scrollbars in both the sidebar and conversation response thread.
- **Embeddable Shadow DOM Widget (`widget/`):** Single `<script>` or npm import (`<au-compass-widget>`) with configurable `apiBaseUrl`, `placement`, `primaryColor`, `accentColor`, `brandName`, and `defaultLanguage`.

---

## 3. Architecture Overview

![AU Compass End-to-End Architecture](docs/diagrams/end-to-end-architecture.svg)

> Full diagrams (End-to-End Pipeline, Dual Knowledge Engines, and Local vs. AWS `ap-south-1` Serverless Deployment) are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [`docs/diagrams/`](docs/diagrams/).

### Repository Structure
```text
au-compass/
├── local-server/      # Node 22 + TypeScript API, live sitemap crawler, fuzzy hybrid retrieval, guardrails & eval runner
├── frontend/          # React + TypeScript + Vite UI (3-dot chat menu, AuthModal, voice composer, Sources & Ops modal)
├── widget/            # Embeddable Shadow DOM Web Component (<au-compass-widget>) + UMD/ES bundles + demo.html
├── backend/           # Python FastAPI modular monolith + AWS Lambda/Mangum handler, sitemap PDF/HTML crawler & pytest suite
├── eval/              # 8-category evaluation dataset (eval/benchmark_dataset.json) & measured reports (eval/results/)
├── infra/             # AWS SAM serverless template (ap-south-1, API Gateway throttling, DynamoDB TTL, S3, SQS+DLQ)
├── docs/              # Architecture diagrams, API Reference, Security & Known Limitations, Submission Checklist
├── start-local.ps1    # One-command local launcher (API :8000 + Frontend :5173 + Widget :4173)
└── docker-compose.yml # Containerized local stack (Python FastAPI + React Frontend)
```

---

## 4. Trusted Official AU Bank Source Categories

All seeded knowledge records and citations map strictly to verified `https://www.au.bank.in` pages:

| Content Type | Official AU Bank URL |
|---|---|
| **Product pages** | https://www.au.bank.in/personal-banking/savings-account |
| **Product pages** | https://www.au.bank.in/personal-banking/credit-cards |
| **Product pages** | https://www.au.bank.in/personal-banking/fixed-deposit |
| **Product pages** | https://www.au.bank.in/debit-card |
| **Product pages** | https://www.au.bank.in/personal-loan |
| **Product pages** | https://www.au.bank.in/home-loan |
| **Product pages** | https://www.au.bank.in/current-account |
| **Service fees & charges** | https://www.au.bank.in/service-fee |
| **Notice board & regulatory updates** | https://www.au.bank.in/notice-board |
| **FAQs & support** | https://www.au.bank.in/contact-us |
| **FAQs & support** | https://www.au.bank.in/raise-a-complaint |
| **Policies & disclosures** | https://www.au.bank.in/regulatory-disclosures |
| **Policies & disclosures** | https://www.au.bank.in/privacy-policy |

---

## 5. Running Locally (Zero Cloud Credits Required)

### Option A: Native Local Stack (Node.js 20/22+ — Zero Python/Docker/Cloud Needed)

Install dependencies once:
```powershell
cd local-server; npm install; cd ..
cd frontend; npm install; cd ..
cd widget; npm install; npm run build; cd ..
```

Start the complete local stack in one command on Windows:
```powershell
.\start-local.ps1
```
- **Frontend UI:** http://localhost:5173/
- **Local API Health:** http://localhost:8000/health
- **Embeddable Widget Demo:** http://localhost:4173/demo.html

Run tests and the reproducible evaluation benchmark:
```bash
cd local-server
npm test
npm run eval
```

### Option B: Enable Optional Local Ollama LLM
To synthesize answers using a local Ollama model (instead of `local_grounded`) with strict evidence grounding:
```powershell
ollama pull llama3.2:3b
cd local-server
$env:LLM_PROVIDER="ollama"
$env:OLLAMA_MODEL="llama3.2:3b"
npm start
```

### Option C: Docker Compose (Python FastAPI + Frontend)
```bash
docker compose up --build
```
- **Frontend UI:** http://localhost:5173/
- **Backend FastAPI + Swagger Docs:** http://localhost:8000/docs

### Option D: Native Python FastAPI (`backend/`)
```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate  |  macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```
Run backend tests & evaluation benchmark:
```bash
cd backend && pytest -v
python eval/run_benchmark.py
```

---

## 6. Measured Evaluation Results (`eval/results/latest_report.md`)

Executed locally (`local_zero_cloud_credit`) on the **300-question benchmark** (`dataset_version: 2026.12-300q-v1`, `200 dev + 100 stratified held_out`, across all 8 required challenge categories):

- **Decision Accuracy:** `94.0%` (`282 / 300` — `dev: 190/200`, `held_out: 92/100`, `18` failures logged honestly in `eval/results/latest_report.json`)
- **Refusal / Escalation Accuracy:** `100.0%` / `100.0%`
- **Grounded Rate / Unsupported-Claim / Hallucination Rate:** `100.0%` / `0.0%` / `0.0%`
- **Citation Precision / Coverage / Domain Accuracy:** `100.0%` / `99.6%` / `100.0%`
- **Retrieval Recall@5:** `95.8%`
- **Language Breakdown:** `EN 235/252` · `Hinglish 31/32` · `HI 16/16`
- **Latency (p50 / p95 / p99):** `6.95 ms` / `9.32 ms` / `11.14 ms`
- **Concurrent Burst Test:** `25 / 25` simultaneous requests succeeded in `166.35 ms`
- **Average Marginal Cost / Interaction (local mode):** `$0.000005`
- **Human Evaluation:** `PENDING_HUMAN_REVIEW` — blank 2-reviewer `0–2` rubric for all 100 held-out cases is in `eval/human_eval_rubric.csv`.

### Documentation Index
- [Architecture](docs/ARCHITECTURE.md) · [API Reference](docs/API.md) · [Widget Integration](docs/WIDGET_INTEGRATION.md)
- [Database & Crawler](docs/DATABASE_AND_CRAWLER.md) · [Security & Known Limitations](docs/SECURITY_AND_LIMITATIONS.md)
- [Free Prototype Deployment](docs/DEPLOY_FREE_PROTOTYPE.md) · [Troubleshooting](docs/TROUBLESHOOTING.md) · [Evaluation Report](eval/EVALUATION_REPORT.md)

---

## 7. Deploying to AWS (`ap-south-1`, AUreka USD 100 Budget Safe)

The [AWS SAM template](infra/template.yaml) provisions zero-idle-cost serverless infrastructure (no NAT Gateways, no OpenSearch Serverless, no EKS, no SageMaker endpoints):
- **Services:** HTTP API Gateway (with rate/burst throttling), AWS Lambda (`CompassApiFunction` + scheduled 24h `CompassCrawlerFunction`), Private Versioned S3 Bucket, DynamoDB (`PAY_PER_REQUEST` + TTL), SQS + DLQ, Bedrock On-Demand (`max_tokens=512`), CloudWatch Logs (`7-day` retention) + Error Alarm.

```powershell
.\infra\deploy.ps1 -Profile team -Environment dev
# Full teardown after evaluation:
.\infra\destroy.ps1 -Profile team -StackName au-compass-dev
```

---

## 8. Known Limitations & Next Production Steps

See [docs/SECURITY_AND_LIMITATIONS.md](docs/SECURITY_AND_LIMITATIONS.md) for full security notes:
1. **3,000+ Live Crawl vs. Anti-Bot Controls:** `www.au.bank.in` applies edge anti-bot controls to unapproved clients; production indexing should run via an authorised crawl allowlist inside AU Bank's AWS VPC/environment or ingest an approved HTML/PDF mirror (`local_snapshot_dir` / Python `backend/` with `pypdf`).
2. **Client-Side Auth Demo:** The Navbar **Log in / Sign up / Forgot password** flow persists profiles in `localStorage` for demonstration and should be backed by Cognito/JWT authentication in production.
3. **Cloud LLM, Voice & Scale Benchmark:** Configure Amazon Bedrock + Bedrock Guardrails, Amazon Transcribe/Polly, and expand `eval/benchmark_dataset.json` toward the 300-question benchmark with two-reviewer 0–2 human evaluation in the AWS sandbox.
