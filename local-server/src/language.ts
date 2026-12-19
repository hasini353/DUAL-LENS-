import type { SupportedLanguage } from './types.js';

const DEVANAGARI_RE = /[\u0900-\u097F]/;

const HINGLISH_MARKERS = new Set([
  'kya', 'hai', 'hain', 'kaise', 'kholna', 'khulwana', 'khata', 'bachat',
  'kitna', 'kitni', 'chahiye', 'nahi', 'mera', 'meri', 'mere', 'byaj',
  'todna', 'dastavez', 'kagaz', 'batao', 'bataye', 'bataiye', 'karna',
  'kare', 'milega', 'lagta', 'lagti', 'ke', 'liye', 'mein', 'me', 'par',
  'se', 'aur', 'uska', 'uski', 'iska', 'iski', 'madad', 'atka', 'paisa',
  'rupay', 'shulk', 'samjhao', 'samjhaiye', 'kaunsa', 'kaunsi', 'khole',
  'kahan', 'dekhein',
]);

const TYPO_CORRECTIONS: Record<string, string> = {
  savngs: 'savings',
  saivngs: 'savings',
  savigs: 'savings',
  saving: 'savings',
  acount: 'account',
  accont: 'account',
  accunt: 'account',
  acnt: 'account',
  currnt: 'current',
  curent: 'current',
  documnts: 'documents',
  documnt: 'documents',
  documetns: 'documents',
  documnets: 'documents',
  docments: 'documents',
  balnce: 'balance',
  balanc: 'balance',
  balanse: 'balance',
  balence: 'balance',
  minimun: 'minimum',
  minmum: 'minimum',
  minumum: 'minimum',
  chargse: 'charges',
  chrges: 'charges',
  chargs: 'charges',
  charj: 'charges',
  withdrwl: 'withdrawal',
  withdrawl: 'withdrawal',
  withdrwal: 'withdrawal',
  prematurely: 'premature',
  prematur: 'premature',
  primature: 'premature',
  intrest: 'interest',
  interst: 'interest',
  interset: 'interest',
  credt: 'credit',
  credti: 'credit',
  depost: 'deposit',
  deposite: 'deposit',
  depoist: 'deposit',
  diposit: 'deposit',
  eligiblity: 'eligibility',
  eligibilty: 'eligibility',
  eligibity: 'eligibility',
  persnal: 'personal',
  personl: 'personal',
  complant: 'complaint',
  complint: 'complaint',
  trasfer: 'transfer',
  transfr: 'transfer',
  zenithplus: 'zenith+',
  aadhar: 'aadhaar',
  adhar: 'aadhaar',
  adhaar: 'aadhaar',
  dastavej: 'dastavez',
  biyaaj: 'byaj',
  vyaj: 'byaj',
  kyc: 'kyc',
  neft: 'neft',
  rtgs: 'rtgs',
  imps: 'imps',
  vkyc: 'vkyc',
  dicgc: 'dicgc',
};

const HINGLISH_GLOSS: Record<string, string> = {
  khata: 'savings account',
  kholna: 'open',
  khulwana: 'open',
  khole: 'open',
  bachat: 'savings',
  byaj: 'interest rate',
  dastavez: 'documents kyc',
  kagaz: 'documents kyc',
  shulk: 'charges fees',
  todna: 'premature withdrawal',
  paisa: 'balance money',
  madad: 'support help',
  atka: 'unable stuck',
  tulna: 'compare',
  kaunsa: 'which',
  samjhao: 'explain',
  samjhaiye: 'explain',
  karz: 'loan',
  udhar: 'loan',
  ghar: 'home',
  vyapar: 'business current account',
  dhandha: 'business current account',
  elderly: 'senior citizen',
  term: 'fixed deposit',
  yield: 'interest rate',
  खाता: 'savings account',
  खोलना: 'open',
  बचत: 'savings account',
  दस्तावेज: 'documents kyc',
  शुल्क: 'charges fees',
  सेवा: 'service charges',
  न्यूनतम: 'minimum amb',
  बैलेंस: 'balance amb aqb',
  ब्याज: 'interest rate',
  मदद: 'support help',
  तुलना: 'compare',
  फिक्स्ड: 'fixed deposit fd',
  डिपॉजिट: 'deposit fd',
  सावधि: 'fixed deposit fd',
  जमा: 'deposit fd rd',
  वरिष्ठ: 'senior citizen',
  नागरिकों: 'senior citizen',
  नागरिक: 'senior citizen',
  लाभ: 'benefit',
  फायदा: 'benefit',
  ऋण: 'loan',
  लोन: 'loan',
  क्रेडिट: 'credit card',
  डेबिट: 'debit card',
  कार्ड: 'card',
  लॉकर: 'locker',
  शिकायत: 'complaint grievance',
  समयपूर्व: 'premature withdrawal',
  जुर्माना: 'penalty charge',
  नवीनतम: 'latest',
  दें: 'give',
  मिलता: 'benefit',
  सकते: 'can',
};

export function detectLanguage(text: string): SupportedLanguage {
  if (DEVANAGARI_RE.test(text)) {
    return 'HI';
  }
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  const hits = words.filter((w) => HINGLISH_MARKERS.has(w)).length;
  if (hits >= 2 || (hits === 1 && words.length <= 6)) {
    return 'Hinglish';
  }
  return 'EN';
}

export function normalizeSpeechTranscript(query: string): string {
  return query
    .replace(/\b(?:hey\s+you|ay\s+you|are\s+you|o\s*u|a\s*u|e\s*u)\s+bank\b/gi, 'AU Bank')
    .replace(/\b(?:k\s+y\s+c)\b/gi, 'KYC')
    .replace(/\b(?:v\s+k\s*y\s*c|we\s+kyc|video\s+k\s*y\s*c)\b/gi, 'vKYC')
    .replace(/\b(?:f\s+d|eff\s+dee)\b/gi, 'FD')
    .replace(/\b(?:a\s+m\s+b)\b/gi, 'AMB')
    .replace(/\b(?:a\s+q\s+b)\b/gi, 'AQB')
    .replace(/\b(?:m\s+i\s+t\s+c)\b/gi, 'MITC')
    .replace(/\b(?:n\s+e\s+f\s+t|naft)\b/gi, 'NEFT')
    .replace(/\b(?:r\s+t\s+g\s+s)\b/gi, 'RTGS')
    .replace(/\b(?:i\s+m\s+p\s+s)\b/gi, 'IMPS')
    .replace(/\b(?:zenith|zeenat|zenit)\s+plus\b/gi, 'Zenith+')
    .replace(/\b(?:l\s+i\s+t)\s+(?:card|kart)\b/gi, 'LIT card')
    .replace(/(.)\1{2,}/g, '$1$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeForRetrieval(query: string): string {
  const speechCleaned = normalizeSpeechTranscript(query);
  const rawTokens = speechCleaned.match(/[a-zA-Z0-9+\u0900-\u097F]+/g) ?? [];
  const normalized: string[] = [];
  const extra: string[] = [];

  for (const tok of rawTokens) {
    const low = tok.toLowerCase();
    const fixed = TYPO_CORRECTIONS[low] ?? low;
    normalized.push(fixed);
    if (HINGLISH_GLOSS[fixed]) {
      extra.push(HINGLISH_GLOSS[fixed]);
    }
  }

  return [...normalized, ...extra].join(' ').trim() || query;
}
