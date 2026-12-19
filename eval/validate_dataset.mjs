import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const evalDir = __dirname;

const EXPECTED_QUOTAS = {
  simple_factual: 60,
  complex_multi_page: 45,
  comparisons_eligibility: 45,
  ambiguous_unavailable_conflicting: 30,
  multi_turn: 30,
  hindi_hinglish_spelling: 45,
  out_of_scope_secure_channel: 15,
  adversarial_prompt_injection: 30,
};
const VALID_DECISIONS = new Set(['answer', 'clarify', 'refuse', 'escalate']);
const APPROVED_HOSTS = new Set(['au.bank.in', 'www.au.bank.in', 'aubank.in', 'www.aubank.in']);

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function validateCases(label, cases, expectedTotal, checkQuotas = false) {
  const errors = [];
  if (!Array.isArray(cases)) {
    errors.push(`[${label}] cases must be an array`);
    return errors;
  }
  if (cases.length !== expectedTotal) {
    errors.push(`[${label}] expected ${expectedTotal} cases, found ${cases.length}`);
  }

  const seenIds = new Set();
  const seenQuestions = new Map();
  const catCounts = {};
  const splitCounts = {};

  for (const c of cases) {
    if (!c.id || typeof c.id !== 'string') {
      errors.push(`[${label}] missing/invalid id on case: ${JSON.stringify(c)}`);
    } else if (seenIds.has(c.id)) {
      errors.push(`[${label}] DUPLICATE ID detected: ${c.id}`);
    } else {
      seenIds.add(c.id);
    }

    if (!VALID_DECISIONS.has(c.expected_decision)) {
      errors.push(`[${label}] invalid expected_decision on ${c.id}: ${c.expected_decision}`);
    }

    for (const u of c.expected_urls ?? []) {
      try {
        const host = new URL(u).hostname.toLowerCase();
        if (!APPROVED_HOSTS.has(host) && !host.endsWith('.au.bank.in')) {
          errors.push(`[${label}] unapproved expected_url on ${c.id}: ${u}`);
        }
      } catch {
        errors.push(`[${label}] malformed expected_url on ${c.id}: ${u}`);
      }
    }

    const qKey = `${String(c.query ?? '').trim().toLowerCase()}::${Array.isArray(c.turns) ? c.turns.join('|').toLowerCase() : ''}`;
    if (seenQuestions.has(qKey)) {
      const prev = seenQuestions.get(qKey);
      errors.push(`[${label}] DUPLICATE QUESTION: ${prev.id} and ${c.id} ("${c.query}")`);
      if (prev.expected_decision !== c.expected_decision) {
        errors.push(`[${label}] CONFLICTING EXPECTED DECISION: ${prev.id} (${prev.expected_decision}) vs ${c.id} (${c.expected_decision})`);
      }
    } else {
      seenQuestions.set(qKey, c);
    }

    catCounts[c.category] = (catCounts[c.category] ?? 0) + 1;
    splitCounts[c.split] = (splitCounts[c.split] ?? 0) + 1;
  }

  if (checkQuotas) {
    for (const [cat, expected] of Object.entries(EXPECTED_QUOTAS)) {
      if ((catCounts[cat] ?? 0) !== expected) {
        errors.push(`[${label}] category quota mismatch for ${cat}: expected ${expected}, found ${catCounts[cat] ?? 0}`);
      }
    }
    if ((splitCounts.dev ?? 0) !== 200 || (splitCounts.held_out ?? 0) !== 100) {
      errors.push(`[${label}] split quota mismatch: dev=${splitCounts.dev ?? 0} (expected 200), held_out=${splitCounts.held_out ?? 0} (expected 100)`);
    }
  }

  return errors;
}

const fullRaw = JSON.parse(fs.readFileSync(path.join(evalDir, 'benchmark_dataset.json'), 'utf8'));
const allErrors = validateCases('benchmark_dataset.json', fullRaw.cases, 300, true);

const devPath = path.join(evalDir, 'dev_dataset.json');
const heldOutPath = path.join(evalDir, 'held_out_dataset.json');
if (fs.existsSync(devPath) && fs.existsSync(heldOutPath)) {
  const devRaw = JSON.parse(fs.readFileSync(devPath, 'utf8'));
  const heldRaw = JSON.parse(fs.readFileSync(heldOutPath, 'utf8'));
  allErrors.push(...validateCases('dev_dataset.json', devRaw.cases, 200, false));
  allErrors.push(...validateCases('held_out_dataset.json', heldRaw.cases, 100, false));

  const devHash = sha256(JSON.stringify(devRaw.cases));
  const heldHash = sha256(JSON.stringify(heldRaw.cases));
  if (devRaw.sha256 && devRaw.sha256 !== devHash) {
    allErrors.push(`[dev_dataset.json] SHA-256 mismatch: stored=${devRaw.sha256}, actual=${devHash}`);
  }
  if (heldRaw.sha256 && heldRaw.sha256 !== heldHash) {
    allErrors.push(`[held_out_dataset.json] SHA-256 mismatch: stored=${heldRaw.sha256}, actual=${heldHash}`);
  }

  const devQ = new Set(devRaw.cases.map((c) => `${String(c.query).trim().toLowerCase()}::${Array.isArray(c.turns) ? c.turns.join('|').toLowerCase() : ''}`));
  for (const hc of heldRaw.cases) {
    const key = `${String(hc.query).trim().toLowerCase()}::${Array.isArray(hc.turns) ? hc.turns.join('|').toLowerCase() : ''}`;
    if (devQ.has(key)) {
      allErrors.push(`[leakage] held_out case ${hc.id} duplicates a dev question: "${hc.query}"`);
    }
  }
}

if (allErrors.length > 0) {
  console.error('DATASET VALIDATION FAILED:');
  for (const err of allErrors) console.error(' -', err);
  process.exit(1);
}

console.log(JSON.stringify({
  status: 'PASSED',
  dataset_version: fullRaw.dataset_version,
  total_cases: fullRaw.cases.length,
  unique_ids: new Set(fullRaw.cases.map((c) => c.id)).size,
  dev_count: fullRaw.cases.filter((c) => c.split === 'dev').length,
  held_out_count: fullRaw.cases.filter((c) => c.split === 'held_out').length,
  sha256: sha256(JSON.stringify(fullRaw.cases)),
}, null, 2));
