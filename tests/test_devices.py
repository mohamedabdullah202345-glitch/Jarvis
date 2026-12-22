"""Focused unit tests for Jarvis M7 authorized device control (mocked only)."""

from __future__ import annotations

import asyncio
import json
from types import SimpleNamespace
from typing import Any

import pytest
from livekit.agents.llm import ToolError

from devices import (
    DEVICE_APPROVAL_RPC,
    DEVICE_RPC_METHOD,
    MAX_COPY_TEXT_LENGTH,
    MAX_URL_LENGTH,
    DeviceAuthorization,
    DeviceAuthorizationError,
    DeviceAuthorizationStore,
    DevicePolicyError,
    LiveKitRpcDeviceExecutor,
    compute_action_fingerprint,
    request_device_authorization,
    validate_device_request,
    verify_authorization_response,
)
from tool_registry import build_control_device_tool, execute_device_command


class FakeLocalParticipant:
    def __init__(self, handler: Any) -> None:
        self._handler = handler
        self.calls: list[dict[str, Any]] = []

    async def perform_rpc(
        self,
        *,
        destination_identity: str,
        method: str,
        payload: str,
        response_timeout: float,
    ) -> str:
        parsed = json.loads(payload)
        self.calls.append(
            {
                "destination_identity": destination_identity,
                "method": method,
                "payload": parsed,
                "response_timeout": response_timeout,
            }
        )
        return await self._handler(
            destination_identity, method, parsed, response_timeout
        )


def _make_room(
    handler: Any,
    *,
    room_name: str = "room-1",
    identities: tuple[str, ...] = ("web-client-1",),
) -> SimpleNamespace:
    participants = {
        f"p{i}": SimpleNamespace(identity=ident) for i, ident in enumerate(identities)
    }
    return SimpleNamespace(
        name=room_name,
        remote_participants=participants,
        local_participant=FakeLocalParticipant(handler),
    )


def _approve_matching(payload: dict[str, Any], **overrides: Any) -> str:
    data = {
        "request_id": payload["request_id"],
        "challenge": payload["challenge"],
        "fingerprint": payload["fingerprint"],
        "room_name": payload["room_name"],
        "participant_identity": payload["participant_identity"],
        "device": payload["device"],
        "action": payload["action"],
        "status": "approved",
        "approved": True,
    }
    data.update(overrides)
    return json.dumps(data)


# --- Policy & validation tests ---


@pytest.mark.parametrize("action", ["open_link", "send_link"])
def test_validate_allows_http_and_https_links(action: str) -> None:
    req = validate_device_request(
        device=" Laptop ",
        action=f" {action.upper()} ",
        target=" https://example.com/docs ",
    )
    assert req.device == "laptop"
    assert req.action == action
    assert req.target == "https://example.com/docs"
    assert "example.com" in req.summary


def test_validate_allows_bounded_copy_text() -> None:
    req = validate_device_request(
        device="phone",
        action="copy_text",
        target="Hello from Jarvis",
    )
    assert req.action == "copy_text"
    assert req.target == "Hello from Jarvis"


@pytest.mark.parametrize(
    "bad_action",
    [
        "shell",
        "powershell",
        "terminal",
        "run_command",
        "exec",
        "open_app",
        "open_folder",
        "open_program",
        "delete_file",
        "   ",
    ],
)
def test_validate_rejects_unknown_and_dangerous_actions(bad_action: str) -> None:
    with pytest.raises(DevicePolicyError):
        validate_device_request(
            device="laptop", action=bad_action, target="https://example.com"
        )


@pytest.mark.parametrize(
    "bad_url",
    [
        "javascript:alert(1)",
        "file:///etc/passwd",
        "data:text/html,hi",
        "ftp://example.com/file",
        "https://user:pass@example.com/secret",
        "https://example.com/has space",
        "https://example.com/\nnewline",
        f"https://example.com/{'a' * MAX_URL_LENGTH}",
    ],
)
def test_validate_rejects_unsafe_or_oversized_urls(bad_url: str) -> None:
    with pytest.raises(DevicePolicyError):
        validate_device_request(device="laptop", action="open_link", target=bad_url)


def test_validate_rejects_invalid_copy_text_and_extra_args() -> None:
    with pytest.raises(DevicePolicyError, match="maximum length"):
        validate_device_request(
            device="laptop", action="copy_text", target="x" * (MAX_COPY_TEXT_LENGTH + 1)
        )
    with pytest.raises(DevicePolicyError, match="control characters"):
        validate_device_request(
            device="laptop", action="copy_text", target="hello\x00world"
        )
    with pytest.raises(DevicePolicyError, match="Unexpected argument"):
        validate_device_request(
            device="laptop",
            action="copy_text",
            target="ok",
            extra_args={"command": "whoami"},
        )
    with pytest.raises(DevicePolicyError, match="Unknown device"):
        validate_device_request(device="fridge", action="copy_text", target="milk")
    with pytest.raises(DevicePolicyError, match="Unknown device"):
        validate_device_request(device="both", action="copy_text", target="milk")
    with pytest.raises(DevicePolicyError, match="non-empty target"):
        validate_device_request(device="laptop", action="open_link", target="   ")


# --- Authorization tests ---


def test_verify_authorization_rejects_replay_expiry_and_mismatches() -> None:
    req = validate_device_request(
        device="laptop", action="open_link", target="https://example.com"
    )
    request_id = "req-1"
    challenge = "chal-1"
    room_name = "room-1"
    participant_identity = "web-1"
    fp = compute_action_fingerprint(
        request_id=request_id,
        challenge=challenge,
        room_name=room_name,
        participant_identity=participant_identity,
        request=req,
    )
    base_payload = {
        "request_id": request_id,
        "challenge": challenge,
        "fingerprint": fp,
        "room_name": room_name,
        "participant_identity": participant_identity,
        "device": req.device,
        "action": req.action,
    }

    # Expired
    with pytest.raises(DeviceAuthorizationError, match="expired"):
        verify_authorization_response(
            _approve_matching(base_payload),
            request_id=request_id,
            challenge=challenge,
            fingerprint=fp,
            room_name=room_name,
            participant_identity=participant_identity,
            request=req,
            expires_at=100.0,
            store=DeviceAuthorizationStore(),
            now=101.0,
        )

    # Wrong participant / wrong room / wrong action / mismatched fingerprint
    for override in (
        {"participant_identity": "other-user"},
        {"room_name": "other-room"},
        {"action": "copy_text"},
        {"device": "phone"},
        {"fingerprint": "0" * 64},
    ):
        with pytest.raises(DeviceAuthorizationError, match="did not match"):
            verify_authorization_response(
                _approve_matching(base_payload, **override),
                request_id=request_id,
                challenge=challenge,
                fingerprint=fp,
                room_name=room_name,
                participant_identity=participant_identity,
                request=req,
                expires_at=200.0,
                store=DeviceAuthorizationStore(),
                now=100.0,
            )

    # Declined
    with pytest.raises(DeviceAuthorizationError, match="declined"):
        verify_authorization_response(
            _approve_matching(base_payload, status="rejected", approved=False),
            request_id=request_id,
            challenge=challenge,
            fingerprint=fp,
            room_name=room_name,
            participant_identity=participant_identity,
            request=req,
            expires_at=200.0,
            store=DeviceAuthorizationStore(),
            now=100.0,
        )

    # Valid once, rejected on replay
    store = DeviceAuthorizationStore()
    auth = verify_authorization_response(
        _approve_matching(base_payload),
        request_id=request_id,
        challenge=challenge,
        fingerprint=fp,
        room_name=room_name,
        participant_identity=participant_identity,
        request=req,
        expires_at=200.0,
        store=store,
        now=100.0,
    )
    assert auth.participant_identity == participant_identity

    with pytest.raises(DeviceAuthorizationError, match="already used"):
        verify_authorization_response(
            _approve_matching(base_payload),
            request_id=request_id,
            challenge=challenge,
            fingerprint=fp,
            room_name=room_name,
            participant_identity=participant_identity,
            request=req,
            expires_at=200.0,
            store=store,
            now=100.0,
        )


@pytest.mark.asyncio
async def test_request_authorization_fails_closed_for_missing_or_multiple_clients() -> (
    None
):
    req = validate_device_request(
        device="laptop", action="open_link", target="https://example.com"
    )

    async def unused(*_args: Any) -> str:
        raise AssertionError("RPC should not be called")

    empty_room = _make_room(unused, identities=())
    with pytest.raises(DeviceAuthorizationError, match="exactly one"):
        await request_device_authorization(
            room=empty_room,
            request=req,
            lock=asyncio.Lock(),
            store=DeviceAuthorizationStore(),
        )

    multi_room = _make_room(unused, identities=("a", "b"))
    with pytest.raises(DeviceAuthorizationError, match="exactly one"):
        await request_device_authorization(
            room=multi_room,
            request=req,
            lock=asyncio.Lock(),
            store=DeviceAuthorizationStore(),
        )


@pytest.mark.asyncio
async def test_request_authorization_handles_timeout_and_locked_session() -> None:
    req = validate_device_request(
        device="laptop", action="open_link", target="https://example.com"
    )

    async def slow_handler(*_args: Any) -> str:
        raise TimeoutError("no response")

    room = _make_room(slow_handler)
    with pytest.raises(DeviceAuthorizationError, match="timed out"):
        await request_device_authorization(
            room=room,
            request=req,
            lock=asyncio.Lock(),
            store=DeviceAuthorizationStore(),
            timeout_seconds=1.0,
        )

    busy_lock = asyncio.Lock()
    await busy_lock.acquire()
    with pytest.raises(DeviceAuthorizationError, match="awaiting confirmation"):
        await request_device_authorization(
            room=room,
            request=req,
            lock=busy_lock,
            store=DeviceAuthorizationStore(),
        )


# --- Execution tests ---


@pytest.mark.asyncio
async def test_executor_rejects_session_or_argument_mismatch_and_disconnect() -> None:
    req = validate_device_request(
        device="laptop", action="open_link", target="https://example.com"
    )
    auth = DeviceAuthorization(
        request_id="r1",
        challenge="challenge-1",
        fingerprint="f1",
        participant_identity="web-1",
        room_name="room-1",
        device="laptop",
        action="open_link",
        target="https://example.com",
        expires_at=9999999999.0,
    )

    async def ok_handler(*_args: Any) -> str:
        return json.dumps({"status": "ok", "message": "done"})

    wrong_room = _make_room(ok_handler, room_name="room-2", identities=("web-1",))
    res = await LiveKitRpcDeviceExecutor(wrong_room).execute(
        req, auth, timeout_seconds=2.0
    )
    assert res.status == "rejected"

    tampered_req = validate_device_request(
        device="laptop", action="open_link", target="https://evil.example"
    )
    good_room = _make_room(ok_handler, room_name="room-1", identities=("web-1",))
    res2 = await LiveKitRpcDeviceExecutor(good_room).execute(
        tampered_req, auth, timeout_seconds=2.0
    )
    assert res2.status == "rejected"

    disconnected_room = _make_room(
        ok_handler, room_name="room-1", identities=("web-2",)
    )
    res3 = await LiveKitRpcDeviceExecutor(disconnected_room).execute(
        req, auth, timeout_seconds=2.0
    )
    assert res3.status == "error"

    expired_room = _make_room(ok_handler, room_name="room-1", identities=("web-1",))
    expired_auth = DeviceAuthorization(
        request_id="expired",
        challenge="expired-challenge",
        fingerprint="expired-fingerprint",
        participant_identity="web-1",
        room_name="room-1",
        device="laptop",
        action="open_link",
        target="https://example.com",
        expires_at=0.0,
    )
    res4 = await LiveKitRpcDeviceExecutor(expired_room).execute(
        req, expired_auth, timeout_seconds=2.0
    )
    assert res4.status == "rejected"
    assert expired_room.local_participant.calls == []


@pytest.mark.asyncio
async def test_end_to_end_authorized_flow_and_timeout(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def approve_then_exec(
        _identity: str, method: str, payload: dict[str, Any], _timeout: float
    ) -> str:
        if method == DEVICE_APPROVAL_RPC:
            return _approve_matching(payload)
        if method == DEVICE_RPC_METHOD:
            return json.dumps({"status": "ok", "message": "Opened link on laptop."})
        raise AssertionError(f"unexpected method {method}")

    room = _make_room(approve_then_exec)
    monkeypatch.setattr(
        "tool_registry.get_job_context", lambda: SimpleNamespace(room=room)
    )

    result = await execute_device_command(
        device="laptop",
        action="open_link",
        target="https://example.com",
    )
    assert "Opened link on laptop." in result
    assert [c["method"] for c in room.local_participant.calls] == [
        DEVICE_APPROVAL_RPC,
        DEVICE_RPC_METHOD,
    ]

    async def approve_then_timeout(
        _identity: str, method: str, payload: dict[str, Any], _timeout: float
    ) -> str:
        if method == DEVICE_APPROVAL_RPC:
            return _approve_matching(payload)
        raise TimeoutError("execution timeout")

    timeout_room = _make_room(approve_then_timeout)
    monkeypatch.setattr(
        "tool_registry.get_job_context", lambda: SimpleNamespace(room=timeout_room)
    )
    with pytest.raises(ToolError, match="timeout"):
        await execute_device_command(
            device="laptop",
            action="open_link",
            target="https://example.com",
        )


@pytest.mark.asyncio
async def test_control_device_tool_respects_disabled_flag_and_missing_ui() -> None:
    disabled_tool = build_control_device_tool(enabled=False)
    fake_ctx = SimpleNamespace(
        userdata=SimpleNamespace(
            device_approval_lock=asyncio.Lock(),
            device_auth_store=DeviceAuthorizationStore(),
        ),
        disallow_interruptions=lambda: None,
    )
    with pytest.raises(ToolError, match="disabled"):
        await disabled_tool(
            fake_ctx, device="laptop", action="open_link", target="https://example.com"
        )

    enabled_tool = build_control_device_tool(enabled=True)
    no_ui_ctx = SimpleNamespace(
        userdata=SimpleNamespace(),
        disallow_interruptions=lambda: None,
    )
    with pytest.raises(ToolError, match="confirmation UI"):
        await enabled_tool(
            no_ui_ctx, device="laptop", action="open_link", target="https://example.com"
        )
