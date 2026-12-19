# AU Compass — Database Schema & Crawler Architecture

## 1. Dual Independent Knowledge Paths
Both paths originate from the **same canonical processed documents** (Path B never depends on Path A retrieval or Bedrock KB outputs):
- **Path A (Document Knowledge Engine):** Versioned canonical docs → Hybrid retrieval (BM25 + char 3-gram cosine + RRF locally; Amazon Bedrock Managed KB target in AWS).
- **Path B (Structured Banking Fact Engine):** Same canonical docs → Validated structured facts (`SQLite` locally / `PostgreSQL` via `DATABASE_URL`).

## 2. Document Versioning Lifecycle (`CanonicalDocument`)
- Immutable version records keyed by `canonical_url` + `content_hash` (SHA-256).
- Statuses: `CURRENT`, `HISTORICAL`, `SUPERSEDED`, `PENDING_VALIDATION`, `FAILED`, `CONFLICTING`.
- Updates never delete prior versions: previous `CURRENT` rows transition to `SUPERSEDED` with `effective_end_date` set, and new rows record `previous_version`.
- Point-in-time queries pass `requested_date=YYYY-MM-DD` to resolve the version effective on that date.

## 3. Structured Fact Schema (`StructuredFact`)
Fields include: `fact_id`, `product_slug`, `product_name`, `category`, `fact_type`, `metric_name`, `metric_value`, `unit`, `currency`, `conditions`, `publication_date`, `effective_date`, `effective_end_date`, `source_doc_id`, `source_url`, `source_section`, `doc_version`, `status`, `validation_status` (`VALIDATED` / `PENDING_VALIDATION` / `REJECTED`), `extracted_at`, and `reviewer_metadata`.
- SQLite tracks schema versions via `schema_migrations` (`2026.12.v1`).
- Unvalidated facts are skipped from customer-facing answers.
- Competing active values across distinct canonical URLs generate `CONFLICTING` / `UNRESOLVED` conflict records instead of being silently blended.

## 4. Crawler Safeguards
- Recursive `<sitemapindex>` / `<urlset>` parsing with XXE `DOCTYPE`/`ENTITY` rejection (5 MB XML cap).
- Strict approved-domain allowlist (`au.bank.in`, `www.au.bank.in`, `aubank.in`, `www.aubank.in`) with SSRF redirect validation blocking private/link-local/metadata IPs.
- Exclusion rules for `/login`, `/netbanking`, `/admin`, and static binary assets.
- Separate `crawl_status` (`COMPLETED`/`PARTIAL_FAILURE`/`FAILED`) and `indexing_status` (`INDEXED`/`PENDING`/`FAILED`), persisted in `crawl_jobs.json` (last 50 jobs).
- Admin mutations write to `audit_logs.json` (last 200 entries).

## 5. Known External Constraint
`www.au.bank.in` applies edge anti-bot rules to unapproved external HTTP clients; full 3,000+ page live crawling should run inside an authorised AU Bank allowlist/VPC connector or ingest an approved HTML/PDF snapshot mirror (`local_snapshot_dir`). Node `local-server` skips binary PDFs during live crawl; Python `backend/` extracts PDFs using `pypdf`.
