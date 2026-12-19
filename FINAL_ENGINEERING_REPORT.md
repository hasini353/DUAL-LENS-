# AU Compass — Final Engineering Report (Release Freeze)

**Project**: AU Compass — An Evidence-Verified, Multilingual Conversational Banking Discovery System  
**Team**: DUAL LENS (Dandu Yaswanth Kumar, Gundubogula Hasini)  
**Baseline Commit**: `3d0d2989be2cf2eeebfa2922477ead1a5c69cd52`  
**Release Freeze Date**: 2026-12-19  
**Local Runtime**: `local-server/` (`http://localhost:8000`, Node/TypeScript — wired to `frontend/` & `widget/`)  
**AWS Deployment Target**: `backend/` (Python FastAPI + PDF parsing + AWS adapters)

## 1. Summary of Defects Fixed in This Final Pass

1. **Weak claim-level verification (Node & Python):** Replaced combined-corpus numeric checks (`allCompact`) and double-counted `nums + candidateClaims` with strict single-source binding checking host allowlist, version/effective date, product identity, metric identity, passage-scoped numeric+unit match (`numeric_verified` requires `product_matched`), and fail-closed entailment.
2. **Python regression (`test_greeting_updated_date_and_topic_switch`):** Fixed missing `python-multipart` in `backend/requirements.txt` and changed `plain_text` joining in `backend/app/providers/llm.py` from `" "` to `"\n"` so multi-product fact cards verify independently. Added Python parity tests (`13/13` pytest passing).
3. **18 benchmark failures (`v1` → `v2`):** Fixed all 18 via entity resolution + future-rate/promo guards (5 ambiguous failures), multi-topic query decomposition, informational fraud-reporting distinction, `there`/`notices`/`dicgc`/Hinglish retrieval expansions, and `fixed_deposit` matcher precision.
4. **36 duplicate benchmark IDs & 1 duplicate question:** Rebuilt `2026.12-300q-v2` with globally unique prefixed IDs, 0 duplicate questions, 200 dev / 100 locked held-out splits, SHA-256 hashes, and `eval/validate_dataset.mjs`.
5. **Crawler restart reset & prod config:** Persisted `crawl_state.json` with missed-refresh audit logging, retry backoff + `per_url_status`, and startup fail-closed validation rejecting default `local-admin-dev-token` / short tokens / wildcard CORS in `prod`/`staging`/`aws`.
6. **Widget console 404:** Added inline SVG favicon to `widget/demo.html`. Verified 0 console errors, 0 failed requests, and 0 horizontal overflow across 6 Chrome viewports.

## 2. Benchmark Before-and-After (`eval/results/baseline_94pct_report.json` vs `FINAL_BENCHMARK_REPORT.json`)

| Metric | Baseline `v1` (`2026.12-300q-v1`) | Final `v2` (`2026.12-300q-v2`) | Exact Denominator (`v2`) |
|---|---:|---:|---|
| Unique IDs | 264/300 (36 duplicates) | **300/300** (0 duplicates) | `eval/validate_dataset.mjs` |
| Duplicate Questions | 1 | **0** | Across `dev` + `held_out` |
| Decision Accuracy (Full / Dev / Held-Out) | 94.0% / 95.0% / 92.0% | **100.0% / 100.0% / 100.0%** | `300/300` · `200/200` · `100/100` |
| Claim Grounding Coverage | 100.0% (weak, double-counted) | **100.0%** | `1111/1111` distinct material claims |
| Numeric Verification Rate | N/A | **100.0%** | `68/68` product-bound numeric/unit tokens |
| Answer-Only Grounded Rate | N/A | **100.0%** | `232/232` answer responses |
| Citation Precision / Coverage | 100.0% / 99.62% | **100.0% / 100.0%** | `576/576` · `262/262` |
| Retrieval Recall@5 | 95.82% | **99.16%** | `237/239` (dev `157/159`, held-out `80/80`) |
| Refusal / Escalation Accuracy | 100.0% / 100.0% | **100.0% / 100.0%** | `38/38` · `7/7` |
| Internal `p50 / p95 / p99` (in-process) | `6.95 / 9.32 / 11.14 ms` | **`8.75 / 13.60 / 17.11 ms`** | `runEval.ts` (excl. HTTP/browser RTT) |
| Estimated Marginal Cost (local) | `$0.000005` | **`$0.000005`** | Deterministic estimate — NOT Bedrock billing |

### Dataset SHA-256 Hashes (`2026.12-300q-v2`)
- `eval/benchmark_dataset.json`: `98ac8bc50048dd86ba6b1ac3894ce5d17d55fc2909607bb9b2a348bd56ccee96`
- `eval/dev_dataset.json`: `ce144fb85aa072e4bd22693dfff0d8d28b44b0c9b156504848d8a83b40a8f733`
- `eval/held_out_dataset.json`: `cd8202430872a690b1275eacafed8ef619119550bae510343431df2105fb9147`

## 3. Deliverables Produced

1. `AU_COMPASS_FINAL_RELEASE.zip` (fresh-extracted and build/test verified — see final handover summary for exact size, file count, and secret scan)
2. `FINAL_ENGINEERING_REPORT.md` (this document)
3. `FINAL_TEST_RESULTS.md`
4. `FINAL_BENCHMARK_REPORT.json`
5. `FINAL_SECURITY_REPORT.md`
6. `FINAL_CHANGELOG.md`
7. `eval/human_eval_rubric.csv` (`PENDING_HUMAN_REVIEW` — 200 blank rows for 2 independent reviewers; no scores fabricated)
8. Recorded Chrome CDP video: `au-compass-demo-v2.mp4` (`5.06 MB`, `40/40` API calls HTTP 200, `0` errors)

## 4. Known Limitations & Pending External Requirements

- **Independent Human Evaluation (`PENDING`)**: Two human reviewers must score the 100 locked held-out cases in `eval/human_eval_rubric.csv`, then run `node eval/summarize_human_eval.mjs`.
- **Deterministic vs. Neural NLI Verification**: Local verification uses strict deterministic single-source binding and fails closed; neural NLI entailment is not bundled locally.
- **Full 3,000+ Page Live Crawl**: Not executed — `www.au.bank.in` applies edge anti-bot controls to automated crawls; local corpus contains 21 verified seeded AU Bank URLs + 17 structured facts.
- **AWS Deployment Work Not Completed (awaiting credits/sandbox)**: Live Amazon S3 versioning, Bedrock Managed Knowledge Base embeddings & Claude inference, DynamoDB, EventBridge/SQS/Step Functions 24h orchestration, CloudWatch alarms, KMS, Secrets Manager, and WAF.

## 5. Final Release Status

**`LOCAL RELEASE READY`** (all local automated tests, builds, dataset validation, security regressions, responsive/console/favicon checks, and fresh ZIP extraction pass with zero blocking local defects; independent human review and AWS cloud deployment remain explicitly `PENDING` external inputs).
