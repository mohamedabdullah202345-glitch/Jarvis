"""Session userdata linking browser, config, memory, and read-only projects."""

from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Protocol

from browser.controller import BrowserController, BrowserUserData
from devices.authorization import DeviceAuthorizationStore

if TYPE_CHECKING:
    from config import JarvisConfig
    from projects.reader import ProjectManager


class MemoryProvider(Protocol):
    """Interface for persistent memory backends integrated with Jarvis sessions."""

    async def get_context(self) -> str:
        """Return optional context text to append to session instructions."""
        ...


@dataclass
class JarvisUserData(BrowserUserData):
    """Per-session state shared with all tools via ``RunContext``.

    Subclasses ``BrowserUserData`` so every existing browser tool continues to
    work unchanged while core, memory, and project tools access their respective
    services independently.
    """

    config: JarvisConfig | None = None
    memory: MemoryProvider | None = None
    projects: ProjectManager | None = None
    memory_approval_lock: asyncio.Lock = field(default_factory=asyncio.Lock, repr=False)
    device_approval_lock: asyncio.Lock = field(default_factory=asyncio.Lock, repr=False)
    device_auth_store: DeviceAuthorizationStore = field(
        default_factory=DeviceAuthorizationStore, repr=False
    )


def create_session_userdata(
    browser: BrowserController,
    config: JarvisConfig,
    memory: MemoryProvider | None = None,
    projects: ProjectManager | None = None,
) -> JarvisUserData:
    """Build the per-session userdata object."""
    return JarvisUserData(
        browser=browser,
        config=config,
        memory=memory,
        projects=projects,
    )


__all__ = ["JarvisUserData", "MemoryProvider", "create_session_userdata"]
