export type SupportedLanguage = 'EN' | 'HI' | 'Hinglish';
export type ResponseDecision = 'answer' | 'clarify' | 'refuse' | 'escalate';
export type DocumentStatus = 'CURRENT' | 'SUPERSEDED' | 'CONFLICTING';
export type QueryRoute = 'rag' | 'facts' | 'hybrid' | 'clarify' | 'escalate' | 'refuse';

export interface BankingCardHighlight {
  label: string;
  value: string;
}

export interface BankingInfoCardData {
  id: string;
  title: string;
  category?: string;
  summary: string;
  highlights: BankingCardHighlight[];
}

export type AssistantSectionBlock =
  | { type: 'heading'; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; title?: string; ordered?: boolean; items: string[] }
  | { type: 'table'; caption?: string; headers: string[]; rows: string[][] }
  | { type: 'cards'; items: BankingInfoCardData[] };

export interface SourceCitation {
  doc_id: string;
  title: string;
  url: string;
  category: string;
  effective_date: string;
  version: number;
  status: DocumentStatus;
  snippet: string;
  relevance_score: number;
}

export interface VerificationSummary {
  grounded: boolean;
  evidence_score: number;
  claims_checked: number;
  claims_supported: number;
  has_conflict_warning: boolean;
  conflict_details: string | null;
  guardrail_flags: string[];
  engine_mode?: 'dual_engine' | 'structured_facts' | 'hybrid_rag' | 'guardrail';
  facts_matched?: number;
  citation_domains_verified?: boolean;
  unsupported_claims?: string[];
}

export interface ChatRequest {
  query: string;
  conversation_id?: string;
  preferred_language?: SupportedLanguage | 'AUTO';
  requested_date?: string | null;
  attachment_names?: string[];
}

export interface ChatResponse {
  api_version: string;
  conversation_id: string;
  decision: ResponseDecision;
  route: QueryRoute;
  detected_language: SupportedLanguage;
  response_language: SupportedLanguage;
  category: string;
  updated_date?: string;
  verification_label: string;
  verification_note: string;
  blocks: AssistantSectionBlock[];
  citations: SourceCitation[];
  show_citations?: boolean;
  follow_up_questions: string[];
  verification: VerificationSummary;
  latency_ms: number;
  estimated_cost_usd: number;
  cache_hit: boolean;
}

export interface DocumentTable {
  caption: string | null;
  headers: string[];
  rows: string[][];
}

export interface CanonicalDocument {
  doc_id: string;
  url: string;
  canonical_url: string;
  title: string;
  category: string;
  content_type: 'html' | 'pdf';
  language: SupportedLanguage;
  published_at: string;
  effective_date: string;
  crawled_at: string;
  content_hash: string;
  version: number;
  status: DocumentStatus;
  clean_text: string;
  tables: DocumentTable[];
  product_tags: string[];
}

export interface StructuredFact {
  fact_id: string;
  product_slug: string;
  product_name: string;
  category: string;
  fact_type:
    | 'fee'
    | 'interest_rate'
    | 'eligibility'
    | 'balance_requirement'
    | 'limit'
    | 'document_requirement';
  metric_name: string;
  metric_value: string;
  unit: string;
  conditions: string;
  effective_date: string;
  source_url: string;
  doc_version: number;
  status: DocumentStatus;
}

export interface ConflictRecord {
  conflict_id: string;
  product_slug: string;
  metric_name: string;
  values: string[];
  source_urls: string[];
  detected_at: string;
  resolution_status: 'UNRESOLVED' | 'RESOLVED';
}

export interface CrawlFailure {
  url: string;
  error: string;
  timestamp: string;
}

export interface CrawlStatusResponse {
  job_id: string;
  status: 'IDLE' | 'RUNNING' | 'COMPLETED' | 'COMPLETED_WITH_ERRORS';
  trigger: 'startup_seed' | 'scheduled_24h' | 'admin_manual';
  started_at: string;
  finished_at: string | null;
  last_successful_update: string | null;
  next_scheduled_refresh: string;
  urls_discovered: number;
  urls_indexed: number;
  urls_skipped_excluded: number;
  redirects_resolved: number;
  duplicates_collapsed: number;
  stale_documents: number;
  unresolved_conflicts: number;
  failures: CrawlFailure[];
  auto_refresh_enabled?: boolean;
  auto_refresh_interval_seconds?: number;
  auto_refresh_mode?: 'seed_snapshot' | 'live_sitemap';
}

export interface TrustedSourceLink {
  group: string;
  title: string;
  url: string;
  description: string;
}
