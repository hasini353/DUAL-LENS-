"""Dependency container wiring local zero-cost or AWS serverless adapters."""

from __future__ import annotations

from dataclasses import dataclass, field
from functools import lru_cache

from app.core.config import Settings, get_settings
from app.core.telemetry import MetricsCollector, configure_logging
from app.data.seed_knowledge import (
    build_seed_conflicts,
    build_seed_documents,
    build_seed_facts,
)
from app.ingestion.sitemap_crawler import SitemapIngestionService
from app.ingestion.versioned_store import (
    LocalJsonStorageBackend,
    S3StorageBackend,
    VersionedDocumentStore,
)
from app.knowledge.facts_engine import FactsEngine, PostgresFactsEngine
from app.knowledge.hybrid_retriever import HybridRetriever
from app.orchestration.pipeline import CompassOrchestrator
from app.orchestration.session_store import (
    DynamoDBSessionStore,
    SessionStore,
    SqliteSessionStore,
)
from app.providers.llm import (
    BedrockLLMProvider,
    LLMProvider,
    LocalGroundedLLMProvider,
    OpenAICompatibleLLMProvider,
)


@dataclass
class AppContainer:
    settings: Settings
    metrics: MetricsCollector
    doc_store: VersionedDocumentStore
    retriever: HybridRetriever
    facts_engine: FactsEngine
    session_store: SessionStore
    llm_provider: LLMProvider
    ingestion: SitemapIngestionService
    orchestrator: CompassOrchestrator
    active_config_version: str
    config_history: list[dict[str, str]] = field(default_factory=list)


def _build_llm(settings: Settings) -> LLMProvider:
    if settings.llm_provider == "bedrock":
        return BedrockLLMProvider(
            region=settings.aws_region,
            model_id=settings.bedrock_model_id,
            max_tokens=settings.max_output_tokens,
            guardrail_id=settings.bedrock_guardrail_id,
            guardrail_version=settings.bedrock_guardrail_version,
        )
    if settings.llm_provider == "openai":
        return OpenAICompatibleLLMProvider(
            api_key=settings.openai_api_key,
            base_url=settings.openai_base_url,
            model=settings.openai_model,
            max_tokens=settings.max_output_tokens,
        )
    return LocalGroundedLLMProvider()


def create_container(settings: Settings | None = None) -> AppContainer:
    cfg = settings or get_settings()
    configure_logging(cfg.log_level)
    metrics = MetricsCollector()

    storage_backend = (
        S3StorageBackend(cfg.s3_bucket_name, cfg.aws_region)
        if cfg.storage_provider == "s3" and cfg.s3_bucket_name
        else LocalJsonStorageBackend(cfg.local_data_dir)
    )
    doc_store = VersionedDocumentStore(storage_backend)
    doc_store.seed_if_empty(build_seed_documents(), build_seed_conflicts())

    facts_engine: FactsEngine = (
        PostgresFactsEngine(cfg.database_url, cfg.sqlite_db_path)
        if cfg.facts_provider == "postgres"
        else FactsEngine(cfg.sqlite_db_path)
    )
    facts_engine.seed_facts(build_seed_facts())

    session_store: SessionStore = (
        DynamoDBSessionStore(
            cfg.dynamodb_sessions_table,
            region=cfg.aws_region,
            ttl_seconds=cfg.session_ttl_seconds,
        )
        if cfg.session_provider == "dynamodb"
        else SqliteSessionStore(cfg.sqlite_db_path, ttl_seconds=cfg.session_ttl_seconds)
    )

    retriever = HybridRetriever()
    retriever.index_documents(doc_store.list_documents(include_superseded=False))

    llm_provider = _build_llm(cfg)
    ingestion = SitemapIngestionService(
        store=doc_store,
        allowed_domains=cfg.allowed_domain_list,
        default_sitemap_url=cfg.sitemap_url,
        crawl_interval_hours=cfg.crawl_interval_hours,
        facts_engine=facts_engine,
    )
    orchestrator = CompassOrchestrator(
        settings=cfg,
        doc_store=doc_store,
        retriever=retriever,
        facts_engine=facts_engine,
        session_store=session_store,
        llm_provider=llm_provider,
        metrics=metrics,
    )

    return AppContainer(
        settings=cfg,
        metrics=metrics,
        doc_store=doc_store,
        retriever=retriever,
        facts_engine=facts_engine,
        session_store=session_store,
        llm_provider=llm_provider,
        ingestion=ingestion,
        orchestrator=orchestrator,
        active_config_version=cfg.config_version,
        config_history=[
            {"version": "2026.11.0", "note": "Initial seeded baseline"},
            {"version": cfg.config_version, "note": "Active AU Compass v1 release"},
        ],
    )


@lru_cache(maxsize=1)
def get_container() -> AppContainer:
    return create_container()
