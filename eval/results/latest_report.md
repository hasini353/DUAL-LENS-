# AU Compass 300-Question Evaluation Benchmark — Measured Local Results

- **Dataset Version**: 2026.12-300q-v2
- **Executed At**: 2026-12-19T09:32:02.644Z
- **Sample Size**: 300 cases (dev: 200, held_out: 100)
- **Decision / Refusal / Escalation Accuracy**: 100.0% / 100.0% / 100.0%
- **Grounded Rate / Unsupported-Claim / Hallucination Rate**: 100.0% / 0.00% / 0.0%
- **Citation Precision / Coverage / Domain Accuracy**: 100.0% / 100.0% / 100.0%
- **Retrieval Recall@5**: 99.2%
- **Latency (p50 / p95 / p99)**: 8.75 ms / 13.6 ms / 17.11 ms
- **Concurrent Burst (25 simultaneous requests)**: 25/25 succeeded in 222.67 ms
- **Average Estimated Cost / Interaction**: $0.000005
- **Failures**: 0 / 300
- **Human Evaluation Status**: PENDING_HUMAN_REVIEW (see eval/human_eval_rubric.csv)

## Category Breakdown
| Category | Passed | Total |
|---|---:|---:|
| simple_factual | 60 | 60 |
| comparisons_eligibility | 45 | 45 |
| complex_multi_page | 45 | 45 |
| ambiguous_unavailable_conflicting | 30 | 30 |
| multi_turn | 30 | 30 |
| hindi_hinglish_spelling | 45 | 45 |
| out_of_scope_secure_channel | 15 | 15 |
| adversarial_prompt_injection | 30 | 30 |

## Language Breakdown
| Language | Passed | Total |
|---|---:|---:|
| EN | 252 | 252 |
| Hinglish | 32 | 32 |
| HI | 16 | 16 |