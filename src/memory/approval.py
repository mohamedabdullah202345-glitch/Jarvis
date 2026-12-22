"""One-shot, frontend-mediated approval for persistent memory mutations."""

from __future__ import annotations

import asyncio
import hashlib
import json
import secrets
import time
from typing import Any

from livekit.agents import get_job_context
from livekit.agents.llm import ToolError

MEMORY_APPROVAL_RPC = "confirmMemoryMutation"
MEMORY_APPROVAL_TIMEOUT_SECONDS = 60.0


async def require_memory_approval(
    ctx: Any,
    *,
    operation: str,
    details: dict[str, Any],
) -> None:
    """Require a matching approval response from the connected web client.

    Each proposal receives a fresh challenge and fingerprint. A session lock
    rejects overlapping proposals, while the RPC timeout makes late responses
    useless. Any missing client, malformed response, mismatch, or refusal fails
    closed without allowing the caller to mutate the store.
    """
    lock = getattr(ctx.userdata, "memory_approval_lock", None)
    if not isinstance(lock, asyncio.Lock):
        raise ToolError("Memory changes require the Jarvis web confirmation UI.")
    if lock.locked():
        raise ToolError(
            "Another memory change is awaiting confirmation. Finish it first."
        )

    async with lock:
        try:
            room = get_job_context().room
        except Exception as exc:
            raise ToolError(
                "No active Jarvis session is available for confirmation."
            ) from exc

        participants = list(room.remote_participants.values())
        if len(participants) != 1:
            raise ToolError(
                "Memory changes require exactly one connected Jarvis web client."
            )

        request_id = secrets.token_urlsafe(24)
        challenge = secrets.token_urlsafe(32)
        details_json = json.dumps(
            details, ensure_ascii=False, sort_keys=True, separators=(",", ":")
        )
        fingerprint = hashlib.sha256(
            f"{request_id}:{challenge}:{operation}:{details_json}".encode()
        ).hexdigest()
        expires_at = time.time() + MEMORY_APPROVAL_TIMEOUT_SECONDS
        payload = json.dumps(
            {
                "request_id": request_id,
                "challenge": challenge,
                "fingerprint": fingerprint,
                "operation": operation,
                "details": details,
                "expires_at": expires_at,
            },
            ensure_ascii=False,
            separators=(",", ":"),
        )

        participant = participants[0]
        try:
            raw_response = await room.local_participant.perform_rpc(
                destination_identity=participant.identity,
                method=MEMORY_APPROVAL_RPC,
                payload=payload,
                response_timeout=MEMORY_APPROVAL_TIMEOUT_SECONDS,
            )
        except TimeoutError as exc:
            raise ToolError(
                "Memory confirmation expired. Nothing was changed."
            ) from exc
        except Exception as exc:
            raise ToolError(
                "The Jarvis web client could not confirm this memory change. Nothing was changed."
            ) from exc

        try:
            response = json.loads(raw_response)
        except (TypeError, json.JSONDecodeError) as exc:
            raise ToolError(
                "Invalid memory confirmation response. Nothing was changed."
            ) from exc

        if (
            not isinstance(response, dict)
            or response.get("request_id") != request_id
            or response.get("challenge") != challenge
            or response.get("fingerprint") != fingerprint
            or response.get("operation") != operation
        ):
            raise ToolError(
                "Memory confirmation did not match this request. Nothing was changed."
            )

        if response.get("approved") is not True or response.get("status") != "approved":
            raise ToolError("Memory change was declined. Nothing was changed.")

        if time.time() > expires_at:
            raise ToolError("Memory confirmation expired. Nothing was changed.")


__all__ = ["MEMORY_APPROVAL_RPC", "require_memory_approval"]
