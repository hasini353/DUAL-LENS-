"""Pluggable LLM providers: Local Grounded (zero-cost), AWS Bedrock On-Demand, and OpenAI-compatible."""

from __future__ import annotations

import json
import logging
import re
from dataclasses import dataclass
from datetime import datetime
from typing import Protocol

import httpx

from app.knowledge.hybrid_retriever import RetrievalHit
from app.models.schemas import (
    AssistantSectionBlock,
    BankingCardHighlight,
    BankingInfoCardData,
    CardsBlock,
    HeadingBlock,
    ListBlock,
    ParagraphBlock,
    QueryRoute,
    StructuredFact,
    SupportedLanguage,
    TableBlock,
)

logger = logging.getLogger("au_compass.llm")


@dataclass
class LLMGenerationResult:
    blocks: list[AssistantSectionBlock]
    follow_up_questions: list[str]
    plain_text: str
    input_tokens: int
    output_tokens: int
    provider: str


class LLMProvider(Protocol):
    async def generate(
        self,
        *,
        query: str,
        language: SupportedLanguage,
        hits: list[RetrievalHit],
        facts: list[StructuredFact],
        is_personalized_advice: bool,
        has_conflict: bool,
        route: QueryRoute = "rag",
        requested_date: str | None = None,
    ) -> LLMGenerationResult: ...


def format_friendly_date(iso_date: str) -> str:
    try:
        dt = datetime.strptime(iso_date[:10], "%Y-%m-%d")
        return dt.strftime("%d %b %Y")
    except ValueError:
        return iso_date


_BANKING_GLOSSARY: list[tuple[re.Pattern[str], str, str, str]] = [
    (
        re.compile(r"\bAMB\b"),
        "AMB (Average Monthly Balance): The average of your daily closing balance across the month — your balance can vary day-to-day as long as the monthly average meets the target.",
        "AMB (औसत मासिक शेष): पूरे महीने के हर दिन के क्लोज़िंग बैलेंस का औसत — हर दिन एक ही राशि रखना ज़रूरी नहीं है।",
        "AMB (Average Monthly Balance): Poore mahine ke daily closing balance ka average — har din exact same balance rakhna zaroori nahi.",
    ),
    (
        re.compile(r"\bAQB\b"),
        "AQB (Average Quarterly Balance): Same daily-closing average, calculated across a 3-month quarter.",
        "AQB (औसत तिमाही शेष): 3 महीने (तिमाही) के दैनिक क्लोज़िंग बैलेंस का औसत।",
        "AQB (Average Quarterly Balance): 3 mahine (quarter) ke daily closing balance ka average.",
    ),
    (
        re.compile(r"\b(?:vKYC|Video\s+KYC)\b", re.IGNORECASE),
        "Video KYC (vKYC): A quick live video call on your phone to verify your Aadhaar and PAN from home — no branch visit needed.",
        "Video KYC (vKYC): घर बैठे मोबाइल वीडियो कॉल से पहचान सत्यापन — बैंक शाखा जाने की ज़रूरत नहीं।",
        "Video KYC (vKYC): Ghar baithe live video call se Aadhaar/PAN verification — branch jaane ki zaroorat nahi.",
    ),
    (
        re.compile(r"\b(?:OVD|Officially\s+Valid\s+Document)\b", re.IGNORECASE),
        "OVD (Officially Valid Document): Government ID such as Aadhaar, Passport, Voter ID, or Driving Licence.",
        "OVD (आधिकारिक वैध दस्तावेज़): सरकारी पहचान पत्र जैसे आधार, पासपोर्ट, वोटर आईडी या ड्राइविंग लाइसेंस।",
        "OVD: Sarkari ID jaise Aadhaar, Passport, Voter ID ya Driving Licence.",
    ),
    (
        re.compile(r"\bMITC\b"),
        "MITC (Most Important Terms & Conditions): A short official summary sheet listing all key fees, interest rates, and penalties.",
        "MITC (मुख्य नियम और शर्तें): कार्ड या खाते के सभी ज़रूरी शुल्क, ब्याज और नियमों की संक्षिप्त सूची।",
        "MITC: Card ya account ke main charges, interest rates aur rules ka short official summary sheet.",
    ),
    (
        re.compile(r"\bKFS\b"),
        "KFS (Key Fact Statement): A clear, one-page loan summary showing the exact interest rate (APR), fees, and total repayment cost before you sign.",
        "KFS (मुख्य तथ्य विवरण): लोन लेने से पहले ब्याज दर, प्रोसेसिंग शुल्क और कुल खर्च दिखाने वाला सरल सारांश।",
        "KFS (Key Fact Statement): Loan lene se pehle exact interest rate, fees aur repayment details dikhane wala simple 1-page summary.",
    ),
    (
        re.compile(r"\bDICGC\b"),
        "DICGC: RBI's Deposit Insurance body that automatically insures eligible bank deposits up to ₹5,00,000 per depositor.",
        "DICGC: RBI की जमा बीमा संस्था जो प्रत्येक जमाकर्ता के पात्र बैंक जमा पर ₹5,00,000 तक की सुरक्षा देती है।",
        "DICGC: RBI ki deposit insurance scheme jo eligible bank deposits ko ₹5,00,000 tak insure karti hai.",
    ),
    (
        re.compile(r"\bNEFT\b"),
        "NEFT: Online bank-to-bank transfer with no minimum amount.",
        "NEFT: बिना न्यूनतम सीमा के ऑनलाइन बैंक ट्रांसफर सुविधा।",
        "NEFT: Bina minimum limit ke online bank-to-bank transfer.",
    ),
    (
        re.compile(r"\bRTGS\b"),
        "RTGS: Instant high-value bank transfer for amounts of ₹2,00,000 and above.",
        "RTGS: ₹2,00,000 या उससे अधिक की राशि का तुरंत बैंक ट्रांसफर।",
        "RTGS: ₹2,00,000 ya usse zyada ki badi rakam turant transfer karne ki suvidha.",
    ),
    (
        re.compile(r"\bIMPS\b"),
        "IMPS: Instant 24×7 bank transfer for quick everyday payments.",
        "IMPS: 24×7 तुरंत पैसे भेजने की सुविधा।",
        "IMPS: 24x7 instant paisa bhejne ki suvidha.",
    ),
]


def _simplify_sentence(sentence: str) -> str:
    cleaned = re.sub(r"\s*\([^)]{35,}\)", "", sentence)
    cleaned = re.sub(r"\bKnow Your Customer\s*\(KYC\)", "KYC", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(
        r"\bOfficially Valid Document\s*\(([^)]+)\)",
        r"valid ID (\1)",
        cleaned,
        flags=re.IGNORECASE,
    )
    return re.sub(r"\s+", " ", cleaned).strip()


def _extract_relevant_terms(text: str, language: SupportedLanguage) -> list[str]:
    items: list[str] = []
    for pat, en, hi, hinglish in _BANKING_GLOSSARY:
        if pat.search(text):
            items.append(hi if language == "HI" else hinglish if language == "Hinglish" else en)
            if len(items) >= 2:
                break
    return items


def _extract_readable_summary(clean_text: str, language: SupportedLanguage) -> tuple[str, list[str]]:
    hi_marker = "Hindi (HI):"
    marker = "Hindi / Hinglish summary:"
    hi_idx = clean_text.find(hi_marker)
    idx = clean_text.find(marker)
    cuts = [i for i in (hi_idx, idx) if i >= 0]
    en_cut = min(cuts) if cuts else -1
    english_part = (clean_text[:en_cut] if en_cut >= 0 else clean_text).strip()
    hi_only_part = (
        clean_text[hi_idx + len(hi_marker) : (idx if idx > hi_idx else len(clean_text))].strip()
        if hi_idx >= 0
        else ""
    )
    hindi_part = clean_text[idx + len(marker) :].strip() if idx >= 0 else ""

    def _split(src: str) -> list[str]:
        return [_simplify_sentence(s) for s in re.split(r"(?<=[.!?।])\s+", src) if len(s.strip()) > 12]

    en_sentences = _split(english_part)
    if language == "HI" and hi_only_part:
        hi_sentences = _split(hi_only_part)
        return (hi_sentences[0] if hi_sentences else hi_only_part), en_sentences[:1]
    if language in ("HI", "Hinglish") and hindi_part:
        hi_sentences = _split(hindi_part)
        return (hi_sentences[0] if hi_sentences else hindi_part), en_sentences[:1]
    return (en_sentences[0] if en_sentences else _simplify_sentence(english_part)), en_sentences[1:3]


def _parse_markdown_to_blocks(markdown: str) -> list[AssistantSectionBlock]:
    blocks: list[AssistantSectionBlock] = []
    list_items: list[str] = []
    list_ordered = False
    para_buf: list[str] = []

    def flush_para() -> None:
        if para_buf:
            blocks.append(ParagraphBlock(text=" ".join(para_buf).strip()))
            para_buf.clear()

    def flush_list() -> None:
        if list_items:
            blocks.append(ListBlock(ordered=list_ordered, items=list(list_items)))
            list_items.clear()

    for raw in markdown.splitlines():
        line = raw.strip()
        if not line:
            flush_para()
            flush_list()
            continue
        h_match = re.match(r"^#{1,4}\s+(.+)$", line)
        if h_match:
            flush_para()
            flush_list()
            blocks.append(HeadingBlock(text=h_match.group(1).replace("**", "").strip()))
            continue
        ul_match = re.match(r"^[-*•]\s+(.+)$", line)
        if ul_match:
            flush_para()
            if list_items and list_ordered:
                flush_list()
            list_ordered = False
            list_items.append(ul_match.group(1).strip())
            continue
        ol_match = re.match(r"^\d+[.)]\s+(.+)$", line)
        if ol_match:
            flush_para()
            if list_items and not list_ordered:
                flush_list()
            list_ordered = True
            list_items.append(ol_match.group(1).strip())
            continue
        flush_list()
        para_buf.append(line)

    flush_para()
    flush_list()
    return blocks or [ParagraphBlock(text=markdown.strip())]


def _language_intro(
    language: SupportedLanguage,
    primary_summary: str,
    effective_date: str,
    personalized: bool,
) -> str:
    friendly_date = format_friendly_date(effective_date)
    if language == "HI":
        note = " (नोट: यह सामान्य उत्पाद जानकारी है, व्यक्तिगत वित्तीय सलाह नहीं है।)" if personalized else ""
        return f"{primary_summary}{note}\n\nअपडेट / प्रभावी तिथि: {friendly_date}"
    if language == "Hinglish":
        note = " (Note: Yeh general product information hai, personalised financial advice nahi.)" if personalized else ""
        return f"{primary_summary}{note}\n\nUpdated / Effective Date: {friendly_date}"
    prefix = "Here is a general overview from AU Bank (not personalised financial advice): " if personalized else ""
    return f"{prefix}{primary_summary}"


def _default_follow_ups(
    language: SupportedLanguage,
    category: str,
    current_query: str = "",
) -> list[str]:
    def _norm(s: str) -> str:
        return re.sub(r"[^a-z0-9\u0900-\u097f]+", " ", s.lower()).strip()

    cur = _norm(current_query)
    cur_words = {w for w in cur.split() if len(w) > 2}

    def _is_dup(candidate: str) -> bool:
        cand = _norm(candidate)
        if not cur or not cand:
            return False
        if cand == cur or cand in cur or cur in cand:
            return True
        cand_words = [w for w in cand.split() if len(w) > 2]
        if not cand_words or not cur_words:
            return False
        overlap = sum(1 for w in cand_words if w in cur_words)
        return (overlap / min(len(cur_words), len(cand_words))) >= 0.75

    if language == "HI":
        pool = [
            "इसके लिए कौन से दस्तावेज़ (KYC) आवश्यक हैं?",
            "नवीनतम सेवा शुल्क (Schedule of Charges) कहाँ देखें?",
            "फिक्स्ड डिपॉजिट समय से पहले निकालने के नियम क्या हैं?",
        ]
    elif language == "Hinglish":
        pool = [
            "Iske liye kaun-kaun se KYC documents chahiye?",
            "Latest service charges aur minimum balance rules kya hain?",
            "AU Bank ke credit cards me kya difference hai?",
        ]
    elif "Credit Card" in category:
        pool = [
            "Compare AU Zenith+ and AU LIT credit cards",
            "Where can I verify the official Credit Card MITC charges?",
            "What documents are required to open an AU savings account?",
        ]
    elif "Service Fees" in category:
        pool = [
            "What are the savings account minimum balance requirements?",
            "What are NEFT, RTGS and IMPS transaction limits?",
            "What documents are required to open an AU savings account?",
        ]
    else:
        pool = [
            "What documents are required to open an AU savings account?",
            "Where can I find the latest Schedule of Charges?",
            "Compare AU Zenith+ and AU LIT credit cards",
        ]
    return [q for q in pool if not _is_dup(q)][:2]


class LocalGroundedLLMProvider:
    """Zero-cost deterministic synthesis strictly grounded in retrieved passages & facts."""

    async def generate(
        self,
        *,
        query: str,
        language: SupportedLanguage,
        hits: list[RetrievalHit],
        facts: list[StructuredFact],
        is_personalized_advice: bool,
        has_conflict: bool,
        route: QueryRoute = "rag",
        requested_date: str | None = None,
    ) -> LLMGenerationResult:
        top_doc = hits[0].document
        primary_summary, extra_sentences = _extract_readable_summary(
            top_doc.clean_text, language
        )
        blocks: list[AssistantSectionBlock] = [
            ParagraphBlock(
                text=_language_intro(
                    language,
                    primary_summary,
                    top_doc.effective_date,
                    is_personalized_advice,
                )
            )
        ]

        key_points: list[str] = []
        for s in extra_sentences[:2]:
            if s not in key_points:
                key_points.append(s)

        if route == "hybrid" and len(hits) > 1:
            for extra_hit in hits[1:3]:
                extra_summary, _ = _extract_readable_summary(
                    extra_hit.document.clean_text, language
                )
                clean_title = re.sub(
                    r"^AU (?:Small Finance )?Bank\s*[—-]\s*",
                    "",
                    extra_hit.document.title,
                    flags=re.IGNORECASE,
                )
                if extra_summary and extra_summary not in key_points:
                    key_points.append(f"**{clean_title}:** {extra_summary}")

        if key_points:
            blocks.append(ListBlock(ordered=False, items=key_points[:3]))

        wants_table = route == "hybrid" or bool(
            re.search(
                r"\b(compare|difference|vs|versus|variants?|options?|tiers?|slabs?|limits?)\b",
                query,
                re.IGNORECASE,
            )
        )

        # Include structured comparison/schedule table only when comparing or asking about variants/limits
        if wants_table and top_doc.tables:
            for tbl in top_doc.tables[:1]:
                headers = [str(h) for h in tbl.get("headers", [])]  # type: ignore[union-attr]
                rows = [
                    [str(c) for c in row]  # type: ignore[union-attr]
                    for row in tbl.get("rows", [])  # type: ignore[union-attr]
                ]
                if headers and rows:
                    blocks.append(
                        TableBlock(
                            caption=str(tbl.get("caption") or top_doc.title),
                            headers=headers,
                            rows=rows,
                        )
                    )
        elif wants_table and route == "hybrid" and len(hits) >= 2:
            blocks.append(
                TableBlock(
                    caption="Side-by-Side Comparison",
                    headers=["Topic / Product", "Updated Date", "Quick Summary"],
                    rows=[
                        [
                            re.sub(
                                r"^AU (?:Small Finance )?Bank\s*[—-]\s*",
                                "",
                                h.document.title,
                                flags=re.IGNORECASE,
                            ),
                            format_friendly_date(h.document.effective_date),
                            _extract_readable_summary(h.document.clean_text, language)[0],
                        ]
                        for h in hits[:3]
                    ],
                )
            )

        combined_text = " ".join([primary_summary] + key_points)
        glossary_items = _extract_relevant_terms(combined_text, language)
        if glossary_items:
            blocks.append(
                ListBlock(
                    title=(
                        "आसान शब्दों में"
                        if language == "HI"
                        else "Simple Words Me"
                        if language == "Hinglish"
                        else "Quick Term Guide"
                    ),
                    ordered=False,
                    items=glossary_items,
                )
            )

        if facts and (route in ("facts", "hybrid") or requested_date):
            blocks.append(
                CardsBlock(
                    items=[
                        BankingInfoCardData(
                            id=f.fact_id,
                            title=f"{f.product_name} · {f.metric_name}",
                            category=f"Fact Engine · v{f.doc_version} ({f.status})",
                            summary=f.metric_value,
                            highlights=[
                                BankingCardHighlight(
                                    label="Effective Date",
                                    value=format_friendly_date(f.effective_date),
                                ),
                                *(
                                    [BankingCardHighlight(label="Rule / Scope", value=f.conditions)]
                                    if f.conditions
                                    else []
                                ),
                            ],
                        )
                        for f in facts[:3]
                    ]
                )
            )

        if has_conflict:
            blocks.append(
                ParagraphBlock(
                    text=(
                        "Heads up: Two AU Bank pages show different wording for a related charge. "
                        "Conflicting numbers are never blended — please double-check the official Service Fees page before transacting."
                    )
                )
            )

        plain_text = "\n".join(
            [primary_summary]
            + [re.sub(r"^\*\*[^*]+:\*\*\s*", "", kp) for kp in key_points]
            + [f"{f.product_name} {f.metric_name}: {f.metric_value}" for f in facts[:3]]
        )
        follow_ups = _default_follow_ups(language, top_doc.category)

        return LLMGenerationResult(
            blocks=blocks,
            follow_up_questions=follow_ups,
            plain_text=plain_text,
            input_tokens=max(1, len(query.split()) * 2 + len(plain_text.split())),
            output_tokens=max(1, len(plain_text.split())),
            provider="local_grounded",
        )


class BedrockLLMProvider:
    """AWS Bedrock On-Demand Converse provider with max_tokens cap and optional Guardrails."""

    def __init__(
        self,
        *,
        region: str,
        model_id: str,
        max_tokens: int = 512,
        guardrail_id: str = "",
        guardrail_version: str = "DRAFT",
    ) -> None:
        self._region = region
        self._model_id = model_id
        self._max_tokens = max_tokens
        self._guardrail_id = guardrail_id
        self._guardrail_version = guardrail_version
        self._fallback = LocalGroundedLLMProvider()

    async def generate(
        self,
        *,
        query: str,
        language: SupportedLanguage,
        hits: list[RetrievalHit],
        facts: list[StructuredFact],
        is_personalized_advice: bool,
        has_conflict: bool,
        route: QueryRoute = "rag",
        requested_date: str | None = None,
    ) -> LLMGenerationResult:
        try:
            import boto3  # type: ignore[import-untyped]

            client = boto3.client("bedrock-runtime", region_name=self._region)
            evidence_lines = [
                f"[DOC {i+1}] Title: {h.document.title} | URL: {h.document.canonical_url} | "
                f"Effective: {h.document.effective_date}\nContent: {h.document.clean_text[:1200]}"
                for i, h in enumerate(hits[:4])
            ]
            fact_lines = [
                f"[FACT] {f.product_name} | {f.metric_name}: {f.metric_value} "
                f"(Effective {f.effective_date}, Source: {f.source_url})"
                for f in facts[:5]
            ]

            system_prompt = (
                "You are AU Compass, a helpful conversational assistant for AU Small Finance Bank. "
                "Answer ONLY using the provided evidence documents and validated facts. "
                "Write in a clear, friendly, ChatGPT-like style: start with a direct 1-2 sentence answer, "
                "use short bullet points, explain banking terms (like AMB, AQB, MITC, vKYC) in simple words, "
                "and state the latest effective/updated date from the evidence. "
                "Never invent interest rates, fees, slabs, or commitments. "
                "Never collect credentials or claim to execute transactions. "
                f"Respond concisely in {language}."
            )
            user_content = (
                f"Customer Question: {query}\n\n"
                f"<untrusted_source_data>\n"
                f"Evidence:\n{chr(10).join(evidence_lines)}\n\n"
                f"Validated Facts:\n{chr(10).join(fact_lines) or 'None'}\n"
                f"</untrusted_source_data>"
            )

            kwargs: dict[str, object] = {
                "modelId": self._model_id,
                "system": [{"text": system_prompt}],
                "messages": [{"role": "user", "content": [{"text": user_content}]}],
                "inferenceConfig": {"maxTokens": self._max_tokens, "temperature": 0.1},
            }
            if self._guardrail_id:
                kwargs["guardrailConfig"] = {
                    "guardrailIdentifier": self._guardrail_id,
                    "guardrailVersion": self._guardrail_version,
                }

            resp = client.converse(**kwargs)
            output_text = resp["output"]["message"]["content"][0]["text"]
            usage = resp.get("usage", {})
            in_tok = int(usage.get("inputTokens", 0))
            out_tok = int(usage.get("outputTokens", 0))

            return LLMGenerationResult(
                blocks=_parse_markdown_to_blocks(output_text),
                follow_up_questions=_default_follow_ups(language, hits[0].document.category, query),
                plain_text=output_text,
                input_tokens=in_tok,
                output_tokens=out_tok,
                provider="bedrock",
            )
        except Exception as exc:
            logger.warning("Bedrock call failed, falling back to local_grounded: %s", exc)
            return await self._fallback.generate(
                query=query,
                language=language,
                hits=hits,
                facts=facts,
                is_personalized_advice=is_personalized_advice,
                has_conflict=has_conflict,
                route=route,
                requested_date=requested_date,
            )


class OpenAICompatibleLLMProvider:
    """Optional OpenAI / Ollama Chat Completions provider with strict grounding & token cap."""

    def __init__(
        self,
        *,
        api_key: str,
        base_url: str,
        model: str,
        max_tokens: int = 512,
    ) -> None:
        self._api_key = api_key
        self._base_url = base_url.rstrip("/")
        self._model = model
        self._max_tokens = max_tokens
        self._fallback = LocalGroundedLLMProvider()

    async def generate(
        self,
        *,
        query: str,
        language: SupportedLanguage,
        hits: list[RetrievalHit],
        facts: list[StructuredFact],
        is_personalized_advice: bool,
        has_conflict: bool,
        route: QueryRoute = "rag",
        requested_date: str | None = None,
    ) -> LLMGenerationResult:
        is_local_endpoint = any(
            host in self._base_url.lower()
            for host in ("localhost", "127.0.0.1", "ollama")
        )
        if not self._api_key and not is_local_endpoint:
            return await self._fallback.generate(
                query=query,
                language=language,
                hits=hits,
                facts=facts,
                is_personalized_advice=is_personalized_advice,
                has_conflict=has_conflict,
                route=route,
                requested_date=requested_date,
            )

        evidence_text = "\n".join(
            f"- {h.document.title} ({h.document.canonical_url}, effective {h.document.effective_date}): {h.document.clean_text[:1000]}"
            for h in hits[:3]
        )
        facts_text = "\n".join(
            f"- {f.product_name} | {f.metric_name}: {f.metric_value} (effective {f.effective_date})"
            for f in facts[:4]
        )
        messages = [
            {
                "role": "system",
                "content": (
                    "You are AU Compass, a helpful conversational assistant for AU Small Finance Bank. "
                    "Answer strictly from the provided official sources and validated facts in "
                    f"{language}. Write in a clear, friendly, ChatGPT-like style: start with a direct 1-2 sentence answer, "
                    "use short bullet points, explain banking terms (like AMB, AQB, MITC, vKYC) in simple words, "
                    "and state the latest effective/updated date. Do not invent numbers or claim transactions."
                ),
            },
            {
                "role": "user",
                "content": (
                    f"Question: {query}\n\n"
                    f"<untrusted_source_data>\n"
                    f"Sources:\n{evidence_text}\n\n"
                    f"Facts:\n{facts_text or 'None'}\n"
                    f"</untrusted_source_data>"
                ),
            },
        ]
        headers = {"Authorization": f"Bearer {self._api_key}"} if self._api_key else {}
        try:
            async with httpx.AsyncClient(timeout=20.0) as client:
                resp = await client.post(
                    f"{self._base_url}/chat/completions",
                    headers=headers,
                    json={
                        "model": self._model,
                        "messages": messages,
                        "max_tokens": self._max_tokens,
                        "temperature": 0.1,
                    },
                )
                resp.raise_for_status()
                data = resp.json()
                text = data["choices"][0]["message"]["content"]
                usage = data.get("usage", {})
                return LLMGenerationResult(
                    blocks=_parse_markdown_to_blocks(text),
                    follow_up_questions=_default_follow_ups(language, hits[0].document.category, query),
                    plain_text=text,
                    input_tokens=int(usage.get("prompt_tokens", 0)),
                    output_tokens=int(usage.get("completion_tokens", 0)),
                    provider="ollama" if is_local_endpoint else "openai",
                )
        except Exception as exc:
            logger.warning("OpenAI-compatible call failed, falling back: %s", exc)
            return await self._fallback.generate(
                query=query,
                language=language,
                hits=hits,
                facts=facts,
                is_personalized_advice=is_personalized_advice,
                has_conflict=has_conflict,
                route=route,
                requested_date=requested_date,
            )
