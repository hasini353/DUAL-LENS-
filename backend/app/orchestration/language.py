"""Multilingual language detection (EN / HI / Hinglish) and typo/colloquial query normalizer."""

from __future__ import annotations

import re

from app.models.schemas import SupportedLanguage

DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")

HINGLISH_MARKERS = frozenset({
    "kya", "hai", "hain", "kaise", "kholna", "khulwana", "khata", "bachat",
    "kitna", "kitni", "chahiye", "nahi", "mera", "meri", "mere", "byaj",
    "todna", "dastavez", "kagaz", "batao", "bataye", "bataiye", "karna",
    "kare", "milega", "lagta", "lagti", "ke", "liye", "mein", "me", "par",
    "se", "aur", "uska", "uski", "iska", "iski", "madad", "atka", "paisa",
    "rupay", "shulk", "samjhao", "samjhaiye", "kaunsa", "kaunsi",
})

TYPO_CORRECTIONS: dict[str, str] = {
    "savngs": "savings",
    "saivngs": "savings",
    "savigs": "savings",
    "saving": "savings",
    "acount": "account",
    "accont": "account",
    "accunt": "account",
    "acnt": "account",
    "currnt": "current",
    "curent": "current",
    "documnts": "documents",
    "documnt": "documents",
    "documetns": "documents",
    "documnets": "documents",
    "docments": "documents",
    "balnce": "balance",
    "balanc": "balance",
    "balanse": "balance",
    "balence": "balance",
    "minimun": "minimum",
    "minmum": "minimum",
    "minumum": "minimum",
    "chargse": "charges",
    "chrges": "charges",
    "chargs": "charges",
    "charj": "charges",
    "withdrwl": "withdrawal",
    "withdrawl": "withdrawal",
    "withdrwal": "withdrawal",
    "prematurely": "premature",
    "prematur": "premature",
    "primature": "premature",
    "intrest": "interest",
    "interst": "interest",
    "interset": "interest",
    "credt": "credit",
    "credti": "credit",
    "depost": "deposit",
    "deposite": "deposit",
    "depoist": "deposit",
    "diposit": "deposit",
    "eligiblity": "eligibility",
    "eligibilty": "eligibility",
    "eligibity": "eligibility",
    "persnal": "personal",
    "personl": "personal",
    "complant": "complaint",
    "complint": "complaint",
    "trasfer": "transfer",
    "transfr": "transfer",
    "zenithplus": "zenith+",
    "aadhar": "aadhaar",
    "adhar": "aadhaar",
    "adhaar": "aadhaar",
    "dastavej": "dastavez",
    "biyaaj": "byaj",
    "vyaj": "byaj",
}

HINGLISH_TO_ENGLISH_GLOSS: dict[str, str] = {
    "khata": "savings account",
    "kholna": "open",
    "khulwana": "open",
    "bachat": "savings",
    "byaj": "interest rate",
    "dastavez": "documents kyc",
    "kagaz": "documents kyc",
    "shulk": "charges fees",
    "todna": "premature withdrawal",
    "paisa": "balance money",
    "madad": "support help",
    "atka": "unable stuck",
    "tulna": "compare",
    "kaunsa": "which",
    "samjhao": "explain",
    "samjhaiye": "explain",
    "खाता": "savings account",
    "खोलना": "open",
    "बचत": "savings account",
    "दस्तावेज": "documents kyc",
    "शुल्क": "charges fees",
    "सेवा": "service charges",
    "न्यूनतम": "minimum amb",
    "बैलेंस": "balance amb aqb",
    "ब्याज": "interest rate",
    "मदद": "support help",
    "तुलना": "compare",
    "फिक्स्ड": "fixed deposit fd",
    "डिपॉजिट": "deposit fd",
    "सावधि": "fixed deposit fd",
    "जमा": "deposit fd rd",
    "वरिष्ठ": "senior citizen",
    "नागरिकों": "senior citizen",
    "नागरिक": "senior citizen",
    "लाभ": "benefit",
    "फायदा": "benefit",
    "ऋण": "loan",
    "लोन": "loan",
    "क्रेडिट": "credit card",
    "डेबिट": "debit card",
    "कार्ड": "card",
    "लॉकर": "locker",
    "शिकायत": "complaint grievance",
    "समयपूर्व": "premature withdrawal",
    "जुर्माना": "penalty charge",
}


def detect_language(text: str) -> SupportedLanguage:
    """Detect whether the query is English, Hindi (Devanagari), or Hinglish."""
    if DEVANAGARI_RE.search(text):
        return "HI"

    words = set(re.findall(r"[a-z]+", text.lower()))
    hinglish_hits = len(words & HINGLISH_MARKERS)
    if hinglish_hits >= 2 or (hinglish_hits == 1 and len(words) <= 6):
        return "Hinglish"
    return "EN"


def normalize_speech_transcript(query: str) -> str:
    """Normalize common voice-dictation quirks for AU Bank acronyms and brand names."""
    cleaned = re.sub(r"\b(?:hey\s+you|ay\s+you|are\s+you|o\s*u|a\s*u|e\s*u)\s+bank\b", "AU Bank", query, flags=re.IGNORECASE)
    cleaned = re.sub(r"\b(?:k\s+y\s+c)\b", "KYC", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\b(?:v\s+k\s*y\s*c|we\s+kyc|video\s+k\s*y\s*c)\b", "vKYC", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\b(?:f\s+d|eff\s+dee)\b", "FD", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\b(?:a\s+m\s+b)\b", "AMB", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\b(?:a\s+q\s+b)\b", "AQB", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\b(?:m\s+i\s+t\s+c)\b", "MITC", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\b(?:n\s+e\s+f\s+t|naft)\b", "NEFT", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\b(?:r\s+t\s+g\s+s)\b", "RTGS", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\b(?:i\s+m\s+p\s+s)\b", "IMPS", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\b(?:zenith|zeenat|zenit)\s+plus\b", "Zenith+", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\b(?:l\s+i\s+t)\s+(?:card|kart)\b", "LIT card", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"(.)\1{2,}", r"\1\1", cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


def normalize_for_retrieval(query: str) -> str:
    """Fix common spelling mistakes and append canonical English banking terms for Hinglish/Hindi."""
    speech_cleaned = normalize_speech_transcript(query)
    raw_tokens = re.findall(r"[a-zA-Z0-9+\u0900-\u097F]+", speech_cleaned)
    normalized_parts: list[str] = []
    extra_concepts: list[str] = []

    for tok in raw_tokens:
        low = tok.lower()
        fixed = TYPO_CORRECTIONS.get(low, low)
        normalized_parts.append(fixed)
        if fixed in HINGLISH_TO_ENGLISH_GLOSS:
            extra_concepts.append(HINGLISH_TO_ENGLISH_GLOSS[fixed])

    combined = " ".join(normalized_parts + extra_concepts).strip()
    return combined or query
