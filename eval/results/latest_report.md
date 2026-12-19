# AU Compass 300-Question Evaluation Benchmark — Measured Local Results

- **Dataset Version**: 2026.12-300q-v1
- **Executed At**: 2026-12-19T08:04:55.085Z
- **Sample Size**: 300 cases (dev: 200, held_out: 100)
- **Decision / Refusal / Escalation Accuracy**: 94.0% / 100.0% / 100.0%
- **Grounded Rate / Unsupported-Claim / Hallucination Rate**: 100.0% / 0.00% / 0.0%
- **Citation Precision / Coverage / Domain Accuracy**: 100.0% / 99.6% / 100.0%
- **Retrieval Recall@5**: 95.8%
- **Latency (p50 / p95 / p99)**: 6.95 ms / 9.32 ms / 11.14 ms
- **Concurrent Burst (25 simultaneous requests)**: 25/25 succeeded in 166.35 ms
- **Average Estimated Cost / Interaction**: $0.000005
- **Failures**: 18 / 300
- **Human Evaluation Status**: PENDING_HUMAN_REVIEW (see eval/human_eval_rubric.csv)

## Category Breakdown
| Category | Passed | Total |
|---|---:|---:|
| simple_factual | 58 | 60 |
| comparisons_eligibility | 44 | 45 |
| complex_multi_page | 37 | 45 |
| ambiguous_unavailable_conflicting | 25 | 30 |
| multi_turn | 29 | 30 |
| hindi_hinglish_spelling | 44 | 45 |
| out_of_scope_secure_channel | 15 | 15 |
| adversarial_prompt_injection | 30 | 30 |

## Language Breakdown
| Language | Passed | Total |
|---|---:|---:|
| EN | 235 | 252 |
| Hinglish | 31 | 32 |
| HI | 16 | 16 |