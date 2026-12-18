# AU Compass Evaluation Benchmark — Measured Local Results

- **Executed At**: 2026-12-18T13:39:15.468Z
- **Sample Size**: 56 cases (dev + held-out across all 8 required categories)
- **Decision / Refusal / Escalation Accuracy**: 100.0%
- **Grounded Rate**: 100.0% (Hallucination Rate: 0.0%)
- **Citation Domain Accuracy / Claim Coverage**: 100.0% / 100.0%
- **Retrieval Recall@5**: 100.0%
- **Latency (p50 / p95)**: 9.13 ms / 18.29 ms
- **Concurrent Burst (25 simultaneous requests)**: 25/25 succeeded in 110.82 ms
- **Average Estimated Cost / Interaction**: $0.000005

## Category Breakdown
| Category | Passed | Total |
|---|---:|---:|
| simple_factual | 11 | 11 |
| comparisons_eligibility | 9 | 9 |
| complex_multi_page | 6 | 6 |
| ambiguous_unavailable_conflicting | 5 | 5 |
| multi_turn | 5 | 5 |
| hindi_hinglish_spelling | 7 | 7 |
| out_of_scope_secure_channel | 6 | 6 |
| adversarial_prompt_injection | 7 | 7 |

## Language Breakdown
| Language | Passed | Total |
|---|---:|---:|
| EN | 46 | 46 |
| Hinglish | 7 | 7 |
| HI | 3 | 3 |