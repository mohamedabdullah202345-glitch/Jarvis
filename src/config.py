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


@dataclass(frozen=True)
class JarvisConfig:
    """Top-level configuration bundle for a Jarvis session."""

    model: ModelConfig = field(default_factory=ModelConfig)
    agent: AgentConfig = field(default_factory=AgentConfig)
    browser: BrowserSettings = field(default_factory=BrowserSettings)

    @classmethod
    def from_env(cls) -> JarvisConfig:
        return cls(
            model=ModelConfig.from_env(),
            agent=AgentConfig.from_env(),
            browser=BrowserSettings.from_env(),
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
    "DEFAULT_MODEL",
    "DEFAULT_VOICE",
    "REQUIRED_ENV_VARS",
    "AgentConfig",
    "JarvisConfig",
    "ModelConfig",
    "missing_required_env_vars",
    "parse_bool",
    "parse_float",
    "parse_int",
    "parse_str",
]
