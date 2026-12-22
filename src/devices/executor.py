"""Small, auditable execution interface for authorized device actions (M7)."""

from __future__ import annotations

import json
import logging
import time
from dataclasses import dataclass
from typing import Any, Literal, Protocol

from .authorization import DeviceAuthorization
from .policy import ValidatedDeviceRequest

logger = logging.getLogger("jarvis.devices")

DEVICE_RPC_METHOD = "deviceCommand"

ExecutionStatus = Literal["ok", "unsupported", "rejected", "timeout", "error"]


@dataclass(frozen=True)
class DeviceExecutionResult:
    """Structured outcome returned by a device executor."""

    status: ExecutionStatus
    message: str
    participant_identity: str


class DeviceExecutor(Protocol):
    """Interface for executing an already-validated and authorized device action."""

    async def execute(
        self,
        request: ValidatedDeviceRequest,
        authorization: DeviceAuthorization,
        *,
        timeout_seconds: float,
    ) -> DeviceExecutionResult:
        """Execute ``request`` strictly for the authorized participant and session."""
        ...


class LiveKitRpcDeviceExecutor:
    """Executes authorized device actions via LiveKit RPC to the web client."""

    def __init__(self, room: Any) -> None:
        self._room = room

    async def execute(
        self,
        request: ValidatedDeviceRequest,
        authorization: DeviceAuthorization,
        *,
        timeout_seconds: float,
    ) -> DeviceExecutionResult:
        identity = authorization.participant_identity
        if time.time() >= authorization.expires_at:
            return DeviceExecutionResult(
                status="rejected",
                message="Device authorization expired before execution. Nothing was executed.",
                participant_identity=identity,
            )

        room_name = str(getattr(self._room, "name", "") or "").strip()
        if room_name != authorization.room_name:
            return DeviceExecutionResult(
                status="rejected",
                message="Session changed before execution. Nothing was executed.",
                participant_identity=identity,
            )

        if (
            request.action != authorization.action
            or request.device != authorization.device
            or request.target != authorization.target
        ):
            return DeviceExecutionResult(
                status="rejected",
                message="Action arguments did not match authorization. Nothing was executed.",
                participant_identity=identity,
            )

        participants = getattr(self._room, "remote_participants", {}).values()
        still_present = any(
            getattr(p, "identity", None) == identity for p in participants
        )
        if not still_present:
            return DeviceExecutionResult(
                status="error",
                message="Authorized client disconnected before execution.",
                participant_identity=identity,
            )

        payload = json.dumps(
            {
                "device": request.device,
                "action": request.action,
                "target": request.target,
                "authorization_id": authorization.request_id,
                "challenge": authorization.challenge,
                "fingerprint": authorization.fingerprint,
                "room_name": authorization.room_name,
                "participant_identity": authorization.participant_identity,
                "expires_at": authorization.expires_at,
            },
            ensure_ascii=False,
            separators=(",", ":"),
        )

        try:
            raw = await self._room.local_participant.perform_rpc(
                destination_identity=identity,
                method=DEVICE_RPC_METHOD,
                payload=payload,
                response_timeout=timeout_seconds,
            )
        except TimeoutError:
            logger.warning(
                "deviceCommand RPC timed out after %.1fs for %s",
                timeout_seconds,
                identity,
            )
            return DeviceExecutionResult(
                status="timeout",
                message=f"Device action timed out after {timeout_seconds:.1f}s.",
                participant_identity=identity,
            )
        except Exception as exc:
            logger.warning(
                "deviceCommand RPC failed for %s: %s",
                identity,
                exc,
                exc_info=True,
            )
            return DeviceExecutionResult(
                status="error",
                message=f"Device action failed ({type(exc).__name__}).",
                participant_identity=identity,
            )

        try:
            parsed = json.loads(raw)
        except (TypeError, json.JSONDecodeError):
            return DeviceExecutionResult(
                status="error",
                message="Client returned an invalid execution response.",
                participant_identity=identity,
            )

        if not isinstance(parsed, dict):
            return DeviceExecutionResult(
                status="error",
                message="Client returned an invalid execution payload.",
                participant_identity=identity,
            )

        status_raw = str(parsed.get("status") or "error").lower()
        status: ExecutionStatus = (
            status_raw
            if status_raw in {"ok", "unsupported", "rejected", "timeout", "error"}
            else "error"
        )
        message = str(parsed.get("message") or "").strip() or f"Status: {status}."
        return DeviceExecutionResult(
            status=status,
            message=message,
            participant_identity=identity,
        )


__all__ = [
    "DEVICE_RPC_METHOD",
    "DeviceExecutionResult",
    "DeviceExecutor",
    "LiveKitRpcDeviceExecutor",
]
