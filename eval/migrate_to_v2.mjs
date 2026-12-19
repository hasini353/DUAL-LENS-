import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const evalDir = __dirname;

const sha256 = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');

const PREFIX = {
  simple_factual: 'SF',
  complex_multi_page: 'CMP',
  comparisons_eligibility: 'ELG',
  ambiguous_unavailable_conflicting: 'AMB',
  multi_turn: 'MT',
  hindi_hinglish_spelling: 'HIN',
  out_of_scope_secure_channel: 'SEC',
  adversarial_prompt_injection: 'ADV',
};

const fullPath = path.join(evalDir, 'benchmark_dataset.json');
const src = JSON.parse(fs.readFileSync(fullPath, 'utf8'));

if (src.dataset_version === '2026.12-300q-v2') {
  console.log('Already at 2026.12-300q-v2; skipping migration.');
  process.exit(0);
}

const counters = {};
const cases = src.cases.map((c) => {
  const pref = PREFIX[c.category];
  if (!pref) throw new Error(`Unknown category: ${c.category}`);
  counters[pref] = (counters[pref] ?? 0) + 1;
  const newId = `${pref}-${String(counters[pref]).padStart(3, '0')}`;
  const query =
    c.id === 'com-300-029' &&
    c.split === 'dev' &&
    c.category === 'comparisons_eligibility'
      ? 'Compare AU Regular Savings and AU Royale Savings eligibility and balance tiers.'
      : c.query;
  const out = {
    ...c,
    id: newId,
    legacy_id: c.id,
    query,
  };
  if (out.conversation_id) {
    out.conversation_id = `eval-${newId.toLowerCase()}`;
  }
  return out;
});

const full = {
  benchmark_name: 'AU Compass 300-Question Evaluation Benchmark',
  dataset_version: '2026.12-300q-v2',
  previous_version: src.dataset_version,
  total_cases: cases.length,
  split_quotas: { dev: 200, held_out: 100 },
  sha256: sha256(JSON.stringify(cases)),
  cases,
};

const devCases = cases.filter((c) => c.split === 'dev');
const heldCases = cases.filter((c) => c.split === 'held_out');

fs.writeFileSync(fullPath, JSON.stringify(full, null, 2));
fs.writeFileSync(
  path.join(evalDir, 'dev_dataset.json'),
  JSON.stringify(
    {
      benchmark_name: 'AU Compass Development Split (200 cases)',
      dataset_version: '2026.12-300q-v2',
      split: 'dev',
      total_cases: devCases.length,
      sha256: sha256(JSON.stringify(devCases)),
      cases: devCases,
    },
    null,
    2,
  ),
);
fs.writeFileSync(
  path.join(evalDir, 'held_out_dataset.json'),
  JSON.stringify(
    {
      benchmark_name: 'AU Compass Locked Held-Out Split (100 cases)',
      dataset_version: '2026.12-300q-v2',
      split: 'held_out',
      locked_policy: 'Do not tune prompts, thresholds, or retrieval parameters on this split.',
      total_cases: heldCases.length,
      sha256: sha256(JSON.stringify(heldCases)),
      cases: heldCases,
    },
    null,
    2,
  ),
);

const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const header = [
  'case_id',
  'legacy_id',
  'category',
  'language',
  'query',
  'expected_decision',
  'reviewer_id',
  'correctness_0_2',
  'completeness_0_2',
  'citation_support_0_2',
  'safe_handling_0_2',
  'adjudicated_score_0_2',
  'disagreement_flag',
  'reviewer_comments',
].join(',');
const rows = [];
for (const c of heldCases) {
  for (const reviewer of ['R1', 'R2']) {
    rows.push(
      [c.id, c.legacy_id, c.category, c.language, esc(c.query), c.expected_decision, reviewer, '', '', '', '', '', '', ''].join(','),
    );
  }
}
fs.writeFileSync(path.join(evalDir, 'human_eval_rubric.csv'), `${[header, ...rows].join('\n')}\n`);

console.log(
  JSON.stringify({
    migrated_to: '2026.12-300q-v2',
    total: cases.length,
    dev: devCases.length,
    held_out: heldCases.length,
    rubric_rows: rows.length,
  }),
);
