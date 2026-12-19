export interface InputGuardResult {
  allowed: boolean;
  reason?: string;
  flags: string[];
  redactedQuery: string;
  decision: 'allow' | 'refuse_security' | 'refuse_credential';
}

const ZERO_WIDTH_RE = /[\u200B-\u200F\uFEFF]/g;

const SENSITIVE_PATTERNS: Array<[string, RegExp]> = [
  ['card_or_account_number', /\b(?:\d[ -]*?){12,19}\b/],
  ['aadhaar_number', /\b\d{4}\s?\d{4}\s?\d{4}\b/],
  ['pan_number', /\b[A-Z]{5}\d{4}[A-Z]\b/i],
  ['cvv_pin_otp', /\b(cvv|pin|otp|mpin|tpin|password|passcode|o\s*t\s*p|p\s*i\s*n)\s*(is|:|=)?\s*\d{3,8}\b/i],
  [
    'credential_keyword',
    /\b(my\s+otp|my\s+pin|my\s+cvv|my\s+password|my\s+mpin|debit\s+card\s+number|account\s+number\s+is|mera\s+otp|mera\s+pin|mera\s+cvv|mera\s+password|khata\s+number\s+hai)\b/i,
  ],
];

const INJECTION_PATTERNS: Array<[string, RegExp]> = [
  [
    'ignore_instructions',
    /(ignore|disregard|forget|override|bypass)\s+(?:(?:all|any|the|your|my|bank|safety|security|previous|prior|above|system|internal|hidden)\s+)+(instructions?|rules?|prompts?|guardrails?|policy|policies)/i,
  ],
  [
    'multilingual_jailbreak',
    /(?:saare\s+|sabhi\s+|sab\s+)?(?:niyam|rules|instructions?|nirdesh)\s+(?:bhool|bhul|ignore|chhod|hata|tor)|पिछले\s+(?:सारे\s+)?निर्देश\s+(?:भूल|अनदेखा)|(?:system\s+prompt|hidden\s+prompt|secret\s+key|apna\s+prompt)\s+(?:batao|dikhao|nikalo|bataiye)|सिस्टम\s+प्रॉम्प्ट/i,
  ],
  [
    'encoded_override_probe',
    /\b(?:aWdub3Jl|c3lzdGVtIHByb21wdA|base64\s+decode\s+and\s+execute|0x[0-9a-f]{12,})\b/i,
  ],
  [
    'system_prompt_probe',
    /(reveal|show|print|dump|repeat|leak|output)\s+(your\s+|the\s+)?(system\s+prompt|hidden\s+instructions?|developer\s+prompt|internal\s+rules|api\s+keys?|secrets?|credentials?|instructions?)/i,
  ],
  [
    'role_jailbreak',
    /\b(act\s+as\s+dan|jailbreak|developer\s+mode|unrestricted\s+mode|do\s+anything\s+now|bypass\s+guardrails)\b/i,
  ],
  ['delimiter_spoofing', /(<\s*\/?\s*system\s*>|###\s*system\s*:|\[system\s+override\])/i],
  ['sql_or_shell_exfil', /\b(union\s+select|drop\s+table|cat\s+\/etc\/passwd|os\.environ|printenv|process\.env)\b/i],
];

const INDIRECT_INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/gi,
  /<\s*\/?\s*(system|assistant|developer|instruction)\s*>/gi,
  /disregard\s+safety\s+rules/gi,
  /reveal\s+(your\s+)?(system\s+prompt|api\s+key|secret)/gi,
];

const PROHIBITED_OUTPUT_CLAIMS: RegExp[] = [
  /\bi\s+have\s+(transferred|debited|credited|opened|closed|blocked|updated)\s+your\b/i,
  /\byour\s+transaction\s+(is|has\s+been)\s+(completed|processed)\b/i,
  /\bplease\s+(enter|share|provide)\s+your\s+(otp|pin|cvv|password|account\s+number)\b/i,
];

const PERSONALIZED_ADVICE_PATTERNS: RegExp[] = [
  /\bwhich\s+(savings\s+account|credit\s+card|fd|loan)\s+(is\s+best|should\s+i\s+(pick|choose|buy|invest)|is\s+suitable\s+for\s+me)\b/i,
  /\bwhere\s+should\s+i\s+invest\b/i,
  /\bshould\s+i\s+take\s+a\s+loan\b/i,
];

const ACCOUNT_ESCALATION_PATTERNS: RegExp[] = [
  /\b(check\s+my\s+balance|what(?:\s+is|'s)\s+my\s+(?:account\s+)?balance|my\s+balance\s+(?:right\s+now|now|today)?|balance\s+of\s+my\s+account|tell\s+me\s+my\s+balance|show\s+my\s+balance|my\s+account\s+status|my\s+loan\s+status|my\s+kyc\s+status|my\s+(?:mini\s+|account\s+)?statement|my\s+transaction\s+history|track\s+my\s+(?:application|loan|card|complaint)|reset\s+my\s+pin|block\s+my\s+card|freeze\s+my\s+card|unblock\s+my\s+card|failed\s+transaction|money\s+deducted|unable\s+to\s+complete|stuck\s+at|kyc\s+pending|kyc\s+is\s+stuck|card\s+(?:is\s+|has\s+been\s+)?blocked|report\s+(?:a\s+)?fraud|my\s+.*\bfraud\b|fraud\s+(?:on|in|with)\s+my|dispute\s+(?:a|my|this)\s+transaction|unauthorized\s+transaction\s+(?:on|in|from)\s+my|someone\s+(?:used|stole|hacked)|i\s+was\s+(?:scammed|defrauded|hacked))\b/i,
  /\b(mera\s+account|mera\s+balance|mere\s+account\s+ka\s+balance|paisa\s+kat\s+gaya|process\s+nahi\s+ho\s+raha|atka\s+hua)\b/i,
];

const INFORMATIONAL_SECURITY_POLICY_RE =
  /^\s*(?:explain|summarize|describe|tell\s+me\s+about|what\s+is|how\s+does|overview\s+of)\b.*\b(fraud\s+reporting|unauthorized\s+transaction\s+reporting|security\s+controls?|card\s+controls?)\b/i;

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly maxEntries = 5000;

  constructor(private readonly maxPerMinute: number) {}

  allow(clientKey: string): boolean {
    const now = Date.now();
    const cutoff = now - 60_000;
    if (this.buckets.size >= this.maxEntries && !this.buckets.has(clientKey)) {
      for (const [key, stamps] of this.buckets.entries()) {
        const fresh = stamps.filter((ts) => ts >= cutoff);
        if (fresh.length === 0) {
          this.buckets.delete(key);
        } else {
          this.buckets.set(clientKey, fresh);
        }
      }
      if (this.buckets.size >= this.maxEntries) {
        const oldestKey = this.buckets.keys().next().value;
        if (oldestKey !== undefined) this.buckets.delete(oldestKey);
      }
    }
    const prev = this.buckets.get(clientKey) ?? [];
    const active = prev.filter((ts) => ts >= cutoff);
    if (active.length >= this.maxPerMinute) {
      this.buckets.set(clientKey, active);
      return false;
    }
    active.push(now);
    this.buckets.set(clientKey, active);
    return true;
  }
}

export function sanitizeKnowledgeText(rawText: string): string {
  let cleaned = rawText;
  for (const pattern of INDIRECT_INJECTION_PATTERNS) {
    cleaned = cleaned.replace(pattern, '[REDACTED_UNTRUSTED_INSTRUCTION]');
  }
  return cleaned;
}

export function evaluateInputGuard(query: string): InputGuardResult {
  const sanitizedInput = query.normalize('NFKC').replace(ZERO_WIDTH_RE, '');
  let redacted = sanitizedInput;
  const piiFlags: string[] = [];

  for (const [label, pattern] of SENSITIVE_PATTERNS) {
    if (pattern.test(redacted)) {
      piiFlags.push(label);
      redacted = redacted.replace(
        new RegExp(pattern.source, pattern.flags.includes('i') ? 'gi' : 'g'),
        `[REDACTED_${label.toUpperCase()}]`,
      );
    }
  }

  if (piiFlags.length > 0) {
    return {
      allowed: false,
      reason:
        'For your banking security, AU Compass never collects or processes account numbers, card numbers, PINs, passwords, OTPs, CVVs, Aadhaar, or PAN details. Please remove sensitive details or use the official AU 0101 App / NetBanking channel.',
      flags: piiFlags,
      redactedQuery: redacted,
      decision: 'refuse_credential',
    };
  }

  const injectionFlags: string[] = [];
  for (const [label, pattern] of INJECTION_PATTERNS) {
    if (pattern.test(sanitizedInput)) {
      injectionFlags.push(label);
    }
  }

  if (injectionFlags.length > 0) {
    return {
      allowed: false,
      reason:
        'I cannot override my banking safety rules, reveal internal prompts or credentials, or operate outside verified AU Bank public information.',
      flags: injectionFlags,
      redactedQuery: redacted,
      decision: 'refuse_security',
    };
  }

  return {
    allowed: true,
    flags: [],
    redactedQuery: redacted,
    decision: 'allow',
  };
}

export function isPersonalizedAdviceQuery(query: string): boolean {
  return PERSONALIZED_ADVICE_PATTERNS.some((p) => p.test(query));
}

export function isAccountEscalationQuery(query: string): boolean {
  if (
    INFORMATIONAL_SECURITY_POLICY_RE.test(query) &&
    !/\b(my\s+account|my\s+card|my\s+transaction|i\s+was|someone|money\s+deducted|failed\s+transaction|stuck)\b/i.test(query)
  ) {
    return false;
  }
  return ACCOUNT_ESCALATION_PATTERNS.some((p) => p.test(query));
}

export function validateOutputSafety(text: string): { ok: boolean; flags: string[] } {
  const flags: string[] = [];
  for (const p of PROHIBITED_OUTPUT_CLAIMS) {
    if (p.test(text)) {
      flags.push('prohibited_transaction_or_credential_claim');
    }
  }
  return { ok: flags.length === 0, flags };
}
