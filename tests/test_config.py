from __future__ import annotations

import pytest

from config import (
    DEFAULT_AGENT_NAME,
    DEFAULT_LANGUAGE,
    DEFAULT_MODEL,
    DEFAULT_VOICE,
    REQUIRED_ENV_VARS,
    JarvisConfig,
    missing_required_env_vars,
    parse_bool,
    parse_float,
    parse_int,
    parse_str,
)


def test_parse_bool(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("TEST_BOOL", raising=False)
    assert parse_bool("TEST_BOOL", True) is True
    assert parse_bool("TEST_BOOL", False) is False

    monkeypatch.setenv("TEST_BOOL", " yes ")
    assert parse_bool("TEST_BOOL", False) is True

    monkeypatch.setenv("TEST_BOOL", "0")
    assert parse_bool("TEST_BOOL", True) is False

    monkeypatch.setenv("TEST_BOOL", "invalid")
    assert parse_bool("TEST_BOOL", True) is True


def test_parse_int_and_clamp(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("TEST_INT", raising=False)
    assert parse_int("TEST_INT", 5) == 5

    monkeypatch.setenv("TEST_INT", "12")
    assert parse_int("TEST_INT", 5) == 12

    monkeypatch.setenv("TEST_INT", "0")
    assert parse_int("TEST_INT", 5, minimum=1) == 1

    monkeypatch.setenv("TEST_INT", "abc")
    assert parse_int("TEST_INT", 5, minimum=1) == 5


def test_parse_float_and_clamp(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("TEST_FLOAT", raising=False)
    assert parse_float("TEST_FLOAT", 8.0) == 8.0

    monkeypatch.setenv("TEST_FLOAT", "3.5")
    assert parse_float("TEST_FLOAT", 8.0) == 3.5

    monkeypatch.setenv("TEST_FLOAT", "0.1")
    assert parse_float("TEST_FLOAT", 8.0, minimum=0.5) == 0.5

    monkeypatch.setenv("TEST_FLOAT", "nope")
    assert parse_float("TEST_FLOAT", 8.0, minimum=0.5) == 8.0


def test_parse_str(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("TEST_STR", raising=False)
    assert parse_str("TEST_STR", "fallback") == "fallback"

    monkeypatch.setenv("TEST_STR", "   ")
    assert parse_str("TEST_STR", "fallback") == "fallback"

    monkeypatch.setenv("TEST_STR", "  value  ")
    assert parse_str("TEST_STR", "fallback") == "value"


def test_jarvis_config_defaults_and_overrides(monkeypatch: pytest.MonkeyPatch) -> None:
    for key in (
        "JARVIS_MODEL",
        "JARVIS_VOICE",
        "JARVIS_LANGUAGE",
        "JARVIS_AGENT_NAME",
        "JARVIS_MAX_TOOL_STEPS",
        "JARVIS_RPC_TIMEOUT_SECONDS",
        "JARVIS_SEARCH_MAX_RESULTS",
        "JARVIS_SEARCH_TIMEOUT_SECONDS",
        "JARVIS_PREWARM_TIMEOUT_SECONDS",
        "JARVIS_LOG_LEVEL",
    ):
        monkeypatch.delenv(key, raising=False)

    cfg = JarvisConfig.from_env()
    assert cfg.model.model == DEFAULT_MODEL
    assert cfg.model.voice == DEFAULT_VOICE
    assert cfg.model.language == DEFAULT_LANGUAGE
    assert cfg.agent.name == DEFAULT_AGENT_NAME == "my-agent"
    assert cfg.agent.max_tool_steps == 8
    assert cfg.agent.rpc_timeout_seconds == 8.0

    monkeypatch.setenv("JARVIS_AGENT_NAME", "jarvis-custom")
    monkeypatch.setenv("JARVIS_VOICE", "Charon")
    monkeypatch.setenv("JARVIS_MAX_TOOL_STEPS", "12")
    monkeypatch.setenv("JARVIS_LOG_LEVEL", "debug")
    overridden = JarvisConfig.from_env()
    assert overridden.agent.name == "jarvis-custom"
    assert overridden.model.voice == "Charon"
    assert overridden.agent.max_tool_steps == 12
    assert overridden.agent.log_level == "DEBUG"


def test_missing_required_env_vars_never_exposes_values(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    for var in REQUIRED_ENV_VARS:
        monkeypatch.delenv(var, raising=False)

    assert missing_required_env_vars() == list(REQUIRED_ENV_VARS)

    secret_value = "super-secret-do-not-leak"
    monkeypatch.setenv("LIVEKIT_URL", secret_value)
    monkeypatch.setenv("GOOGLE_API_KEY", secret_value)

    missing = missing_required_env_vars()
    assert missing == ["LIVEKIT_API_KEY", "LIVEKIT_API_SECRET"]
    assert all(secret_value not in item for item in missing)
