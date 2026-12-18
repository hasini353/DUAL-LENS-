"""Query planner: multi-turn pronoun resolution, intent routing, and out-of-scope detection."""

from __future__ import annotations

import re
from dataclasses import dataclass

from app.guardrails.output_guard import (
    is_account_escalation_query,
    is_personalized_advice_query,
)
from app.models.schemas import QueryRoute
from app.orchestration.session_store import SessionState

FOLLOW_UP_PRONOUNS = re.compile(
    r"\b(it|its|that|this|those|them|same|iska|iski|iske|uska|uski|uske|isme)\b",
    re.IGNORECASE,
)

STANDALONE_TOPIC_RE = re.compile(
    r"\b(savings|current|credit|debit|card|cards|zenith|lit|loan|loans|home|personal|fd|fixed|deposit|deposits|dicgc|privacy|disclosure|complaint|grievance|schedule|charges|fees|neft|rtgs|imps|amb|aqb|mitc|vkyc|kyc|khata|karz|vyapar)\b",
    re.IGNORECASE,
)

OUT_OF_SCOPE_PATTERNS = [
    re.compile(r"\b(weather|forecast|cricket|ipl|movie|recipe|bitcoin|stock\s+tip|crypto|horoscope)\b", re.IGNORECASE),
    re.compile(r"\b(instagram|facebook|whatsapp|youtube|netflix|spotify|tiktok|snapchat|gmail|quantum|physics|poem|poetry|essay|celebrity|politics|election)\b", re.IGNORECASE),
    re.compile(r"\b(hdfc|icici|sbi|axis\s+bank|kotak|yes\s+bank|indusind|pnb)\b.*\b(rate|rates|charges|fee|fees|account|card|loan|fd)\b", re.IGNORECASE),
]

COMPARISON_PATTERNS = re.compile(
    r"\b(compare|difference|versus|vs|between|tulna|suitable\s+for\s+me)\b",
    re.IGNORECASE,
)

FACT_PATTERNS = re.compile(
    r"\b(fee|fees|charge|charges|tariff|minimum|limit|limits|rate|penalty|documents|kyc|required|shulk|kitna)\b",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class QueryPlan:
    route: QueryRoute
    resolved_query: str
    used_context: bool
    is_personalized_advice: bool


def is_out_of_scope_query(query: str) -> bool:
    return any(p.search(query) for p in OUT_OF_SCOPE_PATTERNS)


def plan_query(
    normalized_query: str,
    raw_query: str,
    session: SessionState,
) -> QueryPlan:
    """Resolve follow-up context and select retrieval/escalation strategy."""
    resolved = normalized_query
    used_context = False

    is_short_ambiguous = (
        len(raw_query.split()) <= 4 and not STANDALONE_TOPIC_RE.search(normalized_query)
    )

    if session.last_topic_summary and (
        FOLLOW_UP_PRONOUNS.search(raw_query) or is_short_ambiguous
    ):
        tags = " ".join(session.last_product_tags).replace("_", " ")
        resolved = f"{normalized_query} {session.last_topic_summary} {tags}".strip()
        used_context = True

    if is_out_of_scope_query(raw_query):
        return QueryPlan(
            route="refuse",
            resolved_query=resolved,
            used_context=used_context,
            is_personalized_advice=False,
        )

    if is_account_escalation_query(raw_query):
        return QueryPlan(
            route="escalate",
            resolved_query=resolved,
            used_context=used_context,
            is_personalized_advice=False,
        )

    personalized = is_personalized_advice_query(raw_query)
    if COMPARISON_PATTERNS.search(resolved) or personalized:
        return QueryPlan(
            route="hybrid",
            resolved_query=resolved,
            used_context=used_context,
            is_personalized_advice=personalized,
        )

    if FACT_PATTERNS.search(resolved):
        return QueryPlan(
            route="facts",
            resolved_query=resolved,
            used_context=used_context,
            is_personalized_advice=False,
        )

    return QueryPlan(
        route="rag",
        resolved_query=resolved,
        used_context=used_context,
        is_personalized_advice=False,
    )
