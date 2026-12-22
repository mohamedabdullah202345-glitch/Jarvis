from __future__ import annotations

import asyncio
import json
from types import SimpleNamespace
from typing import Any

import pytest
from livekit.agents.llm import ToolError

import memory.approval as approval


class FakeLocalParticipant:
    def __init__(self, responder: Any) -> None:
        self.responder = responder
        self.calls: list[dict[str, Any]] = []

    async def perform_rpc(self, **kwargs: Any) -> str:
        request = json.loads(kwargs["payload"])
        self.calls.append({"kwargs": kwargs, "request": request})
        return await self.responder(request)


def _context(local: FakeLocalParticipant, *, participant_count: int = 1):
    participants = {
        f"user-{index}": SimpleNamespace(identity=f"user-{index}")
        for index in range(participant_count)
    }
    room = SimpleNamespace(
        remote_participants=participants,
        local_participant=local,
    )
    return SimpleNamespace(
        userdata=SimpleNamespace(memory_approval_lock=asyncio.Lock())
    ), room


def _approved(request: dict[str, Any]) -> str:
    return json.dumps(
        {
            "status": "approved",
            "approved": True,
            "request_id": request["request_id"],
            "challenge": request["challenge"],
            "fingerprint": request["fingerprint"],
            "operation": request["operation"],
        }
    )


@pytest.mark.asyncio
async def test_memory_approval_accepts_exact_frontend_response(monkeypatch) -> None:
    local = FakeLocalParticipant(lambda request: _return(_approved(request)))
    ctx, room = _context(local)
    monkeypatch.setattr(approval, "get_job_context", lambda: SimpleNamespace(room=room))

    await approval.require_memory_approval(
        ctx,
        operation="remember_fact",
        details={"content": "Prefers tea", "category": "preference"},
    )

    request = local.calls[0]["request"]
    assert request["operation"] == "remember_fact"
    assert request["details"]["content"] == "Prefers tea"
    assert local.calls[0]["kwargs"]["method"] == approval.MEMORY_APPROVAL_RPC
    assert (
        local.calls[0]["kwargs"]["response_timeout"]
        == approval.MEMORY_APPROVAL_TIMEOUT_SECONDS
    )


async def _return(value: str) -> str:
    return value


@pytest.mark.asyncio
async def test_memory_approval_rejects_user_decline(monkeypatch) -> None:
    async def decline(request):
        response = json.loads(_approved(request))
        response.update(status="rejected", approved=False)
        return json.dumps(response)

    local = FakeLocalParticipant(decline)
    ctx, room = _context(local)
    monkeypatch.setattr(approval, "get_job_context", lambda: SimpleNamespace(room=room))

    with pytest.raises(ToolError, match="declined"):
        await approval.require_memory_approval(
            ctx, operation="forget_memory", details={"memory_id": 4}
        )


@pytest.mark.asyncio
async def test_memory_approval_rejects_mismatched_or_replayed_response(
    monkeypatch,
) -> None:
    stale_response: str | None = None

    async def replay(request):
        nonlocal stale_response
        if stale_response is None:
            stale_response = _approved(request)
        return stale_response

    local = FakeLocalParticipant(replay)
    ctx, room = _context(local)
    monkeypatch.setattr(approval, "get_job_context", lambda: SimpleNamespace(room=room))

    await approval.require_memory_approval(
        ctx, operation="remember_fact", details={"content": "first"}
    )
    with pytest.raises(ToolError, match="did not match"):
        await approval.require_memory_approval(
            ctx, operation="remember_fact", details={"content": "second"}
        )


@pytest.mark.asyncio
async def test_memory_approval_rejects_expired_response(monkeypatch) -> None:
    monkeypatch.setattr(approval, "MEMORY_APPROVAL_TIMEOUT_SECONDS", 0.001)

    async def delayed_approval(request):
        await asyncio.sleep(0.01)
        return _approved(request)

    local = FakeLocalParticipant(delayed_approval)
    ctx, room = _context(local)
    monkeypatch.setattr(approval, "get_job_context", lambda: SimpleNamespace(room=room))

    with pytest.raises(ToolError, match="expired"):
        await approval.require_memory_approval(
            ctx, operation="update_memory", details={"memory_id": 2}
        )


@pytest.mark.asyncio
async def test_memory_approval_fails_closed_on_timeout(monkeypatch) -> None:
    async def timeout(_request):
        raise TimeoutError

    local = FakeLocalParticipant(timeout)
    ctx, room = _context(local)
    monkeypatch.setattr(approval, "get_job_context", lambda: SimpleNamespace(room=room))

    with pytest.raises(ToolError, match="expired"):
        await approval.require_memory_approval(
            ctx, operation="remember_fact", details={"content": "not saved"}
        )


@pytest.mark.asyncio
async def test_memory_approval_rejects_ambiguous_clients(monkeypatch) -> None:
    local = FakeLocalParticipant(lambda request: _return(_approved(request)))
    ctx, room = _context(local, participant_count=2)
    monkeypatch.setattr(approval, "get_job_context", lambda: SimpleNamespace(room=room))

    with pytest.raises(ToolError, match="exactly one"):
        await approval.require_memory_approval(
            ctx, operation="forget_memory", details={"memory_id": 3}
        )
    assert local.calls == []


@pytest.mark.asyncio
async def test_memory_approval_rejects_concurrent_pending_proposal(monkeypatch) -> None:
    local = FakeLocalParticipant(lambda request: _return(_approved(request)))
    ctx, room = _context(local)
    monkeypatch.setattr(approval, "get_job_context", lambda: SimpleNamespace(room=room))
    await ctx.userdata.memory_approval_lock.acquire()
    try:
        with pytest.raises(ToolError, match="Another memory change"):
            await approval.require_memory_approval(
                ctx, operation="remember_fact", details={"content": "second"}
            )
    finally:
        ctx.userdata.memory_approval_lock.release()
    assert local.calls == []
