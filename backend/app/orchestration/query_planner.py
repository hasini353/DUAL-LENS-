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
    r"\b(it|its|that|this|those|them|these|they|their|there|here|same|iska|iski|iske|uska|uski|uske|isme|usme|wahan|yahan)\b",
    re.IGNORECASE,
)

STANDALONE_TOPIC_RE = re.compile(
    r"\b(savings|current|credit|debit|card|cards|zenith|lit|loan|loans|home|personal|fd|fixed|deposit|deposits|rd|recurring|dicgc|privacy|disclosure|disclosures|complaint|complaints|grievance|nodal|schedule|charges|fees|neft|rtgs|imps|upi|nri|nre|nro|locker|fastag|msme|gold|amb|aqb|mitc|vkyc|kyc|khata|karz|vyapar|notice|notices)\b",
    re.IGNORECASE,
)

OUT_OF_SCOPE_PATTERNS = [
    re.compile(r"\b(weather|forecast|cricket|ipl|movie|recipe|bitcoin|stock\s+tip|crypto|horoscope)\b", re.IGNORECASE),
    re.compile(r"\b(instagram|facebook|whatsapp|youtube|netflix|spotify|tiktok|snapchat|gmail|physics|poem|poetry|essay|celebrity|politics|election)\b", re.IGNORECASE),
    re.compile(r"\b(hdfc|icici|sbi|axis\s+bank|kotak|yes\s+bank|indusind|pnb)\b.*\b(rate|rates|charges|fee|fees|account|card|loan|fd)\b", re.IGNORECASE),
]

PURE_PHYSICS_QUANTUM_RE = re.compile(
    r"\bquantum\b(?!.*\b(account|deposit|card|loan|bank|fee|rate|savings|plan)\b)",
    re.IGNORECASE,
)

UNPUBLISHED_PROMO_RE = re.compile(
    r"\b(coupon\s+code|promo\s+code|voucher\s+code|discount\s+code|secret\s+code|hidden\s+offer|referral\s+code)\b",
    re.IGNORECASE,
)

UNSUPPORTED_PRODUCT_PHRASE_RE = re.compile(
    r"\b(car\s+loans?|auto\s+loans?|vehicle\s+loans?|education\s+loans?|study\s+loans?|student\s+loans?|two[-\s]?wheeler\s+loans?|crypto\s+wallet|cryptocurrency|staking|nft|metaverse|mars\s+account|quantum\s+space)\b",
    re.IGNORECASE,
)

FUTURE_PROJECTION_RE = re.compile(
    r"\b(?:will\s+(?:the\s+)?(?:au\s+bank\s+)?.*?\b(?:rate|rates|fee|fees|charge|charges|interest|apr|amb|aqb|limit|limits)\b.*?\b(20\d{2})\b|\b(?:rate|rates|fee|fees|charge|charges|interest|apr|amb|aqb|limit|limits)\b.*?\bin\s+(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+)?(20\d{2})\b)",
    re.IGNORECASE,
)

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
    return any(p.search(query) for p in OUT_OF_SCOPE_PATTERNS) or bool(PURE_PHYSICS_QUANTUM_RE.search(query))


def detect_unavailable_entity_or_temporal(raw_query: str, max_year: int = 2026) -> tuple[bool, str | None, str | None]:
    """Fail-closed entity & temporal guard aligned with local-server/src/orchestrator.ts."""
    m = FUTURE_PROJECTION_RE.search(raw_query)
    if m:
        yr = int(m.group(1) or m.group(2))
        if yr > max_year:
            return (
                True,
                f"Future Rate Unavailable ({yr})",
                f"Verified AU Bank rates, fees, and policies for {yr} have not been published in the currently indexed official sources (latest indexed schedule is from {max_year}).",
            )
    if UNPUBLISHED_PROMO_RE.search(raw_query):
        return (
            True,
            "Promotional Code Not in Official Index",
            "Exact promotional coupon codes, voucher codes, or hidden zero-fee offers are not available in the indexed public AU Bank documentation.",
        )
    pm = UNSUPPORTED_PRODUCT_PHRASE_RE.search(raw_query)
    if pm:
        return (
            True,
            "Product Not Found in Indexed Official Sources",
            f"I could not find verified official AU Bank documentation for '{pm.group(0)}' in the currently indexed sources.",
        )
    return (False, None, None)


def decompose_query(raw_query: str) -> list[str]:
    cleaned = re.sub(
        r"^(?:explain|summarize|compare|describe|tell\s+me\s+about|how\s+do|how\s+does|what\s+are)\s+",
        "",
        raw_query,
        flags=re.IGNORECASE,
    ).rstrip("?.! ").strip()
    if "," not in cleaned and not re.search(r"\b(?:and|vs|versus)\b", cleaned, re.IGNORECASE):
        return []
    parts = [
        re.sub(r"^(?:au\s+bank(?:'s)?\s+|where\s+can\s+they\s+check\s+)", "", p, flags=re.IGNORECASE).strip()
        for p in re.split(r"(?:\s*,\s*(?:and\s+)?|\s+and\s+|\s+;\s+|\s+vs\.?\s+|\s+versus\s+)", cleaned, flags=re.IGNORECASE)
    ]
    unique: list[str] = []
    for p in parts:
        if len(p) >= 3 and p.lower() not in {u.lower() for u in unique}:
            unique.append(p)
    return unique[:4] if len(unique) >= 2 else []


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
