"""LiveKit function tools for Jarvis's persistent SQLite memory."""

from __future__ import annotations

import asyncio
import logging
from typing import Any

from livekit.agents import RunContext, function_tool
from livekit.agents.llm import ToolError

from .approval import require_memory_approval
from .safety import MemorySafetyError, assert_safe_for_memory
from .store import MemoryRecord, MemoryStoreError, SQLiteMemoryStore

logger = logging.getLogger("jarvis.memory")


def _format_record(record: MemoryRecord) -> str:
    label = f"#{record.id} [{record.category}]"
    if record.key:
        label = f"#{record.id} [{record.category}:{record.key}]"
    tags = f" (tags: {', '.join(record.tags)})" if record.tags else ""
    return f"{label} {record.content}{tags}"


def _require_store(ctx: RunContext[Any]) -> SQLiteMemoryStore:
    store = getattr(ctx.userdata, "memory", None)
    if not isinstance(store, SQLiteMemoryStore):
        raise ToolError("Persistent memory is not enabled for this session.")
    return store


@function_tool
async def remember_fact(
    ctx: RunContext[Any],
    content: str,
    category: str = "general",
    key: str | None = None,
    tags: str = "",
) -> str:
    """Store a useful, user-approved fact in persistent memory.

    Only propose a save when the user explicitly asks you to remember something.
    The backend requires a separate confirmation in the connected Jarvis web UI;
    a spoken yes or tool call alone is not approval. NEVER store credentials.

    Args:
        content: Short, clear statement to remember.
        category: One of "preference", "profile", "project", "fact", "reminder", "general".
        key: Optional short unique label (e.g. "favorite_tea") for easy updates.
        tags: Optional comma-separated keywords.
    """
    store = _require_store(ctx)
    try:
        assert_safe_for_memory(content)
        if key:
            assert_safe_for_memory(key)
        if tags:
            assert_safe_for_memory(tags)
        ctx.disallow_interruptions()
        await require_memory_approval(
            ctx,
            operation="remember_fact",
            details={
                "content": content,
                "category": category,
                "key": key,
                "tags": tags,
            },
        )
        record = await asyncio.to_thread(
            store.create,
            content,
            category=category,
            key=key,
            tags=tags,
            source="user",
        )
    except (MemoryStoreError, MemorySafetyError) as exc:
        raise ToolError(str(exc)) from exc

    logger.info("stored memory #%d (%s)", record.id, record.category)
    return f"Saved to memory: {_format_record(record)}"


@function_tool
async def recall_memories(
    ctx: RunContext[Any],
    query: str,
    category: str | None = None,
    limit: int = 8,
) -> str:
    """Search persistent memory for stored facts matching a query.

    Never claim to remember something that is not returned here.

    Args:
        query: Words to search for in stored memories.
        category: Optional category filter.
        limit: Maximum number of memories to return (1-20).
    """
    store = _require_store(ctx)
    bounded = max(1, min(limit, 20))
    try:
        records = await asyncio.to_thread(
            store.search,
            query,
            category=category,
            limit=bounded,
        )
    except MemoryStoreError as exc:
        raise ToolError(str(exc)) from exc

    if not records:
        return "No matching memories are stored."
    lines = [f"Found {len(records)} stored memory item(s):"]
    lines.extend(f"- {_format_record(rec)}" for rec in records)
    return "\n".join(lines)


@function_tool
async def list_memories(
    ctx: RunContext[Any],
    category: str | None = None,
    limit: int = 20,
) -> str:
    """List recently stored memories.

    Args:
        category: Optional category filter.
        limit: Maximum number of memories to return (1-50).
    """
    store = _require_store(ctx)
    bounded = max(1, min(limit, 50))
    try:
        records = await asyncio.to_thread(
            store.list,
            category=category,
            limit=bounded,
        )
    except MemoryStoreError as exc:
        raise ToolError(str(exc)) from exc

    if not records:
        return "No memories are currently stored."
    lines = [f"Stored memories ({len(records)}):"]
    lines.extend(f"- {_format_record(rec)}" for rec in records)
    return "\n".join(lines)


@function_tool
async def update_memory(
    ctx: RunContext[Any],
    memory_id: int,
    content: str | None = None,
    category: str | None = None,
    tags: str | None = None,
) -> str:
    """Update an existing memory by its ID.

    Only propose updates when the user asks. The backend requires a separate
    confirmation in the connected Jarvis web UI. Never store credentials.

    Args:
        memory_id: Numeric ID of the memory to update.
        content: New text for the memory (optional).
        category: New category (optional).
        tags: New comma-separated tags (optional).
    """
    store = _require_store(ctx)
    try:
        existing = await asyncio.to_thread(store.get, memory_id)
        if existing is None:
            raise ToolError(f"No memory found with ID {memory_id}.")
        if content is not None:
            assert_safe_for_memory(content)
        if tags is not None:
            assert_safe_for_memory(tags)
        ctx.disallow_interruptions()
        await require_memory_approval(
            ctx,
            operation="update_memory",
            details={
                "memory_id": memory_id,
                "current": {
                    "content": existing.content,
                    "category": existing.category,
                    "tags": list(existing.tags),
                },
                "proposed": {"content": content, "category": category, "tags": tags},
            },
        )
        record = await asyncio.to_thread(
            store.update,
            memory_id,
            content=content,
            category=category,
            tags=tags,
        )
    except (MemoryStoreError, MemorySafetyError) as exc:
        raise ToolError(str(exc)) from exc

    logger.info("updated memory #%d", record.id)
    return f"Updated memory: {_format_record(record)}"


@function_tool
async def forget_memory(
    ctx: RunContext[Any],
    memory_id: int,
) -> str:
    """Propose deletion only when the user asks to forget the memory. The backend
    requires a separate confirmation in the connected Jarvis web UI.

    Args:
        memory_id: Numeric ID of the memory to delete.
    """
    store = _require_store(ctx)
    try:
        existing = await asyncio.to_thread(store.get, memory_id)
        if existing is None:
            return f"No memory found with ID {memory_id}."
        ctx.disallow_interruptions()
        await require_memory_approval(
            ctx,
            operation="forget_memory",
            details={
                "memory_id": memory_id,
                "content": existing.content,
                "category": existing.category,
                "key": existing.key,
                "tags": list(existing.tags),
            },
        )
        deleted = await asyncio.to_thread(store.delete, memory_id)
    except MemoryStoreError as exc:
        raise ToolError(str(exc)) from exc

    if not deleted:
        return f"No memory found with ID {memory_id}."
    logger.info("deleted memory #%d", memory_id)
    return f"Forgot memory #{memory_id}."


MEMORY_TOOLS = [
    remember_fact,
    recall_memories,
    list_memories,
    update_memory,
    forget_memory,
]

__all__ = [
    "MEMORY_TOOLS",
    "forget_memory",
    "list_memories",
    "recall_memories",
    "remember_fact",
    "update_memory",
]
