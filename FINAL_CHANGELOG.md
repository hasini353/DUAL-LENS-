# AU Compass — Final Change Log

**Baseline Commit**: `3d0d2989be2cf2eeebfa2922477ead1a5c69cd52`  
**Release Freeze Date**: 2026-12-19  
**Dataset Version**: `2026.12-300q-v2` (previous `v1` archived untouched at `eval/results/baseline_94pct_report.json`)

| File | Reason Modified / Added |
|---|---|
| `backend/app/providers/llm.py` | Fixed Python regression (`test_greeting_updated_date_and_topic_switch`): changed `plain_text` join from `" "` to `"\n"` and stripped markdown bold prefixes so multi-product fact lines verify independently instead of concatenating into a single cross-product claim. |
| `backend/requirements.txt` | Added missing `python-multipart>=0.0.12,<1.0.0` required by FastAPI `UploadFile` on `POST /api/v1/voice/transcribe`. |
| `backend/app/verification/verifier.py` | Upgraded to strict single-source claim binding: product identity, metric identity, passage-scoped numeric+unit verification (`numeric_verified` requires `product_matched`), version/date enforcement, approved host check, fail-closed entailment, and removal of numeric double-counting. |
| `backend/app/models/schemas.py` | Added `product_matched`, `metric_matched`, `quote_verified`, `unit_verified` on `ClaimEvidenceItem`, and `entailment_mode` on `VerificationSummary`. |
| `backend/app/core/config.py` | Added fail-closed Pydantic `model_validator` rejecting default/short `ADMIN_API_TOKEN` or wildcard `CORS_ORIGINS="*"` in `staging`/`prod`/`aws`. |
| `backend/app/guardrails/output_guard.py` | Aligned informational fraud-reporting policy exception with Node (`guardrails.ts`) while keeping personal fraud/unauthorized-transaction escalation strict. |
| `backend/app/orchestration/query_planner.py` | Added `detect_unavailable_entity_or_temporal`, `decompose_query`, expanded follow-up pronouns (`there`, `here`, `these`, `they`), and tightened pure-physics `quantum` rule. |
| `backend/app/orchestration/pipeline.py` | Wired entity/future-rate guard and multi-topic query decomposition into `CompassOrchestrator.handle_chat`. |
| `backend/tests/test_compass_pipeline.py` | Added `test_adversarial_claim_verification_and_prod_config` and `test_python_parity_unavailable_fraud_and_topic_switch`. |
| `local-server/src/orchestrator.ts` | Upgraded `verifyGrounding()` to strict single-source product/metric/numeric/unit/version binding (no combined-corpus check, no double counting), added `detectUnavailableEntityOrTemporalQuery()`, `decomposeQuery()`, stripped rejected Ollama claims, and fixed `\n` `plainText` split. |
| `local-server/src/types.ts` | Added `product_matched`, `metric_matched`, `quote_verified`, `unit_verified`, and `entailment_mode` matching Python schemas. |
| `local-server/src/config.ts` | Added startup fail-closed `SECURITY_CONFIG_ERROR` rejecting empty/default/short `ADMIN_API_TOKEN` or wildcard `CORS_ORIGINS="*"` in non-local environments. |
| `local-server/src/guardrails.ts` | Distinguished informational fraud-reporting policy queries from personal fraud/dispute escalations. |
| `local-server/src/retriever.ts` | Added `hasKnownTerm()`, `getMaxEffectiveYear()`, singularization, and EN/Hinglish/DICGC/MSME/complaint glossary expansions. |
| `local-server/src/store.ts` | Persisted `crawl_state.json` across restarts with `missed_scheduled_refresh_detected` audit logging; added retry backoff and `per_url_status` in `refreshLiveSitemap`; generated unique `seed-init-*` job IDs. |
| `local-server/src/runEval.ts` | Added `--split dev|held_out|all`, explicit `metric_definitions`, SHA-256 dataset hashes, separate numeric/claim counters, and latency/cost/concurrency provenance tags. |
| `local-server/src/tests/pipeline.test.ts` | Added Phase 1 adversarial claim-verification tests, Phase 2/8 entity/future-rate/prod-config/restart-persistence tests, and updated prod security tests for startup fail-closed enforcement. |
| `widget/demo.html` | Added inline SVG data-URI favicon eliminating the browser `404 /favicon.ico` console error. |
| `frontend/src/types/conversation.ts` | Added `clientRttMs?: number` to display true browser-to-API RTT separately from server time. |
| `frontend/src/services/apiChatResponseService.ts` | Captured client RTT via `performance.now()`. |
| `frontend/src/components/chat/AssistantResponseView.tsx` | Displayed `Server: Xms · Browser RTT: Yms` latency breakdown. |
| `frontend/src/hooks/useConversations.ts` | Connected feedback buttons to `POST /api/v1/feedback`. |
| `frontend/src/components/layout/SourcesAndOpsModal.tsx` | Added crawl coverage %, indexed docs/version search filter, audit trail, and fixed duplicate React key warning. |
| `eval/benchmark_dataset.json`, `eval/dev_dataset.json`, `eval/held_out_dataset.json` | Rebuilt `2026.12-300q-v2` with 300 globally unique IDs, 0 duplicate questions, 200 dev / 100 locked held-out split, and SHA-256 hashes. |
| `eval/migrate_to_v2.mjs`, `eval/validate_dataset.mjs`, `eval/summarize_human_eval.mjs` | Added reproducible dataset migration, strict integrity validator, and non-fabricating human eval summarizer. |
| `eval/human_eval_rubric.csv` | Rebuilt 200 blank scoring rows (100 locked held-out v2 cases × 2 independent reviewers `R1`, `R2`). |
| `eval/results/baseline_94pct_report.json` | Preserved original v1 94% baseline report untouched as historical evidence. |
| `eval/results/{dev,held_out,latest}_report.{json,md}`, `eval/EVALUATION_REPORT.md` | Fresh v2 split and full benchmark outputs with explicit denominators and provenance. |
