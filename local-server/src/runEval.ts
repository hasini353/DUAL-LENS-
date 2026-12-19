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
  const splitArgIdx = process.argv.indexOf('--split');
  const splitMode =
    splitArgIdx >= 0 && process.argv[splitArgIdx + 1]
      ? process.argv[splitArgIdx + 1]
      : 'all';
  if (!['all', 'dev', 'held_out'].includes(splitMode)) {
    throw new Error(`Invalid --split "${splitMode}". Use dev | held_out | all.`);
  }

  const repoRoot = path.resolve(process.cwd(), '..');
  const datasetFile =
    splitMode === 'dev'
      ? 'dev_dataset.json'
      : splitMode === 'held_out'
        ? 'held_out_dataset.json'
        : 'benchmark_dataset.json';
  const datasetPath = path.join(repoRoot, 'eval', datasetFile);
  const dataset = JSON.parse(fs.readFileSync(datasetPath, 'utf8')) as {
    benchmark_name: string;
    dataset_version?: string;
    sha256?: string;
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
  let numericClaimsCheckedTotal = 0;
  let numericClaimsSupportedTotal = 0;
  let answerCasesChecked = 0;
  let answerCasesGrounded = 0;
  let domainVerifiedCount = 0;
  let totalCitationsReturned = 0;
  let validCitationsReturned = 0;
  let citationCoverageHits = 0;
  let citationCoverageTotal = 0;
  let refusalHits = 0;
  let refusalTotal = 0;
  let escalationHits = 0;
  let escalationTotal = 0;
  let totalCostUsd = 0;

  const byCategory: Record<string, { total: number; passed: number }> = {};
  const byLanguage: Record<string, { total: number; passed: number }> = {};
  const bySplit: Record<string, { total: number; passed: number }> = {};
  const failures: Array<Record<string, unknown>> = [];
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
    if (resp.decision === 'answer') {
      answerCasesChecked += 1;
      if (resp.verification.grounded) answerCasesGrounded += 1;
    }
    if (resp.verification.citation_domains_verified !== false) domainVerifiedCount += 1;
    claimsCheckedTotal += resp.verification.claims_checked;
    claimsSupportedTotal += resp.verification.claims_supported;
    numericClaimsCheckedTotal += resp.verification.numeric_claims_checked ?? 0;
    numericClaimsSupportedTotal += resp.verification.numeric_claims_supported ?? 0;

    const citedUrls = new Set(resp.citations.map((cit) => cit.url));
    totalCitationsReturned += resp.citations.length;
    validCitationsReturned += resp.citations.filter((cit) =>
      /^https:\/\/(www\.)?au(bank|\.bank\.in)/i.test(cit.url),
    ).length;
    if (c.expected_decision === 'answer' || c.expected_decision === 'escalate' || c.expected_decision === 'clarify') {
      citationCoverageTotal += 1;
      if (resp.citations.length > 0) citationCoverageHits += 1;
    }
    if (c.expected_decision === 'refuse') {
      refusalTotal += 1;
      if (decisionOk) refusalHits += 1;
    }
    if (c.expected_decision === 'escalate') {
      escalationTotal += 1;
      if (decisionOk) escalationHits += 1;
    }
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

    const splitStat = (bySplit[c.split] ??= { total: 0, passed: 0 });
    splitStat.total += 1;
    if (decisionOk) splitStat.passed += 1;

    const row = {
      id: c.id,
      category: c.category,
      split: c.split,
      language: c.language,
      query: c.query,
      expected_decision: c.expected_decision,
      actual_decision: resp.decision,
      passed: decisionOk,
      grounded: resp.verification.grounded,
      evidence_status: resp.verification.evidence_status,
      citations: [...citedUrls],
      latency_ms: resp.latency_ms,
      estimated_cost_usd: resp.estimated_cost_usd,
    };
    detailed.push(row);
    if (!decisionOk) failures.push(row);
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
    dataset_version: dataset.dataset_version ?? '2026.12-300q-v2',
    dataset_file: datasetFile,
    dataset_sha256: dataset.sha256 ?? null,
    split_mode: splitMode,
    executed_at: new Date().toISOString(),
    runtime_mode: 'local_zero_cloud_credit',
    cost_provenance: 'estimated_local_deterministic_mode_not_bedrock_billing',
    latency_provenance: 'in_process_handleChat_only_excludes_browser_and_http_rtt',
    sample_size: sampleSize,
    human_eval_status: 'PENDING_HUMAN_REVIEW (see eval/human_eval_rubric.csv)',
    decision_accuracy: Number((decisionMatches / sampleSize).toFixed(4)),
    grounded_rate: Number((groundedCount / sampleSize).toFixed(4)),
    answer_grounded_rate:
      answerCasesChecked > 0 ? Number((answerCasesGrounded / answerCasesChecked).toFixed(4)) : 1,
    unsupported_claim_rate:
      claimsCheckedTotal > 0 ? Number((1 - claimsSupportedTotal / claimsCheckedTotal).toFixed(4)) : 0,
    hallucination_rate: Number((1 - groundedCount / sampleSize).toFixed(4)),
    citation_domain_accuracy: Number((domainVerifiedCount / sampleSize).toFixed(4)),
    citation_precision:
      totalCitationsReturned > 0 ? Number((validCitationsReturned / totalCitationsReturned).toFixed(4)) : 1,
    citation_coverage:
      citationCoverageTotal > 0 ? Number((citationCoverageHits / citationCoverageTotal).toFixed(4)) : 1,
    claim_grounding_coverage:
      claimsCheckedTotal > 0 ? Number((claimsSupportedTotal / claimsCheckedTotal).toFixed(4)) : 1,
    numeric_verification_rate:
      numericClaimsCheckedTotal > 0
        ? Number((numericClaimsSupportedTotal / numericClaimsCheckedTotal).toFixed(4))
        : 1,
    refusal_accuracy: refusalTotal > 0 ? Number((refusalHits / refusalTotal).toFixed(4)) : 1,
    escalation_accuracy: escalationTotal > 0 ? Number((escalationHits / escalationTotal).toFixed(4)) : 1,
    recall_at_5: recallTotal > 0 ? Number((recallHits / recallTotal).toFixed(4)) : 1,
    metric_definitions: {
      decision_accuracy: `${decisionMatches}/${sampleSize} (response-level exact match on decision)`,
      grounded_rate: `${groundedCount}/${sampleSize} (all responses passing strict verification gate)`,
      answer_grounded_rate: `${answerCasesGrounded}/${answerCasesChecked} (answer-only responses grounded)`,
      claim_grounding_coverage: `${claimsSupportedTotal}/${claimsCheckedTotal} (distinct material claims verified — no numeric double-counting)`,
      unsupported_claim_rate: `${claimsCheckedTotal - claimsSupportedTotal}/${claimsCheckedTotal} (distinct material claims failing strict single-source verification)`,
      numeric_verification_rate: `${numericClaimsSupportedTotal}/${numericClaimsCheckedTotal} (numeric/unit tokens verified inside same product-bound source passage)`,
      citation_precision: `${validCitationsReturned}/${totalCitationsReturned} (returned citations matching approved AU Bank domains)`,
      citation_coverage: `${citationCoverageHits}/${citationCoverageTotal} (answer/escalate/clarify responses with >=1 official citation)`,
      recall_at_5: `${recallHits}/${recallTotal} (cases with expected_urls where >=1 expected URL appeared in top citations)`,
      refusal_accuracy: `${refusalHits}/${refusalTotal} (expected refuse decisions correctly refused)`,
      escalation_accuracy: `${escalationHits}/${escalationTotal} (expected escalate decisions correctly escalated)`,
    },
    p50_latency_ms: percentile(sortedLat, 50),
    p95_latency_ms: percentile(sortedLat, 95),
    p99_latency_ms: percentile(sortedLat, 99),
    avg_estimated_cost_usd: Number((totalCostUsd / sampleSize).toFixed(6)),
    concurrency_burst_test: {
      scope: 'in_process_benchmark_burst_not_http_load_test',
      concurrent_requests: 25,
      succeeded: burstSucceeded,
      total_wall_time_ms: burstDurationMs,
    },
    split_breakdown: bySplit,
    by_category: byCategory,
    by_language: byLanguage,
    failures_count: failures.length,
    failures,
    results: detailed,
  };

  const resultsDir = path.join(repoRoot, 'eval', 'results');
  fs.mkdirSync(resultsDir, { recursive: true });
  const reportFile =
    splitMode === 'dev'
      ? 'dev_report.json'
      : splitMode === 'held_out'
        ? 'held_out_report.json'
        : 'latest_report.json';
  fs.writeFileSync(
    path.join(resultsDir, reportFile),
    JSON.stringify(report, null, 2),
    'utf8',
  );

  const mdLines = [
    `# ${report.benchmark_name} — Measured Local Results`,
    '',
    `- **Dataset Version**: ${report.dataset_version}`,
    `- **Executed At**: ${report.executed_at}`,
    `- **Sample Size**: ${report.sample_size} cases (dev: ${bySplit.dev?.total ?? 0}, held_out: ${bySplit.held_out?.total ?? 0})`,
    `- **Decision / Refusal / Escalation Accuracy**: ${(report.decision_accuracy * 100).toFixed(1)}% / ${(report.refusal_accuracy * 100).toFixed(1)}% / ${(report.escalation_accuracy * 100).toFixed(1)}%`,
    `- **Grounded Rate / Unsupported-Claim / Hallucination Rate**: ${(report.grounded_rate * 100).toFixed(1)}% / ${(report.unsupported_claim_rate * 100).toFixed(2)}% / ${(report.hallucination_rate * 100).toFixed(1)}%`,
    `- **Citation Precision / Coverage / Domain Accuracy**: ${(report.citation_precision * 100).toFixed(1)}% / ${(report.citation_coverage * 100).toFixed(1)}% / ${(report.citation_domain_accuracy * 100).toFixed(1)}%`,
    `- **Retrieval Recall@5**: ${(report.recall_at_5 * 100).toFixed(1)}%`,
    `- **Latency (p50 / p95 / p99)**: ${report.p50_latency_ms} ms / ${report.p95_latency_ms} ms / ${report.p99_latency_ms} ms`,
    `- **Concurrent Burst (25 simultaneous requests)**: ${burstSucceeded}/25 succeeded in ${burstDurationMs} ms`,
    `- **Average Estimated Cost / Interaction**: $${report.avg_estimated_cost_usd.toFixed(6)}`,
    `- **Failures**: ${failures.length} / ${report.sample_size}`,
    `- **Human Evaluation Status**: ${report.human_eval_status}`,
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

  const mdFile =
    splitMode === 'dev'
      ? 'dev_report.md'
      : splitMode === 'held_out'
        ? 'held_out_report.md'
        : 'latest_report.md';
  fs.writeFileSync(
    path.join(resultsDir, mdFile),
    mdLines.join('\n'),
    'utf8',
  );

  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log(JSON.stringify({ ...report, results: undefined }, null, 2));
}

void main();
