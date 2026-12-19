"""Evidence, effective-date, conflict, claim-level, and citation verification gate."""

from __future__ import annotations

import re
from urllib.parse import urlparse

from app.knowledge.hybrid_retriever import RetrievalHit
from app.models.schemas import (
    ConflictRecord,
    QueryRoute,
    SourceCitation,
    StructuredFact,
    VerificationSummary,
)

NUMERIC_TOKEN_RE = re.compile(r"(?:₹\s?\d[\d,]*(?:\.\d+)?|\b\d+(?:\.\d+)?%)")
APPROVED_CITATION_HOSTS = {"au.bank.in", "www.au.bank.in", "aubank.in", "www.aubank.in"}
_CLAIM_STOP_WORDS = frozenset({
    "the", "and", "for", "with", "from", "that", "this", "your", "you", "are",
    "was", "can", "may", "has", "have", "not", "only", "per", "bank", "aubank",
})


def _is_approved_citation_url(url: str) -> bool:
    try:
        host = (urlparse(url).hostname or "").lower()
        return host in APPROVED_CITATION_HOSTS or host.endswith(".au.bank.in")
    except ValueError:
        return False


def _tokenize_claim(text: str) -> list[str]:
    return [
        w
        for w in re.findall(r"[a-z0-9\u0900-\u097f]{3,}", text.lower())
        if w not in _CLAIM_STOP_WORDS
    ]


def build_citations(hits: list[RetrievalHit]) -> list[SourceCitation]:
    """Convert retrieval hits into clickable, versioned source citations."""
    citations: list[SourceCitation] = []
    seen_urls: set[str] = set()
    for hit in hits:
        doc = hit.document
        if doc.canonical_url in seen_urls:
            continue
        seen_urls.add(doc.canonical_url)
        citations.append(
            SourceCitation(
                doc_id=doc.doc_id,
                title=doc.title,
                url=doc.canonical_url,
                category=doc.category,
                effective_date=doc.effective_date,
                version=doc.version,
                status=doc.status,
                snippet=hit.matched_snippet,
                relevance_score=hit.score,
            )
        )
    return citations


_CONFLICT_GENERIC_TOKENS = frozenset({
    "fee", "fees", "charge", "charges", "notice", "alignment", "annual", "service",
    "official", "current", "card", "cards", "account", "accounts",
})


def find_relevant_conflicts(
    hits: list[RetrievalHit],
    conflicts: list[ConflictRecord],
    query_text: str = "",
) -> list[ConflictRecord]:
    if not hits:
        return []
    hit_urls = {h.document.canonical_url for h in hits}
    match_tokens = {
        t
        for t in _tokenize_claim(f"{query_text} {hits[0].document.title}")
        if t not in _CONFLICT_GENERIC_TOKENS
    }
    matched: list[ConflictRecord] = []
    for conflict in conflicts:
        if conflict.resolution_status != "UNRESOLVED":
            continue
        if not (hit_urls & set(conflict.source_urls)):
            continue
        metric_tokens = [
            t
            for t in _tokenize_claim(
                f"{conflict.product_slug.replace('-', ' ')} {conflict.metric_name}"
            )
            if t not in _CONFLICT_GENERIC_TOKENS
        ]
        if not metric_tokens:
            if hits[0].document.canonical_url in conflict.source_urls:
                matched.append(conflict)
        elif any(t in match_tokens for t in metric_tokens):
            matched.append(conflict)
    return matched


def verify_response_grounding(
    *,
    generated_text: str,
    hits: list[RetrievalHit],
    facts: list[StructuredFact],
    conflicts: list[ConflictRecord],
    guardrail_flags: list[str],
    route: QueryRoute = "rag",
    query_text: str = "",
) -> VerificationSummary:
    """Verify every numeric figure, sentence claim, and citation host against retrieved evidence."""
    if not hits:
        return VerificationSummary(
            grounded=False,
            evidence_score=0.0,
            claims_checked=0,
            claims_supported=0,
            has_conflict_warning=False,
            guardrail_flags=guardrail_flags,
            engine_mode="guardrail",
            facts_matched=len(facts),
            citation_domains_verified=True,
            unsupported_claims=[],
        )

    raw_corpus = " ".join(
        [f"{h.document.title} {h.document.clean_text}" for h in hits]
        + [f"{f.product_name} {f.metric_name} {f.metric_value} {f.conditions}" for f in facts]
    )
    corpus_lower = raw_corpus.lower()
    corpus_compact = corpus_lower.replace(" ", "")
    corpus_tokens = set(_tokenize_claim(raw_corpus))

    numeric_claims = NUMERIC_TOKEN_RE.findall(generated_text)
    supported_numbers = sum(
        1 for num in numeric_claims if num.lower().replace(" ", "") in corpus_compact
    )

    candidate_claims = [
        s.strip()
        for s in re.split(r"(?<=[.!?])\s+|\n+", generated_text)
        if len(s.strip()) >= 20
        and not s.strip().startswith("Note:")
        and not s.strip().startswith("Heads up:")
    ]
    unsupported_claims: list[str] = []
    supported_claim_count = 0
    for claim in candidate_claims:
        c_tokens = _tokenize_claim(claim)
        if not c_tokens:
            supported_claim_count += 1
            continue
        overlap = sum(1 for t in c_tokens if t in corpus_tokens)
        if (overlap / len(c_tokens)) >= 0.25 or claim[:32].lower() in corpus_lower:
            supported_claim_count += 1
        else:
            unsupported_claims.append(claim[:120])

    citation_domains_verified = all(
        _is_approved_citation_url(h.document.canonical_url) for h in hits
    )
    claims_checked = max(1, len(numeric_claims) + len(candidate_claims))
    claims_supported = supported_numbers + supported_claim_count
    matched_conflicts = find_relevant_conflicts(hits, conflicts, query_text=query_text)

    top_score = round(hits[0].score, 4)
    grounded = (
        top_score > 0.0
        and supported_numbers == len(numeric_claims)
        and citation_domains_verified
        and len(unsupported_claims) == 0
    )

    if facts:
        engine_mode = "structured_facts" if route == "facts" else "dual_engine"
    else:
        engine_mode = "hybrid_rag"

    conflict_details = (
        "; ".join(f"{c.metric_name} ({' vs '.join(c.values)})" for c in matched_conflicts)
        if matched_conflicts
        else None
    )

    return VerificationSummary(
        grounded=grounded,
        evidence_score=top_score,
        claims_checked=claims_checked,
        claims_supported=claims_supported,
        has_conflict_warning=bool(matched_conflicts),
        conflict_details=conflict_details,
        guardrail_flags=guardrail_flags,
        engine_mode=engine_mode,
        facts_matched=len(facts),
        citation_domains_verified=citation_domains_verified,
        unsupported_claims=unsupported_claims,
    )
