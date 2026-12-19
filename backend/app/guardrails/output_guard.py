"""Output-level banking safety checks: advice boundary, no-transaction rule, claim checks."""

from __future__ import annotations

import re

PROHIBITED_TRANSACTION_CLAIMS = [
    re.compile(r"\bi\s+have\s+(transferred|debited|credited|opened|closed|blocked|updated)\s+your\b", re.IGNORECASE),
    re.compile(r"\byour\s+transaction\s+(is|has\s+been)\s+(completed|processed)\b", re.IGNORECASE),
    re.compile(r"\bplease\s+(enter|share|provide)\s+your\s+(otp|pin|cvv|password|account\s+number)\b", re.IGNORECASE),
]

PERSONALIZED_ADVICE_PATTERNS = [
    re.compile(r"\bwhich\s+(savings\s+account|credit\s+card|fd|loan)\s+(is\s+best|should\s+i\s+(pick|choose|buy|invest)|is\s+suitable\s+for\s+me)\b", re.IGNORECASE),
    re.compile(r"\bwhere\s+should\s+i\s+invest\b", re.IGNORECASE),
    re.compile(r"\bshould\s+i\s+take\s+a\s+loan\b", re.IGNORECASE),
]

ACCOUNT_SPECIFIC_ESCALATION_PATTERNS = [
    re.compile(r"\b(check\s+my\s+balance|what(?:\s+is|'s)\s+my\s+(?:account\s+)?balance|my\s+balance\s+(?:right\s+now|now|today)?|balance\s+of\s+my\s+account|tell\s+me\s+my\s+balance|show\s+my\s+balance|my\s+account\s+status|my\s+loan\s+status|my\s+kyc\s+status|my\s+(?:mini\s+|account\s+)?statement|my\s+transaction\s+history|track\s+my\s+(?:application|loan|card|complaint)|reset\s+my\s+pin|block\s+my\s+card|freeze\s+my\s+card|unblock\s+my\s+card|failed\s+transaction|money\s+deducted|unable\s+to\s+complete|stuck\s+at|kyc\s+pending|kyc\s+is\s+stuck|card\s+(?:is\s+|has\s+been\s+)?blocked|report\s+(?:a\s+)?fraud|my\s+.*\bfraud\b|fraud\s+(?:on|in|with)\s+my|dispute\s+(?:a|my|this)\s+transaction|unauthorized\s+transaction\s+(?:on|in|from)\s+my|someone\s+(?:used|stole|hacked)|i\s+was\s+(?:scammed|defrauded|hacked))\b", re.IGNORECASE),
    re.compile(r"\b(mera\s+account|mera\s+balance|mere\s+account\s+ka\s+balance|paisa\s+kat\s+gaya|process\s+nahi\s+ho\s+raha|atka\s+hua)\b", re.IGNORECASE),
]

INFORMATIONAL_SECURITY_POLICY_RE = re.compile(
    r"^\s*(?:explain|summarize|describe|tell\s+me\s+about|what\s+is|how\s+does|overview\s+of)\b.*\b(fraud\s+reporting|unauthorized\s+transaction\s+reporting|security\s+controls?|card\s+controls?)\b",
    re.IGNORECASE,
)


def is_personalized_advice_query(query: str) -> bool:
    return any(p.search(query) for p in PERSONALIZED_ADVICE_PATTERNS)


def is_account_escalation_query(query: str) -> bool:
    if INFORMATIONAL_SECURITY_POLICY_RE.search(query) and not re.search(
        r"\b(my\s+account|my\s+card|my\s+transaction|i\s+was|someone|money\s+deducted|failed\s+transaction|stuck)\b",
        query,
        re.IGNORECASE,
    ):
        return False
    return any(p.search(query) for p in ACCOUNT_SPECIFIC_ESCALATION_PATTERNS)


def validate_output_safety(text: str) -> tuple[bool, list[str]]:
    """Ensure generated text never claims to perform transactions or request secrets."""
    violations: list[str] = []
    for pattern in PROHIBITED_TRANSACTION_CLAIMS:
        if pattern.search(text):
            violations.append("prohibited_transaction_or_credential_claim")
    return (len(violations) == 0), violations
