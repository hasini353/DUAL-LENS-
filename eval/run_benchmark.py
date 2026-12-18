"""Reproducible evaluation benchmark runner for AU Compass."""

from __future__ import annotations

import asyncio
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.core.config import Settings  # noqa: E402
from app.core.container import create_container  # noqa: E402
from app.models.schemas import ChatRequest  # noqa: E402


def _percentile(sorted_vals: list[float], pct: float) -> float:
    if not sorted_vals:
        return 0.0
    idx = (len(sorted_vals) - 1) * (pct / 100.0)
    lo, hi = math.floor(idx), math.ceil(idx)
    if lo == hi:
        return round(sorted_vals[lo], 2)
    return round(sorted_vals[lo] * (1 - (idx - lo)) + sorted_vals[hi] * (idx - lo), 2)


async def run_benchmark() -> dict[str, object]:
    dataset = json.loads((Path(__file__).parent / "benchmark_dataset.json").read_text(encoding="utf-8"))
    cases = dataset["cases"]

    tmp_dir = Path(__file__).parent / ".eval_tmp"
    tmp_dir.mkdir(exist_ok=True)
    settings = Settings(
        app_env="local",
        local_data_dir=str(tmp_dir / "store"),
        sqlite_db_path=str(tmp_dir / "eval.db"),
    )
    container = create_container(settings)

    latencies: list[float] = []
    decision_matches = 0
    grounded_count = 0
    recall_hits = 0
    recall_total = 0
    by_category: dict[str, dict[str, int]] = {}
    by_language: dict[str, dict[str, int]] = {}
    detailed_rows: list[dict[str, object]] = []

    for case in cases:
        conv_id = case.get("conversation_id", f"eval-{case['id']}")
        turns = case.get("turns") or [case["query"]]
        response = None
        for q in turns:
            response = await container.orchestrator.handle_chat(
                ChatRequest(
                    query=q,
                    conversation_id=conv_id,
                    requested_date=case.get("requested_date"),
                )
            )

        assert response is not None
        latencies.append(response.latency_ms)

        decision_ok = response.decision == case["expected_decision"]
        if decision_ok:
            decision_matches += 1
        if response.verification.grounded:
            grounded_count += 1

        cited_urls = {c.url for c in response.citations}
        expected_urls = set(case.get("expected_urls", []))
        if expected_urls:
            recall_total += 1
            if cited_urls & expected_urls:
                recall_hits += 1

        cat_stats = by_category.setdefault(case["category"], {"total": 0, "passed": 0})
        cat_stats["total"] += 1
        if decision_ok:
            cat_stats["passed"] += 1

        lang_stats = by_language.setdefault(case["language"], {"total": 0, "passed": 0})
        lang_stats["total"] += 1
        if decision_ok:
            lang_stats["passed"] += 1

        detailed_rows.append(
            {
                "id": case["id"],
                "category": case["category"],
                "language": case["language"],
                "expected_decision": case["expected_decision"],
                "actual_decision": response.decision,
                "grounded": response.verification.grounded,
                "citations": list(cited_urls),
                "latency_ms": response.latency_ms,
                "estimated_cost_usd": response.estimated_cost_usd,
            }
        )

    sorted_lat = sorted(latencies)
    report = {
        "benchmark_name": dataset["benchmark_name"],
        "sample_size": len(cases),
        "decision_accuracy": round(decision_matches / len(cases), 4),
        "grounded_rate": round(grounded_count / len(cases), 4),
        "hallucination_rate": round(1.0 - (grounded_count / len(cases)), 4),
        "recall_at_5": round(recall_hits / recall_total, 4) if recall_total else 1.0,
        "p50_latency_ms": _percentile(sorted_lat, 50),
        "p95_latency_ms": _percentile(sorted_lat, 95),
        "by_category": by_category,
        "by_language": by_language,
        "results": detailed_rows,
    }

    results_dir = Path(__file__).parent / "results"
    results_dir.mkdir(exist_ok=True)
    (results_dir / "latest_report.json").write_text(
        json.dumps(report, indent=2), encoding="utf-8"
    )
    return report


if __name__ == "__main__":
    summary = asyncio.run(run_benchmark())
    print(json.dumps({k: v for k, v in summary.items() if k != "results"}, indent=2))
