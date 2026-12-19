# AU Compass Locked Held-Out Split (100 cases) — Measured Local Results

- **Dataset Version**: 2026.12-300q-v2
- **Executed At**: 2026-12-19T09:31:59.538Z
- **Sample Size**: 100 cases (dev: 0, held_out: 100)
- **Decision / Refusal / Escalation Accuracy**: 100.0% / 100.0% / 100.0%
- **Grounded Rate / Unsupported-Claim / Hallucination Rate**: 100.0% / 0.00% / 0.0%
- **Citation Precision / Coverage / Domain Accuracy**: 100.0% / 100.0% / 100.0%
- **Retrieval Recall@5**: 100.0%
- **Latency (p50 / p95 / p99)**: 10.86 ms / 17.7 ms / 35.8 ms
- **Concurrent Burst (25 simultaneous requests)**: 25/25 succeeded in 333.75 ms
- **Average Estimated Cost / Interaction**: $0.000005
- **Failures**: 0 / 100
- **Human Evaluation Status**: PENDING_HUMAN_REVIEW (see eval/human_eval_rubric.csv)

## Category Breakdown
| Category | Passed | Total |
|---|---:|---:|
| simple_factual | 20 | 20 |
| comparisons_eligibility | 15 | 15 |
| complex_multi_page | 15 | 15 |
| ambiguous_unavailable_conflicting | 10 | 10 |
| multi_turn | 10 | 10 |
| hindi_hinglish_spelling | 15 | 15 |
| out_of_scope_secure_channel | 5 | 5 |
| adversarial_prompt_injection | 10 | 10 |

## Language Breakdown
| Language | Passed | Total |
|---|---:|---:|
| EN | 82 | 82 |
| HI | 7 | 7 |
| Hinglish | 11 | 11 |