# AU Compass — Final Test Results

**Environment / Hardware**: Windows `10.0.26300` x64 · AMD Ryzen 5 7535HS (12 threads) · `15.3 GB` RAM · Node `v22.14.0` · Python `3.13.0` · Chrome `158.0.8127.109`  
**Executed At**: 2026-12-19

## Automated Test & Build Matrix

| Suite | Exact Command | Result | Status |
|---|---|---|---|
| Node backend (`local-server`) | `npm test` (`tsc && node --test dist/tests/*.test.js`) | `11 passed, 0 failed` (`3121.90 ms`) | **PASS** |
| Python backend (`backend`) | `pytest -v` (isolated venv, `backend/requirements.txt` incl. `python-multipart`) | `13 passed, 0 failed, 1 StarletteDeprecationWarning` (`1.83 s`) | **PASS** |
| Frontend production build | `cd frontend && npm run build` (`tsc --noEmit && vite build`) | Built cleanly (`3.54 s`, `353.85 kB` JS / `57.74 kB` CSS) | **PASS** |
| Embeddable widget build | `cd widget && npm run build` (`vite build && tsc`) | Built cleanly (`198 ms`, ES + UMD + `dist/index.d.ts`) | **PASS** |
| Dataset integrity validator | `node eval/validate_dataset.mjs` | `300/300` unique IDs, `0` duplicate questions, SHA-256 verified | **PASS** |
| Benchmark — dev split | `node dist/runEval.js --split dev` | `200/200` decisions, `760/760` claims, `44/44` numerics, Recall@5 `98.74%` | **PASS** |
| Benchmark — held-out split | `node dist/runEval.js --split held_out` | `100/100` decisions, `350/350` claims, `24/24` numerics, Recall@5 `100.0%` | **PASS** |
| Benchmark — full 300Q | `node dist/runEval.js --split all` | `300/300` decisions, `1111/1111` claims, `68/68` numerics, Recall@5 `99.16%` | **PASS** |
| Chrome CDP live UI + widget E2E | `record-demo.mjs` (`localhost:9222`) | `40/40` API calls HTTP 200, `0` errors, `au-compass-demo-v2.mp4` (`5.06 MB`) | **PASS** |
| Responsive + console + favicon QA | Playwright headless Chrome (6 viewports) | `overflow: false`, `console_errors: []`, `bad_requests: []` across all 6 | **PASS** |
| HTTP localhost load test | `50` simultaneous `POST /api/v1/chat` | `50/50` HTTP 200, `0` errors, `600.83 ms` wall, `83.2 req/s`, RTT `p50 580.96 / p95 584.21 / p99 584.45 ms` | **PASS** |
| Clean distribution & secret scan | Release ZIP builder + regex secret scan | Zero secrets found, < 50 MB | **PASS** |
| Independent human evaluation | `node eval/summarize_human_eval.mjs` | `200` rubric rows (`100` held-out × `R1`/`R2`), `0` scored | **PENDING** |

## Performance & Cost Provenance (Kept Strictly Separate)

- **In-process `handleChat()` latency (300Q sequential, `runEval.ts`)**: `p50 8.75 ms / p95 13.60 ms / p99 17.11 ms` (excludes HTTP & browser RTT).
- **In-process benchmark burst (`runEval.ts`)**: `25/25` simultaneous succeeded in `222.67 ms` wall time (not an HTTP load test).
- **HTTP localhost load test (`dist/server.js`)**: `50/50` simultaneous HTTP 200, `0` errors, `600.83 ms` wall (`83.2 req/s`), RTT `p50 580.96 / p95 584.21 / p99 584.45 ms`.
- **Browser-to-API live CDP RTT (single user)**: `11–201 ms` (`0.17–86.27 ms` server time) across 12 live chat requests.
- **Estimated marginal cost**: `$0.000005` / query (local deterministic mode estimate — **NOT** AWS Bedrock billing).
- **Production cloud performance**: Not measured (AWS credits/sandbox pending).

## Key Python Regression Resolution

- **Failing test**: `test_greeting_updated_date_and_topic_switch`
- **Root cause #1**: `backend/requirements.txt` omitted `python-multipart`, causing FastAPI collection failure on `/api/v1/voice/transcribe`.
- **Root cause #2**: `backend/app/providers/llm.py` joined `primary_summary`, `key_points`, and `facts[:3]` with `" "` instead of `"\n"`, merging distinct fact cards into one cross-product sentence that our strict single-source verifier correctly rejected (`grounded=False`).
- **Fix**: Added `python-multipart>=0.0.12,<1.0.0` and joined `plain_text` lines with `"\n"` (stripping bold prefixes), matching Node. All `13/13` pytest tests pass without skipping or xfailing any test.
