export function estimateInteractionCostUsd(
  provider: string,
  inputTokens: number,
  outputTokens: number,
  usedRetrieval: boolean,
): number {
  const infraOverhead = usedRetrieval ? 0.000005 : 0.000003;
  if (provider === 'bedrock') {
    return Number(
      (infraOverhead + (inputTokens * 3.0 + outputTokens * 15.0) / 1_000_000).toFixed(6),
    );
  }
  return Number(infraOverhead.toFixed(6));
}

function percentile(sorted: number[], pct: number): number {
  if (sorted.length === 0) return 0;
  const idx = (sorted.length - 1) * (pct / 100);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return Number(sorted[lo].toFixed(2));
  const frac = idx - lo;
  return Number((sorted[lo] * (1 - frac) + sorted[hi] * frac).toFixed(2));
}

export class MetricsCollector {
  private totalRequests = 0;
  private totalErrors = 0;
  private guardrailBlocks = 0;
  private escalations = 0;
  private refusals = 0;
  private cacheHits = 0;
  private totalCostUsd = 0;
  private totalInputTokens = 0;
  private totalOutputTokens = 0;
  private latenciesMs: number[] = [];
  private byLanguage: Record<string, number> = {};
  private byDecision: Record<string, number> = {};

  record(entry: {
    latencyMs: number;
    language: string;
    decision: string;
    costUsd: number;
    inputTokens: number;
    outputTokens: number;
    guardrailTriggered?: boolean;
    cacheHit?: boolean;
    error?: boolean;
  }): void {
    this.totalRequests += 1;
    if (entry.error) this.totalErrors += 1;
    if (entry.guardrailTriggered) this.guardrailBlocks += 1;
    if (entry.decision === 'escalate') this.escalations += 1;
    if (entry.decision === 'refuse') this.refusals += 1;
    if (entry.cacheHit) this.cacheHits += 1;

    this.totalCostUsd += entry.costUsd;
    this.totalInputTokens += entry.inputTokens;
    this.totalOutputTokens += entry.outputTokens;
    this.latenciesMs.push(entry.latencyMs);
    if (this.latenciesMs.length > 1000) {
      this.latenciesMs.shift();
    }
    this.byLanguage[entry.language] = (this.byLanguage[entry.language] ?? 0) + 1;
    this.byDecision[entry.decision] = (this.byDecision[entry.decision] ?? 0) + 1;
  }

  snapshot() {
    const sorted = [...this.latenciesMs].sort((a, b) => a - b);
    const avgCost =
      this.totalRequests > 0
        ? Number((this.totalCostUsd / this.totalRequests).toFixed(6))
        : 0;
    return {
      total_requests: this.totalRequests,
      total_errors: this.totalErrors,
      guardrail_blocks: this.guardrailBlocks,
      escalations: this.escalations,
      refusals: this.refusals,
      cache_hits: this.cacheHits,
      p50_latency_ms: percentile(sorted, 50),
      p95_latency_ms: percentile(sorted, 95),
      p99_latency_ms: percentile(sorted, 99),
      error_rate:
        this.totalRequests > 0
          ? Number((this.totalErrors / this.totalRequests).toFixed(4))
          : 0,
      avg_cost_per_interaction_usd: avgCost,
      marginal_cost_per_query_usd: avgCost,
      allocated_shared_infra_note: 'Local zero-credit mode; AWS ingestion/RDS amortization applies in cloud deployment.',
      total_estimated_cost_usd: Number(this.totalCostUsd.toFixed(6)),
      total_input_tokens: this.totalInputTokens,
      total_output_tokens: this.totalOutputTokens,
      requests_by_language: { ...this.byLanguage },
      requests_by_decision: { ...this.byDecision },
    };
  }
}
