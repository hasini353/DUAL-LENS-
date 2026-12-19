"""Versioned canonical document store (Local disk + optional AWS S3 backend)."""

from __future__ import annotations

import json
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Protocol

from app.models.schemas import CanonicalDocument, ConflictRecord


class CanonicalStorageBackend(Protocol):
    def save_snapshot(self, docs: list[CanonicalDocument], conflicts: list[ConflictRecord]) -> None: ...
    def load_snapshot(self) -> tuple[list[CanonicalDocument], list[ConflictRecord]]: ...


class LocalJsonStorageBackend:
    """Zero-cost local filesystem persistence mirroring versioned S3 prefixes."""

    def __init__(self, base_dir: str) -> None:
        self._base = Path(base_dir)
        self._base.mkdir(parents=True, exist_ok=True)
        self._docs_path = self._base / "canonical_documents.json"
        self._conflicts_path = self._base / "conflicts.json"

    def save_snapshot(
        self,
        docs: list[CanonicalDocument],
        conflicts: list[ConflictRecord],
    ) -> None:
        self._docs_path.write_text(
            json.dumps([d.model_dump() for d in docs], indent=2, ensure_ascii=False),
            encoding="utf-8",
        )
        self._conflicts_path.write_text(
            json.dumps([c.model_dump() for c in conflicts], indent=2, ensure_ascii=False),
            encoding="utf-8",
        )

    def load_snapshot(self) -> tuple[list[CanonicalDocument], list[ConflictRecord]]:
        docs: list[CanonicalDocument] = []
        conflicts: list[ConflictRecord] = []
        if self._docs_path.exists():
            raw_docs = json.loads(self._docs_path.read_text(encoding="utf-8"))
            docs = [CanonicalDocument.model_validate(item) for item in raw_docs]
        if self._conflicts_path.exists():
            raw_conflicts = json.loads(self._conflicts_path.read_text(encoding="utf-8"))
            conflicts = [ConflictRecord.model_validate(item) for item in raw_conflicts]
        return docs, conflicts


class S3StorageBackend:
    """AWS S3 canonical document persistence (used when STORAGE_PROVIDER=s3)."""

    def __init__(self, bucket_name: str, region: str = "ap-south-1") -> None:
        import boto3  # type: ignore[import-untyped]

        self._bucket = bucket_name
        self._s3 = boto3.client("s3", region_name=region)
        self._docs_key = "canonical/canonical_documents.json"
        self._conflicts_key = "canonical/conflicts.json"

    def save_snapshot(
        self,
        docs: list[CanonicalDocument],
        conflicts: list[ConflictRecord],
    ) -> None:
        self._s3.put_object(
            Bucket=self._bucket,
            Key=self._docs_key,
            Body=json.dumps([d.model_dump() for d in docs], ensure_ascii=False).encode("utf-8"),
            ContentType="application/json",
            ServerSideEncryption="AES256",
        )
        self._s3.put_object(
            Bucket=self._bucket,
            Key=self._conflicts_key,
            Body=json.dumps([c.model_dump() for c in conflicts], ensure_ascii=False).encode("utf-8"),
            ContentType="application/json",
            ServerSideEncryption="AES256",
        )

    def load_snapshot(self) -> tuple[list[CanonicalDocument], list[ConflictRecord]]:
        docs: list[CanonicalDocument] = []
        conflicts: list[ConflictRecord] = []
        try:
            obj = self._s3.get_object(Bucket=self._bucket, Key=self._docs_key)
            raw_docs = json.loads(obj["Body"].read().decode("utf-8"))
            docs = [CanonicalDocument.model_validate(item) for item in raw_docs]
        except Exception:
            docs = []
        try:
            obj = self._s3.get_object(Bucket=self._bucket, Key=self._conflicts_key)
            raw_conflicts = json.loads(obj["Body"].read().decode("utf-8"))
            conflicts = [ConflictRecord.model_validate(item) for item in raw_conflicts]
        except Exception:
            conflicts = []
        return docs, conflicts


class VersionedDocumentStore:
    """Manages immutable document versions, freshness checks, and conflict records."""

    def __init__(self, backend: CanonicalStorageBackend) -> None:
        self._backend = backend
        self._lock = threading.RLock()
        self._documents: list[CanonicalDocument] = []
        self._conflicts: list[ConflictRecord] = []
        docs, conflicts = self._backend.load_snapshot()
        self._documents = docs
        self._conflicts = conflicts

    def seed_if_empty(
        self,
        seed_docs: list[CanonicalDocument],
        seed_conflicts: list[ConflictRecord],
    ) -> None:
        with self._lock:
            if not self._documents:
                self._documents = list(seed_docs)
                self._conflicts = list(seed_conflicts)
                self._backend.save_snapshot(self._documents, self._conflicts)

    def upsert_document(self, incoming: CanonicalDocument) -> tuple[CanonicalDocument, str]:
        """Insert or version a document by canonical_url + content_hash.

        Returns (stored_doc, change_kind) where change_kind is one of:
        'created' | 'unchanged' | 'updated_version'.
        """
        with self._lock:
            same_url_docs = [
                d for d in self._documents if d.canonical_url == incoming.canonical_url
            ]
            if not same_url_docs:
                self._documents.append(incoming)
                self._backend.save_snapshot(self._documents, self._conflicts)
                return incoming, "created"

            latest = max(same_url_docs, key=lambda d: d.version)
            if latest.content_hash == incoming.content_hash:
                latest.crawled_at = incoming.crawled_at
                self._backend.save_snapshot(self._documents, self._conflicts)
                return latest, "unchanged"

            # Mark earlier CURRENT versions as SUPERSEDED (setting effective_end_date) and append new version
            for doc in same_url_docs:
                if doc.status == "CURRENT":
                    doc.status = "SUPERSEDED"
                    doc.effective_end_date = incoming.effective_date

            next_doc = incoming.model_copy(
                update={
                    "version": latest.version + 1,
                    "previous_version": latest.version,
                    "doc_id": f"{incoming.doc_id}-v{latest.version + 1}",
                    "status": "CURRENT",
                    "indexing_status": "INDEXED",
                }
            )
            self._documents.append(next_doc)
            self._backend.save_snapshot(self._documents, self._conflicts)
            return next_doc, "updated_version"

    def list_documents(
        self,
        *,
        include_superseded: bool = False,
        requested_date: str | None = None,
    ) -> list[CanonicalDocument]:
        with self._lock:
            if requested_date:
                # Group by canonical_url and pick the latest version effective on or before requested_date
                by_url: dict[str, list[CanonicalDocument]] = {}
                for doc in self._documents:
                    by_url.setdefault(doc.canonical_url, []).append(doc)
                selected: list[CanonicalDocument] = []
                for group in by_url.values():
                    eligible = [d for d in group if d.effective_date <= requested_date]
                    if eligible:
                        selected.append(max(eligible, key=lambda d: (d.effective_date, d.version)))
                    else:
                        current = [d for d in group if d.status == "CURRENT"]
                        if current:
                            selected.append(current[0])
                return selected

            if include_superseded:
                return list(self._documents)
            return [d for d in self._documents if d.status == "CURRENT"]

    def count_stale_documents(self, max_age_hours: int = 24) -> int:
        cutoff = datetime.now(timezone.utc) - timedelta(hours=max_age_hours)
        stale = 0
        with self._lock:
            for doc in self._documents:
                if doc.status != "CURRENT":
                    continue
                try:
                    crawled_dt = datetime.fromisoformat(doc.crawled_at)
                    if crawled_dt.tzinfo is None:
                        crawled_dt = crawled_dt.replace(tzinfo=timezone.utc)
                    if crawled_dt < cutoff:
                        stale += 1
                except ValueError:
                    stale += 1
        return stale

    def list_conflicts(self) -> list[ConflictRecord]:
        with self._lock:
            return list(self._conflicts)

    def add_conflict(self, conflict: ConflictRecord) -> None:
        with self._lock:
            if not any(c.conflict_id == conflict.conflict_id for c in self._conflicts):
                self._conflicts.append(conflict)
                self._backend.save_snapshot(self._documents, self._conflicts)
