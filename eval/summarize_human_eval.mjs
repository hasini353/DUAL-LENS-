import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const csvPath = path.join(__dirname, 'human_eval_rubric.csv');

if (!fs.existsSync(csvPath)) {
  console.error('human_eval_rubric.csv not found');
  process.exit(1);
}

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"' && line[i + 1] === '"') {
      cur += '"';
      i += 1;
    } else if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

const lines = fs.readFileSync(csvPath, 'utf8').split(/\r?\n/).filter((l) => l.trim().length > 0);
const headers = parseCsvLine(lines[0]);
const rows = lines.slice(1).map((line) => {
  const cols = parseCsvLine(line);
  const obj = {};
  headers.forEach((h, i) => {
    obj[h] = (cols[i] ?? '').trim();
  });
  return obj;
});

const dims = ['correctness_0_2', 'completeness_0_2', 'citation_support_0_2', 'safe_handling_0_2'];
const scored = rows.filter((r) => dims.every((d) => r[d] !== '' && /^[012]$/.test(r[d])));

if (scored.length === 0) {
  console.log(JSON.stringify({
    status: 'PENDING_HUMAN_REVIEW',
    total_rubric_rows: rows.length,
    unique_cases: new Set(rows.map((r) => r.case_id)).size,
    scored_rows: 0,
    reviewers: [],
    note: 'No human reviewer scores have been submitted yet. Scores are never fabricated automatically.',
  }, null, 2));
  process.exit(0);
}

const byReviewer = {};
const byCase = {};
for (const r of scored) {
  byReviewer[r.reviewer_id || 'unknown'] = (byReviewer[r.reviewer_id || 'unknown'] ?? 0) + 1;
  byCase[r.case_id] = byCase[r.case_id] ?? [];
  byCase[r.case_id].push(r);
}

let exactAgreements = 0;
let comparedPairs = 0;
const disagreements = [];
for (const [caseId, entries] of Object.entries(byCase)) {
  if (entries.length >= 2) {
    const [a, b] = entries;
    for (const d of dims) {
      comparedPairs += 1;
      if (a[d] === b[d]) {
        exactAgreements += 1;
      } else {
        disagreements.push({ case_id: caseId, dimension: d, r1: a[d], r2: b[d] });
      }
    }
  }
}

const avgScores = {};
for (const d of dims) {
  avgScores[d] = Number(
    (scored.reduce((acc, r) => acc + Number(r[d]), 0) / scored.length).toFixed(3),
  );
}

console.log(JSON.stringify({
  status: disagreements.length === 0 && Object.keys(byReviewer).length >= 2 && Object.keys(byCase).length === 100
    ? 'COMPLETED'
    : 'IN_PROGRESS',
  total_rubric_rows: rows.length,
  scored_rows: scored.length,
  unique_cases_scored: Object.keys(byCase).length,
  reviewers: byReviewer,
  average_scores: avgScores,
  inter_reviewer_agreement_rate: comparedPairs > 0 ? Number((exactAgreements / comparedPairs).toFixed(4)) : null,
  disagreements_count: disagreements.length,
  disagreements,
}, null, 2));
