"""Pydantic v2 domain models and API contracts for AU Compass."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

SupportedLanguage = Literal["EN", "HI", "Hinglish"]
ResponseDecision = Literal["answer", "clarify", "refuse", "escalate"]
DocumentStatus = Literal["CURRENT", "SUPERSEDED", "CONFLICTING"]
QueryRoute = Literal["rag", "facts", "hybrid", "clarify", "escalate", "refuse"]


class BankingCardHighlight(BaseModel):
    label: str
    value: str


class BankingInfoCardData(BaseModel):
    id: str
    title: str
    category: str | None = None
    summary: str
    highlights: list[BankingCardHighlight] = Field(default_factory=list)


class HeadingBlock(BaseModel):
    type: Literal["heading"] = "heading"
    text: str


class ParagraphBlock(BaseModel):
    type: Literal["paragraph"] = "paragraph"
    text: str


class ListBlock(BaseModel):
    type: Literal["list"] = "list"
    title: str | None = None
    ordered: bool = False
    items: list[str]


class TableBlock(BaseModel):
    type: Literal["table"] = "table"
    caption: str | None = None
    headers: list[str]
    rows: list[list[str]]


class CardsBlock(BaseModel):
    type: Literal["cards"] = "cards"
    items: list[BankingInfoCardData]


AssistantSectionBlock = (
    HeadingBlock | ParagraphBlock | ListBlock | TableBlock | CardsBlock
)


class SourceCitation(BaseModel):
    doc_id: str
    title: str
    url: str
    category: str
    effective_date: str
    version: int
    status: DocumentStatus
    snippet: str
    relevance_score: float = Field(ge=0.0, le=1.0)


class VerificationSummary(BaseModel):
    grounded: bool
    evidence_score: float = Field(ge=0.0, le=1.0)
    claims_checked: int
    claims_supported: int
    has_conflict_warning: bool = False
    conflict_details: str | None = None
    guardrail_flags: list[str] = Field(default_factory=list)
    engine_mode: Literal["dual_engine", "structured_facts", "hybrid_rag", "guardrail"] = "hybrid_rag"
    facts_matched: int = 0
    citation_domains_verified: bool = True
    unsupported_claims: list[str] = Field(default_factory=list)


class ChatRequest(BaseModel):
    query: str = Field(min_length=1, max_length=2000)
    conversation_id: str = Field(default="default", min_length=1, max_length=128)
    preferred_language: SupportedLanguage | Literal["AUTO"] = "AUTO"
    requested_date: str | None = Field(
        default=None,
        description="Optional ISO date (YYYY-MM-DD) for point-in-time schedule lookup.",
    )
    attachment_names: list[str] = Field(default_factory=list, max_length=10)


class ChatResponse(BaseModel):
    api_version: str = "v1"
    conversation_id: str
    decision: ResponseDecision
    route: QueryRoute
    detected_language: SupportedLanguage
    response_language: SupportedLanguage
    category: str
    updated_date: str | None = None
    verification_label: str
    verification_note: str
    blocks: list[AssistantSectionBlock]
    citations: list[SourceCitation] = Field(default_factory=list)
    show_citations: bool = False
    follow_up_questions: list[str] = Field(default_factory=list)
    verification: VerificationSummary
    latency_ms: float
    estimated_cost_usd: float
    cache_hit: bool = False


class CanonicalDocument(BaseModel):
    doc_id: str
    url: str
    canonical_url: str
    title: str
    category: str
    content_type: Literal["html", "pdf"] = "html"
    language: SupportedLanguage = "EN"
    published_at: str
    effective_date: str
    crawled_at: str
    content_hash: str
    version: int = 1
    status: DocumentStatus = "CURRENT"
    clean_text: str
    tables: list[dict[str, object]] = Field(default_factory=list)
    product_tags: list[str] = Field(default_factory=list)


class StructuredFact(BaseModel):
    fact_id: str
    product_slug: str
    product_name: str
    category: str
    fact_type: Literal[
        "fee",
        "interest_rate",
        "eligibility",
        "balance_requirement",
        "limit",
        "document_requirement",
    ]
    metric_name: str
    metric_value: str
    unit: str = ""
    conditions: str = ""
    effective_date: str
    source_url: str
    doc_version: int = 1
    status: DocumentStatus = "CURRENT"


class ConflictRecord(BaseModel):
    conflict_id: str
    product_slug: str
    metric_name: str
    values: list[str]
    source_urls: list[str]
    detected_at: str
    resolution_status: Literal["UNRESOLVED", "RESOLVED"] = "UNRESOLVED"


class CrawlFailure(BaseModel):
    url: str
    error: str
    timestamp: str


class CrawlStatusResponse(BaseModel):
    job_id: str
    status: Literal["IDLE", "RUNNING", "COMPLETED", "COMPLETED_WITH_ERRORS"]
    trigger: Literal["startup_seed", "scheduled_24h", "admin_manual"]
    started_at: str
    finished_at: str | None = None
    last_successful_update: str | None = None
    next_scheduled_refresh: str
    urls_discovered: int
    urls_indexed: int
    urls_skipped_excluded: int
    redirects_resolved: int
    duplicates_collapsed: int
    stale_documents: int
    unresolved_conflicts: int
    failures: list[CrawlFailure] = Field(default_factory=list)
    auto_refresh_enabled: bool = True
    auto_refresh_interval_seconds: int = 86400
    auto_refresh_mode: Literal["seed_snapshot", "live_sitemap"] = "seed_snapshot"


class CrawlScheduleRequest(BaseModel):
    enabled: bool = True
    interval_seconds: int = Field(default=86400, ge=10, le=604800)
    mode: Literal["seed_snapshot", "live_sitemap"] = "seed_snapshot"


class CrawlRefreshRequest(BaseModel):
    mode: Literal["seed_snapshot", "live_sitemap", "local_snapshot_dir"] = "seed_snapshot"
    sitemap_url: str | None = None
    snapshot_dir: str | None = None
    max_urls: int = Field(default=5000, ge=1, le=10000)


class ConfigRollbackRequest(BaseModel):
    target_version: str = Field(min_length=1, max_length=64)
    reason: str = Field(default="Admin rollback request", max_length=300)


class VoiceTranscribeResponse(BaseModel):
    transcript: str
    detected_language: SupportedLanguage
    provider: str
    note: str
