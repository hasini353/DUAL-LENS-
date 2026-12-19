export type SupportedLanguage = 'EN' | 'HI' | 'Hinglish';
export type ResponseDecision = 'answer' | 'clarify' | 'refuse' | 'escalate';
export type DocumentStatus =
  | 'CURRENT'
  | 'HISTORICAL'
  | 'SUPERSEDED'
  | 'PENDING_VALIDATION'
  | 'FAILED'
  | 'CONFLICTING';
export type EvidenceStatus =
  | 'Verified'
  | 'Partially verified'
  | 'Historical'
  | 'Superseded'
  | 'Conflicting'
  | 'Unavailable';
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
  section?: string | null;
  page_number?: number | null;
  published_at?: string | null;
  crawled_at?: string | null;
  effective_date: string;
  version: number;
  status: DocumentStatus;
  evidence_status?: EvidenceStatus;
  snippet: string;
  relevance_score: number;
}

export interface ClaimEvidenceItem {
  claim_text: string;
  supported: boolean;
  source_doc_id: string | null;
  source_url: string | null;
  source_version: number | null;
  source_section: string | null;
  supporting_quote: string | null;
  effective_date: string | null;
  numeric_verified: boolean;
  product_matched?: boolean;
  metric_matched?: boolean;
  quote_verified?: boolean;
  unit_verified?: boolean;
  status: EvidenceStatus;
  reason: string;
}

export interface VerificationSummary {
  grounded: boolean;
  evidence_score: number;
  evidence_status?: EvidenceStatus;
  claims_checked: number;
  claims_supported: number;
  numeric_claims_checked?: number;
  numeric_claims_supported?: number;
  entailment_mode?: 'deterministic_passage_and_fact' | 'guardrail';
  has_conflict_warning: boolean;
  conflict_details: string | null;
  guardrail_flags: string[];
  engine_mode?: 'dual_engine' | 'structured_facts' | 'hybrid_rag' | 'guardrail';
  facts_matched?: number;
  citation_domains_verified?: boolean;
  unsupported_claims?: string[];
  rejected_claims?: string[];
  warnings?: string[];
  evidence_items?: ClaimEvidenceItem[];
}

export interface ChatRequest {
  query: string;
  conversation_id?: string;
  preferred_language?: SupportedLanguage | 'AUTO';
  requested_date?: string | null;
  attachment_names?: string[];
}

export interface RetrievalDiagnostics {
  original_query: string;
  normalized_query: string;
  retrieved_doc_ids: string[];
  bm25_scores: Record<string, number>;
  vector_scores: Record<string, number>;
  selected_evidence_count: number;
  rejected_evidence_count: number;
  retrieval_ms: number;
}

export interface LatencyBreakdown {
  retrieval_ms: number;
  facts_ms: number;
  generation_ms: number;
  verification_ms: number;
  total_ms: number;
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
  latency_breakdown?: LatencyBreakdown;
  retrieval_diagnostics?: RetrievalDiagnostics;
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
  effective_end_date?: string | null;
  crawled_at: string;
  content_hash: string;
  version: number;
  previous_version?: number | null;
  status: DocumentStatus;
  indexing_status?: 'INDEXED' | 'PENDING_VALIDATION' | 'FAILED';
  section_headings?: string[];
  page_count?: number | null;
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
  currency?: string | null;
  conditions: string;
  publication_date?: string | null;
  effective_date: string;
  effective_end_date?: string | null;
  source_doc_id?: string | null;
  source_url: string;
  source_section?: string | null;
  doc_version: number;
  status: DocumentStatus;
  validation_status?: 'VALIDATED' | 'PENDING_VALIDATION' | 'REJECTED';
  extracted_at?: string | null;
  reviewer_metadata?: string | null;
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

export interface PerUrlCrawlStatus {
  url: string;
  status: 'INDEXED' | 'SKIPPED' | 'DUPLICATE' | 'FAILED';
  retries: number;
  error?: string;
  version?: number;
}

export interface AdminAuditEntry {
  id: string;
  timestamp: string;
  action: string;
  actor: string;
  details: string;
}

export interface FeedbackEntry {
  id: string;
  conversation_id: string;
  rating: 'helpful' | 'not_helpful';
  comment?: string;
  timestamp: string;
}

export interface CrawlStatusResponse {
  job_id: string;
  status: 'IDLE' | 'RUNNING' | 'COMPLETED' | 'COMPLETED_WITH_ERRORS' | 'FAILED';
  crawl_status?: 'COMPLETED' | 'PARTIAL_FAILURE' | 'FAILED';
  indexing_status?: 'INDEXED' | 'PENDING' | 'FAILED';
  trigger: 'startup_seed' | 'scheduled_24h' | 'admin_manual';
  started_at: string;
  finished_at: string | null;
  duration_ms?: number;
  last_successful_update: string | null;
  next_scheduled_refresh: string;
  urls_discovered: number;
  urls_indexed: number;
  urls_skipped_excluded: number;
  redirects_resolved: number;
  duplicates_collapsed: number;
  stale_documents: number;
  unresolved_conflicts: number;
  retry_count?: number;
  per_url_status?: PerUrlCrawlStatus[];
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
