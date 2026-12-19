"""Structured Banking Fact Engine backed by SQLite (zero-cost local) or PostgreSQL."""

from __future__ import annotations

import logging
import sqlite3
from pathlib import Path

from app.knowledge.hybrid_retriever import tokenize
from app.models.schemas import StructuredFact

logger = logging.getLogger("au_compass.facts")


class FactsEngine:
    """Stores and queries validated banking attributes, charges, rates, and effective dates."""

    def __init__(self, sqlite_path: str) -> None:
        self._db_path = Path(sqlite_path)
        self._db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self._db_path)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS schema_migrations (
                    version TEXT PRIMARY KEY,
                    applied_at TEXT NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS structured_facts (
                    fact_id TEXT PRIMARY KEY,
                    product_slug TEXT NOT NULL,
                    product_name TEXT NOT NULL,
                    category TEXT NOT NULL,
                    fact_type TEXT NOT NULL,
                    metric_name TEXT NOT NULL,
                    metric_value TEXT NOT NULL,
                    unit TEXT NOT NULL,
                    conditions TEXT NOT NULL,
                    effective_date TEXT NOT NULL,
                    source_url TEXT NOT NULL,
                    doc_version INTEGER NOT NULL,
                    status TEXT NOT NULL
                )
                """
            )
            conn.execute(
                "INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES ('2026.12.v1', datetime('now'))"
            )
            conn.commit()

    def seed_facts(self, facts: list[StructuredFact]) -> None:
        validated = [
            f
            for f in facts
            if f.validation_status == "VALIDATED"
            and f.metric_name.strip()
            and f.metric_value.strip()
            and f.source_url.startswith("https://")
        ]
        with self._connect() as conn:
            for f in validated:
                conn.execute(
                    """
                    INSERT OR REPLACE INTO structured_facts (
                        fact_id, product_slug, product_name, category, fact_type,
                        metric_name, metric_value, unit, conditions, effective_date,
                        source_url, doc_version, status
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        f.fact_id,
                        f.product_slug,
                        f.product_name,
                        f.category,
                        f.fact_type,
                        f.metric_name,
                        f.metric_value,
                        f.unit,
                        f.conditions,
                        f.effective_date,
                        f.source_url,
                        f.doc_version,
                        f.status,
                    ),
                )
            conn.commit()

    def list_facts(self, *, requested_date: str | None = None) -> list[StructuredFact]:
        with self._connect() as conn:
            if requested_date:
                rows = conn.execute(
                    """
                    SELECT * FROM structured_facts
                    WHERE effective_date <= ?
                    ORDER BY effective_date DESC, doc_version DESC
                    """,
                    (requested_date,),
                ).fetchall()
                seen_keys: set[tuple[str, str]] = set()
                selected: list[StructuredFact] = []
                for row in rows:
                    key = (str(row["product_slug"]), str(row["metric_name"]))
                    if key in seen_keys:
                        continue
                    seen_keys.add(key)
                    selected.append(StructuredFact(**dict(row)))
                return selected

            rows = conn.execute(
                "SELECT * FROM structured_facts WHERE status = 'CURRENT'"
            ).fetchall()
            return [StructuredFact(**dict(row)) for row in rows]

    def query_facts(
        self,
        query: str,
        *,
        requested_date: str | None = None,
        limit: int = 4,
    ) -> list[StructuredFact]:
        q_tokens = set(tokenize(query))
        if not q_tokens:
            return []

        candidates = self.list_facts(requested_date=requested_date)
        scored: list[tuple[int, StructuredFact]] = []
        for fact in candidates:
            searchable = (
                f"{fact.product_slug} {fact.product_name} {fact.category} "
                f"{fact.fact_type} {fact.metric_name} {fact.metric_value} {fact.conditions}"
            )
            f_tokens = set(tokenize(searchable))
            overlap = len(q_tokens & f_tokens)
            if overlap > 0:
                scored.append((overlap, fact))

        scored.sort(key=lambda item: item[0], reverse=True)
        top_overlap = scored[0][0] if scored else 0
        min_accepted = top_overlap - 1 if top_overlap >= 3 else (2 if top_overlap >= 2 else 1)
        return [item[1] for item in scored if item[0] >= min_accepted][:limit]


class PostgresFactsEngine(FactsEngine):
    """PostgreSQL-backed Structured Banking Fact Engine (falls back to SQLite if unconfigured)."""

    def __init__(self, database_url: str, fallback_sqlite_path: str) -> None:
        self._database_url = database_url
        self._pg_conn = None
        if database_url:
            try:
                import psycopg  # type: ignore[import-untyped]
                from psycopg.rows import dict_row  # type: ignore[import-untyped]

                self._pg = psycopg
                self._dict_row = dict_row
                with self._pg.connect(database_url) as conn:
                    conn.execute(
                        """
                        CREATE TABLE IF NOT EXISTS structured_facts (
                            fact_id TEXT PRIMARY KEY,
                            product_slug TEXT NOT NULL,
                            product_name TEXT NOT NULL,
                            category TEXT NOT NULL,
                            fact_type TEXT NOT NULL,
                            metric_name TEXT NOT NULL,
                            metric_value TEXT NOT NULL,
                            unit TEXT NOT NULL,
                            conditions TEXT NOT NULL,
                            effective_date TEXT NOT NULL,
                            source_url TEXT NOT NULL,
                            doc_version INTEGER NOT NULL,
                            status TEXT NOT NULL
                        )
                        """
                    )
                    conn.commit()
                self._pg_conn = True
                return
            except Exception as exc:
                logger.warning("PostgreSQL unavailable (%s); using SQLite fallback.", exc)
        super().__init__(fallback_sqlite_path)

    def seed_facts(self, facts: list[StructuredFact]) -> None:
        if not self._pg_conn:
            super().seed_facts(facts)
            return
        with self._pg.connect(self._database_url) as conn:
            for f in facts:
                conn.execute(
                    """
                    INSERT INTO structured_facts (
                        fact_id, product_slug, product_name, category, fact_type,
                        metric_name, metric_value, unit, conditions, effective_date,
                        source_url, doc_version, status
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (fact_id) DO UPDATE SET
                        metric_value = EXCLUDED.metric_value,
                        conditions = EXCLUDED.conditions,
                        effective_date = EXCLUDED.effective_date,
                        doc_version = EXCLUDED.doc_version,
                        status = EXCLUDED.status
                    """,
                    (
                        f.fact_id,
                        f.product_slug,
                        f.product_name,
                        f.category,
                        f.fact_type,
                        f.metric_name,
                        f.metric_value,
                        f.unit,
                        f.conditions,
                        f.effective_date,
                        f.source_url,
                        f.doc_version,
                        f.status,
                    ),
                )
            conn.commit()

    def list_facts(self, *, requested_date: str | None = None) -> list[StructuredFact]:
        if not self._pg_conn:
            return super().list_facts(requested_date=requested_date)
        with self._pg.connect(self._database_url, row_factory=self._dict_row) as conn:
            if requested_date:
                rows = conn.execute(
                    """
                    SELECT * FROM structured_facts
                    WHERE effective_date <= %s
                    ORDER BY effective_date DESC, doc_version DESC
                    """,
                    (requested_date,),
                ).fetchall()
                seen: set[tuple[str, str]] = set()
                selected: list[StructuredFact] = []
                for row in rows:
                    key = (str(row["product_slug"]), str(row["metric_name"]))
                    if key not in seen:
                        seen.add(key)
                        selected.append(StructuredFact(**dict(row)))
                return selected
            rows = conn.execute(
                "SELECT * FROM structured_facts WHERE status = 'CURRENT'"
            ).fetchall()
            return [StructuredFact(**dict(row)) for row in rows]
