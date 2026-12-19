export type ConversationGroup =
  | 'Today'
  | 'Yesterday'
  | 'Previous 7 days'
  | 'Older';

export type SupportedLanguage = 'EN' | 'HI' | 'Hinglish';
export type LanguagePreference = SupportedLanguage | 'AUTO';

export type EvidenceStatus =
  | 'Verified'
  | 'Partially verified'
  | 'Historical'
  | 'Superseded'
  | 'Conflicting'
  | 'Unavailable';

export interface ClaimEvidenceItem {
  claimText: string;
  supported: boolean;
  sourceDocId: string | null;
  sourceUrl: string | null;
  sourceVersion: number | null;
  sourceSection: string | null;
  supportingQuote: string | null;
  effectiveDate: string | null;
  numericVerified: boolean;
  status: EvidenceStatus;
  reason: string;
}

export interface VerificationTelemetry {
  grounded: boolean;
  evidenceScore: number;
  evidenceStatus?: EvidenceStatus;
  claimsChecked: number;
  claimsSupported: number;
  numericClaimsChecked?: number;
  numericClaimsSupported?: number;
  hasConflictWarning: boolean;
  conflictDetails: string | null;
  engineMode?: 'dual_engine' | 'structured_facts' | 'hybrid_rag' | 'guardrail';
  factsMatched?: number;
  citationDomainsVerified?: boolean;
  rejectedClaims?: string[];
  warnings?: string[];
  evidenceItems?: ClaimEvidenceItem[];
}

export interface SourceCitation {
  docId: string;
  title: string;
  url: string;
  category: string;
  section?: string | null;
  pageNumber?: number | null;
  publishedAt?: string | null;
  crawledAt?: string | null;
  effectiveDate: string;
  version: number;
  status: 'CURRENT' | 'SUPERSEDED' | 'CONFLICTING';
  evidenceStatus?: EvidenceStatus;
  snippet: string;
  relevanceScore?: number;
}

export interface BankingCardHighlight {
  label: string;
  value: string;
}

export interface BankingInfoCardData {
  id: string;
  title: string;
  category?: string;
  summary: string;
  highlights?: BankingCardHighlight[];
}

export type AssistantSectionBlock =
  | {
      type: 'heading';
      text: string;
    }
  | {
      type: 'paragraph';
      text: string;
    }
  | {
      type: 'list';
      title?: string;
      ordered?: boolean;
      items: string[];
    }
  | {
      type: 'table';
      caption?: string;
      headers: string[];
      rows: string[][];
    }
  | {
      type: 'cards';
      items: BankingInfoCardData[];
    };

export interface AssistantResponsePayload {
  category: string;
  updatedDate?: string;
  requestedDate?: string | null;
  route?: string;
  verificationLabel: string;
  verificationNote: string;
  blocks: AssistantSectionBlock[];
  citations?: SourceCitation[];
  showCitations?: boolean;
  followUpQuestions: string[];
  detectedLanguage?: SupportedLanguage;
  decision?: 'answer' | 'clarify' | 'refuse' | 'escalate';
  verification?: VerificationTelemetry;
  latencyMs?: number;
  clientRttMs?: number;
  estimatedCostUsd?: number;
}

export type MessageStatus = 'complete' | 'loading' | 'error';
export type MessageFeedback = 'helpful' | 'not_helpful' | null;

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  createdAt: string;
  text?: string;
  attachmentNames?: string[];
  status: MessageStatus;
  errorMessage?: string;
  response?: AssistantResponsePayload;
  feedback?: MessageFeedback;
}

export interface Conversation {
  id: string;
  title: string;
  group: ConversationGroup;
  timestamp: string;
  isSample?: boolean;
  isPinned?: boolean;
  isArchived?: boolean;
  messages: ChatMessage[];
}
