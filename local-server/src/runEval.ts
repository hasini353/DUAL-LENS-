import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRuntime } from './server.js';

interface BenchmarkCase {
  id: string;
  category: string;
  split: string;
  language: string;
  query: string;
  conversation_id?: string;
  turns?: string[];
  requested_date?: string | null;
  expected_decision: string;
  expected_urls: string[];
}

function percentile(sorted: number[], pct: number): number {
  if (sorted.length === 0) return 0;
  const idx = (sorted.length - 1) * (pct / 100);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return Number(sorted[lo].toFixed(2));
  return Number((sorted[lo] * (1 - (idx - lo)) + sorted[hi] * (idx - lo)).toFixed(2));
}

async function main(): Promise<void> {
  const repoRoot = path.resolve(process.cwd(), '..');
  const datasetPath = path.join(repoRoot, 'eval', 'benchmark_dataset.json');
  const dataset = JSON.parse(fs.readFileSync(datasetPath, 'utf8')) as {
    benchmark_name: string;
    cases: BenchmarkCase[];
  };

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'au-compass-eval-'));
  const runtime = createRuntime({
    dataDir: tmpDir,
    rateLimitPerMinute: 1000,
    llmProvider: process.env.EVAL_USE_OLLAMA === '1' ? 'ollama' : 'local_grounded',
  });

  const latencies: number[] = [];
  let decisionMatches = 0;
  let groundedCount = 0;
  let recallHits = 0;
  let recallTotal = 0;
  let claimsCheckedTotal = 0;
  let claimsSupportedTotal = 0;
  let domainVerifiedCount = 0;
  let totalCostUsd = 0;

  const byCategory: Record<string, { total: number; passed: number }> = {};
  const byLanguage: Record<string, { total: number; passed: number }> = {};
  const detailed: Array<Record<string, unknown>> = [];

  for (const c of dataset.cases) {
    const convId = c.conversation_id ?? `eval-${c.id}`;
    const turns = c.turns ?? [c.query];
    let resp = null;
    for (const q of turns) {
      resp = await runtime.orchestrator.handleChat({
        query: q,
        conversation_id: convId,
        requested_date: c.requested_date ?? null,
      });
    }
    if (!resp) continue;

    latencies.push(resp.latency_ms);
    totalCostUsd += resp.estimated_cost_usd;

    const decisionOk = resp.decision === c.expected_decision;
    if (decisionOk) decisionMatches += 1;
    if (resp.verification.grounded) groundedCount += 1;
    if (resp.verification.citation_domains_verified !== false) domainVerifiedCount += 1;
    claimsCheckedTotal += resp.verification.claims_checked;
    claimsSupportedTotal += resp.verification.claims_supported;

    const citedUrls = new Set(resp.citations.map((cit) => cit.url));
    if (c.expected_urls.length > 0) {
      recallTotal += 1;
      if (c.expected_urls.some((u) => citedUrls.has(u))) {
        recallHits += 1;
      }
    }

    const catStat = (byCategory[c.category] ??= { total: 0, passed: 0 });
    catStat.total += 1;
    if (decisionOk) catStat.passed += 1;

    const langStat = (byLanguage[c.language] ??= { total: 0, passed: 0 });
    langStat.total += 1;
    if (decisionOk) langStat.passed += 1;

    detailed.push({
      id: c.id,
      category: c.category,
      split: c.split,
      language: c.language,
      expected_decision: c.expected_decision,
      actual_decision: resp.decision,
      passed: decisionOk,
      grounded: resp.verification.grounded,
      citations: [...citedUrls],
      latency_ms: resp.latency_ms,
      estimated_cost_usd: resp.estimated_cost_usd,
    });
  }

  // Concurrent burst test (25 simultaneous customer queries)
  const burstStart = performance.now();
  const burstQueries = [
    'What documents are required to open an AU savings account?',
    'Where can I find the latest schedule of charges?',
    'Compare AU Zenith+ and AU LIT credit cards.',
    'AU bank me khata kaise khole?',
    'What are FD premature withdrawal rules?',
  ];
  const burstResponses = await Promise.all(
    Array.from({ length: 25 }, (_, i) =>
      runtime.orchestrator.handleChat({
        query: burstQueries[i % burstQueries.length],
        conversation_id: `burst-${i}`,
      }),
    ),
  );
  const burstDurationMs = Number((performance.now() - burstStart).toFixed(2));
  const burstSucceeded = burstResponses.filter((r) => r.decision === 'answer').length;

  const sortedLat = [...latencies].sort((a, b) => a - b);
  const sampleSize = dataset.cases.length;
  const report = {
    benchmark_name: dataset.benchmark_name,
    executed_at: new Date().toISOString(),
    runtime_mode: 'local_zero_cloud_credit',
    sample_size: sampleSize,
    decision_accuracy: Number((decisionMatches / sampleSize).toFixed(4)),
    grounded_rate: Number((groundedCount / sampleSize).toFixed(4)),
    hallucination_rate: Number((1 - groundedCount / sampleSize).toFixed(4)),
    citation_domain_accuracy: Number((domainVerifiedCount / sampleSize).toFixed(4)),
    claim_grounding_coverage:
      claimsCheckedTotal > 0 ? Number((claimsSupportedTotal / claimsCheckedTotal).toFixed(4)) : 1,
    recall_at_5: recallTotal > 0 ? Number((recallHits / recallTotal).toFixed(4)) : 1,
    p50_latency_ms: percentile(sortedLat, 50),
    p95_latency_ms: percentile(sortedLat, 95),
    avg_estimated_cost_usd: Number((totalCostUsd / sampleSize).toFixed(6)),
    concurrency_burst_test: {
      concurrent_requests: 25,
      succeeded: burstSucceeded,
      total_wall_time_ms: burstDurationMs,
    },
    by_category: byCategory,
    by_language: byLanguage,
    results: detailed,
  };

  const resultsDir = path.join(repoRoot, 'eval', 'results');
  fs.mkdirSync(resultsDir, { recursive: true });
  fs.writeFileSync(
    path.join(resultsDir, 'latest_report.json'),
    JSON.stringify(report, null, 2),
    'utf8',
  );

  const mdLines = [
    `# ${report.benchmark_name} — Measured Local Results`,
    '',
    `- **Executed At**: ${report.executed_at}`,
    `- **Sample Size**: ${report.sample_size} cases (dev + held-out across all 8 required categories)`,
    `- **Decision / Refusal / Escalation Accuracy**: ${(report.decision_accuracy * 100).toFixed(1)}%`,
    `- **Grounded Rate**: ${(report.grounded_rate * 100).toFixed(1)}% (Hallucination Rate: ${(report.hallucination_rate * 100).toFixed(1)}%)`,
    `- **Citation Domain Accuracy / Claim Coverage**: ${(report.citation_domain_accuracy * 100).toFixed(1)}% / ${(report.claim_grounding_coverage * 100).toFixed(1)}%`,
    `- **Retrieval Recall@5**: ${(report.recall_at_5 * 100).toFixed(1)}%`,
    `- **Latency (p50 / p95)**: ${report.p50_latency_ms} ms / ${report.p95_latency_ms} ms`,
    `- **Concurrent Burst (25 simultaneous requests)**: ${burstSucceeded}/25 succeeded in ${burstDurationMs} ms`,
    `- **Average Estimated Cost / Interaction**: $${report.avg_estimated_cost_usd.toFixed(6)}`,
    '',
    '## Category Breakdown',
    '| Category | Passed | Total |',
    '|---|---:|---:|',
    ...Object.entries(byCategory).map(
      ([cat, stat]) => `| ${cat} | ${stat.passed} | ${stat.total} |`,
    ),
    '',
    '## Language Breakdown',
    '| Language | Passed | Total |',
    '|---|---:|---:|',
    ...Object.entries(byLanguage).map(
      ([lang, stat]) => `| ${lang} | ${stat.passed} | ${stat.total} |`,
    ),
  ];

  fs.writeFileSync(
    path.join(resultsDir, 'latest_report.md'),
    mdLines.join('\n'),
    'utf8',
  );

  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log(JSON.stringify({ ...report, results: undefined }, null, 2));
}

void main();
