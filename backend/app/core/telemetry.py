"""Structured logging, latency percentiles, and cost-per-interaction telemetry."""

from __future__ import annotations

import json
import logging
import math
import threading
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any


class JsonFormatter(logging.Formatter):
    """Emit structured JSON log lines safe for CloudWatch Logs."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        extra = getattr(record, "extra_fields", None)
        if isinstance(extra, dict):
            payload.update(extra)
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, ensure_ascii=False)


def configure_logging(level: str = "INFO") -> logging.Logger:
    """Configure root logger with structured JSON formatting."""
    root = logging.getLogger("au_compass")
    if not root.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(JsonFormatter())
        root.addHandler(handler)
    root.setLevel(getattr(logging, level.upper(), logging.INFO))
    return root


def estimate_interaction_cost_usd(
    provider: str,
    input_tokens: int,
    output_tokens: int,
    used_retrieval: bool = True,
) -> float:
    """Estimate per-interaction cost in USD across compute + model tokens.

    Includes baseline serverless compute amortization (API Gateway + Lambda +
    DynamoDB read/write) plus token pricing for the configured LLM provider.
    """
    # Serverless request overhead: API GW ($1/M) + Lambda (~$0.000002) + DynamoDB (~$0.000002)
    infra_overhead = 0.000005 if used_retrieval else 0.000003

    if provider == "bedrock":
        # Approximate Claude 3.5 Sonnet on-demand rates ($3/1M input, $15/1M output)
        token_cost = (input_tokens * 3.0 + output_tokens * 15.0) / 1_000_000.0
    elif provider == "openai":
        # Approximate GPT-4o-mini rates ($0.15/1M input, $0.60/1M output)
        token_cost = (input_tokens * 0.15 + output_tokens * 0.60) / 1_000_000.0
    else:
        # Local grounded engine incurs zero external token fees
        token_cost = 0.0

    return round(infra_overhead + token_cost, 6)


def _percentile(sorted_values: list[float], pct: float) -> float:
    if not sorted_values:
        return 0.0
    idx = (len(sorted_values) - 1) * (pct / 100.0)
    lo = math.floor(idx)
    hi = math.ceil(idx)
    if lo == hi:
        return round(sorted_values[lo], 2)
    frac = idx - lo
    return round(sorted_values[lo] * (1 - frac) + sorted_values[hi] * frac, 2)


@dataclass
class MetricsCollector:
    """Thread-safe in-process operational telemetry for dashboards and alerting."""

    _lock: threading.Lock = field(default_factory=threading.Lock)
    total_requests: int = 0
    total_errors: int = 0
    guardrail_blocks: int = 0
    escalations: int = 0
    refusals: int = 0
    cache_hits: int = 0
    total_cost_usd: float = 0.0
    total_input_tokens: int = 0
    total_output_tokens: int = 0
    latencies_ms: deque[float] = field(default_factory=lambda: deque(maxlen=1000))
    requests_by_language: dict[str, int] = field(default_factory=dict)
    requests_by_decision: dict[str, int] = field(default_factory=dict)

    def record_interaction(
        self,
        *,
        latency_ms: float,
        language: str,
        decision: str,
        cost_usd: float,
        input_tokens: int,
        output_tokens: int,
        guardrail_triggered: bool = False,
        cache_hit: bool = False,
        error: bool = False,
    ) -> None:
        with self._lock:
            self.total_requests += 1
            if error:
                self.total_errors += 1
            if guardrail_triggered:
                self.guardrail_blocks += 1
            if decision == "escalate":
                self.escalations += 1
            elif decision == "refuse":
                self.refusals += 1
            if cache_hit:
                self.cache_hits += 1

            self.total_cost_usd += cost_usd
            self.total_input_tokens += input_tokens
            self.total_output_tokens += output_tokens
            self.latencies_ms.append(latency_ms)
            self.requests_by_language[language] = (
                self.requests_by_language.get(language, 0) + 1
            )
            self.requests_by_decision[decision] = (
                self.requests_by_decision.get(decision, 0) + 1
            )

    def snapshot(self) -> dict[str, Any]:
        with self._lock:
            sorted_lat = sorted(self.latencies_ms)
            avg_cost = (
                round(self.total_cost_usd / self.total_requests, 6)
                if self.total_requests
                else 0.0
            )
            return {
                "total_requests": self.total_requests,
                "total_errors": self.total_errors,
                "guardrail_blocks": self.guardrail_blocks,
                "escalations": self.escalations,
                "refusals": self.refusals,
                "cache_hits": self.cache_hits,
                "p50_latency_ms": _percentile(sorted_lat, 50),
                "p95_latency_ms": _percentile(sorted_lat, 95),
                "p99_latency_ms": _percentile(sorted_lat, 99),
                "error_rate": (
                    round(self.total_errors / self.total_requests, 4)
                    if self.total_requests
                    else 0.0
                ),
                "avg_cost_per_interaction_usd": avg_cost,
                "marginal_cost_per_query_usd": avg_cost,
                "allocated_shared_infra_note": "Local zero-credit mode; AWS ingestion/RDS amortization applies in cloud deployment.",
                "total_estimated_cost_usd": round(self.total_cost_usd, 6),
                "total_input_tokens": self.total_input_tokens,
                "total_output_tokens": self.total_output_tokens,
                "requests_by_language": dict(self.requests_by_language),
                "requests_by_decision": dict(self.requests_by_decision),
            }
