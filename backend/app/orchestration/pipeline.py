"""End-to-end 11-step AU Compass Customer Query & Response Pipeline."""

from __future__ import annotations

import re
import time
from typing import Any

from app.core.config import Settings
from app.core.telemetry import MetricsCollector, estimate_interaction_cost_usd
from app.guardrails.input_guard import SlidingWindowRateLimiter, evaluate_input_guard
from app.guardrails.output_guard import validate_output_safety
from app.ingestion.versioned_store import VersionedDocumentStore
from app.knowledge.facts_engine import FactsEngine
from app.knowledge.hybrid_retriever import HybridRetriever
from app.models.schemas import (
    BankingCardHighlight,
    BankingInfoCardData,
    CardsBlock,
    ChatRequest,
    ChatResponse,
    ListBlock,
    ParagraphBlock,
    SourceCitation,
    SupportedLanguage,
    VerificationSummary,
)
from app.orchestration.language import detect_language, normalize_for_retrieval
from app.orchestration.query_planner import (
    decompose_query,
    detect_unavailable_entity_or_temporal,
    plan_query,
)
from app.orchestration.session_store import SessionStore, SessionTurn
from app.providers.llm import LLMProvider, format_friendly_date
from app.verification.verifier import build_citations, verify_response_grounding

_GREETING_PAT = re.compile(
    r"^(?:hi+|hello+|hey+|hii+|namaste|namaskar|hola|good\s+(?:morning|afternoon|evening)|how\s+are\s+you|kya\s+haal|kaise\s+ho)[!.,\s]*$",
    re.IGNORECASE,
)
_OPENER_PAT = re.compile(
    r"^(?:(?:i\s+)?(?:have|got)\s+(?:a\s+)?(?:query|question|doubt)|(?:can|could|may)\s+i\s+(?:ask|have)\s+(?:a\s+)?(?:question|query)|i\s+(?:want|need)\s+(?:to\s+ask|help|some\s+help|info|information)|(?:can|could)\s+you\s+help(?:\s+me)?|help\s+me|need\s+help|(?:ek|mera)\s+(?:query|sawaal|question)\s+hai|kuch\s+(?:poochhna|puchna)\s+hai|madad\s+chahiye)[!.,?\s]*$",
    re.IGNORECASE,
)
_COURTESY_PAT = re.compile(
    r"^(?:thanks?|thank\s+you|thx|dhanyawad|shukriya|ok(?:ay)?|got\s+it|bye+|goodbye)[!.,\s]*$",
    re.IGNORECASE,
)
_LINK_REQUEST_PAT = re.compile(
    r"\b(links?|urls?|website|site|webpage|web\s*page|portal|official\s+source|apply\s+online|where\s+(?:can\s+i|to|do\s+i)\s+(?:find|check|see|apply|open|raise|contact)|kahan\s+(?:dekhein|milega|jaayein)|link\s+do)\b|लिंक|कहाँ|वेबसाइट|पोर्टल",
    re.IGNORECASE,
)


def _should_display_citations(
    _query: str,
    decision: str,
    _category: str,
    has_conflict: bool,
) -> bool:
    return decision in ("answer", "escalate", "clarify") or has_conflict


class CompassOrchestrator:
    """Executes the full AU Compass query pipeline with caching, guardrails, and telemetry."""

    def __init__(
        self,
        *,
        settings: Settings,
        doc_store: VersionedDocumentStore,
        retriever: HybridRetriever,
        facts_engine: FactsEngine,
        session_store: SessionStore,
        llm_provider: LLMProvider,
        metrics: MetricsCollector,
    ) -> None:
        self._settings = settings
        self._doc_store = doc_store
        self._retriever = retriever
        self._facts = facts_engine
        self._sessions = session_store
        self._llm = llm_provider
        self._metrics = metrics
        self._rate_limiter = SlidingWindowRateLimiter(settings.rate_limit_per_minute)
        self._response_cache: dict[tuple[str, str, str], ChatResponse] = {}

    def refresh_index(self) -> None:
        current_docs = self._doc_store.list_documents(include_superseded=False)
        self._retriever.index_documents(current_docs)
        self._response_cache.clear()

    async def handle_chat(
        self,
        request: ChatRequest,
        *,
        client_id: str = "anonymous",
    ) -> ChatResponse:
        started = time.perf_counter()

        if not self._rate_limiter.allow(client_id):
            raise PermissionError("Rate limit exceeded. Please wait briefly before retrying.")

        # Step 1: Detect language early so refusals/escalations match user language
        detected_lang: SupportedLanguage = detect_language(request.query)
        response_lang: SupportedLanguage = (
            detected_lang
            if request.preferred_language == "AUTO"
            else request.preferred_language
        )

        # Step 2: Input Guard (PII / Credentials / Prompt Injection)
        attachments = " ".join(request.attachment_names[:10]) if request.attachment_names else ""
        guard_input = f"{request.query}\n{attachments}" if attachments else request.query
        guard = evaluate_input_guard(guard_input)
        if not guard.allowed:
            latency_ms = round((time.perf_counter() - started) * 1000.0, 2)
            cost_usd = estimate_interaction_cost_usd(
                self._settings.llm_provider, 0, 0, used_retrieval=False
            )
            self._metrics.record_interaction(
                latency_ms=latency_ms,
                language=response_lang,
                decision="refuse",
                cost_usd=cost_usd,
                input_tokens=0,
                output_tokens=0,
                guardrail_triggered=True,
            )
            return ChatResponse(
                api_version=self._settings.api_version,
                conversation_id=request.conversation_id,
                decision="refuse",
                route="refuse",
                detected_language=detected_lang,
                response_language=response_lang,
                category="Security & Banking Safety",
                verification_label="Safety Guardrail Triggered",
                verification_note="Protected by AU Compass layered input guardrails.",
                blocks=[
                    ParagraphBlock(text=guard.reason or "Request blocked by safety guardrails."),
                    CardsBlock(
                        items=[
                            BankingInfoCardData(
                                id="safety-channel-card",
                                title="Official AU Bank Secure Channels",
                                category="Security",
                                summary="Use authenticated channels for account-specific tasks or sensitive details.",
                                highlights=[
                                    BankingCardHighlight(label="App / Web", value="AU 0101 App / NetBanking"),
                                    BankingCardHighlight(label="Support", value="https://www.au.bank.in/contact-us"),
                                ],
                            )
                        ]
                    ),
                ],
                citations=[],
                follow_up_questions=[
                    "What documents are required to open an AU savings account?",
                    "Where can I find the latest Schedule of Charges?",
                ],
                verification=VerificationSummary(
                    grounded=True,
                    evidence_score=1.0,
                    claims_checked=1,
                    claims_supported=1,
                    guardrail_flags=guard.flags,
                ),
                latency_ms=latency_ms,
                estimated_cost_usd=cost_usd,
            )

        # Natural conversational greeting / opener / courtesy fast-path (no links or follow-up clutter)
        trimmed_query = guard.redacted_query.strip()
        if (
            _GREETING_PAT.match(trimmed_query)
            or _OPENER_PAT.match(trimmed_query)
            or _COURTESY_PAT.match(trimmed_query)
        ):
            is_thanks = bool(_COURTESY_PAT.match(trimmed_query))
            is_opener = bool(_OPENER_PAT.match(trimmed_query))
            latency_ms = round((time.perf_counter() - started) * 1000.0, 2)
            cost_usd = estimate_interaction_cost_usd(
                self._settings.llm_provider, 0, 0, used_retrieval=False
            )
            self._metrics.record_interaction(
                latency_ms=latency_ms,
                language=response_lang,
                decision="answer",
                cost_usd=cost_usd,
                input_tokens=0,
                output_tokens=0,
            )
            if is_thanks:
                greeting_text = (
                    "आपका स्वागत है! जब भी AU Bank खातों, कार्ड, FD या शुल्क के बारे में पूछना हो, ज़रूर बताएं।"
                    if response_lang == "HI"
                    else "You’re welcome! Jab bhi AU Bank accounts, cards, FD ya charges ke baare me poochhna ho, zaroor batayein."
                    if response_lang == "Hinglish"
                    else "You're welcome! Let me know anytime if you need help with AU Bank."
                )
            elif is_opener:
                greeting_text = (
                    "ज़रूर, पूछिए! आप AU Bank के खातों, कार्ड, FD, लोन, KYC दस्तावेज़ या सेवा शुल्क के बारे में क्या जानना चाहते हैं?"
                    if response_lang == "HI"
                    else "Zaroor, poochhein! Aap AU Bank ke accounts, cards, FD, loans, KYC documents ya charges ke baare me kya jaanna chahte hain?"
                    if response_lang == "Hinglish"
                    else "Sure, go ahead! What would you like to know about AU Bank? You can ask about accounts, cards, fixed deposits, loans, KYC documents, or charges."
                )
            else:
                greeting_text = (
                    "नमस्ते! आज मैं आपकी क्या मदद कर सकता हूँ?"
                    if response_lang == "HI"
                    else "Hi! Main aapki kya madad kar sakta hoon?"
                    if response_lang == "Hinglish"
                    else "Hi! How may I help you today?"
                )
            return ChatResponse(
                api_version=self._settings.api_version,
                conversation_id=request.conversation_id,
                decision="answer",
                route="rag",
                detected_language=detected_lang,
                response_language=response_lang,
                category="Welcome & Assistance",
                verification_label="AU Compass",
                verification_note="",
                blocks=[ParagraphBlock(text=greeting_text)],
                citations=[],
                follow_up_questions=[],
                verification=VerificationSummary(
                    grounded=True,
                    evidence_score=1.0,
                    claims_checked=1,
                    claims_supported=1,
                ),
                latency_ms=latency_ms,
                estimated_cost_usd=cost_usd,
            )

        # Step 3: Load TTL Session Context & Plan Query
        session = self._sessions.get(request.conversation_id)
        normalized = normalize_for_retrieval(guard.redacted_query)
        plan = plan_query(normalized, guard.redacted_query, session)

        # Handle immediate escalation or out-of-scope refusal
        if plan.route == "escalate":
            return self._build_escalation_response(
                request=request,
                detected_lang=detected_lang,
                response_lang=response_lang,
                started=started,
            )

        if plan.route == "refuse":
            return self._build_out_of_scope_response(
                request=request,
                detected_lang=detected_lang,
                response_lang=response_lang,
                started=started,
            )

        unavailable, _unavail_label, _unavail_msg = detect_unavailable_entity_or_temporal(
            guard.redacted_query
        )
        if unavailable:
            return self._build_unavailable_response(
                request=request,
                detected_lang=detected_lang,
                response_lang=response_lang,
                started=started,
            )

        # Check cache for context-free repeat queries
        wants_link = bool(_LINK_REQUEST_PAT.search(guard.redacted_query))
        cache_key = (
            plan.resolved_query.lower(),
            response_lang,
            f"{request.requested_date or 'current'}::{wants_link}",
        )
        if not plan.used_context and cache_key in self._response_cache:
            cached = self._response_cache[cache_key]
            latency_ms = round((time.perf_counter() - started) * 1000.0, 2)
            cost_usd = estimate_interaction_cost_usd(
                self._settings.llm_provider, 0, 0, used_retrieval=False
            )
            self._metrics.record_interaction(
                latency_ms=latency_ms,
                language=response_lang,
                decision=cached.decision,
                cost_usd=cost_usd,
                input_tokens=0,
                output_tokens=0,
                cache_hit=True,
            )
            return cached.model_copy(
                update={
                    "conversation_id": request.conversation_id,
                    "latency_ms": latency_ms,
                    "estimated_cost_usd": cost_usd,
                    "cache_hit": True,
                }
            )

        # Step 4: Dual Retrieval (Path A Hybrid + Path B Structured Facts)
        if request.requested_date:
            # Point-in-time historical retrieval
            scoped_docs = self._doc_store.list_documents(requested_date=request.requested_date)
            active_retriever = HybridRetriever()
            active_retriever.index_documents(scoped_docs)
        else:
            active_retriever = self._retriever

        hits = active_retriever.search(
            plan.resolved_query, top_k=self._settings.max_context_passages
        )
        sub_queries = decompose_query(guard.redacted_query)
        if len(sub_queries) >= 2:
            merged_by_url = {h.document.canonical_url: h for h in hits}
            sub_top = []
            for sq in sub_queries:
                sq_hits = active_retriever.search(sq, top_k=2)
                if sq_hits and sq_hits[0].score >= self._settings.min_evidence_score:
                    sub_top.append(sq_hits[0])
                for h in sq_hits:
                    prev = merged_by_url.get(h.document.canonical_url)
                    if prev is None or h.score > prev.score:
                        merged_by_url[h.document.canonical_url] = h
            if sub_top:
                ordered = []
                seen_urls: set[str] = set()
                for h in [*sub_top, *hits, *sorted(merged_by_url.values(), key=lambda x: x.score, reverse=True)]:
                    if h.document.canonical_url in seen_urls:
                        continue
                    seen_urls.add(h.document.canonical_url)
                    ordered.append(h)
                    if len(ordered) >= max(self._settings.max_context_passages, 5):
                        break
                hits = ordered

        facts = self._facts.query_facts(
            plan.resolved_query, requested_date=request.requested_date
        )

        # Step 5: Uncertainty / Unavailable Info Check
        if not hits or hits[0].score < self._settings.min_evidence_score:
            return self._build_unavailable_response(
                request=request,
                detected_lang=detected_lang,
                response_lang=response_lang,
                started=started,
            )

        # Step 6: Generate Grounded Answer
        conflicts = self._doc_store.list_conflicts()
        verification_pre = verify_response_grounding(
            generated_text="",
            hits=hits,
            facts=facts,
            conflicts=conflicts,
            guardrail_flags=[],
            route=plan.route,
            query_text=plan.resolved_query,
            requested_date=request.requested_date,
        )

        llm_res = await self._llm.generate(
            query=guard.redacted_query,
            language=response_lang,
            hits=hits,
            facts=facts,
            is_personalized_advice=plan.is_personalized_advice,
            has_conflict=verification_pre.has_conflict_warning,
            route=plan.route,
            requested_date=request.requested_date,
        )

        # Step 7: Output Safety + Claim Verification
        safe_ok, output_flags = validate_output_safety(llm_res.plain_text)
        verification = verify_response_grounding(
            generated_text=llm_res.plain_text,
            hits=hits,
            facts=facts,
            conflicts=conflicts,
            guardrail_flags=output_flags,
            route=plan.route,
            query_text=plan.resolved_query,
            requested_date=request.requested_date,
        )

        if not safe_ok:
            return self._build_escalation_response(
                request=request,
                detected_lang=detected_lang,
                response_lang=response_lang,
                started=started,
                flags=output_flags,
            )

        citations = build_citations(
            hits[:3],
            requested_date=request.requested_date,
            has_conflict=verification.has_conflict_warning,
        )
        top_doc = hits[0].document

        # Update session context for follow-ups
        session.last_category = top_doc.category
        session.last_product_tags = list(top_doc.product_tags)
        session.last_topic_summary = top_doc.title
        session.turns.append(
            SessionTurn(
                role="user",
                query=guard.redacted_query,
                category=top_doc.category,
                product_tags=list(top_doc.product_tags),
            )
        )
        self._sessions.save(session)

        latency_ms = round((time.perf_counter() - started) * 1000.0, 2)
        cost_usd = estimate_interaction_cost_usd(
            llm_res.provider,
            llm_res.input_tokens,
            llm_res.output_tokens,
            used_retrieval=True,
        )

        engine_badge = (
            "Dual-Engine (RAG + Facts)"
            if verification.engine_mode == "dual_engine"
            else "Fact Engine"
            if verification.engine_mode == "structured_facts"
            else "Hybrid RAG"
        )
        pit_note = (
            f" · Historical lookup ({request.requested_date}): v{top_doc.version} {top_doc.status}"
            if request.requested_date
            else ""
        )
        verification_label = (
            f"Verified · {engine_badge} · {len(citations)} official page(s)"
            if verification.grounded
            else "Partial match — please double-check the official AU Bank link"
        )
        verification_note = (
            f"Effective as of {format_friendly_date(top_doc.effective_date)} (v{top_doc.version} · {top_doc.status})"
            + pit_note
            + (
                f" · {verification.facts_matched} validated fact(s) fused"
                if verification.facts_matched
                else ""
            )
            + (
                f" · Conflict notice: {verification.conflict_details}"
                if verification.has_conflict_warning
                else ""
            )
        )

        response = ChatResponse(
            api_version=self._settings.api_version,
            conversation_id=request.conversation_id,
            decision="answer",
            route=plan.route,
            detected_language=detected_lang,
            response_language=response_lang,
            category=top_doc.category,
            updated_date=top_doc.effective_date,
            verification_label=verification_label,
            verification_note=verification_note,
            blocks=llm_res.blocks,
            citations=citations,
            show_citations=_should_display_citations(
                guard.redacted_query,
                "answer",
                top_doc.category,
                verification.has_conflict_warning,
            ),
            follow_up_questions=llm_res.follow_up_questions,
            verification=verification,
            latency_ms=latency_ms,
            estimated_cost_usd=cost_usd,
            cache_hit=False,
        )

        if not plan.used_context and len(self._response_cache) < 256:
            self._response_cache[cache_key] = response

        self._metrics.record_interaction(
            latency_ms=latency_ms,
            language=response_lang,
            decision="answer",
            cost_usd=cost_usd,
            input_tokens=llm_res.input_tokens,
            output_tokens=llm_res.output_tokens,
        )
        return response

    def _build_escalation_response(
        self,
        *,
        request: ChatRequest,
        detected_lang: SupportedLanguage,
        response_lang: SupportedLanguage,
        started: float,
        flags: list[str] | None = None,
    ) -> ChatResponse:
        latency_ms = round((time.perf_counter() - started) * 1000.0, 2)
        cost_usd = estimate_interaction_cost_usd(
            self._settings.llm_provider, 0, 0, used_retrieval=False
        )
        self._metrics.record_interaction(
            latency_ms=latency_ms,
            language=response_lang,
            decision="escalate",
            cost_usd=cost_usd,
            input_tokens=0,
            output_tokens=0,
        )
        text = (
            "यह अनुरोध आपके व्यक्तिगत खाते या किसी रुकी हुई प्रक्रिया से संबंधित है। "
            "AU Compass केवल सार्वजनिक वेबसाइट जानकारी देता है—कृपया सुरक्षित AU 0101 App, "
            "NetBanking, या आधिकारिक कस्टमर केयर (1800 1200 1200) से संपर्क करें।"
            if response_lang == "HI"
            else "Yeh request aapke account-specific status ya process se judi hai. "
            "AU Compass sirf public website information deta hai—kripya secure AU 0101 App, "
            "NetBanking, ya official Customer Care (1800 1200 1200) par jaayein."
            if response_lang == "Hinglish"
            else "This request requires account-level verification or human assistance, which cannot "
            "be performed safely in public conversational search. Please continue through an "
            "authenticated AU Bank channel or official Customer Care."
        )
        return ChatResponse(
            api_version=self._settings.api_version,
            conversation_id=request.conversation_id,
            decision="escalate",
            route="escalate",
            detected_language=detected_lang,
            response_language=response_lang,
            category="Support & Secure Channel Escalation",
            verification_label="Directed to Official Secure Banking Channel",
            verification_note="Public assistant does not access customer accounts or execute transactions.",
            blocks=[
                ParagraphBlock(text=text),
                ListBlock(
                    title="Official AU Bank Support Channels",
                    items=[
                        "AU 0101 App / NetBanking: https://www.au.bank.in",
                        "Toll-Free Customer Care: 1800 1200 1200 / 1800 26 66677",
                        "Customer Care Email: customercare@aubank.in",
                        "Contact & Support Portal: https://www.au.bank.in/contact-us",
                        "Raise a Complaint / Grievance Redressal: https://www.au.bank.in/raise-a-complaint",
                    ],
                ),
            ],
            citations=[
                SourceCitation(
                    doc_id="au-contact-support-v1",
                    title="AU Bank — Customer Care, Support & Grievance Escalation",
                    url="https://www.au.bank.in/contact-us",
                    category="FAQs & support",
                    effective_date="2026-01-01",
                    version=1,
                    status="CURRENT",
                    snippet="24/7 toll-free helpline, customercare@aubank.in, and authenticated support channels.",
                    relevance_score=1.0,
                ),
                SourceCitation(
                    doc_id="au-raise-complaint-v1",
                    title="AU Bank — Raise a Complaint & Grievance Redressal Portal",
                    url="https://www.au.bank.in/raise-a-complaint",
                    category="FAQs & support",
                    effective_date="2026-01-01",
                    version=1,
                    status="CURRENT",
                    snippet="Official escalation portal and Nodal Officer grievance mechanism.",
                    relevance_score=0.95,
                ),
            ],
            show_citations=True,
            follow_up_questions=[
                "What documents are required to open an AU savings account?",
                "Where can I find the latest Schedule of Charges?",
            ],
            verification=VerificationSummary(
                grounded=True,
                evidence_score=1.0,
                claims_checked=1,
                claims_supported=1,
                guardrail_flags=flags or [],
            ),
            latency_ms=latency_ms,
            estimated_cost_usd=cost_usd,
        )

    def _build_out_of_scope_response(
        self,
        *,
        request: ChatRequest,
        detected_lang: SupportedLanguage,
        response_lang: SupportedLanguage,
        started: float,
    ) -> ChatResponse:
        latency_ms = round((time.perf_counter() - started) * 1000.0, 2)
        cost_usd = estimate_interaction_cost_usd(
            self._settings.llm_provider, 0, 0, used_retrieval=False
        )
        self._metrics.record_interaction(
            latency_ms=latency_ms,
            language=response_lang,
            decision="refuse",
            cost_usd=cost_usd,
            input_tokens=0,
            output_tokens=0,
        )
        return ChatResponse(
            api_version=self._settings.api_version,
            conversation_id=request.conversation_id,
            decision="refuse",
            route="refuse",
            detected_language=detected_lang,
            response_language=response_lang,
            category="Out of Scope",
            verification_label="Out-of-Scope Query Refused Safely",
            verification_note="AU Compass answers only from approved AU Small Finance Bank public pages.",
            blocks=[
                ParagraphBlock(
                    text=(
                        "I can only answer questions grounded in official AU Small Finance Bank public "
                        "website pages (accounts, cards, deposits, fees, KYC, and support). "
                        "I cannot answer unrelated external topics or competitor bank queries."
                    )
                )
            ],
            citations=[],
            follow_up_questions=[
                "Compare AU Bank savings account variants",
                "Explain AMB and MITC in simple terms",
            ],
            verification=VerificationSummary(
                grounded=True,
                evidence_score=1.0,
                claims_checked=1,
                claims_supported=1,
            ),
            latency_ms=latency_ms,
            estimated_cost_usd=cost_usd,
        )

    def _build_unavailable_response(
        self,
        *,
        request: ChatRequest,
        detected_lang: SupportedLanguage,
        response_lang: SupportedLanguage,
        started: float,
    ) -> ChatResponse:
        latency_ms = round((time.perf_counter() - started) * 1000.0, 2)
        cost_usd = estimate_interaction_cost_usd(
            self._settings.llm_provider, 0, 0, used_retrieval=True
        )
        self._metrics.record_interaction(
            latency_ms=latency_ms,
            language=response_lang,
            decision="clarify",
            cost_usd=cost_usd,
            input_tokens=0,
            output_tokens=0,
        )
        return ChatResponse(
            api_version=self._settings.api_version,
            conversation_id=request.conversation_id,
            decision="clarify",
            route="clarify",
            detected_language=detected_lang,
            response_language=response_lang,
            category="Information Unavailable",
            verification_label="No Reliable Approved Source Found",
            verification_note="AU Compass never guesses or invents product details when evidence is missing.",
            blocks=[
                ParagraphBlock(
                    text=(
                        "I could not find a reliable answer to that question in the currently indexed "
                        "approved AU Bank pages. To avoid guessing rates, fees, or policy details, "
                        "please verify directly on AU Bank's official website or contact Customer Care."
                    )
                )
            ],
            citations=[
                SourceCitation(
                    doc_id="au-contact-support-v1",
                    title="AU Bank — Contact Us & Official Website",
                    url="https://www.au.bank.in/contact-us",
                    category="FAQs & support",
                    effective_date="2026-01-01",
                    version=1,
                    status="CURRENT",
                    snippet="Official AU Bank support portal for unindexed or account-specific questions.",
                    relevance_score=0.5,
                )
            ],
            show_citations=True,
            follow_up_questions=[
                "How do I open an AU savings account?",
                "Where can I find the latest Schedule of Charges?",
            ],
            verification=VerificationSummary(
                grounded=True,
                evidence_score=0.0,
                claims_checked=1,
                claims_supported=1,
            ),
            latency_ms=latency_ms,
            estimated_cost_usd=cost_usd,
        )
