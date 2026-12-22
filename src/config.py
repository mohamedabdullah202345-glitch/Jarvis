"""Centralized runtime configuration for Jarvis.

All environment variables are parsed here using the standard library only.
Secret values (API keys and tokens) are never stored on config objects or logged.
"""

from __future__ import annotations

import logging
import os
from dataclasses import dataclass, field

from browser.controller import BrowserSettings

logger = logging.getLogger("jarvis.config")

DEFAULT_AGENT_NAME = "my-agent"
DEFAULT_MODEL = "gemini-3.1-flash-live-preview"
DEFAULT_VOICE = "Enceladus"
DEFAULT_LANGUAGE = "en-GB"

REQUIRED_ENV_VARS: tuple[str, ...] = (
    "LIVEKIT_URL",
    "LIVEKIT_API_KEY",
    "LIVEKIT_API_SECRET",
    "GOOGLE_API_KEY",
)

_TRUE_VALUES = frozenset({"1", "true", "yes", "on"})
_FALSE_VALUES = frozenset({"0", "false", "no", "off"})


def parse_bool(name: str, default: bool) -> bool:
    """Parse a boolean environment variable, falling back on invalid values."""
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    normalized = raw.strip().lower()
    if normalized in _TRUE_VALUES:
        return True
    if normalized in _FALSE_VALUES:
        return False
    logger.warning("Invalid boolean for %s=%r; using default %s", name, raw, default)
    return default


def parse_int(name: str, default: int, *, minimum: int | None = None) -> int:
    """Parse an integer environment variable with optional lower bound."""
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    try:
        value = int(raw.strip())
    except ValueError:
        logger.warning(
            "Invalid integer for %s=%r; using default %d", name, raw, default
        )
        return default
    if minimum is not None and value < minimum:
        logger.warning(
            "Value for %s=%d is below minimum %d; clamping", name, value, minimum
        )
        return minimum
    return value


def parse_float(name: str, default: float, *, minimum: float | None = None) -> float:
    """Parse a float environment variable with optional lower bound."""
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    try:
        value = float(raw.strip())
    except ValueError:
        logger.warning("Invalid float for %s=%r; using default %s", name, raw, default)
        return default
    if minimum is not None and value < minimum:
        logger.warning(
            "Value for %s=%s is below minimum %s; clamping", name, value, minimum
        )
        return minimum
    return value


def parse_str(name: str, default: str) -> str:
    """Parse a non-empty string environment variable."""
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    return raw.strip()


@dataclass(frozen=True)
class ModelConfig:
    """Settings for the Google Gemini Live realtime model."""

    model: str = DEFAULT_MODEL
    voice: str = DEFAULT_VOICE
    language: str = DEFAULT_LANGUAGE

    @classmethod
    def from_env(cls) -> ModelConfig:
        return cls(
            model=parse_str("JARVIS_MODEL", DEFAULT_MODEL),
            voice=parse_str("JARVIS_VOICE", DEFAULT_VOICE),
            language=parse_str("JARVIS_LANGUAGE", DEFAULT_LANGUAGE),
        )


@dataclass(frozen=True)
class AgentConfig:
    """Operational settings for the Jarvis agent runtime."""

    name: str = DEFAULT_AGENT_NAME
    max_tool_steps: int = 8
    rpc_timeout_seconds: float = 8.0
    search_max_results: int = 5
    search_timeout_seconds: float = 15.0
    prewarm_timeout_seconds: float = 45.0
    log_level: str = "INFO"

    @classmethod
    def from_env(cls) -> AgentConfig:
        return cls(
            name=parse_str("JARVIS_AGENT_NAME", DEFAULT_AGENT_NAME),
            max_tool_steps=parse_int("JARVIS_MAX_TOOL_STEPS", 8, minimum=1),
            rpc_timeout_seconds=parse_float(
                "JARVIS_RPC_TIMEOUT_SECONDS", 8.0, minimum=0.5
            ),
            search_max_results=parse_int("JARVIS_SEARCH_MAX_RESULTS", 5, minimum=1),
            search_timeout_seconds=parse_float(
                "JARVIS_SEARCH_TIMEOUT_SECONDS", 15.0, minimum=1.0
            ),
            prewarm_timeout_seconds=parse_float(
                "JARVIS_PREWARM_TIMEOUT_SECONDS", 45.0, minimum=1.0
            ),
            log_level=parse_str("JARVIS_LOG_LEVEL", "INFO").upper(),
        )


DEFAULT_MEMORY_DB_PATH = "~/.jarvis/memory.db"


def parse_paths(name: str) -> tuple[str, ...]:
    """Parse a comma- or os.pathsep-separated list of directory paths."""
    raw = os.getenv(name, "")
    if not raw.strip():
        return ()
    parts: list[str] = []
    for chunk in raw.split(os.pathsep):
        for item in chunk.split(","):
            cleaned = item.strip()
            if cleaned:
                parts.append(cleaned)
    return tuple(parts)


@dataclass(frozen=True)
class MemoryConfig:
    """Settings for the persistent SQLite memory subsystem (M3)."""

    enabled: bool = True
    db_path: str = DEFAULT_MEMORY_DB_PATH
    max_content_chars: int = 1000
    context_max_items: int = 15

    @classmethod
    def from_env(cls) -> MemoryConfig:
        return cls(
            enabled=parse_bool("JARVIS_MEMORY_ENABLED", True),
            db_path=parse_str("JARVIS_MEMORY_DB_PATH", DEFAULT_MEMORY_DB_PATH),
            max_content_chars=parse_int("JARVIS_MEMORY_MAX_CHARS", 1000, minimum=50),
            context_max_items=parse_int("JARVIS_MEMORY_CONTEXT_ITEMS", 15, minimum=1),
        )


@dataclass(frozen=True)
class ProjectConfig:
    """Settings for read-only project understanding (M4)."""

    enabled: bool = True
    roots: tuple[str, ...] = ()
    max_files_listed: int = 120
    max_file_bytes: int = 512_000
    max_read_lines: int = 150
    max_search_matches: int = 30
    max_search_files_scanned: int = 500
    max_summary_files: int = 2000

    @classmethod
    def from_env(cls) -> ProjectConfig:
        return cls(
            enabled=parse_bool("JARVIS_PROJECTS_ENABLED", True),
            roots=parse_paths("JARVIS_PROJECT_ROOTS"),
            max_files_listed=parse_int("JARVIS_PROJECT_MAX_FILES", 120, minimum=10),
            max_file_bytes=parse_int(
                "JARVIS_PROJECT_MAX_FILE_BYTES", 512_000, minimum=1024
            ),
            max_read_lines=parse_int("JARVIS_PROJECT_MAX_READ_LINES", 150, minimum=10),
            max_search_matches=parse_int(
                "JARVIS_PROJECT_MAX_SEARCH_MATCHES", 30, minimum=1
            ),
            max_search_files_scanned=parse_int(
                "JARVIS_PROJECT_MAX_SEARCH_FILES", 500, minimum=10
            ),
            max_summary_files=parse_int(
                "JARVIS_PROJECT_MAX_SUMMARY_FILES", 2000, minimum=50
            ),
        )


@dataclass(frozen=True)
class DeviceConfig:
    """Settings for authorized, allowlisted device control (M7)."""

    enabled: bool = True
    approval_timeout_seconds: float = 60.0
    execution_timeout_seconds: float = 8.0

    @classmethod
    def from_env(cls) -> DeviceConfig:
        return cls(
            enabled=parse_bool("JARVIS_DEVICE_CONTROL_ENABLED", True),
            approval_timeout_seconds=parse_float(
                "JARVIS_DEVICE_APPROVAL_TIMEOUT_SECONDS", 60.0, minimum=5.0
            ),
            execution_timeout_seconds=parse_float(
                "JARVIS_DEVICE_EXECUTION_TIMEOUT_SECONDS", 8.0, minimum=1.0
            ),
        )


@dataclass(frozen=True)
class JarvisConfig:
    """Top-level configuration bundle for a Jarvis session."""

    model: ModelConfig = field(default_factory=ModelConfig)
    agent: AgentConfig = field(default_factory=AgentConfig)
    browser: BrowserSettings = field(default_factory=BrowserSettings)
    memory: MemoryConfig = field(default_factory=MemoryConfig)
    projects: ProjectConfig = field(default_factory=ProjectConfig)
    devices: DeviceConfig = field(default_factory=DeviceConfig)

    @classmethod
    def from_env(cls) -> JarvisConfig:
        return cls(
            model=ModelConfig.from_env(),
            agent=AgentConfig.from_env(),
            browser=BrowserSettings.from_env(),
            memory=MemoryConfig.from_env(),
            projects=ProjectConfig.from_env(),
            devices=DeviceConfig.from_env(),
        )


def missing_required_env_vars(
    required: tuple[str, ...] = REQUIRED_ENV_VARS,
) -> list[str]:
    """Return the names of required environment variables that are unset or empty.

    Only variable names are returned; values are never exposed.
    """
    return [name for name in required if not (os.getenv(name) or "").strip()]


__all__ = [
    "DEFAULT_AGENT_NAME",
    "DEFAULT_LANGUAGE",
    "DEFAULT_MEMORY_DB_PATH",
    "DEFAULT_MODEL",
    "DEFAULT_VOICE",
    "REQUIRED_ENV_VARS",
    "AgentConfig",
    "DeviceConfig",
    "JarvisConfig",
    "MemoryConfig",
    "ModelConfig",
    "ProjectConfig",
    "missing_required_env_vars",
    "parse_bool",
    "parse_float",
    "parse_int",
    "parse_paths",
    "parse_str",
]
