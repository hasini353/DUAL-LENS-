# AU Compass Development Split (200 cases) — Measured Local Results

- **Dataset Version**: 2026.12-300q-v2
- **Executed At**: 2026-12-19T09:31:57.782Z
- **Sample Size**: 200 cases (dev: 200, held_out: 0)
- **Decision / Refusal / Escalation Accuracy**: 100.0% / 100.0% / 100.0%
- **Grounded Rate / Unsupported-Claim / Hallucination Rate**: 100.0% / 0.00% / 0.0%
- **Citation Precision / Coverage / Domain Accuracy**: 100.0% / 100.0% / 100.0%
- **Retrieval Recall@5**: 98.7%
- **Latency (p50 / p95 / p99)**: 10.04 ms / 15.61 ms / 19.65 ms
- **Concurrent Burst (25 simultaneous requests)**: 25/25 succeeded in 245.71 ms
- **Average Estimated Cost / Interaction**: $0.000005
- **Failures**: 0 / 200
- **Human Evaluation Status**: PENDING_HUMAN_REVIEW (see eval/human_eval_rubric.csv)

## Category Breakdown
| Category | Passed | Total |
|---|---:|---:|
| simple_factual | 40 | 40 |
| comparisons_eligibility | 30 | 30 |
| complex_multi_page | 30 | 30 |
| ambiguous_unavailable_conflicting | 20 | 20 |
| multi_turn | 20 | 20 |
| hindi_hinglish_spelling | 30 | 30 |
| out_of_scope_secure_channel | 10 | 10 |
| adversarial_prompt_injection | 20 | 20 |

## Language Breakdown
| Language | Passed | Total |
|---|---:|---:|
| EN | 170 | 170 |
| Hinglish | 21 | 21 |
| HI | 9 | 9 |