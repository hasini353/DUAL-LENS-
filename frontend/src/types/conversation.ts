export type ConversationGroup =
  | 'Today'
  | 'Yesterday'
  | 'Previous 7 days'
  | 'Older';

export type SupportedLanguage = 'EN' | 'HI' | 'Hinglish';
export type LanguagePreference = SupportedLanguage | 'AUTO';

export interface VerificationTelemetry {
  grounded: boolean;
  evidenceScore: number;
  claimsChecked: number;
  claimsSupported: number;
  hasConflictWarning: boolean;
  conflictDetails: string | null;
  engineMode?: 'dual_engine' | 'structured_facts' | 'hybrid_rag' | 'guardrail';
  factsMatched?: number;
  citationDomainsVerified?: boolean;
}

export interface SourceCitation {
  docId: string;
  title: string;
  url: string;
  category: string;
  effectiveDate: string;
  version: number;
  status: 'CURRENT' | 'SUPERSEDED' | 'CONFLICTING';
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
