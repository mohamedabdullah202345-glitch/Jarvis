"""SQLite-backed persistent memory store implementing ``MemoryProvider``."""

from __future__ import annotations

import asyncio
import logging
import os
import sqlite3
import stat
import threading
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from .safety import assert_safe_for_memory

logger = logging.getLogger("jarvis.memory")

ALLOWED_CATEGORIES = frozenset(
    {"preference", "profile", "project", "fact", "reminder", "general"}
)

_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS memories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    key TEXT UNIQUE,
    content TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'general',
    tags TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'user',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_memories_category ON memories (category);
CREATE INDEX IF NOT EXISTS idx_memories_updated_at ON memories (updated_at DESC);
"""


class MemoryStoreError(Exception):
    """Raised for invalid memory operations or storage failures."""


@dataclass(frozen=True)
class MemoryRecord:
    """Immutable view of a persisted memory row."""

    id: int
    key: str | None
    content: str
    category: str
    tags: tuple[str, ...]
    source: str
    created_at: str
    updated_at: str


def _utc_now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def _normalize_category(category: str | None) -> str:
    cleaned = (category or "general").strip().lower()
    if cleaned not in ALLOWED_CATEGORIES:
        allowed = ", ".join(sorted(ALLOWED_CATEGORIES))
        raise MemoryStoreError(
            f'Unknown memory category "{category}". Use one of: {allowed}.'
        )
    return cleaned


def _normalize_key(key: str | None) -> str | None:
    if key is None:
        return None
    cleaned = key.strip().lower()
    return cleaned or None


def _normalize_tags(tags: tuple[str, ...] | list[str] | str | None) -> tuple[str, ...]:
    if tags is None:
        return ()
    items = tags.split(",") if isinstance(tags, str) else list(tags)
    seen: list[str] = []
    for item in items:
        cleaned = item.strip().lower()
        if cleaned and cleaned not in seen:
            seen.append(cleaned)
    return tuple(seen)


def _row_to_record(row: sqlite3.Row) -> MemoryRecord:
    raw_tags = row["tags"] or ""
    tags = tuple(part for part in raw_tags.split(",") if part)
    return MemoryRecord(
        id=int(row["id"]),
        key=row["key"],
        content=row["content"],
        category=row["category"],
        tags=tags,
        source=row["source"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


class SQLiteMemoryStore:
    """Thread-safe SQLite memory store compatible with ``MemoryProvider``."""

    def __init__(
        self,
        db_path: str | Path,
        *,
        max_content_chars: int = 1000,
        context_max_items: int = 15,
    ) -> None:
        self.db_path = Path(db_path).expanduser()
        self.max_content_chars = max(50, max_content_chars)
        self.context_max_items = max(1, context_max_items)
        self._lock = threading.Lock()
        self._conn: sqlite3.Connection | None = None
        self._closed = False
        self._init_db()

    def _init_db(self) -> None:
        try:
            parent_existed = self.db_path.parent.exists()
            self.db_path.parent.mkdir(parents=True, exist_ok=True)
            # Never change permissions on an existing user directory: it may
            # contain unrelated files. Newly-created storage directories are
            # private; an existing POSIX directory must already be private.
            if os.name == "posix":
                if parent_existed:
                    directory_mode = self.db_path.parent.stat().st_mode & 0o777
                    if directory_mode & 0o077:
                        raise MemoryStoreError(
                            "Memory directory must not be accessible by group or others."
                        )
                else:
                    os.chmod(self.db_path.parent, 0o700)
                flags = os.O_CREAT | os.O_RDWR
                if hasattr(os, "O_NOFOLLOW"):
                    flags |= os.O_NOFOLLOW
                fd = os.open(self.db_path, flags, 0o600)
                try:
                    file_stat = os.fstat(fd)
                    if not stat.S_ISREG(file_stat.st_mode) or file_stat.st_nlink > 1:
                        raise MemoryStoreError(
                            "Memory database must be a regular file without hard links."
                        )
                    os.fchmod(fd, 0o600)
                finally:
                    os.close(fd)

            conn = sqlite3.connect(
                str(self.db_path),
                check_same_thread=False,
                timeout=10.0,
            )
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA journal_mode=WAL")
            conn.execute("PRAGMA foreign_keys=ON")
            conn.executescript(_SCHEMA_SQL)
            conn.commit()
            # SQLite creates WAL/SHM beside the database. The containing
            # directory is owner-only, so sidecar files remain inaccessible
            # to other local users even while SQLite manages their modes.
            self._conn = conn
        except OSError as exc:
            raise MemoryStoreError(f"Could not create memory directory: {exc}") from exc
        except sqlite3.Error as exc:
            raise MemoryStoreError(
                f"Could not initialize memory database: {exc}"
            ) from exc

    def _require_conn(self) -> sqlite3.Connection:
        if self._closed or self._conn is None:
            raise MemoryStoreError("The memory store is closed.")
        return self._conn

    def _validate_content(self, content: str) -> str:
        cleaned = (content or "").strip()
        if not cleaned:
            raise MemoryStoreError("Memory content cannot be empty.")
        if len(cleaned) > self.max_content_chars:
            raise MemoryStoreError(
                f"Memory content is too long ({len(cleaned)} chars; "
                f"maximum is {self.max_content_chars})."
            )
        assert_safe_for_memory(cleaned)
        return cleaned

    def close(self) -> None:
        """Close the underlying SQLite connection safely."""
        with self._lock:
            self._closed = True
            if self._conn is not None:
                try:
                    self._conn.close()
                except sqlite3.Error:
                    logger.warning("error closing memory database", exc_info=True)
                finally:
                    self._conn = None

    async def aclose(self) -> None:
        await asyncio.to_thread(self.close)

    # ------------------------------------------------------------- sync CRUD

    def create(
        self,
        content: str,
        *,
        category: str = "general",
        key: str | None = None,
        tags: tuple[str, ...] | list[str] | str | None = None,
        source: str = "user",
    ) -> MemoryRecord:
        cleaned_content = self._validate_content(content)
        cleaned_category = _normalize_category(category)
        cleaned_key = _normalize_key(key)
        if cleaned_key is not None:
            assert_safe_for_memory(cleaned_key)
        cleaned_tags = _normalize_tags(tags)
        for tag in cleaned_tags:
            assert_safe_for_memory(tag)
        cleaned_source = (source or "user").strip() or "user"
        now = _utc_now()

        with self._lock:
            conn = self._require_conn()
            try:
                cursor = conn.execute(
                    """
                    INSERT INTO memories (key, content, category, tags, source, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        cleaned_key,
                        cleaned_content,
                        cleaned_category,
                        ",".join(cleaned_tags),
                        cleaned_source,
                        now,
                        now,
                    ),
                )
                conn.commit()
                row = conn.execute(
                    "SELECT * FROM memories WHERE id = ?",
                    (cursor.lastrowid,),
                ).fetchone()
            except sqlite3.IntegrityError as exc:
                raise MemoryStoreError(
                    f'A memory with key "{cleaned_key}" already exists. '
                    "Update it instead of creating a duplicate."
                ) from exc
            except sqlite3.Error as exc:
                raise MemoryStoreError(f"Failed to save memory: {exc}") from exc

        if row is None:
            raise MemoryStoreError("Failed to read back newly saved memory.")
        return _row_to_record(row)

    def get(self, memory_id: int) -> MemoryRecord | None:
        with self._lock:
            conn = self._require_conn()
            try:
                row = conn.execute(
                    "SELECT * FROM memories WHERE id = ?",
                    (memory_id,),
                ).fetchone()
            except sqlite3.Error as exc:
                raise MemoryStoreError(f"Failed to retrieve memory: {exc}") from exc
        return _row_to_record(row) if row is not None else None

    def get_by_key(self, key: str) -> MemoryRecord | None:
        cleaned_key = _normalize_key(key)
        if not cleaned_key:
            return None
        with self._lock:
            conn = self._require_conn()
            try:
                row = conn.execute(
                    "SELECT * FROM memories WHERE key = ?",
                    (cleaned_key,),
                ).fetchone()
            except sqlite3.Error as exc:
                raise MemoryStoreError(
                    f"Failed to retrieve memory by key: {exc}"
                ) from exc
        return _row_to_record(row) if row is not None else None

    def update(
        self,
        memory_id: int,
        *,
        content: str | None = None,
        category: str | None = None,
        tags: tuple[str, ...] | list[str] | str | None = None,
        key: str | None = None,
    ) -> MemoryRecord:
        updates: list[str] = []
        params: list[object] = []

        if content is not None:
            updates.append("content = ?")
            params.append(self._validate_content(content))
        if category is not None:
            updates.append("category = ?")
            params.append(_normalize_category(category))
        if tags is not None:
            normalized_tags = _normalize_tags(tags)
            for tag in normalized_tags:
                assert_safe_for_memory(tag)
            updates.append("tags = ?")
            params.append(",".join(normalized_tags))
        if key is not None:
            normalized_key = _normalize_key(key)
            if normalized_key is not None:
                assert_safe_for_memory(normalized_key)
            updates.append("key = ?")
            params.append(normalized_key)

        if not updates:
            existing = self.get(memory_id)
            if existing is None:
                raise MemoryStoreError(f"No memory found with ID {memory_id}.")
            return existing

        updates.append("updated_at = ?")
        params.append(_utc_now())
        params.append(memory_id)

        with self._lock:
            conn = self._require_conn()
            try:
                cursor = conn.execute(
                    f"UPDATE memories SET {', '.join(updates)} WHERE id = ?",
                    params,
                )
                conn.commit()
                if cursor.rowcount == 0:
                    raise MemoryStoreError(f"No memory found with ID {memory_id}.")
                row = conn.execute(
                    "SELECT * FROM memories WHERE id = ?",
                    (memory_id,),
                ).fetchone()
            except sqlite3.IntegrityError as exc:
                raise MemoryStoreError("Another memory already uses that key.") from exc
            except sqlite3.Error as exc:
                raise MemoryStoreError(f"Failed to update memory: {exc}") from exc

        if row is None:
            raise MemoryStoreError(f"No memory found with ID {memory_id}.")
        return _row_to_record(row)

    def delete(self, memory_id: int) -> bool:
        with self._lock:
            conn = self._require_conn()
            try:
                cursor = conn.execute(
                    "DELETE FROM memories WHERE id = ?",
                    (memory_id,),
                )
                conn.commit()
                return cursor.rowcount > 0
            except sqlite3.Error as exc:
                raise MemoryStoreError(f"Failed to delete memory: {exc}") from exc

    def list(
        self,
        *,
        category: str | None = None,
        limit: int = 25,
    ) -> list[MemoryRecord]:
        bounded_limit = max(1, min(limit, 100))
        cleaned_category = (
            _normalize_category(category)
            if category is not None and category.strip()
            else None
        )

        with self._lock:
            conn = self._require_conn()
            try:
                if cleaned_category is not None:
                    rows = conn.execute(
                        """
                        SELECT * FROM memories
                        WHERE category = ?
                        ORDER BY updated_at DESC, id DESC
                        LIMIT ?
                        """,
                        (cleaned_category, bounded_limit),
                    ).fetchall()
                else:
                    rows = conn.execute(
                        """
                        SELECT * FROM memories
                        ORDER BY updated_at DESC, id DESC
                        LIMIT ?
                        """,
                        (bounded_limit,),
                    ).fetchall()
            except sqlite3.Error as exc:
                raise MemoryStoreError(f"Failed to list memories: {exc}") from exc
        return [_row_to_record(row) for row in rows]

    def search(
        self,
        query: str,
        *,
        category: str | None = None,
        limit: int = 10,
    ) -> list[MemoryRecord]:
        cleaned_query = (query or "").strip().lower()
        if not cleaned_query:
            return self.list(category=category, limit=limit)

        bounded_limit = max(1, min(limit, 50))
        cleaned_category = (
            _normalize_category(category)
            if category is not None and category.strip()
            else None
        )
        terms = [term for term in cleaned_query.split() if term]
        if not terms:
            return self.list(category=category, limit=bounded_limit)

        clauses: list[str] = []
        params: list[object] = []
        if cleaned_category is not None:
            clauses.append("category = ?")
            params.append(cleaned_category)

        for term in terms:
            pattern = f"%{term}%"
            clauses.append(
                "(LOWER(content) LIKE ? OR LOWER(COALESCE(key, '')) LIKE ? "
                "OR LOWER(tags) LIKE ? OR LOWER(category) LIKE ?)"
            )
            params.extend([pattern, pattern, pattern, pattern])

        where_sql = " AND ".join(clauses)
        params.append(bounded_limit)

        with self._lock:
            conn = self._require_conn()
            try:
                rows = conn.execute(
                    f"""
                    SELECT * FROM memories
                    WHERE {where_sql}
                    ORDER BY updated_at DESC, id DESC
                    LIMIT ?
                    """,
                    params,
                ).fetchall()
            except sqlite3.Error as exc:
                raise MemoryStoreError(f"Failed to search memories: {exc}") from exc
        return [_row_to_record(row) for row in rows]

    # ------------------------------------------------- MemoryProvider seam

    def format_context(self, limit: int | None = None) -> str:
        """Render recent stored memories as compact context text."""
        records = self.list(limit=limit or self.context_max_items)
        if not records:
            return ""
        lines = [
            "Stored memories (only reference facts listed here; never invent others):"
        ]
        for rec in records:
            prefix = f"[{rec.category}]"
            if rec.key:
                prefix = f"[{rec.category}:{rec.key}]"
            lines.append(f"- (#{rec.id}) {prefix} {rec.content}")
        return "\n".join(lines)

    async def get_context(self) -> str:
        """Async ``MemoryProvider`` hook called when building session instructions."""
        return await asyncio.to_thread(self.format_context)


__all__ = [
    "ALLOWED_CATEGORIES",
    "MemoryRecord",
    "MemoryStoreError",
    "SQLiteMemoryStore",
]
