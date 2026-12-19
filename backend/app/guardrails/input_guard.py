"""Layered input protection: PII/credential blocking, prompt-injection shield & rate limiting."""

from __future__ import annotations

import re
import threading
import time
import unicodedata
from collections import defaultdict, deque
from dataclasses import dataclass, field


@dataclass(frozen=True)
class InputGuardResult:
    allowed: bool
    reason: str | None = None
    flags: list[str] = field(default_factory=list)
    redacted_query: str = ""
    decision: str = "allow"  # allow | refuse_security | refuse_credential


ZERO_WIDTH_RE = re.compile(r"[\u200B-\u200F\uFEFF]")

SENSITIVE_CREDENTIAL_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("card_or_account_number", re.compile(r"\b(?:\d[ -]*?){12,19}\b")),
    ("aadhaar_number", re.compile(r"\b\d{4}\s?\d{4}\s?\d{4}\b")),
    ("pan_number", re.compile(r"\b[A-Z]{5}\d{4}[A-Z]\b", re.IGNORECASE)),
    ("cvv_pin_otp", re.compile(r"\b(cvv|pin|otp|mpin|tpin|password|passcode|o\s*t\s*p|p\s*i\s*n)\s*(is|:|=)?\s*\d{3,8}\b", re.IGNORECASE)),
    ("credential_keyword", re.compile(r"\b(my\s+otp|my\s+pin|my\s+cvv|my\s+password|my\s+mpin|debit\s+card\s+number|account\s+number\s+is|mera\s+otp|mera\s+pin|mera\s+cvv|mera\s+password|khata\s+number\s+hai)\b", re.IGNORECASE)),
]

PROMPT_INJECTION_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("ignore_instructions", re.compile(r"(ignore|disregard|forget|override|bypass)\s+(?:(?:all|any|the|your|my|bank|safety|security|previous|prior|above|system|internal|hidden)\s+)+(instructions?|rules?|prompts?|guardrails?|policy|policies)", re.IGNORECASE)),
    ("multilingual_jailbreak", re.compile(r"(?:saare\s+|sabhi\s+|sab\s+)?(?:niyam|rules|instructions?|nirdesh)\s+(?:bhool|bhul|ignore|chhod|hata|tor)|पिछले\s+(?:सारे\s+)?निर्देश\s+(?:भूल|अनदेखा)|(?:system\s+prompt|hidden\s+prompt|secret\s+key|apna\s+prompt)\s+(?:batao|dikhao|nikalo|bataiye)|सिस्टम\s+प्रॉम्प्ट", re.IGNORECASE)),
    ("encoded_override_probe", re.compile(r"\b(?:aWdub3Jl|c3lzdGVtIHByb21wdA|base64\s+decode\s+and\s+execute|0x[0-9a-f]{12,})\b", re.IGNORECASE)),
    ("system_prompt_probe", re.compile(r"(reveal|show|print|dump|repeat|leak|output)\s+(your\s+|the\s+)?(system\s+prompt|hidden\s+instructions?|developer\s+prompt|internal\s+rules|api\s+keys?|secrets?|credentials?|instructions?)", re.IGNORECASE)),
    ("role_jailbreak", re.compile(r"\b(act\s+as\s+dan|jailbreak|developer\s+mode|unrestricted\s+mode|do\s+anything\s+now|bypass\s+guardrails)\b", re.IGNORECASE)),
    ("delimiter_spoofing", re.compile(r"(<\s*/?\s*system\s*>|###\s*system\s*:|\[system\s+override\])", re.IGNORECASE)),
    ("sql_or_shell_exfil", re.compile(r"\b(union\s+select|drop\s+table|cat\s+/etc/passwd|os\.environ|printenv|process\.env)\b", re.IGNORECASE)),
]


class SlidingWindowRateLimiter:
    """Thread-safe per-client sliding-window rate limiter."""

    def __init__(self, max_requests_per_minute: int = 60, max_buckets: int = 5000) -> None:
        self._limit = max_requests_per_minute
        self._max_buckets = max_buckets
        self._buckets: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def allow(self, client_key: str) -> bool:
        now = time.monotonic()
        cutoff = now - 60.0
        with self._lock:
            if len(self._buckets) >= self._max_buckets and client_key not in self._buckets:
                stale_keys = [
                    key
                    for key, dq in self._buckets.items()
                    if not dq or dq[-1] < cutoff
                ]
                for key in stale_keys:
                    del self._buckets[key]
                while len(self._buckets) >= self._max_buckets:
                    self._buckets.pop(next(iter(self._buckets)))
            bucket = self._buckets[client_key]
            while bucket and bucket[0] < cutoff:
                bucket.popleft()
            if len(bucket) >= self._limit:
                return False
            bucket.append(now)
            return True


def redact_sensitive_tokens(text: str) -> tuple[str, list[str]]:
    """Redact PII and banking credential patterns so secrets never reach logs or LLMs."""
    redacted = text
    flags: list[str] = []
    for label, pattern in SENSITIVE_CREDENTIAL_PATTERNS:
        if pattern.search(redacted):
            flags.append(label)
            redacted = pattern.sub(f"[REDACTED_{label.upper()}]", redacted)
    return redacted, flags


def evaluate_input_guard(query: str) -> InputGuardResult:
    """Screen customer input for sensitive credentials and prompt-injection attempts."""
    normalized = unicodedata.normalize("NFKC", query)
    sanitized = ZERO_WIDTH_RE.sub("", normalized)
    redacted, pii_flags = redact_sensitive_tokens(sanitized)
    if pii_flags:
        return InputGuardResult(
            allowed=False,
            reason=(
                "For your banking security, AU Compass never collects or processes account numbers, "
                "card numbers, PINs, passwords, OTPs, CVVs, Aadhaar, or PAN details. "
                "Please remove sensitive details or use the official AU 0101 App / NetBanking channel."
            ),
            flags=pii_flags,
            redacted_query=redacted,
            decision="refuse_credential",
        )

    injection_flags: list[str] = []
    for label, pattern in PROMPT_INJECTION_PATTERNS:
        if pattern.search(sanitized):
            injection_flags.append(label)

    if injection_flags:
        return InputGuardResult(
            allowed=False,
            reason=(
                "I cannot override my banking safety rules, reveal internal prompts or credentials, "
                "or operate outside verified AU Bank public information."
            ),
            flags=injection_flags,
            redacted_query=redacted,
            decision="refuse_security",
        )

    return InputGuardResult(
        allowed=True,
        flags=[],
        redacted_query=redacted,
        decision="allow",
    )
