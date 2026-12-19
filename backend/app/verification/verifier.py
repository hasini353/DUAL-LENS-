"""Evidence, effective-date, conflict, claim-level, and citation verification gate."""

from __future__ import annotations

import re
from urllib.parse import urlparse

from app.knowledge.hybrid_retriever import RetrievalHit
from app.models.schemas import (
    ClaimEvidenceItem,
    ConflictRecord,
    EvidenceStatus,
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


def build_citations(
    hits: list[RetrievalHit],
    *,
    requested_date: str | None = None,
    has_conflict: bool = False,
) -> list[SourceCitation]:
    """Convert retrieval hits into clickable, versioned source citations."""
    citations: list[SourceCitation] = []
    seen_urls: set[str] = set()
    for hit in hits:
        doc = hit.document
        if doc.canonical_url in seen_urls:
            continue
        seen_urls.add(doc.canonical_url)
        ev_status: EvidenceStatus = (
            "Conflicting"
            if has_conflict and not citations
            else "Superseded"
            if doc.status == "SUPERSEDED"
            else "Historical"
            if requested_date and doc.effective_date <= requested_date
            else "Verified"
        )
        citations.append(
            SourceCitation(
                doc_id=doc.doc_id,
                title=doc.title,
                url=doc.canonical_url,
                category=doc.category,
                section=doc.product_tags[0].replace("_", " ") if doc.product_tags else doc.category,
                page_number=None,
                published_at=doc.published_at,
                crawled_at=doc.crawled_at,
                effective_date=doc.effective_date,
                version=doc.version,
                status=doc.status,
                evidence_status=ev_status,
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


_GENERIC_CLAIM_WORDS = frozenset({
    "bank", "small", "finance", "customer", "customers", "official", "website",
    "page", "pages", "service", "services", "please", "check", "available", "provided",
    "subject", "applicable", "terms", "conditions", "may", "can", "will", "also", "more",
})


def _specific_tokens(text: str) -> list[str]:
    return [t for t in _tokenize_claim(text) if t not in _GENERIC_CLAIM_WORDS]


def verify_response_grounding(
    *,
    generated_text: str,
    hits: list[RetrievalHit],
    facts: list[StructuredFact],
    conflicts: list[ConflictRecord],
    guardrail_flags: list[str],
    route: QueryRoute = "rag",
    query_text: str = "",
    requested_date: str | None = None,
) -> VerificationSummary:
    """Verify every numeric figure, material claim, and citation host against individual sources."""
    if not hits:
        return VerificationSummary(
            grounded=False,
            evidence_score=0.0,
            evidence_status="Unavailable",
            claims_checked=0,
            claims_supported=0,
            numeric_claims_checked=0,
            numeric_claims_supported=0,
            has_conflict_warning=False,
            guardrail_flags=guardrail_flags,
            engine_mode="guardrail",
            facts_matched=len(facts),
            citation_domains_verified=True,
            unsupported_claims=[],
            rejected_claims=[],
            warnings=["No approved source documents retrieved for this query."],
            evidence_items=[],
        )

    source_units: list[dict[str, object]] = []
    for h in hits:
        text = f"{h.document.title} {h.document.clean_text}"
        source_units.append({
            "doc_id": h.document.doc_id,
            "url": h.document.canonical_url,
            "version": h.document.version,
            "section": h.document.product_tags[0].replace("_", " ") if h.document.product_tags else h.document.category,
            "effective_date": h.document.effective_date,
            "status": h.document.status,
            "text": text,
            "lower": text.lower(),
            "compact": text.lower().replace(" ", ""),
            "tokens": set(_specific_tokens(text)),
            "sentences": [s.strip() for s in re.split(r"(?<=[.!?।])\s+", h.document.clean_text) if len(s.strip()) > 15],
        })
    for f in facts:
        text = f"{f.product_name} {f.metric_name}: {f.metric_value} {f.conditions}"
        source_units.append({
            "doc_id": f"fact:{f.fact_id}",
            "url": f.source_url,
            "version": f.doc_version,
            "section": f"Fact Engine · {f.fact_type}",
            "effective_date": f.effective_date,
            "status": f.status,
            "text": text,
            "lower": text.lower(),
            "compact": text.lower().replace(" ", ""),
            "tokens": set(_specific_tokens(text)),
            "sentences": [text],
        })

    corpus_compact = " ".join(str(u["compact"]) for u in source_units)
    numeric_claims = NUMERIC_TOKEN_RE.findall(generated_text)
    supported_numbers = sum(
        1 for num in numeric_claims if num.lower().replace(" ", "") in corpus_compact
    )

    candidate_claims = [
        s.strip()
        for s in re.split(r"(?<=[.!?।])\s+|\n+", generated_text)
        if len(s.strip()) >= 20
        and not s.strip().startswith("Note:")
        and not s.strip().startswith("Heads up:")
    ]
    unsupported_claims: list[str] = []
    rejected_claims: list[str] = []
    evidence_items: list[ClaimEvidenceItem] = []
    supported_claim_count = 0

    for claim in candidate_claims:
        c_tokens = _specific_tokens(claim)
        c_nums = NUMERIC_TOKEN_RE.findall(claim)
        numeric_ok = all(num.lower().replace(" ", "") in corpus_compact for num in c_nums)
        best_unit = source_units[0]
        best_ratio = 0.0
        exact_sub = False
        prefix = claim[:32].lower()

        for unit in source_units:
            url = str(unit["url"])
            if not _is_approved_citation_url(url):
                continue
            if len(prefix) >= 16 and prefix in str(unit["lower"]):
                best_unit = unit
                best_ratio = 1.0
                exact_sub = True
                break
            if not c_tokens:
                continue
            u_tokens = unit["tokens"]
            assert isinstance(u_tokens, set)
            overlap = sum(1 for t in c_tokens if t in u_tokens)
            ratio = overlap / len(c_tokens)
            if ratio > best_ratio:
                best_ratio = ratio
                best_unit = unit

        host_ok = _is_approved_citation_url(str(best_unit["url"]))
        semantic_ok = (not c_tokens) or exact_sub or best_ratio >= 0.35
        supported = host_ok and semantic_ok and numeric_ok

        best_quote = None
        if supported:
            sents = best_unit["sentences"]
            assert isinstance(sents, list)
            if sents:
                best_quote = max(
                    sents,
                    key=lambda s: sum(1 for t in c_tokens if t in _specific_tokens(str(s))),
                )[:220]

        c_status: EvidenceStatus = "Verified"
        reason = "Claim and numeric values matched retrieved approved source."
        if not numeric_ok:
            c_status = "Unavailable"
            reason = "Rejected: numeric figure was not found in validated facts or retrieved sources."
            rejected_claims.append(claim[:140])
        elif not host_ok:
            c_status = "Unavailable"
            reason = "Rejected: source URL failed approved AU Bank domain verification."
            rejected_claims.append(claim[:140])
        elif not semantic_ok:
            c_status = "Partially verified"
            reason = f"Insufficient source overlap ({round(best_ratio * 100)}% specific terms matched)."
        elif best_unit["status"] == "SUPERSEDED":
            c_status = "Superseded"
            reason = "Matched historical superseded source version for requested date."
        elif requested_date and str(best_unit["effective_date"]) <= requested_date:
            c_status = "Historical"
            reason = f"Matched approved source effective as of {requested_date}."

        if supported:
            supported_claim_count += 1
        else:
            unsupported_claims.append(claim[:120])

        evidence_items.append(
            ClaimEvidenceItem(
                claim_text=claim[:240],
                supported=supported,
                source_doc_id=str(best_unit["doc_id"]) if supported else None,
                source_url=str(best_unit["url"]) if supported else None,
                source_version=int(best_unit["version"]) if supported and best_unit["version"] is not None else None,
                source_section=str(best_unit["section"]) if supported else None,
                supporting_quote=best_quote if supported else None,
                effective_date=str(best_unit["effective_date"]) if supported else None,
                numeric_verified=numeric_ok,
                status=c_status,
                reason=reason,
            )
        )

    citation_domains_verified = all(
        _is_approved_citation_url(h.document.canonical_url) for h in hits
    )
    claims_checked = max(1, len(numeric_claims) + len(candidate_claims))
    claims_supported = supported_numbers + supported_claim_count
    matched_conflicts = find_relevant_conflicts(hits, conflicts, query_text=query_text)

    warnings: list[str] = []
    if not citation_domains_verified:
        warnings.append("One or more citations failed approved domain allowlist verification.")
    if supported_numbers < len(numeric_claims):
        warnings.append(
            f"{len(numeric_claims) - supported_numbers} numeric figure(s) could not be verified against retrieved sources and were flagged."
        )
    if matched_conflicts:
        warnings.append(
            f"Conflicting active source notice detected: {'; '.join(c.metric_name for c in matched_conflicts)}."
        )
    if hits[0].document.status == "SUPERSEDED":
        warnings.append(
            f"Historical / superseded schedule version (v{hits[0].document.version}) returned for requested date."
        )

    top_score = round(hits[0].score, 4)
    grounded = (
        top_score > 0.0
        and supported_numbers == len(numeric_claims)
        and citation_domains_verified
        and len(unsupported_claims) == 0
    )

    if not citation_domains_verified or (candidate_claims and supported_claim_count == 0) or supported_numbers < len(numeric_claims):
        ev_status: EvidenceStatus = (
            "Unavailable"
            if len(unsupported_claims) == len(candidate_claims) and supported_numbers == 0
            else "Partially verified"
        )
    elif matched_conflicts:
        ev_status = "Conflicting"
    elif hits[0].document.status == "SUPERSEDED":
        ev_status = "Superseded"
    elif requested_date and hits[0].document.effective_date <= requested_date:
        ev_status = "Historical"
    elif not grounded:
        ev_status = "Partially verified"
    else:
        ev_status = "Verified"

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
        evidence_status=ev_status,
        claims_checked=claims_checked,
        claims_supported=claims_supported,
        numeric_claims_checked=len(numeric_claims),
        numeric_claims_supported=supported_numbers,
        has_conflict_warning=bool(matched_conflicts),
        conflict_details=conflict_details,
        guardrail_flags=guardrail_flags,
        engine_mode=engine_mode,
        facts_matched=len(facts),
        citation_domains_verified=citation_domains_verified,
        unsupported_claims=unsupported_claims,
        rejected_claims=rejected_claims,
        warnings=warnings,
        evidence_items=evidence_items,
    )
