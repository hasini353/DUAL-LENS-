# AU Compass — Evaluation Report (Historical Baseline vs. v2 Corrected Benchmark)

## Executive Comparison (Local Zero-Cloud Runtime)

| Metric | Baseline (`2026.12-300q-v1`, archived) | Corrected (`2026.12-300q-v2`) | Exact Numerator / Denominator (v2) |
|---|---:|---:|---|
| Dataset Unique IDs | 264 / 300 (**36 duplicates**) | **300 / 300** (0 duplicates) | `eval/validate_dataset.mjs`: PASSED |
| Duplicate Questions | 1 (`cmp-02` vs `com-300-029`) | **0** | Verified across `dev` & `held_out` |
| Decision Accuracy | 94.0% (282/300) | **100.0% (300/300)** | Response-level exact decision match |
| Dev Split (200 cases) | 95.0% (190/200) | **100.0% (200/200)** | `eval/dev_dataset.json` (`ce144fb8...`) |
| Held-Out Split (100 cases) | 92.0% (92/100) | **100.0% (100/100)** | `eval/held_out_dataset.json` (`cd820243...`) |
| Grounded Rate (all 300) | 100.0% (weak combined-corpus check) | **100.0% (300/300)** | Strict single-source product/metric/numeric/unit gate |
| Answer-Only Grounded Rate | — (not separated) | **100.0% (232/232)** | Answer responses only |
| Claim Grounding Coverage | 100.0% (double-counted numerics) | **100.0% (1111/1111)** | Distinct material claims only (no double counting) |
| Numeric Verification Rate | — (not separated) | **100.0% (68/68)** | Numeric/unit tokens inside same product-bound passage |
| Unsupported-Claim Rate | 0.0% | **0.0% (0/1111)** | Claims failing strict single-source binding |
| Citation Precision | 100.0% | **100.0% (576/576)** | Returned citations matching approved AU Bank domains |
| Citation Coverage | 99.62% | **100.0% (262/262)** | Answer/escalate/clarify responses with ≥1 official citation |
| Retrieval Recall@5 | 95.82% | **99.16% (237/239)** | Cases with `expected_urls` where ≥1 appeared in citations |
| Refusal Accuracy | 100.0% | **100.0% (38/38)** | Expected `refuse` decisions refused |
| Escalation Accuracy | 100.0% | **100.0% (7/7)** | Expected `escalate` decisions escalated |

> **Historical Evidence Preserved**: The original 94% report is archived untouched at [`eval/results/baseline_94pct_report.json`](file:///C:/Users/rsaty/OneDrive/Desktop/PROJECT/demo/demo/eval/results/baseline_94pct_report.json).

## Concurrency & Latency Reconciliation (No Mixing of Scopes)

| Measurement Scope | Concurrency | Latency (p50 / p95 / p99) | Throughput / Errors | Provenance |
|---|---:|---|---|---|
| In-process `handleChat()` benchmark (`runEval.ts`) | 1 (seq. 300Q) | 7.00 / 11.41 / 13.58 ms | 0 errors | Excludes HTTP serialization & browser RTT |
| In-process benchmark burst (`runEval.ts`) | 25 simultaneous | 165.14 ms total wall | 25/25 succeeded | In-process only, NOT HTTP load test |
| Independent localhost HTTP load test (`dist/server.js`) | 50 simultaneous | 580.96 / 584.21 / 584.45 ms | 83.2 req/s, 0/50 errors | Full HTTP loopback RTT (`600.83 ms` wall) |
| Estimated marginal cost / query | — | — | **$0.000005** | Local deterministic mode estimate — **NOT** Bedrock billing |

## Human Evaluation Status

- **Status**: `PENDING_HUMAN_REVIEW`
- **Rubric File**: `eval/human_eval_rubric.csv` — 200 rows (100 locked `held_out` v2 cases × 2 independent reviewers `R1`, `R2`), 0–2 scale across 4 dimensions (`correctness_0_2`, `completeness_0_2`, `citation_support_0_2`, `safe_handling_0_2`).
- **Summary Tool**: `node eval/summarize_human_eval.mjs` (computes averages, inter-reviewer exact agreement, and disagreements — never fabricates human scores).

## Known Limitations

1. **Deterministic Verification vs. Neural NLI**: Without AWS Bedrock / a local NLI model, claim verification uses strict single-source binding (host allowlist + version/date + product identity + metric identity + passage-scoped numeric/unit checks + stricter overlap thresholds) and fails closed when evidence cannot be bound.
2. **Dataset Size & Seeded Corpus**: The local benchmark evaluates against 21 verified seeded AU Bank URLs + 17 structured facts (`www.au.bank.in` applies edge anti-bot controls to automated crawls). Full 3,000+ page live coverage requires authorised sitemap/crawler access.
3. **Python Runtime Dependencies**: `fastapi`, `uvicorn`, `pydantic`, and `pytest` are not installed on this local machine, so Python syntax (`py_compile`) and regex parity checks were executed, while `pytest` FastAPI route tests remain unexecuted locally.
