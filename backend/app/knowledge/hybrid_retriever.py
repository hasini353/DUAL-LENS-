"""Lightweight Hybrid Retrieval Engine (BM25 + Dense Vector Cosine + RRF) with zero OpenSearch Serverless cost."""

from __future__ import annotations

import math
import re
from collections import Counter
from dataclasses import dataclass

from app.models.schemas import CanonicalDocument

STOP_WORDS = frozenset({
    "a", "an", "the", "is", "are", "was", "were", "in", "on", "at", "for", "of", "to",
    "from", "with", "by", "and", "or", "can", "could", "would", "should", "will", "do",
    "does", "did", "i", "me", "my", "we", "you", "your", "it", "its", "what", "which",
    "where", "when", "who", "how", "please", "tell", "explain", "give", "about",
    "au", "bank", "banks", "small", "finance", "latest", "find",
    "compare", "difference", "versus", "vs", "between",
    "have", "query", "question", "questions", "help", "ask", "info", "information",
    "details", "need", "want", "know", "looking", "something",
    "mean", "means", "meaning", "simple", "plain", "language", "words", "banking",
    "mera", "meri", "mere", "mahine", "mahina", "mein", "hai", "hain", "kya", "kaise",
    "kitna", "kitni", "lagega", "lagegi", "lagta", "lagti", "hoga", "hogi", "karna",
    "kare", "chahiye", "milega", "milegi", "batao", "bataye", "bataiye", "liye", "ke",
    "ka", "ki", "ko", "se", "par", "aur", "nahi", "iska", "iski", "iske", "uska",
    "uski", "uske", "isme", "agar", "toh", "bhi", "kahan", "kaunsa", "kaunsi",
    "और", "के", "की", "का", "को", "में", "से", "पर", "क्या", "हैं", "है", "कौन", "लिए", "नियम",
    "बैंक", "बारे", "जानकारी", "दीजिए", "बताइए", "कहाँ", "देखें", "मिलेगी", "करने", "दर्ज",
})

SINGULAR_NORMALIZE: dict[str, str] = {
    "accounts": "account",
    "cards": "card",
    "loans": "loan",
    "deposits": "deposit",
    "rates": "rate",
    "variants": "variant",
    "limits": "limit",
    "rules": "rule",
    "terms": "term",
    "branches": "branch",
    "lockers": "locker",
    "payments": "payment",
    "transfers": "transfer",
    "services": "service",
    "schemes": "scheme",
    "subsidies": "subsidy",
    "faqs": "faq",
}

# Hinglish / typo / banking synonym normalization for cross-lingual retrieval
QUERY_EXPANSIONS: dict[str, list[str]] = {
    "khata": ["account", "savings"],
    "kholna": ["open", "opening", "kyc"],
    "khulwana": ["open", "opening", "kyc"],
    "bachat": ["savings", "account"],
    "byaj": ["interest", "rate", "fd"],
    "shulk": ["fee", "charges", "schedule"],
    "charge": ["charges", "fee", "tariff", "mitc"],
    "charges": ["fee", "charges", "schedule", "tariff"],
    "fees": ["fee", "charges", "schedule"],
    "savngs": ["savings"],
    "acount": ["account"],
    "documnts": ["documents", "kyc", "aadhaar", "pan"],
    "kagaz": ["documents", "kyc", "aadhaar", "pan"],
    "dastavez": ["documents", "kyc", "aadhaar", "pan"],
    "todna": ["premature", "withdrawal", "fd"],
    "paisa": ["balance", "transfer", "fund"],
    "nakad": ["cash"],
    "requirements": ["documents", "kyc", "eligibility", "documentation", "rules"],
    "requirement": ["documents", "kyc", "eligibility", "documentation", "rules"],
    "tulna": ["variants"],
    "vyakhya": ["glossary", "meaning", "explain"],
    "matlab": ["glossary", "meaning", "explain"],
    "madad": ["support", "grievance", "escalation"],
    "ataka": ["unable", "stuck", "support"],
    "karz": ["loan", "personal_loan", "home_loan"],
    "udhar": ["loan", "personal_loan"],
    "ghar": ["home", "home_loan"],
    "vyapar": ["business", "current_account", "msme"],
    "dhandha": ["business", "current_account", "msme"],
    "elderly": ["senior", "citizen", "fixed", "deposit"],
    "term": ["fixed", "deposit"],
    "yield": ["interest", "rate", "benefit"],
    "atm": ["debit", "card", "pin"],
    "खाता": ["account", "savings"],
    "खोलना": ["open", "opening", "kyc"],
    "बचत": ["savings", "account"],
    "दस्तावेज": ["documents", "kyc", "aadhaar", "pan"],
    "शुल्क": ["charges", "fee", "schedule"],
    "सेवा": ["service", "charges", "fee"],
    "न्यूनतम": ["minimum", "amb", "balance"],
    "बैलेंस": ["balance", "amb", "aqb"],
    "ब्याज": ["interest", "fd"],
    "मदद": ["support", "escalation"],
    "फिक्स्ड": ["fixed", "deposit", "fd"],
    "डिपॉजिट": ["deposit", "fd"],
    "सावधि": ["fixed", "deposit", "fd"],
    "वरिष्ठ": ["senior", "citizen"],
    "नागरिकों": ["senior", "citizen"],
    "नागरिक": ["senior", "citizen"],
    "लाभ": ["benefit"],
    "ऋण": ["loan"],
    "लोन": ["loan"],
    "क्रेडिट": ["credit", "card"],
    "डेबिट": ["debit", "card"],
    "लॉकर": ["locker"],
    "शिकायत": ["complaint", "grievance"],
    "जुर्माना": ["penalty", "charge"],
    "कार्ड": ["card"],
    "पिन": ["pin"],
    "नियंत्रण": ["controls"],
    "होम": ["home"],
    "व्यक्तिगत": ["personal"],
    "पात्रता": ["eligibility"],
    "ग्राहक": ["customer", "support"],
    "सहायता": ["support", "contact"],
    "संपर्क": ["contact", "support"],
    "नंबर": ["number", "contact"],
    "दस्तावेज़": ["documents", "kyc"],
    "आधिकारिक": ["official"],
    "पोर्टल": ["portal"],
}


def tokenize(text: str) -> list[str]:
    cleaned = text.lower().replace("zenith+", "zenithplus")
    raw = re.findall(r"[a-z0-9\u0900-\u097f]+", cleaned)
    tokens: list[str] = []
    for word in raw:
        if word in STOP_WORDS:
            continue
        norm = SINGULAR_NORMALIZE.get(word, word)
        tokens.append(norm)
        if norm != word:
            tokens.append(word)
        if norm in QUERY_EXPANSIONS:
            tokens.extend(QUERY_EXPANSIONS[norm])
        elif word in QUERY_EXPANSIONS:
            tokens.extend(QUERY_EXPANSIONS[word])
    return tokens


def _char_ngrams(text: str, n: int = 3) -> Counter[str]:
    """Build character n-gram counts to handle spelling typos and Romanised Hindi fuzziness."""
    normalized = re.sub(r"\s+", " ", text.lower().strip())
    if len(normalized) < n:
        return Counter([normalized]) if normalized else Counter()
    return Counter(normalized[i : i + n] for i in range(len(normalized) - n + 1))


def _damerau_levenshtein(a: str, b: str) -> int:
    m, n = len(a), len(b)
    if abs(m - n) > 2:
        return 3
    dp = [[0] * (n + 1) for _ in range(m + 1)]
    for i in range(m + 1):
        dp[i][0] = i
    for j in range(n + 1):
        dp[0][j] = j
    for i in range(1, m + 1):
        for j in range(1, n + 1):
            cost = 0 if a[i - 1] == b[j - 1] else 1
            dp[i][j] = min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost)
            if i > 1 and j > 1 and a[i - 1] == b[j - 2] and a[i - 2] == b[j - 1]:
                dp[i][j] = min(dp[i][j], dp[i - 2][j - 2] + 1)
    return dp[m][n]


@dataclass(frozen=True)
class RetrievalHit:
    document: CanonicalDocument
    score: float
    bm25_score: float
    vector_score: float
    matched_snippet: str


class HybridRetriever:
    """In-memory BM25 + character/token TF-IDF vector index fused with Reciprocal Rank Fusion."""

    def __init__(self, k1: float = 1.5, b: float = 0.75) -> None:
        self._k1 = k1
        self._b = b
        self._docs: list[CanonicalDocument] = []
        self._doc_tokens: list[list[str]] = []
        self._doc_tf: list[Counter[str]] = []
        self._idf: dict[str, float] = {}
        self._vocab_by_freq: list[tuple[str, int]] = []
        self._avgdl: float = 1.0
        self._doc_ngrams: list[Counter[str]] = []

    def index_documents(self, documents: list[CanonicalDocument]) -> None:
        self._docs = list(documents)
        self._doc_tokens = []
        self._doc_tf = []
        self._doc_ngrams = []
        df: Counter[str] = Counter()

        for doc in self._docs:
            tags_text = " ".join(doc.product_tags).replace("_", " ")
            searchable = (
                f"{doc.title} {doc.title} {doc.title} "
                f"{tags_text} {tags_text} {tags_text} "
                f"{doc.category} {doc.category} {doc.clean_text}"
            )
            toks = tokenize(searchable)
            self._doc_tokens.append(toks)
            tf = Counter(toks)
            self._doc_tf.append(tf)
            for unique_tok in tf.keys():
                df[unique_tok] += 1
            self._doc_ngrams.append(
                _char_ngrams(f"{doc.title} {tags_text} {doc.category} {doc.clean_text}")
            )

        total_docs = len(self._docs)
        self._avgdl = (
            sum(len(t) for t in self._doc_tokens) / total_docs if total_docs else 1.0
        )
        self._idf = {
            term: math.log(1.0 + (total_docs - freq + 0.5) / (freq + 0.5))
            for term, freq in df.items()
        }
        self._vocab_by_freq = sorted(
            ((t, f) for t, f in df.items() if re.fullmatch(r"[a-z]{4,}", t)),
            key=lambda item: item[1],
            reverse=True,
        )

    def _resolve_fuzzy_term(self, word: str) -> str | None:
        if not re.fullmatch(r"[a-z]{4,}", word) or word in self._idf or word in STOP_WORDS:
            return None
        max_dist = 2 if len(word) >= 6 else 1
        best_term: str | None = None
        best_dist = max_dist + 1
        best_df = -1
        for term, freq in self._vocab_by_freq:
            if abs(len(term) - len(word)) > max_dist:
                continue
            if max_dist == 2 and len(word) <= 7 and term[0] != word[0]:
                continue
            d = _damerau_levenshtein(word, term)
            if d <= max_dist and (d < best_dist or (d == best_dist and freq > best_df)):
                best_dist = d
                best_df = freq
                best_term = term
        return best_term

    def _bm25_scores(self, query_tokens: list[str]) -> list[float]:
        scores: list[float] = []
        for idx, tf in enumerate(self._doc_tf):
            dl = len(self._doc_tokens[idx]) or 1
            score = 0.0
            for term in query_tokens:
                if term not in tf:
                    continue
                freq = tf[term]
                idf = self._idf.get(term, 0.0)
                denom = freq + self._k1 * (1.0 - self._b + self._b * (dl / self._avgdl))
                score += idf * ((freq * (self._k1 + 1.0)) / denom)
            scores.append(score)
        return scores

    def _cosine_ngram_scores(self, query_text: str) -> list[float]:
        q_vec = _char_ngrams(query_text)
        q_norm = math.sqrt(sum(v * v for v in q_vec.values()))
        if q_norm == 0.0:
            return [0.0] * len(self._docs)

        scores: list[float] = []
        for d_vec in self._doc_ngrams:
            d_norm = math.sqrt(sum(v * v for v in d_vec.values()))
            if d_norm == 0.0:
                scores.append(0.0)
                continue
            dot = sum(q_vec[k] * d_vec.get(k, 0) for k in q_vec)
            scores.append(dot / (q_norm * d_norm))
        return scores

    def _extract_best_snippet(self, doc: CanonicalDocument, query_tokens: list[str]) -> str:
        sentences = re.split(r"(?<=[.!?])\s+", doc.clean_text)
        if not sentences:
            return doc.clean_text[:240]
        q_set = set(query_tokens)
        best_sentence = sentences[0]
        best_overlap = -1
        for sentence in sentences:
            s_toks = set(tokenize(sentence))
            overlap = len(q_set & s_toks)
            if overlap > best_overlap:
                best_overlap = overlap
                best_sentence = sentence
        return best_sentence[:280]

    def search(
        self,
        query: str,
        *,
        top_k: int = 5,
        category_filter: str | None = None,
    ) -> list[RetrievalHit]:
        if not self._docs:
            return []

        cleaned_raw = re.sub(r"['’]s\b", "", query.lower().replace("zenith+", "zenithplus"))
        base_raw_terms = list(
            dict.fromkeys(
                w
                for w in re.findall(r"[a-z0-9\u0900-\u097f]+", cleaned_raw)
                if w not in STOP_WORDS and len(w) >= 2
            )
        )
        fuzzy_map: dict[str, str] = {}
        for w in base_raw_terms:
            corrected = self._resolve_fuzzy_term(w)
            if corrected:
                fuzzy_map[w] = corrected

        corrected_query = (
            " ".join(fuzzy_map.get(part.lower(), part) for part in query.split())
            if fuzzy_map
            else query
        )

        q_tokens = tokenize(corrected_query)
        bm25 = self._bm25_scores(q_tokens)
        vec = self._cosine_ngram_scores(corrected_query)

        # Normalize both signals and fuse via Reciprocal Rank Fusion + weighted score
        bm25_ranked = sorted(range(len(self._docs)), key=lambda i: bm25[i], reverse=True)
        vec_ranked = sorted(range(len(self._docs)), key=lambda i: vec[i], reverse=True)
        bm25_rank = {doc_idx: rank + 1 for rank, doc_idx in enumerate(bm25_ranked)}
        vec_rank = {doc_idx: rank + 1 for rank, doc_idx in enumerate(vec_ranked)}

        max_bm25 = max(bm25) if max(bm25) > 0 else 1.0
        max_vec = max(vec) if max(vec) > 0 else 1.0

        raw_query_terms = list(
            dict.fromkeys(
                SINGULAR_NORMALIZE.get(fuzzy_map.get(w, w), fuzzy_map.get(w, w))
                for w in base_raw_terms
            )
        )
        unseen_domain_terms = [
            t
            for t in raw_query_terms
            if re.fullmatch(r"[a-z]{4,}", t)
            and t not in self._idf
            and t not in QUERY_EXPANSIONS
        ]
        if (
            len(unseen_domain_terms) >= 2
            and raw_query_terms
            and (len(unseen_domain_terms) / len(raw_query_terms)) >= 0.30
        ):
            return []

        hits: list[RetrievalHit] = []
        for idx, doc in enumerate(self._docs):
            if category_filter and doc.category != category_filter:
                continue
            if bm25[idx] <= 0.0 and vec[idx] < 0.25:
                continue

            doc_tf = self._doc_tf[idx]
            matched_raw = sum(
                1
                for t in raw_query_terms
                if t in doc_tf or any(exp in doc_tf for exp in QUERY_EXPANSIONS.get(t, []))
            )
            coverage = (matched_raw / len(raw_query_terms)) if raw_query_terms else 0.0
            if raw_query_terms and coverage == 0.0 and vec[idx] < 0.25:
                continue
            if len(raw_query_terms) >= 3 and coverage < 0.45:
                continue

            rrf = (1.0 / (40 + bm25_rank[idx])) + (1.0 / (40 + vec_rank[idx]))
            norm_bm25 = bm25[idx] / max_bm25
            norm_vec = vec[idx] / max_vec
            base = 0.55 * norm_bm25 + 0.30 * norm_vec + 6.0 * rrf
            combined = round(min(1.0, base * (0.35 + 0.65 * coverage)), 4)

            hits.append(
                RetrievalHit(
                    document=doc,
                    score=combined,
                    bm25_score=round(bm25[idx], 4),
                    vector_score=round(vec[idx], 4),
                    matched_snippet=self._extract_best_snippet(doc, q_tokens),
                )
            )

        hits.sort(key=lambda h: h.score, reverse=True)
        return hits[:top_k]
