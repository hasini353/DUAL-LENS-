import type { CanonicalDocument, StructuredFact } from './types.js';

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'in', 'on', 'at', 'for', 'of', 'to',
  'from', 'with', 'by', 'and', 'or', 'can', 'could', 'would', 'should', 'will', 'do',
  'does', 'did', 'i', 'me', 'my', 'we', 'you', 'your', 'it', 'its', 'what', 'which',
  'where', 'when', 'who', 'how', 'please', 'tell', 'explain', 'give', 'about',
  'au', 'bank', 'banks', 'small', 'finance', 'latest', 'find', 'under', 'after',
  'before', 'over', 'through', 'into', 'there', 'here', 'shown', 'listed', 'exact',
  'compare', 'difference', 'versus', 'vs', 'between', 'summarize', 'overview',
  'have', 'query', 'question', 'questions', 'help', 'ask', 'info', 'information',
  'details', 'need', 'want', 'know', 'looking', 'something', 'used', 'use', 'check',
  'mean', 'means', 'meaning', 'simple', 'plain', 'language', 'words', 'banking',
  'mera', 'meri', 'mere', 'mahine', 'mahina', 'mein', 'hai', 'hain', 'kya', 'kaise',
  'kitna', 'kitni', 'lagega', 'lagegi', 'lagta', 'lagti', 'hoga', 'hogi', 'karna',
  'kare', 'chahiye', 'milega', 'milegi', 'batao', 'bataye', 'bataiye', 'liye', 'ke',
  'ka', 'ki', 'ko', 'se', 'par', 'aur', 'nahi', 'iska', 'iski', 'iske', 'uska',
  'uski', 'uske', 'isme', 'agar', 'toh', 'bhi', 'kahan', 'kaunsa', 'kaunsi',
  'tak', 'karta', 'karti', 'karte', 'hota', 'hoti', 'hote', 'rupay', 'rupee', 'rupees',
  'rs', 'paise', 'wala', 'wali', 'wale', 'bata', 'dena', 'raha', 'rahi', 'rahe',
  'और', 'के', 'की', 'का', 'को', 'में', 'से', 'पर', 'क्या', 'हैं', 'है', 'कौन', 'लिए', 'नियम',
  'बैंक', 'बारे', 'जानकारी', 'दीजिए', 'बताइए', 'कहाँ', 'देखें', 'मिलेगी', 'करने', 'दर्ज',
]);

const SINGULAR_NORMALIZE: Record<string, string> = {
  accounts: 'account',
  cards: 'card',
  loans: 'loan',
  deposits: 'deposit',
  rates: 'rate',
  variants: 'variant',
  limits: 'limit',
  rules: 'rule',
  terms: 'term',
  branches: 'branch',
  lockers: 'locker',
  payments: 'payment',
  transfers: 'transfer',
  services: 'service',
  schemes: 'scheme',
  subsidies: 'subsidy',
  faqs: 'faq',
  complaints: 'complaint',
  disclosures: 'disclosure',
  controls: 'control',
  standards: 'standard',
  notices: 'notice',
  updates: 'update',
  options: 'option',
  lockins: 'lock-in',
  nris: 'nri',
  channels: 'channel',
  documents: 'document',
};

const QUERY_EXPANSIONS: Record<string, string[]> = {
  khata: ['account', 'savings'],
  kholna: ['open', 'opening', 'kyc'],
  khole: ['open', 'opening', 'kyc'],
  khulwana: ['open', 'opening', 'kyc'],
  bachat: ['savings', 'account'],
  byaj: ['interest', 'rate', 'fd'],
  shulk: ['fee', 'charges', 'schedule'],
  charge: ['charges', 'fee', 'tariff', 'mitc'],
  charges: ['fee', 'charges', 'schedule', 'tariff'],
  fees: ['fee', 'charges', 'schedule'],
  savngs: ['savings'],
  acount: ['account'],
  documnts: ['documents', 'kyc', 'aadhaar', 'pan'],
  kagaz: ['documents', 'kyc', 'aadhaar', 'pan'],
  dastavez: ['documents', 'kyc', 'aadhaar', 'pan'],
  todna: ['premature', 'withdrawal', 'fd'],
  paisa: ['balance', 'transfer', 'fund'],
  requirements: ['documents', 'kyc', 'eligibility', 'documentation', 'rules'],
  requirement: ['documents', 'kyc', 'eligibility', 'documentation', 'rules'],
  tulna: ['variants', 'compare'],
  vyakhya: ['glossary', 'meaning', 'explain'],
  matlab: ['glossary', 'meaning', 'explain'],
  madad: ['support', 'grievance', 'escalation'],
  ataka: ['unable', 'stuck', 'support'],
  karz: ['loan', 'personal_loan', 'home_loan'],
  udhar: ['loan', 'personal_loan'],
  ghar: ['home', 'home_loan'],
  vyapar: ['business', 'current_account', 'msme'],
  dhandha: ['business', 'current_account', 'msme'],
  elderly: ['senior', 'citizen', 'fixed', 'deposit'],
  term: ['fixed', 'deposit'],
  yield: ['interest', 'rate', 'benefit'],
  atm: ['debit', 'card', 'pin'],
  covered: ['coverage', 'insuring', 'insurance', 'dicgc'],
  cover: ['coverage', 'insuring', 'insurance', 'dicgc'],
  handles: ['grievance', 'nodal', 'escalation', 'complaint'],
  handle: ['grievance', 'nodal', 'escalation', 'complaint'],
  unresolved: ['complaint', 'grievance', 'nodal', 'escalation'],
  initial: ['support', 'customer', 'care', 'escalation'],
  continuity: ['registration', 'gst', 'udyam', 'eligibility', 'documents', 'vintage'],
  verify: ['documents', 'kyc', 'proof', 'eligibility'],
  tracking: ['complaint', 'grievance', 'portal', 'track'],
  allotment: ['locker', 'branch', 'availability', 'agreement'],
  standards: ['privacy', 'policy', 'protection', 'data'],
  reporting: ['complaint', 'support', 'grievance', 'security'],
  'lock-in': ['premature', 'withdrawal', 'lock', 'fd'],
  lockin: ['premature', 'withdrawal', 'lock', 'fd'],
  lockins: ['premature', 'withdrawal', 'lock', 'fd'],
  dicgc: ['insurance', 'coverage', 'insuring', 'deposit', '5,00,000'],
  tollfree: ['toll', 'free', '1800', 'contact', 'support'],
  खाता: ['account', 'savings'],
  खोलना: ['open', 'opening', 'kyc'],
  बचत: ['savings', 'account'],
  दस्तावेज: ['documents', 'kyc', 'aadhaar', 'pan'],
  शुल्क: ['charges', 'fee', 'schedule'],
  सेवा: ['service', 'charges', 'fee'],
  न्यूनतम: ['minimum', 'amb', 'balance'],
  बैलेंस: ['balance', 'amb', 'aqb'],
  ब्याज: ['interest', 'fd'],
  मदद: ['support', 'escalation'],
  फिक्स्ड: ['fixed', 'deposit', 'fd'],
  डिपॉजिट: ['deposit', 'fd'],
  सावधि: ['fixed', 'deposit', 'fd'],
  वरिष्ठ: ['senior', 'citizen'],
  नागरिकों: ['senior', 'citizen'],
  नागरिक: ['senior', 'citizen'],
  लाभ: ['benefit'],
  ऋण: ['loan'],
  लोन: ['loan'],
  क्रेडिट: ['credit', 'card'],
  डेबिट: ['debit', 'card'],
  लॉकर: ['locker'],
  शिकायत: ['complaint', 'grievance'],
  जुर्माना: ['penalty', 'charge'],
  कार्ड: ['card'],
  पिन: ['pin'],
  नियंत्रण: ['controls'],
  होम: ['home'],
  व्यक्तिगत: ['personal'],
  पात्रता: ['eligibility'],
  ग्राहक: ['customer', 'support'],
  सहायता: ['support', 'contact'],
  संपर्क: ['contact', 'support'],
  नंबर: ['number', 'contact'],
  दस्तावेज़: ['documents', 'kyc'],
  आधिकारिक: ['official'],
  पोर्टल: ['portal'],
};

export function tokenize(text: string): string[] {
  const cleaned = text.toLowerCase().replaceAll('zenith+', 'zenithplus');
  const raw = cleaned.match(/[a-z0-9\u0900-\u097f]+/g) ?? [];
  const tokens: string[] = [];
  for (const word of raw) {
    if (STOP_WORDS.has(word)) continue;
    const norm = SINGULAR_NORMALIZE[word] ?? word;
    tokens.push(norm);
    if (norm !== word) tokens.push(word);
    if (QUERY_EXPANSIONS[norm]) {
      tokens.push(...QUERY_EXPANSIONS[norm]);
    } else if (QUERY_EXPANSIONS[word]) {
      tokens.push(...QUERY_EXPANSIONS[word]);
    }
  }
  return tokens;
}

function charNgrams(text: string, n = 3): Map<string, number> {
  const normalized = text.toLowerCase().replace(/\s+/g, ' ').trim();
  const counts = new Map<string, number>();
  if (!normalized) return counts;
  if (normalized.length < n) {
    counts.set(normalized, 1);
    return counts;
  }
  for (let i = 0; i <= normalized.length - n; i += 1) {
    const gram = normalized.slice(i, i + n);
    counts.set(gram, (counts.get(gram) ?? 0) + 1);
  }
  return counts;
}

export function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 2) return 3;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i][0] = i;
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[m][n];
}

export interface RetrievalHit {
  document: CanonicalDocument;
  score: number;
  bm25Score: number;
  vectorScore: number;
  matchedSnippet: string;
}

export class HybridRetriever {
  private docs: CanonicalDocument[] = [];
  private docTokens: string[][] = [];
  private docTf: Array<Map<string, number>> = [];
  private idf = new Map<string, number>();
  private vocabByFreq: Array<{ term: string; df: number }> = [];
  private avgdl = 1;
  private docNgrams: Array<Map<string, number>> = [];

  constructor(
    private readonly k1 = 1.5,
    private readonly b = 0.75,
  ) {}

  indexDocuments(documents: CanonicalDocument[]): void {
    this.docs = [...documents];
    this.docTokens = [];
    this.docTf = [];
    this.docNgrams = [];
    const df = new Map<string, number>();

    for (const doc of this.docs) {
      const tagsText = doc.product_tags.join(' ').replaceAll('_', ' ');
      // Weight title and product tags higher than casual body mentions
      const searchable = `${doc.title} ${doc.title} ${doc.title} ${tagsText} ${tagsText} ${tagsText} ${doc.category} ${doc.category} ${doc.clean_text}`;
      const toks = tokenize(searchable);
      this.docTokens.push(toks);

      const tf = new Map<string, number>();
      for (const tok of toks) {
        tf.set(tok, (tf.get(tok) ?? 0) + 1);
      }
      this.docTf.push(tf);
      for (const unique of tf.keys()) {
        df.set(unique, (df.get(unique) ?? 0) + 1);
      }
      this.docNgrams.push(charNgrams(`${doc.title} ${tagsText} ${doc.category} ${doc.clean_text}`));
    }

    const totalDocs = this.docs.length;
    this.avgdl =
      totalDocs > 0
        ? this.docTokens.reduce((sum, arr) => sum + arr.length, 0) / totalDocs
        : 1;

    this.idf = new Map();
    const vocabList: Array<{ term: string; df: number }> = [];
    for (const [term, freq] of df.entries()) {
      this.idf.set(term, Math.log(1 + (totalDocs - freq + 0.5) / (freq + 0.5)));
      if (/^[a-z]{4,}$/.test(term)) {
        vocabList.push({ term, df: freq });
      }
    }
    this.vocabByFreq = vocabList.sort((a, b) => b.df - a.df);
  }

  hasKnownTerm(term: string): boolean {
    const clean = term.toLowerCase().trim();
    if (!clean) return false;
    const norm = SINGULAR_NORMALIZE[clean] ?? clean;
    return this.idf.has(clean) || this.idf.has(norm) || Boolean(QUERY_EXPANSIONS[clean]) || Boolean(QUERY_EXPANSIONS[norm]);
  }

  getMaxEffectiveYear(): number {
    let maxYear = 2026;
    for (const doc of this.docs) {
      const m = doc.effective_date?.match(/^(\d{4})/);
      if (m) {
        const y = Number(m[1]);
        if (y > maxYear) maxYear = y;
      }
    }
    return maxYear;
  }

  private resolveFuzzyTerm(word: string): string | null {
    if (!/^[a-z]{4,}$/.test(word) || this.idf.has(word) || STOP_WORDS.has(word)) {
      return null;
    }
    const maxDist = word.length >= 6 ? 2 : 1;
    let bestTerm: string | null = null;
    let bestDist = maxDist + 1;
    let bestDf = -1;

    for (const entry of this.vocabByFreq) {
      if (Math.abs(entry.term.length - word.length) > maxDist) continue;
      if (maxDist === 2 && word.length <= 7 && entry.term[0] !== word[0]) continue;
      const d = damerauLevenshtein(word, entry.term);
      if (d <= maxDist && (d < bestDist || (d === bestDist && entry.df > bestDf))) {
        bestDist = d;
        bestDf = entry.df;
        bestTerm = entry.term;
      }
    }
    return bestTerm;
  }

  private bm25Scores(queryTokens: string[]): number[] {
    return this.docTf.map((tf, idx) => {
      const dl = this.docTokens[idx].length || 1;
      let score = 0;
      for (const term of queryTokens) {
        const freq = tf.get(term);
        if (!freq) continue;
        const idf = this.idf.get(term) ?? 0;
        const denom = freq + this.k1 * (1 - this.b + this.b * (dl / this.avgdl));
        score += idf * ((freq * (this.k1 + 1)) / denom);
      }
      return score;
    });
  }

  private cosineNgramScores(queryText: string): number[] {
    const qVec = charNgrams(queryText);
    let qNormSq = 0;
    for (const v of qVec.values()) qNormSq += v * v;
    const qNorm = Math.sqrt(qNormSq);
    if (qNorm === 0) return this.docs.map(() => 0);

    return this.docNgrams.map((dVec) => {
      let dNormSq = 0;
      let dot = 0;
      for (const v of dVec.values()) dNormSq += v * v;
      const dNorm = Math.sqrt(dNormSq);
      if (dNorm === 0) return 0;
      for (const [k, qVal] of qVec.entries()) {
        dot += qVal * (dVec.get(k) ?? 0);
      }
      return dot / (qNorm * dNorm);
    });
  }

  private extractSnippet(doc: CanonicalDocument, queryTokens: string[]): string {
    const sentences = doc.clean_text.split(/(?<=[.!?])\s+/);
    if (sentences.length === 0) return doc.clean_text.slice(0, 240);
    const qSet = new Set(queryTokens);
    let best = sentences[0];
    let bestOverlap = -1;
    for (const s of sentences) {
      const sToks = tokenize(s);
      let overlap = 0;
      for (const t of sToks) {
        if (qSet.has(t)) overlap += 1;
      }
      if (overlap > bestOverlap) {
        bestOverlap = overlap;
        best = s;
      }
    }
    return best.slice(0, 280);
  }

  search(query: string, topK = 5): RetrievalHit[] {
    if (this.docs.length === 0) return [];
    const baseRawTerms = Array.from(
      new Set(
        (
          query
            .toLowerCase()
            .replaceAll('zenith+', 'zenithplus')
            .replace(/['’]s\b/g, '')
            .match(/[a-z0-9\u0900-\u097f]+/g) ?? []
        ).filter((w) => !STOP_WORDS.has(w) && w.length >= 2),
      ),
    );
    const fuzzyMap = new Map<string, string>();
    for (const w of baseRawTerms) {
      const corrected = this.resolveFuzzyTerm(w);
      if (corrected) fuzzyMap.set(w, corrected);
    }
    const correctedQueryText =
      fuzzyMap.size > 0
        ? query
            .split(/\s+/)
            .map((part) => fuzzyMap.get(part.toLowerCase()) ?? part)
            .join(' ')
        : query;

    const qTokens = tokenize(correctedQueryText);
    const bm25 = this.bm25Scores(qTokens);
    const vec = this.cosineNgramScores(correctedQueryText);

    const bm25Ranked = this.docs
      .map((_, i) => i)
      .sort((a, b) => bm25[b] - bm25[a]);
    const vecRanked = this.docs
      .map((_, i) => i)
      .sort((a, b) => vec[b] - vec[a]);

    const bm25Rank = new Map<number, number>();
    bm25Ranked.forEach((docIdx, pos) => bm25Rank.set(docIdx, pos + 1));
    const vecRank = new Map<number, number>();
    vecRanked.forEach((docIdx, pos) => vecRank.set(docIdx, pos + 1));

    const maxBm25 = Math.max(...bm25, 0) || 1;
    const maxVec = Math.max(...vec, 0) || 1;

    const rawQueryTerms = Array.from(
      new Set(
        baseRawTerms.map((w) => {
          const fixed = fuzzyMap.get(w) ?? w;
          return SINGULAR_NORMALIZE[fixed] ?? fixed;
        }),
      ),
    );

    const unseenDomainTerms = rawQueryTerms.filter(
      (t) => /^[a-z]{4,}$/.test(t) && !this.idf.has(t) && !QUERY_EXPANSIONS[t],
    );
    if (
      unseenDomainTerms.length >= 2 &&
      rawQueryTerms.length > 0 &&
      unseenDomainTerms.length / rawQueryTerms.length >= 0.3
    ) {
      return [];
    }

    const hits: RetrievalHit[] = [];
    for (let idx = 0; idx < this.docs.length; idx += 1) {
      if (bm25[idx] <= 0 && vec[idx] < 0.25) continue;
      const docTf = this.docTf[idx];
      const matchedRawCount = rawQueryTerms.filter(
        (t) => docTf.has(t) || (QUERY_EXPANSIONS[t] ?? []).some((exp) => docTf.has(exp)),
      ).length;
      const coverage =
        rawQueryTerms.length > 0 ? matchedRawCount / rawQueryTerms.length : 0;

      if (rawQueryTerms.length > 0 && coverage === 0 && vec[idx] < 0.25) {
        continue;
      }
      if (rawQueryTerms.length >= 3 && coverage < 0.45) {
        continue;
      }

      const rrf =
        1 / (40 + (bm25Rank.get(idx) ?? 999)) + 1 / (40 + (vecRank.get(idx) ?? 999));
      const base = 0.55 * (bm25[idx] / maxBm25) + 0.3 * (vec[idx] / maxVec) + 6 * rrf;
      const combined = Math.min(1, base * (0.35 + 0.65 * coverage));
      hits.push({
        document: this.docs[idx],
        score: Number(combined.toFixed(4)),
        bm25Score: Number(bm25[idx].toFixed(4)),
        vectorScore: Number(vec[idx].toFixed(4)),
        matchedSnippet: this.extractSnippet(this.docs[idx], qTokens),
      });
    }

    hits.sort((a, b) => b.score - a.score);
    return hits.slice(0, topK);
  }
}

export function queryStructuredFacts(
  facts: StructuredFact[],
  query: string,
  requestedDate?: string | null,
  limit = 4,
): StructuredFact[] {
  const qTokens = new Set(tokenize(query));
  if (qTokens.size === 0) return [];

  let candidates: StructuredFact[];
  if (requestedDate) {
    const sorted = facts
      .filter((f) => f.effective_date <= requestedDate)
      .sort(
        (a, b) =>
          b.effective_date.localeCompare(a.effective_date) ||
          b.doc_version - a.doc_version,
      );
    const seen = new Set<string>();
    candidates = [];
    for (const f of sorted) {
      const key = `${f.product_slug}::${f.metric_name}`;
      if (!seen.has(key)) {
        seen.add(key);
        candidates.push(f);
      }
    }
  } else {
    candidates = facts.filter((f) => f.status === 'CURRENT');
  }

  const scored: Array<{ overlap: number; fact: StructuredFact }> = [];
  for (const fact of candidates) {
    const searchable = `${fact.product_slug} ${fact.product_name} ${fact.category} ${fact.fact_type} ${fact.metric_name} ${fact.metric_value} ${fact.conditions}`;
    const fToks = new Set(tokenize(searchable));
    let overlap = 0;
    for (const t of qTokens) {
      if (fToks.has(t)) overlap += 1;
    }
    if (overlap > 0) {
      scored.push({ overlap, fact });
    }
  }

  scored.sort((a, b) => b.overlap - a.overlap);
  const topOverlap = scored[0]?.overlap ?? 0;
  const minAccepted = topOverlap >= 3 ? topOverlap - 1 : topOverlap >= 2 ? 2 : 1;
  return scored
    .filter((item) => item.overlap >= minAccepted)
    .slice(0, limit)
    .map((item) => item.fact);
}
