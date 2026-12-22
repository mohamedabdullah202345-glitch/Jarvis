"""Session userdata and future-ready extension seams for Jarvis.

Memory is intentionally NOT implemented in Milestone 2. ``MemoryProvider`` is a
typed protocol seam only so future milestones can attach a memory backend
without changing ``Assistant`` or existing browser tools.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import TYPE_CHECKING, Protocol

from browser.controller import BrowserController, BrowserUserData

if TYPE_CHECKING:
    from config import JarvisConfig


class MemoryProvider(Protocol):
    """Reserved interface for future persistent memory integration."""

    async def get_context(self) -> str:
        """Return optional context text to append to session instructions."""
        ...


@dataclass
class JarvisUserData(BrowserUserData):
    """Per-session state shared with all tools via ``RunContext``.

    Subclasses ``BrowserUserData`` so every existing browser tool continues to
    work unchanged while core tools can also access ``config`` and the optional
    ``memory`` seam.
    """

    config: JarvisConfig | None = None
    memory: MemoryProvider | None = None


def create_session_userdata(
    browser: BrowserController,
    config: JarvisConfig,
    memory: MemoryProvider | None = None,
) -> JarvisUserData:
    """Build the per-session userdata object."""
    return JarvisUserData(browser=browser, config=config, memory=memory)


__all__ = ["JarvisUserData", "MemoryProvider", "create_session_userdata"]
