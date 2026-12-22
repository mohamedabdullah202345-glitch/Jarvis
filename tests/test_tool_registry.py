from __future__ import annotations

import json
from types import SimpleNamespace

import pytest
from livekit.agents.llm import ToolError

from browser.controller import BrowserController, BrowserUserData
from config import JarvisConfig, MemoryConfig, ProjectConfig
from context import create_session_userdata
from tool_registry import build_tools, execute_device_command
from tools import _execute_search


def test_build_tools_registers_expected_tool_set() -> None:
    config = JarvisConfig.from_env()
    tools = build_tools(config)
    names = [getattr(tool, "info", None).name for tool in tools]

    assert names == [
        "search_web",
        "open_url",
        "inspect_page",
        "read_page",
        "go_back",
        "click",
        "type_text",
        "press_key",
        "scroll",
        "confirm_browser_action",
        "control_device",
        "remember_fact",
        "recall_memories",
        "list_memories",
        "update_memory",
        "forget_memory",
        "list_authorized_projects",
        "summarize_project",
        "list_project_files",
        "read_project_file",
        "search_project_code",
    ]


def test_build_tools_respects_feature_flags() -> None:
    config = JarvisConfig(
        memory=MemoryConfig(enabled=False),
        projects=ProjectConfig(enabled=False),
    )
    tools = build_tools(config)
    names = [getattr(tool, "info", None).name for tool in tools]
    assert "remember_fact" not in names
    assert "read_project_file" not in names
    assert "search_web" in names
    assert "control_device" in names


def test_jarvis_userdata_is_compatible_with_browser_userdata() -> None:
    config = JarvisConfig()
    browser = BrowserController(settings=config.browser)
    userdata = create_session_userdata(browser=browser, config=config)

    assert isinstance(userdata, BrowserUserData)
    assert userdata.browser is browser
    assert userdata.config is config
    assert userdata.memory is None


@pytest.mark.asyncio
async def test_execute_search_rejects_empty_query() -> None:
    with pytest.raises(ToolError, match="No search query"):
        await _execute_search("   ")


@pytest.mark.asyncio
async def test_execute_search_timeout(monkeypatch: pytest.MonkeyPatch) -> None:
    import time

    def slow_search(query: str, max_results: int = 5):
        time.sleep(0.3)
        return []

    monkeypatch.setattr("tools._search", slow_search)

    with pytest.raises(ToolError, match="took too long"):
        await _execute_search("python", timeout_seconds=0.05)


@pytest.mark.asyncio
async def test_execute_search_formats_results(monkeypatch: pytest.MonkeyPatch) -> None:
    def fake_search(query: str, max_results: int = 5):
        assert query == "weather london"
        assert max_results == 2
        return [
            {
                "title": "London Weather",
                "href": "https://example.com/weather",
                "body": "Rainy and mild.",
            }
        ]

    monkeypatch.setattr("tools._search", fake_search)

    output = await _execute_search("  weather london  ", max_results=2)
    assert 'Results for "weather london":' in output
    assert "1. London Weather - https://example.com/weather" in output
    assert "Rainy and mild." in output


@pytest.mark.asyncio
async def test_execute_device_command_validation() -> None:
    with pytest.raises(ToolError, match="Unknown device"):
        await execute_device_command(
            device="fridge", action="open_link", target="https://example.com"
        )

    with pytest.raises(ToolError, match="No device action"):
        await execute_device_command(
            device="laptop", action="   ", target="https://example.com"
        )

    with pytest.raises(ToolError, match="not allowed"):
        await execute_device_command(device="laptop", action="shell", target="whoami")


@pytest.mark.asyncio
async def test_execute_device_command_requires_confirmation_and_executes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[dict[str, object]] = []

    class FakeLocalParticipant:
        async def perform_rpc(
            self,
            *,
            destination_identity: str,
            method: str,
            payload: str,
            response_timeout: float,
        ) -> str:
            parsed = json.loads(payload)
            calls.append(
                {
                    "destination_identity": destination_identity,
                    "method": method,
                    "payload": parsed,
                    "response_timeout": response_timeout,
                }
            )
            if method == "confirmDeviceAction":
                return json.dumps(
                    {
                        "request_id": parsed["request_id"],
                        "challenge": parsed["challenge"],
                        "fingerprint": parsed["fingerprint"],
                        "room_name": parsed["room_name"],
                        "participant_identity": parsed["participant_identity"],
                        "device": parsed["device"],
                        "action": parsed["action"],
                        "status": "approved",
                        "approved": True,
                    }
                )
            return '{"status": "ok", "message": "Opened link on laptop."}'

    fake_room = SimpleNamespace(
        name="room-1",
        remote_participants={
            "p1": SimpleNamespace(identity="laptop-1"),
        },
        local_participant=FakeLocalParticipant(),
    )
    monkeypatch.setattr(
        "tool_registry.get_job_context", lambda: SimpleNamespace(room=fake_room)
    )

    result = await execute_device_command(
        device=" Laptop ",
        action=" OPEN_LINK ",
        target=" https://example.com ",
        timeout_seconds=3.0,
    )
    assert "laptop-1: Opened link on laptop." in result
    assert [c["method"] for c in calls] == ["confirmDeviceAction", "deviceCommand"]
    assert calls[1]["destination_identity"] == "laptop-1"
    assert calls[1]["response_timeout"] == 3.0


@pytest.mark.asyncio
async def test_execute_device_command_without_room_context(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def boom():
        raise RuntimeError("no job context")

    monkeypatch.setattr("tool_registry.get_job_context", boom)

    with pytest.raises(ToolError, match="No device connection"):
        await execute_device_command(
            device="phone", action="open_link", target="https://example.com"
        )
