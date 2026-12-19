# AU Compass — Versioned API Reference (`/api/v1`)

Interactive OpenAPI / Swagger docs are served automatically at `/docs` when the FastAPI backend (`backend/`) runs. All responses include `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, and `Strict-Transport-Security` (non-local environments).

## Public / Customer Endpoints

- `GET /health` — Service health, active `api_version`, and `config_version`.
- `GET /api/v1/sources` — Verified official `https://www.au.bank.in` source directory grouped by content type.
- `POST /api/v1/chat` — Conversational search returning grounded `blocks`, `citations` (with `section`, `version`, `published_at`, `crawled_at`, `effective_date`, `evidence_status`), `verification` (with per-claim `evidence_items[]`, `numeric_claims_checked/supported`, `rejected_claims[]`, `warnings[]`), `retrieval_diagnostics`, `latency_breakdown`, `decision`, and `estimated_cost_usd`.
- `POST /api/v1/search` — Hybrid document + structured fact search endpoint returning ranked official citations and `retrieval_diagnostics`.
- `GET /api/v1/sessions/{conversation_id}` — Returns non-sensitive TTL-backed session metadata (`turn_count`, `last_category`, `last_product_tags`).
- `DELETE /api/v1/sessions/{conversation_id}` — Clears stored multi-turn session context.
- `POST /api/v1/feedback` — Persists customer feedback (`conversation_id`, `rating`: `"helpful"` | `"not_helpful"`, optional `comment`).
- `POST /api/v1/voice/transcribe` — Audio upload hook (5 MB limit) wired for Amazon Transcribe in AWS mode; local mode recommends browser Web Speech API dictation preview.
- `GET /api/v1/eval/summary` — Returns the latest measured benchmark report (`eval/results/latest_report.json` or bundled `backend/app/data/latest_eval_report.json` in Docker/Render).

## Administrator Endpoints (`X-Admin-Token` required on all mutations & non-local reads)

- `GET /api/v1/admin/crawl/status` — Last crawl status, separate `crawl_status` & `indexing_status`, URL funnel counts (`discovered`, `indexed`, `skipped`, `redirects`, `duplicates`, `stale`, `conflicts`), `duration_ms`, and next 24h schedule.
- `POST /api/v1/admin/crawl/refresh` — Trigger on-demand refresh (`mode`: `seed_snapshot` | `local_snapshot_dir` | `live_sitemap`). Logged to audit log.
- `POST /api/v1/admin/crawl/schedule` — Enable/disable or reconfigure fixed-interval auto-refresh (`interval_seconds`, `mode`). Logged to audit log.
- `GET /api/v1/admin/crawl-jobs` — Persisted history of recent crawl/indexing jobs (last 50).
- `GET /api/v1/admin/audit-logs` — Admin mutation audit trail (last 200 entries).
- `GET /api/v1/admin/documents?include_superseded=false&search=&category=` — Inspect canonical versioned documents (preserving `previous_version` and `effective_end_date`).
- `GET /api/v1/admin/facts?requested_date=YYYY-MM-DD` — Inspect validated structured banking facts (`currency`, `source_doc_id`, `validation_status`, `extracted_at`).
- `GET /api/v1/admin/conflicts` — Inspect flagged active-source discrepancies.
- `GET /api/v1/admin/feedback` — Aggregate feedback counts (`total`, `helpful`, `not_helpful`) and recent entries.
- `GET /api/v1/admin/metrics` — Real-time `p50`/`p95`/`p99` latency, `error_rate`, guardrail blocks, marginal cost per query, and document counts.
- `GET /api/v1/admin/config` & `POST /api/v1/admin/config/rollback` — Controlled configuration versioning and rollback (logged to audit log).
