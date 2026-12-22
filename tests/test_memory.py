from __future__ import annotations

import os
import stat
from pathlib import Path

import pytest

from memory import (
    MemorySafetyError,
    MemoryStoreError,
    SQLiteMemoryStore,
    assert_safe_for_memory,
    detect_sensitive_reason,
)


def test_memory_crud_and_persistence(tmp_path: Path) -> None:
    db_file = tmp_path / "nested" / "memory.db"

    store = SQLiteMemoryStore(db_file)
    created = store.create(
        "User prefers Earl Grey tea in the morning.",
        category="preference",
        key="favorite_tea",
        tags="tea,morning,morning",
    )
    assert created.id > 0
    assert created.key == "favorite_tea"
    assert created.tags == ("tea", "morning")

    # Duplicate key rejected
    with pytest.raises(MemoryStoreError, match="already exists"):
        store.create("Another tea", key="favorite_tea")

    # Update persists
    updated = store.update(
        created.id,
        content="User prefers Darjeeling tea in the morning.",
        tags=["tea", "preference"],
    )
    assert updated.content == "User prefers Darjeeling tea in the morning."
    assert updated.tags == ("tea", "preference")

    store.close()

    # Reopen from disk to confirm true persistence across sessions
    reopened = SQLiteMemoryStore(db_file)
    fetched = reopened.get(created.id)
    assert fetched is not None
    assert fetched.content == "User prefers Darjeeling tea in the morning."
    assert reopened.get_by_key("FAVORITE_TEA") == fetched

    # Search and list
    matches = reopened.search("darjeeling", category="preference")
    assert [m.id for m in matches] == [created.id]
    assert reopened.search("nonexistent_term_xyz") == []

    # Delete
    assert reopened.delete(created.id) is True
    assert reopened.delete(created.id) is False
    assert reopened.get(created.id) is None
    reopened.close()


def test_memory_validation_and_closed_store(tmp_path: Path) -> None:
    store = SQLiteMemoryStore(tmp_path / "memory.db", max_content_chars=80)

    with pytest.raises(MemoryStoreError, match="empty"):
        store.create("   ")

    with pytest.raises(MemoryStoreError, match="too long"):
        store.create("a" * 100)

    with pytest.raises(MemoryStoreError, match="Unknown memory category"):
        store.create("Valid fact", category="invalid_cat")

    with pytest.raises(MemoryStoreError, match="No memory found"):
        store.update(999, content="Updated")

    store.close()
    with pytest.raises(MemoryStoreError, match="closed"):
        store.list()


@pytest.mark.parametrize(
    "secret_text",
    [
        "My OpenAI key is sk-1234567890abcdefghijklmnop",
        "Google key AIzaSyD-1234567890abcdefghij",
        "GitHub token ghp_1234567890abcdefghijklmnop",
        "password: MySuperSecretPassword1",
        "api_key=abcdef123456",
        "-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----",
        "Authorization: Bearer abcdefghijklmnopqrstuvwx",
        "https://alice:hunter2@example.com/private",
        "Card number is 4111 1111 1111 1111",
    ],
)
def test_safety_blocks_credentials(secret_text: str) -> None:
    assert detect_sensitive_reason(secret_text) is not None
    with pytest.raises(MemorySafetyError) as exc_info:
        assert_safe_for_memory(secret_text)
    # Never echo the actual secret back in the exception message
    assert secret_text not in str(exc_info.value)


def test_safety_allows_normal_facts() -> None:
    assert detect_sensitive_reason("User lives in Cairo, Egypt.") is None
    assert detect_sensitive_reason("Jarvis uses Python and LiveKit.") is None
    assert detect_sensitive_reason("Meeting at 14:30 on Tuesday.") is None


@pytest.mark.asyncio
async def test_memory_provider_get_context(tmp_path: Path) -> None:
    store = SQLiteMemoryStore(tmp_path / "memory.db", context_max_items=2)
    assert await store.get_context() == ""

    store.create("Prefers brief answers.", category="preference", key="style")
    store.create("Working on Jarvis.", category="project")
    store.create("Enjoys chess.", category="fact")

    ctx = await store.get_context()
    assert "Stored memories" in ctx
    assert "never invent others" in ctx
    # Capped to 2 most recent items
    assert ctx.count("\n- ") == 2
    await store.aclose()


def test_store_rejects_secret_on_create_and_update(tmp_path: Path) -> None:
    store = SQLiteMemoryStore(tmp_path / "memory.db")
    with pytest.raises(MemorySafetyError):
        store.create("My password=supersecretvalue")

    rec = store.create("Prefers dark mode", category="preference")
    with pytest.raises(MemorySafetyError):
        store.update(rec.id, content="token: abcdef1234567890")

    assert store.get(rec.id).content == "Prefers dark mode"
    store.close()


@pytest.mark.skipif(os.name != "posix", reason="POSIX permission bits are not portable")
def test_memory_database_and_directory_are_private(tmp_path: Path) -> None:
    directory = tmp_path / "private-memory"
    store = SQLiteMemoryStore(directory / "memory.db")
    assert stat.S_IMODE(directory.stat().st_mode) == 0o700
    assert stat.S_IMODE((directory / "memory.db").stat().st_mode) == 0o600
    store.close()


@pytest.mark.skipif(os.name != "posix", reason="POSIX permission bits are not portable")
def test_memory_rejects_existing_shared_directory(tmp_path: Path) -> None:
    directory = tmp_path / "shared-memory"
    directory.mkdir(mode=0o755)
    directory.chmod(0o755)
    with pytest.raises(MemoryStoreError, match="must not be accessible"):
        SQLiteMemoryStore(directory / "memory.db")



@pytest.mark.skipif(os.name != "posix", reason="POSIX no-follow file semantics")
def test_memory_rejects_symlinked_database_path(tmp_path: Path) -> None:
    target = tmp_path / "outside.db"
    target.write_bytes(b"not a Jarvis database")
    link = tmp_path / "memory.db"
    link.symlink_to(target)

    with pytest.raises(MemoryStoreError, match="Could not create memory directory"):
        SQLiteMemoryStore(link)

    assert target.read_bytes() == b"not a Jarvis database"


@pytest.mark.skipif(os.name != "posix", reason="POSIX hard-link semantics")
def test_memory_rejects_hard_linked_database_path(tmp_path: Path) -> None:
    target = tmp_path / "outside.db"
    target.write_bytes(b"unrelated file")
    link = tmp_path / "memory.db"
    os.link(target, link)

    with pytest.raises(MemoryStoreError, match="regular file without hard links"):
        SQLiteMemoryStore(link)

    assert target.read_bytes() == b"unrelated file"
