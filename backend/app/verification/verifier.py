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
    "offers", "offer", "including", "based", "per", "under", "listed", "details",
})

_PRODUCT_IDENTITY_RULES: list[tuple[str, re.Pattern[str]]] = [
    ("savings_account", re.compile(r"\b(savings?\s*(?:account|khata|deposit)?|bachat|digital\s+savings|royale\s+savings)\b", re.I)),
    ("current_account", re.compile(r"\b(current\s+account|power\s+zero[-\s]?balance|business\s+account)\b", re.I)),
    ("fixed_deposit", re.compile(r"\b(fixed\s+deposit|fd\b|fds\b|tax[-\s]?saver\s+fd|non[-\s]?callable)\b", re.I)),
    ("recurring_deposit", re.compile(r"\b(recurring\s+deposit|rd\b|rds\b)\b", re.I)),
    ("zenith_plus", re.compile(r"\b(zenith\+|zenithplus|zenith\s+plus)\b", re.I)),
    ("lit_card", re.compile(r"\b(au\s+lit|lit\s+(?:credit\s+)?card|live\s+it\s+today)\b", re.I)),
    ("credit_card", re.compile(r"\b(credit\s+card|credit\s+cards)\b", re.I)),
    ("debit_card", re.compile(r"\b(debit\s+card|debit\s+cards|green\s+pin|rupay|visa\s+debit)\b", re.I)),
    ("personal_loan", re.compile(r"\b(personal\s+loan|personal\s+loans)\b", re.I)),
    ("home_loan", re.compile(r"\b(home\s+loan|housing\s+loan|home\s+loans)\b", re.I)),
    ("gold_loan", re.compile(r"\b(gold\s+loan|jewellery\s+pledge)\b", re.I)),
    ("lap", re.compile(r"\b(loan\s+against\s+property|\blap\b)\b", re.I)),
    ("msme_loan", re.compile(r"\b(msme|business\s+loan|working\s+capital)\b", re.I)),
    ("locker", re.compile(r"\b(safe\s+deposit\s+locker|bank\s+locker|locker)\b", re.I)),
    ("nri_upi", re.compile(r"\b(nri|nre|nro|fcnr)\b", re.I)),
    ("fastag", re.compile(r"\b(fastag|netc|toll)\b", re.I)),
    ("neft_rtgs_imps", re.compile(r"\b(neft|rtgs|imps)\b", re.I)),
    ("dicgc", re.compile(r"\b(dicgc|deposit\s+insurance)\b", re.I)),
]

_METRIC_IDENTITY_RULES: list[tuple[str, re.Pattern[str]]] = [
    ("interest_rate", re.compile(r"\b(interest\s+rate|apr|yield|byaj|rate\s+of\s+interest|%\s*p\.?a\.?)\b", re.I)),
    ("fee_charge", re.compile(r"\b(fee|fees|charge|charges|tariff|penalty|rental|markup|joining|annual\s+fee|replacement|shulk)\b", re.I)),
    ("min_balance", re.compile(r"\b(minimum\s+balance|amb\b|aqb\b|average\s+(?:monthly|quarterly)\s+balance)\b", re.I)),
    ("limit_floor", re.compile(r"\b(limit|limits|minimum\s+transaction|maximum|coverage|up\s+to|insured|floor)\b", re.I)),
    ("kyc_docs", re.compile(r"\b(kyc|vkyc|pan\b|aadhaar|passport|voter\s+id|driving\s+licence|document|documents|ovd|gst\b|udyam|itr\b)\b", re.I)),
    ("premature_rule", re.compile(r"\b(premature|early\s+closure|lock[-\s]?in|callable)\b", re.I)),
]


def _specific_tokens(text: str) -> list[str]:
    return [t for t in _tokenize_claim(text) if t not in _GENERIC_CLAIM_WORDS]


def _infer_products(text: str) -> set[str]:
    return {pid for pid, pat in _PRODUCT_IDENTITY_RULES if pat.search(text)}


def _infer_metrics(text: str) -> set[str]:
    return {mid for mid, pat in _METRIC_IDENTITY_RULES if pat.search(text)}


def _extract_numeric_units(text: str) -> list[tuple[str, str]]:
    out: list[tuple[str, str]] = []
    for raw in NUMERIC_TOKEN_RE.findall(text):
        compact = raw.lower().replace(" ", "")
        unit = "INR" if "₹" in compact else ("PCT" if "%" in compact else "NONE")
        out.append((compact, unit))
    return out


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
    """Verify each distinct material claim against ONE bound approved source unit (product, metric, number, unit, version, quote)."""
    if not hits:
        return VerificationSummary(
            grounded=False,
            evidence_score=0.0,
            evidence_status="Unavailable",
            claims_checked=0,
            claims_supported=0,
            numeric_claims_checked=0,
            numeric_claims_supported=0,
            entailment_mode="deterministic_passage_and_fact",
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
        tag_text = " ".join(h.document.product_tags).replace("_", " ")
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
            "products": _infer_products(f"{h.document.title} {tag_text} {h.document.clean_text}"),
            "metrics": _infer_metrics(text),
            "sentences": [s.strip() for s in re.split(r"(?<=[.!?।])\s+", h.document.clean_text) if len(s.strip()) > 15],
            "is_fact": False,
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
            "products": _infer_products(f"{f.product_slug.replace('-', ' ')} {f.product_name}"),
            "metrics": _infer_metrics(f"{f.fact_type.replace('_', ' ')} {f.metric_name} {f.metric_value}"),
            "sentences": [text],
            "is_fact": True,
        })

    candidate_claims = [
        re.sub(r"^[-*•#\s]+", "", s).strip()
        for s in re.split(r"(?<=[.!?।])\s+|\n+", generated_text)
        if len(s.strip()) >= 20
        and not s.strip().startswith("Note:")
        and not s.strip().startswith("Heads up:")
        and not s.strip().endswith(":")
    ]
    unsupported_claims: list[str] = []
    rejected_claims: list[str] = []
    evidence_items: list[ClaimEvidenceItem] = []
    supported_claim_count = 0
    total_numeric_checked = 0
    total_numeric_supported = 0

    for claim in candidate_claims:
        c_tokens = _specific_tokens(claim)
        c_nums = _extract_numeric_units(claim)
        c_products = _infer_products(claim)
        c_metrics = _infer_metrics(claim)
        total_numeric_checked += len(c_nums)
        prefix = claim[:32].lower()

        best: dict[str, object] = {
            "unit": None, "quote": None, "ratio": 0.0, "quote_ratio": 0.0,
            "exact_sub": False, "host_ok": False, "version_ok": False,
            "product_matched": False, "metric_matched": False,
            "numeric_ok": len(c_nums) == 0, "unit_ok": len(c_nums) == 0,
            "quote_ok": False, "score": -1.0,
        }

        for unit in source_units:
            url = str(unit["url"])
            host_ok = _is_approved_citation_url(url)
            eff = str(unit["effective_date"])
            version_ok = (eff <= requested_date) if requested_date else (str(unit["status"]) == "CURRENT")
            u_products = unit["products"]
            assert isinstance(u_products, set)
            u_lower = str(unit["lower"])
            product_matched = (not c_products) or all(
                (p in u_products) or (p in {"zenith_plus", "lit_card"} and "credit_card" in u_products and p.split("_")[0] in u_lower)
                for p in c_products
            )
            u_metrics = unit["metrics"]
            assert isinstance(u_metrics, set)
            metric_matched = (not c_metrics) or any(m in u_metrics for m in c_metrics)
            exact_sub = len(prefix) >= 18 and prefix in u_lower
            u_tokens = unit["tokens"]
            assert isinstance(u_tokens, set)
            doc_ratio = (sum(1 for t in c_tokens if t in u_tokens) / len(c_tokens)) if c_tokens else 0.0
            ratio = 1.0 if exact_sub else doc_ratio

            sents = unit["sentences"]
            assert isinstance(sents, list)
            chosen_quote: str | None = None
            chosen_q_ratio = 0.0
            chosen_has_nums = len(c_nums) == 0
            chosen_has_units = len(c_nums) == 0
            for s in sents:
                s_str = str(s)
                s_low = s_str.lower()
                s_comp = s_low.replace(" ", "")
                s_toks = set(_specific_tokens(s_str))
                q_ov = (sum(1 for t in c_tokens if t in s_toks) / len(c_tokens)) if c_tokens else 0.0
                has_nums = all(num in s_comp for num, _ in c_nums)
                has_units = all(
                    ("₹" in s_low or "inr" in s_low or "rupee" in s_low) if unit_kind == "INR"
                    else ("%" in s_str if unit_kind == "PCT" else True)
                    for _, unit_kind in c_nums
                )
                rank = (2 if (has_nums and has_units) else 0) + q_ov + (1.0 if exact_sub and prefix[:20] in s_low else 0.0)
                best_rank = (2 if (chosen_has_nums and chosen_has_units) else 0) + chosen_q_ratio
                if chosen_quote is None or rank > best_rank:
                    chosen_quote = s_str
                    chosen_q_ratio = q_ov
                    chosen_has_nums = has_nums
                    chosen_has_units = has_units

            u_comp = str(unit["compact"])
            numeric_ok = (len(c_nums) == 0) or (chosen_has_nums and all(num in u_comp for num, _ in c_nums))
            unit_ok = (len(c_nums) == 0) or chosen_has_units
            quote_ok = (
                exact_sub
                or (bool(unit["is_fact"]) and product_matched and metric_matched and numeric_ok and unit_ok)
                or (chosen_quote is not None and numeric_ok and unit_ok and (chosen_q_ratio >= (0.35 if c_nums else 0.45)))
            )
            score = (
                (10.0 if host_ok else 0.0)
                + (5.0 if version_ok else 0.0)
                + (6.0 if product_matched else 0.0)
                + (4.0 if metric_matched else 0.0)
                + (8.0 if (numeric_ok and unit_ok) else 0.0)
                + (4.0 if quote_ok else 0.0)
                + ratio * 3.0
                + chosen_q_ratio * 2.0
            )
            if score > float(best["score"]):
                best = {
                    "unit": unit, "quote": chosen_quote, "ratio": ratio,
                    "quote_ratio": chosen_q_ratio, "exact_sub": exact_sub,
                    "host_ok": host_ok, "version_ok": version_ok,
                    "product_matched": product_matched, "metric_matched": metric_matched,
                    "numeric_ok": numeric_ok, "unit_ok": unit_ok,
                    "quote_ok": quote_ok, "score": score,
                }

        b_unit = best["unit"]
        if best["numeric_ok"] and best["unit_ok"] and best["product_matched"] and best["version_ok"]:
            total_numeric_supported += len(c_nums)

        semantic_strong = (
            (not c_tokens)
            or bool(best["exact_sub"])
            or (isinstance(b_unit, dict) and bool(b_unit["is_fact"]) and bool(best["product_matched"]) and bool(best["metric_matched"]) and float(best["ratio"]) >= 0.5)
            or (float(best["ratio"]) >= 0.6 and float(best["quote_ratio"]) >= 0.45)
        )
        supported = bool(
            isinstance(b_unit, dict)
            and best["host_ok"]
            and best["version_ok"]
            and best["product_matched"]
            and best["metric_matched"]
            and best["numeric_ok"]
            and best["unit_ok"]
            and best["quote_ok"]
            and semantic_strong
        )

        c_status: EvidenceStatus = "Verified"
        reason = "Claim, product identity, metric, numeric/unit values, and supporting quote verified against a single approved source."
        if not best["host_ok"]:
            c_status = "Unavailable"
            reason = "Rejected: source URL failed approved AU Bank domain verification."
            rejected_claims.append(claim[:140])
        elif not best["version_ok"]:
            c_status = "Historical" if requested_date else "Superseded"
            reason = "Rejected for current answer: only a superseded/out-of-date source version matched."
            rejected_claims.append(claim[:140])
        elif not best["product_matched"]:
            c_status = "Unavailable"
            reason = f"Rejected: product mismatch — cited source does not match claimed product ({', '.join(sorted(c_products))})."
            rejected_claims.append(claim[:140])
        elif not best["numeric_ok"] or not best["unit_ok"]:
            c_status = "Unavailable"
            reason = "Rejected: numeric figure or currency/unit was not found inside the bound source passage for this product."
            rejected_claims.append(claim[:140])
        elif not best["metric_matched"]:
            c_status = "Partially verified"
            reason = f"Metric mismatch — source passage does not confirm the claimed metric ({', '.join(sorted(c_metrics))})."
            rejected_claims.append(claim[:140])
        elif not best["quote_ok"] or not semantic_strong:
            c_status = "Partially verified" if float(best["ratio"]) >= 0.4 else "Unavailable"
            reason = f"Fail-closed: deterministic overlap ({round(float(best['ratio']) * 100)}% doc / {round(float(best['quote_ratio']) * 100)}% quote) cannot prove entailment without an NLI model."
            if c_status == "Unavailable":
                rejected_claims.append(claim[:140])
        elif isinstance(b_unit, dict) and b_unit["status"] == "SUPERSEDED":
            c_status = "Superseded"
            reason = "Matched historical superseded source version for requested date."
        elif requested_date and isinstance(b_unit, dict) and str(b_unit["effective_date"]) <= requested_date:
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
                source_doc_id=str(b_unit["doc_id"]) if supported and isinstance(b_unit, dict) else None,
                source_url=str(b_unit["url"]) if supported and isinstance(b_unit, dict) else None,
                source_version=int(b_unit["version"]) if supported and isinstance(b_unit, dict) and b_unit["version"] is not None else None,
                source_section=str(b_unit["section"]) if supported and isinstance(b_unit, dict) else None,
                supporting_quote=str(best["quote"])[:220] if supported and best["quote"] else None,
                effective_date=str(b_unit["effective_date"]) if supported and isinstance(b_unit, dict) else None,
                numeric_verified=bool(best["numeric_ok"] and best["unit_ok"] and best["product_matched"]),
                product_matched=bool(best["product_matched"]),
                metric_matched=bool(best["metric_matched"]),
                quote_verified=bool(best["quote_ok"]),
                unit_verified=bool(best["unit_ok"]),
                status=c_status,
                reason=reason,
            )
        )

    citation_domains_verified = all(
        _is_approved_citation_url(h.document.canonical_url) for h in hits
    )
    claims_checked = len(candidate_claims)
    claims_supported = supported_claim_count
    matched_conflicts = find_relevant_conflicts(hits, conflicts, query_text=query_text)

    warnings: list[str] = []
    if not citation_domains_verified:
        warnings.append("One or more citations failed approved domain allowlist verification.")
    if total_numeric_supported < total_numeric_checked:
        warnings.append(
            f"{total_numeric_checked - total_numeric_supported} numeric/unit figure(s) failed single-source product-scoped verification and were rejected."
        )
    if rejected_claims:
        warnings.append(
            f"{len(rejected_claims)} material claim(s) failed strict single-source verification and were excluded from confirmed facts."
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
        and total_numeric_supported == total_numeric_checked
        and citation_domains_verified
        and len(unsupported_claims) == 0
        and (len(candidate_claims) == 0 or supported_claim_count > 0)
    )

    if (
        not citation_domains_verified
        or (candidate_claims and supported_claim_count == 0)
        or total_numeric_supported < total_numeric_checked
        or bool(rejected_claims)
    ):
        ev_status: EvidenceStatus = (
            "Unavailable"
            if candidate_claims and supported_claim_count == 0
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
        numeric_claims_checked=total_numeric_checked,
        numeric_claims_supported=total_numeric_supported,
        entailment_mode="deterministic_passage_and_fact",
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
