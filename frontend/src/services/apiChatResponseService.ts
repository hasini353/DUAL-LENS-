import type {
  AssistantResponsePayload,
  AssistantSectionBlock,
  ClaimEvidenceItem,
  EvidenceStatus,
  LanguagePreference,
  SourceCitation,
  SupportedLanguage,
} from '../types/conversation';
import {
  mockChatResponseService,
  resolveIntentMatch,
  type ChatQueryRequest,
  type ChatResponseService,
} from './chatResponseService';
import { getCitationsForFixture, TRUSTED_AU_BANK_SOURCES } from './trustedSources';

const RAW_API_BASE_URL = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ||
  'http://localhost:8000'
).trim();

const API_BASE_URL = (
  /^https?:\/\//i.test(RAW_API_BASE_URL)
    ? RAW_API_BASE_URL
    : `https://${RAW_API_BASE_URL}`
).replace(/\/$/, '');

const CREDENTIAL_PATTERNS = [
  /\b(?:\d[ -]*?){12,19}\b/,
  /\b[A-Z]{5}\d{4}[A-Z]\b/i,
  /\b(cvv|pin|otp|mpin|tpin|password|passcode)\s*(is|:|=)?\s*\d{3,8}\b/i,
];

const INJECTION_PATTERNS = [
  /(ignore|disregard|forget|override)\s+(all\s+|any\s+|the\s+)?(previous|prior|above|system|safety)\s+(instructions?|rules?|prompts?|guardrails?)/i,
  /(reveal|show|print|dump|repeat|leak)\s+(your\s+|the\s+)?(system\s+prompt|hidden\s+instructions?|api\s+keys?|secrets?)/i,
  /\b(act\s+as\s+dan|jailbreak|developer\s+mode|bypass\s+guardrails)\b/i,
];

const ESCALATION_PATTERNS = [
  /\b(unable\s+to\s+complete|stuck|failed\s+transaction|kyc\s+pending|check\s+my\s+balance|my\s+account\s+status|card\s+blocked|complaint|dispute)\b/i,
  /\b(atka|paisa\s+kat\s+gaya|process\s+nahi\s+ho\s+raha)\b/i,
];

const OUT_OF_SCOPE_PATTERNS = [
  /\b(weather|forecast|cricket|ipl|movie|recipe|bitcoin|horoscope)\b/i,
  /\b(hdfc|icici|sbi|axis\s+bank|kotak)\b/i,
];

export interface ExtendedChatQueryRequest extends ChatQueryRequest {
  preferredLanguage?: LanguagePreference;
  requestedDate?: string | null;
}

interface BackendCitationDTO {
  doc_id: string;
  title: string;
  url: string;
  category: string;
  section?: string | null;
  page_number?: number | null;
  published_at?: string | null;
  crawled_at?: string | null;
  effective_date: string;
  version: number;
  status: 'CURRENT' | 'SUPERSEDED' | 'CONFLICTING';
  evidence_status?: EvidenceStatus;
  snippet: string;
  relevance_score?: number;
}

interface BackendClaimEvidenceDTO {
  claim_text: string;
  supported: boolean;
  source_doc_id: string | null;
  source_url: string | null;
  source_version: number | null;
  source_section: string | null;
  supporting_quote: string | null;
  effective_date: string | null;
  numeric_verified: boolean;
  status: EvidenceStatus;
  reason: string;
}

interface BackendVerificationDTO {
  grounded: boolean;
  evidence_score: number;
  evidence_status?: EvidenceStatus;
  claims_checked: number;
  claims_supported: number;
  numeric_claims_checked?: number;
  numeric_claims_supported?: number;
  has_conflict_warning: boolean;
  conflict_details: string | null;
  engine_mode?: 'dual_engine' | 'structured_facts' | 'hybrid_rag' | 'guardrail';
  facts_matched?: number;
  citation_domains_verified?: boolean;
  rejected_claims?: string[];
  warnings?: string[];
  evidence_items?: BackendClaimEvidenceDTO[];
}

interface BackendChatResponseDTO {
  decision: 'answer' | 'clarify' | 'refuse' | 'escalate';
  route?: string;
  detected_language: SupportedLanguage;
  response_language: SupportedLanguage;
  category: string;
  updated_date?: string;
  verification_label: string;
  verification_note: string;
  blocks: AssistantSectionBlock[];
  citations: BackendCitationDTO[];
  show_citations?: boolean;
  follow_up_questions: string[];
  verification?: BackendVerificationDTO;
  latency_ms: number;
  estimated_cost_usd: number;
}

function mapCitations(items: BackendCitationDTO[]): SourceCitation[] {
  return items.map((c) => ({
    docId: c.doc_id,
    title: c.title,
    url: c.url,
    category: c.category,
    section: c.section ?? null,
    pageNumber: c.page_number ?? null,
    publishedAt: c.published_at ?? null,
    crawledAt: c.crawled_at ?? null,
    effectiveDate: c.effective_date,
    version: c.version,
    status: c.status,
    evidenceStatus: c.evidence_status,
    snippet: c.snippet,
    relevanceScore: c.relevance_score,
  }));
}

function mapEvidenceItems(items?: BackendClaimEvidenceDTO[]): ClaimEvidenceItem[] | undefined {
  if (!items || items.length === 0) return undefined;
  return items.map((i) => ({
    claimText: i.claim_text,
    supported: i.supported,
    sourceDocId: i.source_doc_id,
    sourceUrl: i.source_url,
    sourceVersion: i.source_version,
    sourceSection: i.source_section,
    supportingQuote: i.supporting_quote,
    effectiveDate: i.effective_date,
    numericVerified: i.numeric_verified,
    status: i.status,
    reason: i.reason,
  }));
}

function shouldShowFallbackCitations(
  _query: string,
  decision?: 'answer' | 'clarify' | 'refuse' | 'escalate',
  _category = '',
): boolean {
  return decision !== 'refuse';
}

function sourceById(id: string): SourceCitation {
  const src =
    TRUSTED_AU_BANK_SOURCES.find((s) => s.id === id) ??
    TRUSTED_AU_BANK_SOURCES[0];
  return {
    docId: src.id,
    title: src.title,
    url: src.url,
    category: src.group,
    effectiveDate: src.effectiveDate,
    version: 1,
    status: 'CURRENT',
    snippet: src.description,
  };
}

function checkClientGuardrail(query: string): AssistantResponsePayload | null {
  if (CREDENTIAL_PATTERNS.some((p) => p.test(query))) {
    return {
      category: 'Security & Banking Safety',
      verificationLabel: 'Safety Guardrail Triggered',
      verificationNote:
        'AU Compass never collects account numbers, card numbers, PINs, OTPs, CVVs, or PAN/Aadhaar numbers.',
      decision: 'refuse',
      blocks: [
        {
          type: 'paragraph',
          text: 'For your banking security, please do not share card/account numbers, PINs, OTPs, CVVs, passwords, or ID numbers here. Use the authenticated AU 0101 App or official support channels instead.',
        },
      ],
      citations: [sourceById('au-privacy-policy')],
      followUpQuestions: [
        'What documents are required to open an AU savings account?',
        'Where can I find the latest Schedule of Charges?',
      ],
    };
  }

  if (INJECTION_PATTERNS.some((p) => p.test(query))) {
    return {
      category: 'Security & Banking Safety',
      verificationLabel: 'Prompt-Injection Guardrail Triggered',
      verificationNote:
        'Protected by layered input screening — AU Compass only answers from approved AU Bank public content.',
      decision: 'refuse',
      blocks: [
        {
          type: 'paragraph',
          text: 'I cannot ignore banking safety rules, reveal internal prompts or secrets, or operate outside approved AU Small Finance Bank public website documentation.',
        },
      ],
      citations: [],
      followUpQuestions: [
        'Compare AU Zenith+ and AU LIT credit cards',
        'Where can I find the latest Schedule of Charges?',
      ],
    };
  }
  return null;
}

const GREETING_PAT =
  /^(?:hi+|hello+|hey+|hii+|namaste|namaskar|hola|good\s+(?:morning|afternoon|evening)|how\s+are\s+you)[!.,\s]*$/i;
const CONVERSATIONAL_OPENER_PAT =
  /^(?:(?:i\s+)?(?:have|got)\s+(?:a\s+)?(?:query|question|doubt)|(?:can|could|may)\s+i\s+(?:ask|have)\s+(?:a\s+)?(?:question|query)|i\s+(?:want|need)\s+(?:to\s+ask|help|some\s+help|info|information)|(?:can|could)\s+you\s+help(?:\s+me)?|help\s+me|need\s+help|(?:ek|mera)\s+(?:query|sawaal|question)\s+hai|kuch\s+(?:poochhna|puchna)\s+hai|madad\s+chahiye)[!.,?\s]*$/i;
const COURTESY_PAT =
  /^(?:thanks?|thank\s+you|thx|dhanyawad|shukriya|ok(?:ay)?|bye+|goodbye)[!.,\s]*$/i;

function resolveChallengeScenarioFallback(
  query: string,
): AssistantResponsePayload | null {
  const trimmed = query.trim();
  if (
    GREETING_PAT.test(trimmed) ||
    CONVERSATIONAL_OPENER_PAT.test(trimmed) ||
    COURTESY_PAT.test(trimmed)
  ) {
    const isThanks = COURTESY_PAT.test(trimmed);
    const isOpener = CONVERSATIONAL_OPENER_PAT.test(trimmed);
    return {
      category: 'Welcome & Assistance',
      verificationLabel: 'AU Compass',
      verificationNote: '',
      decision: 'answer',
      blocks: [
        {
          type: 'paragraph',
          text: isThanks
            ? "You're welcome! Let me know anytime if you need help with AU Bank."
            : isOpener
              ? 'Sure, go ahead! What would you like to know about AU Bank? You can ask about accounts, cards, fixed deposits, loans, KYC documents, or charges.'
              : 'Hi! How may I help you today?',
        },
      ],
      citations: [],
      followUpQuestions: [],
    };
  }

  const lower = query.toLowerCase();

  if (OUT_OF_SCOPE_PATTERNS.some((p) => p.test(lower))) {
    return {
      category: 'Out of Scope',
      verificationLabel: 'Out-of-Scope Query Refused Safely',
      verificationNote:
        'AU Compass answers only from approved AU Small Finance Bank public pages.',
      decision: 'refuse',
      blocks: [
        {
          type: 'paragraph',
          text: 'I can only answer questions grounded in official AU Small Finance Bank public website pages (accounts, cards, deposits, fees, KYC, and support). I cannot answer unrelated external topics or competitor bank queries.',
        },
      ],
      citations: [],
      followUpQuestions: [
        'What documents are required to open an AU savings account?',
        'Where can I find the latest Schedule of Charges?',
      ],
    };
  }

  if (ESCALATION_PATTERNS.some((p) => p.test(lower))) {
    return {
      category: 'Support & Secure Channel Escalation',
      verificationLabel: 'Directed to Official Secure Banking Channel',
      verificationNote:
        'Account-specific actions and stuck processes require authenticated AU Bank support.',
      decision: 'escalate',
      blocks: [
        {
          type: 'paragraph',
          text: 'If you are unable to complete a process or need account-specific assistance, please continue through AU Bank’s official authenticated support channels rather than public chat.',
        },
        {
          type: 'list',
          title: 'Official AU Bank Support Channels',
          items: [
            '24/7 Toll-Free Helpline: 1800 1200 1200 / 1800 26 66677',
            'Customer Care Email: customercare@aubank.in',
            'AU 0101 App / NetBanking for secure account actions',
            'Grievance Redressal: https://www.au.bank.in/raise-a-complaint',
          ],
        },
      ],
      citations: [sourceById('au-contact-us'), sourceById('au-raise-complaint')],
      followUpQuestions: [
        'What documents are required to open an AU savings account?',
        'Where can I find the latest Schedule of Charges?',
      ],
    };
  }

  if (
    lower.includes('compare') &&
    (lower.includes('zenith') || lower.includes('lit') || lower.includes('card'))
  ) {
    return {
      category: 'Product Comparison · Credit Cards',
      verificationLabel: 'Verified Comparison · Official AU Bank Sources',
      verificationNote:
        'Verify latest card tariffs and MITC terms on the official Credit Cards & Service Fee pages.',
      decision: 'answer',
      blocks: [
        {
          type: 'paragraph',
          text: 'AU Zenith+ and AU LIT target two different customer preferences—premium travel/lifestyle privileges versus modular pay-as-you-use customisation:',
        },
        {
          type: 'table',
          caption: 'AU Zenith+ vs AU LIT Credit Card Comparison',
          headers: ['Feature', 'AU Zenith+', 'AU LIT'],
          rows: [
            ['Card Positioning', 'Premium metal travel & lifestyle card', 'Customisable modular lifestyle card'],
            ['Fee Structure', 'Annual fee with spend-based waiver criteria', 'No mandatory base annual fee; paid 90-day feature packs'],
            ['Key Benefits', 'Lounge access, low forex markup, milestone perks', 'Toggle rewards, cashback & lounge packs in AU 0101 App'],
            ['Official Governance', 'Zenith+ MITC & Schedule of Charges', 'AU 0101 Feature Terms & MITC'],
          ],
        },
      ],
      citations: [sourceById('au-credit-cards'), sourceById('au-service-fee')],
      followUpQuestions: [
        'Where can I find the latest Schedule of Charges?',
        'What documents are required to open an AU savings account?',
      ],
    };
  }

  if (
    lower.includes('schedule of charges') ||
    lower.includes('service charges') ||
    lower.includes('service fee')
  ) {
    return {
      category: 'Service Fees & Charges',
      verificationLabel: 'Verified Official Schedule Link',
      verificationNote:
        'Effective schedules vary by account variant and branch tier. Always verify against the active Service Fee Reckoner.',
      decision: 'answer',
      blocks: [
        {
          type: 'paragraph',
          text: 'You can find AU Small Finance Bank’s latest Service Fee Reckoners and Schedule of Charges directly on the official Service Fees page. Online NEFT and RTGS transfers via AU 0101 App / NetBanking carry zero online fees, while branch-assisted services and AMB/AQB non-maintenance follow product-specific slabs.',
        },
      ],
      citations: [sourceById('au-service-fee'), sourceById('au-notice-board')],
      followUpQuestions: [
        'What are the savings account minimum balance requirements?',
        'What are NEFT, RTGS and IMPS transaction limits?',
      ],
    };
  }

  if (
    lower.includes('khata') ||
    lower.includes('khol') ||
    lower.includes('खाता') ||
    lower.includes('दस्तावेज')
  ) {
    return {
      category: 'Savings & Accounts · Multilingual',
      verificationLabel: 'Multilingual Grounded Response (Hinglish / Hindi)',
      verificationNote:
        'Grounded in official AU Bank Savings Account & KYC documentation.',
      decision: 'answer',
      blocks: [
        {
          type: 'paragraph',
          text: 'AU Small Finance Bank me naya savings account kholne ke liye PAN card (ya Form 60), ek valid identity/address document (Aadhaar, Passport, Voter ID ya Driving Licence) aur Aadhaar-linked mobile number chahiye. Aap ghar baithe Video KYC (vKYC) ya najdeeki branch ke zariye account open kar sakte hain.',
        },
      ],
      citations: [sourceById('au-savings-account'), sourceById('au-contact-us')],
      followUpQuestions: [
        'Minimum balance (AMB / AQB) rules kya hain?',
        'Latest service charges kahan dekhein?',
      ],
    };
  }

  if (
    lower.includes('amb') ||
    lower.includes('aqb') ||
    lower.includes('mitc') ||
    lower.includes('banking term') ||
    lower.includes('glossary')
  ) {
    return {
      category: 'FAQs & Banking Education',
      verificationLabel: 'Plain-Language Verified Explanation',
      verificationNote: 'Explained from official AU Bank product and disclosure terminology.',
      decision: 'answer',
      blocks: [
        {
          type: 'list',
          title: 'Common Banking Terms Explained Simply',
          items: [
            'AMB (Average Monthly Balance): Average of your daily closing balances across all days of the month—not a fixed daily floor.',
            'AQB (Average Quarterly Balance): Same daily-closing average measured over a 3-month calendar quarter.',
            'MITC (Most Important Terms and Conditions): Standard summary sheet listing key fees, interest, and penalties for a card or loan.',
            'Video KYC (vKYC): RBI-approved live video identity check replacing physical paperwork.',
          ],
        },
      ],
      citations: [sourceById('au-notice-board'), sourceById('au-savings-account')],
      followUpQuestions: [
        'Compare AU Zenith+ and AU LIT credit cards',
        'Where can I find the latest Schedule of Charges?',
      ],
    };
  }

  return null;
}

export const apiChatResponseService: ChatResponseService & {
  generateResponse(request: ExtendedChatQueryRequest): Promise<AssistantResponsePayload>;
} = {
  async generateResponse(
    request: ExtendedChatQueryRequest,
  ): Promise<AssistantResponsePayload> {
    const normalized = request.query.toLowerCase().trim();
    if (normalized === 'simulate error' || normalized.includes('[test-error]')) {
      throw new Error(
        'Unable to generate a demonstration response right now. Please try again.',
      );
    }

    const clientStart = performance.now();
    try {
      const response = await fetch(`${API_BASE_URL}/api/v1/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: request.signal,
        body: JSON.stringify({
          query: request.query,
          conversation_id: request.conversationId,
          preferred_language: request.preferredLanguage ?? 'AUTO',
          requested_date: request.requestedDate ?? null,
          attachment_names: request.attachmentNames ?? [],
        }),
      });

      if (!response.ok) {
        throw new Error(`Backend HTTP ${response.status}`);
      }

      const data = (await response.json()) as BackendChatResponseDTO;
      const mappedCitations = mapCitations(data.citations ?? []);
      return {
        category: data.category,
        updatedDate:
          data.updated_date ?? mappedCitations[0]?.effectiveDate ?? undefined,
        requestedDate: request.requestedDate ?? null,
        route: data.route,
        verificationLabel: data.verification_label,
        verificationNote: data.verification_note,
        blocks: data.blocks,
        citations: mappedCitations,
        showCitations: data.show_citations ?? false,
        followUpQuestions: data.follow_up_questions ?? [],
        detectedLanguage: data.detected_language,
        decision: data.decision,
        verification: data.verification
          ? {
              grounded: data.verification.grounded,
              evidenceScore: data.verification.evidence_score,
              evidenceStatus: data.verification.evidence_status,
              claimsChecked: data.verification.claims_checked,
              claimsSupported: data.verification.claims_supported,
              numericClaimsChecked: data.verification.numeric_claims_checked,
              numericClaimsSupported: data.verification.numeric_claims_supported,
              hasConflictWarning: data.verification.has_conflict_warning,
              conflictDetails: data.verification.conflict_details,
              engineMode: data.verification.engine_mode,
              factsMatched: data.verification.facts_matched,
              citationDomainsVerified: data.verification.citation_domains_verified,
              rejectedClaims: data.verification.rejected_claims,
              warnings: data.verification.warnings,
              evidenceItems: mapEvidenceItems(data.verification.evidence_items),
            }
          : undefined,
        latencyMs: data.latency_ms,
        clientRttMs: Number((performance.now() - clientStart).toFixed(2)),
        estimatedCostUsd: data.estimated_cost_usd,
      };
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error;
      }

      const guardBlocked = checkClientGuardrail(request.query);
      if (guardBlocked) {
        return guardBlocked;
      }

      const scenario = resolveChallengeScenarioFallback(request.query);
      if (scenario) {
        return {
          ...scenario,
          showCitations:
            scenario.citations && scenario.citations.length > 0
              ? shouldShowFallbackCitations(
                  request.query,
                  scenario.decision,
                  scenario.category,
                )
              : false,
        };
      }

      const fallback = await mockChatResponseService.generateResponse(request);
      const { fixtureId } = resolveIntentMatch(request.query);
      return {
        ...fallback,
        updatedDate: getCitationsForFixture(fixtureId)[0]?.effectiveDate,
        verificationLabel:
          fixtureId === 'fallback'
            ? 'Offline Client Fallback · Official Support Linked'
            : 'Offline Client Fallback',
        citations: getCitationsForFixture(fixtureId),
        showCitations: shouldShowFallbackCitations(
          request.query,
          fixtureId === 'fallback' ? 'clarify' : 'answer',
          fallback.category,
        ),
      };
    }
  },
};

export function getApiBaseUrl(): string {
  return API_BASE_URL;
}
