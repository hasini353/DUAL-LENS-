"""Administrator control, crawl refresh, conflict inspection, config rollback & telemetry routes."""

from __future__ import annotations

import hmac
from functools import lru_cache

from fastapi import APIRouter, Depends, Header, HTTPException

from app.core.container import AppContainer, get_container
from app.models.schemas import (
    CanonicalDocument,
    ConfigRollbackRequest,
    ConflictRecord,
    CrawlRefreshRequest,
    CrawlScheduleRequest,
    CrawlStatusResponse,
    StructuredFact,
)

router = APIRouter(prefix="/admin", tags=["admin"])


@lru_cache(maxsize=4)
def _resolve_ssm_admin_token(param_name: str, region: str) -> str | None:
    if not param_name:
        return None
    try:
        import boto3  # type: ignore[import-untyped]

        ssm = boto3.client("ssm", region_name=region)
        resp = ssm.get_parameter(Name=param_name, WithDecryption=True)
        return str(resp["Parameter"]["Value"])
    except Exception:
        return None


def require_admin(
    x_admin_token: str | None = Header(default=None),
    container: AppContainer = Depends(get_container),
) -> None:
    expected = (
        _resolve_ssm_admin_token(
            container.settings.admin_token_param_name,
            container.settings.aws_region,
        )
        or container.settings.admin_api_token
    )
    if container.settings.app_env != "local" and (not expected or expected == "local-admin-dev-token"):
        raise HTTPException(
            status_code=503,
            detail="Admin API token is not securely configured for non-local environment.",
        )
    if expected and not hmac.compare_digest(x_admin_token or "", expected):
        raise HTTPException(status_code=401, detail="Invalid or missing X-Admin-Token header.")


def require_admin_non_local(
    x_admin_token: str | None = Header(default=None),
    container: AppContainer = Depends(get_container),
) -> None:
    if container.settings.app_env != "local":
        require_admin(x_admin_token=x_admin_token, container=container)


@router.get("/crawl/status", response_model=CrawlStatusResponse)
async def get_crawl_status(
    _: None = Depends(require_admin_non_local),
    container: AppContainer = Depends(get_container),
) -> CrawlStatusResponse:
    return container.ingestion.get_status()


@router.post("/crawl/schedule", response_model=CrawlStatusResponse)
async def update_crawl_schedule(
    payload: CrawlScheduleRequest,
    _: None = Depends(require_admin),
    container: AppContainer = Depends(get_container),
) -> CrawlStatusResponse:
    return container.ingestion.set_auto_refresh_schedule(
        enabled=payload.enabled,
        interval_seconds=payload.interval_seconds,
        mode=payload.mode,
    )


@router.post("/crawl/refresh", response_model=CrawlStatusResponse)
async def trigger_crawl_refresh(
    payload: CrawlRefreshRequest,
    _: None = Depends(require_admin),
    container: AppContainer = Depends(get_container),
) -> CrawlStatusResponse:
    try:
        snapshot_root = (
            container.settings.snapshot_root_dir
            if container.settings.app_env != "local"
            else None
        )
        status = await container.ingestion.run_refresh(
            mode=payload.mode,
            trigger="admin_manual",
            sitemap_url=payload.sitemap_url,
            snapshot_dir=payload.snapshot_dir,
            snapshot_root_dir=snapshot_root,
            max_urls=payload.max_urls,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    container.orchestrator.refresh_index()
    return status


@router.get("/documents", response_model=list[CanonicalDocument])
async def list_documents(
    include_superseded: bool = False,
    search: str = "",
    category: str = "",
    _: None = Depends(require_admin_non_local),
    container: AppContainer = Depends(get_container),
) -> list[CanonicalDocument]:
    docs = container.doc_store.list_documents(include_superseded=include_superseded)
    if search.strip():
        needle = search.strip().lower()
        docs = [
            d
            for d in docs
            if needle in d.title.lower()
            or needle in d.canonical_url.lower()
            or needle in d.doc_id.lower()
        ]
    if category.strip():
        cat = category.strip().lower()
        docs = [d for d in docs if d.category.lower() == cat]
    return docs


@router.get("/facts", response_model=list[StructuredFact])
async def list_facts(
    requested_date: str | None = None,
    _: None = Depends(require_admin_non_local),
    container: AppContainer = Depends(get_container),
) -> list[StructuredFact]:
    return container.facts_engine.list_facts(requested_date=requested_date)


@router.get("/conflicts", response_model=list[ConflictRecord])
async def list_conflicts(
    _: None = Depends(require_admin_non_local),
    container: AppContainer = Depends(get_container),
) -> list[ConflictRecord]:
    return container.doc_store.list_conflicts()


@router.get("/metrics")
async def get_metrics(
    _: None = Depends(require_admin_non_local),
    container: AppContainer = Depends(get_container),
) -> dict[str, object]:
    return {
        "environment": container.settings.app_env,
        "llm_provider": container.settings.llm_provider,
        "config_version": container.active_config_version,
        "documents_current": len(container.doc_store.list_documents(include_superseded=False)),
        "documents_total_versions": len(container.doc_store.list_documents(include_superseded=True)),
        "telemetry": container.metrics.snapshot(),
    }


@router.get("/config")
async def get_config_state(
    _: None = Depends(require_admin_non_local),
    container: AppContainer = Depends(get_container),
) -> dict[str, object]:
    return {
        "active_config_version": container.active_config_version,
        "api_version": container.settings.api_version,
        "max_output_tokens": container.settings.max_output_tokens,
        "crawl_interval_hours": container.settings.crawl_interval_hours,
        "allowed_domains": container.settings.allowed_domain_list,
        "history": container.config_history,
    }


@router.post("/config/rollback")
async def rollback_config(
    payload: ConfigRollbackRequest,
    _: None = Depends(require_admin),
    container: AppContainer = Depends(get_container),
) -> dict[str, object]:
    known = {item["version"] for item in container.config_history}
    if payload.target_version not in known:
        raise HTTPException(status_code=404, detail="Target configuration version not found.")
    container.active_config_version = payload.target_version
    container.config_history.append(
        {"version": payload.target_version, "note": f"Rollback: {payload.reason}"}
    )
    return {
        "status": "rolled_back",
        "active_config_version": container.active_config_version,
        "history": container.config_history,
    }
