"""One-shot, participant- and session-bound authorization for device actions (M7)."""

from __future__ import annotations

import asyncio
import hashlib
import json
import secrets
import time
from dataclasses import dataclass, field
from typing import Any

from .policy import ValidatedDeviceRequest

DEVICE_APPROVAL_RPC = "confirmDeviceAction"
DEFAULT_DEVICE_APPROVAL_TIMEOUT_SECONDS = 60.0


class DeviceAuthorizationError(PermissionError):
    """Raised when device action authorization fails, expires, or is rejected."""


@dataclass(frozen=True)
class DeviceAuthorization:
    """Immutable proof of a single verified, unconsumed user authorization."""

    request_id: str
    challenge: str
    fingerprint: str
    participant_identity: str
    room_name: str
    device: str
    action: str
    target: str
    expires_at: float


@dataclass
class DeviceAuthorizationStore:
    """Per-session replay protection store for one-time device authorizations."""

    used_request_ids: set[str] = field(default_factory=set)
    used_challenges: set[str] = field(default_factory=set)

    def mark_consumed(self, request_id: str, challenge: str) -> None:
        self.used_request_ids.add(request_id)
        self.used_challenges.add(challenge)

    def is_consumed(self, request_id: str, challenge: str) -> bool:
        return request_id in self.used_request_ids or challenge in self.used_challenges


def compute_action_fingerprint(
    *,
    request_id: str,
    challenge: str,
    room_name: str,
    participant_identity: str,
    request: ValidatedDeviceRequest,
) -> str:
    """Bind a confirmation fingerprint to session, participant, and exact args."""
    canonical_args = json.dumps(
        request.to_canonical_args(),
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    )
    material = (
        f"{request_id}:{challenge}:{room_name}:{participant_identity}:"
        f"{request.action}:{canonical_args}"
    )
    return hashlib.sha256(material.encode("utf-8")).hexdigest()


def verify_authorization_response(
    raw_response: Any,
    *,
    request_id: str,
    challenge: str,
    fingerprint: str,
    room_name: str,
    participant_identity: str,
    request: ValidatedDeviceRequest,
    expires_at: float,
    store: DeviceAuthorizationStore,
    now: float | None = None,
) -> DeviceAuthorization:
    """Strictly verify a confirmation RPC response and consume its token."""
    current_time = time.time() if now is None else now

    if store.is_consumed(request_id, challenge):
        raise DeviceAuthorizationError(
            "Device authorization token was already used. Nothing was executed."
        )

    # Always consume the token on verification so no response can ever be replayed.
    store.mark_consumed(request_id, challenge)

    try:
        response = json.loads(raw_response)
    except (TypeError, json.JSONDecodeError) as exc:
        raise DeviceAuthorizationError(
            "Invalid device confirmation response. Nothing was executed."
        ) from exc

    if not isinstance(response, dict):
        raise DeviceAuthorizationError(
            "Invalid device confirmation payload. Nothing was executed."
        )

    if (
        response.get("request_id") != request_id
        or response.get("challenge") != challenge
        or response.get("fingerprint") != fingerprint
        or response.get("room_name") != room_name
        or response.get("participant_identity") != participant_identity
        or response.get("action") != request.action
        or response.get("device") != request.device
    ):
        raise DeviceAuthorizationError(
            "Device confirmation did not match this request or participant. Nothing was executed."
        )

    if current_time > expires_at:
        raise DeviceAuthorizationError(
            "Device confirmation expired. Nothing was executed."
        )

    if response.get("status") != "approved" or response.get("approved") is not True:
        raise DeviceAuthorizationError(
            "Device action was declined. Nothing was executed."
        )

    return DeviceAuthorization(
        request_id=request_id,
        challenge=challenge,
        fingerprint=fingerprint,
        participant_identity=participant_identity,
        room_name=room_name,
        device=request.device,
        action=request.action,
        target=request.target,
        expires_at=expires_at,
    )


async def request_device_authorization(
    *,
    room: Any,
    request: ValidatedDeviceRequest,
    lock: asyncio.Lock,
    store: DeviceAuthorizationStore,
    timeout_seconds: float = DEFAULT_DEVICE_APPROVAL_TIMEOUT_SECONDS,
) -> DeviceAuthorization:
    """Request explicit, one-time confirmation from the connected web client.

    Fails closed when:
    - another device confirmation is already pending in this session,
    - zero or multiple remote participants are connected,
    - the RPC times out or fails,
    - the response is malformed, mismatched, expired, replayed, or declined.
    """
    if lock.locked():
        raise DeviceAuthorizationError(
            "Another device action is awaiting confirmation. Finish it first."
        )

    participants = list(getattr(room, "remote_participants", {}).values())
    if len(participants) != 1:
        raise DeviceAuthorizationError(
            "Device actions require exactly one connected Jarvis web client."
        )

    room_name = str(getattr(room, "name", "") or "").strip()
    if not room_name:
        raise DeviceAuthorizationError(
            "No active session identifier is available for device confirmation."
        )

    participant = participants[0]
    participant_identity = str(getattr(participant, "identity", "") or "").strip()
    if not participant_identity:
        raise DeviceAuthorizationError(
            "Connected client identity is missing. Cannot confirm device action."
        )

    async with lock:
        request_id = secrets.token_urlsafe(24)
        challenge = secrets.token_urlsafe(32)
        fingerprint = compute_action_fingerprint(
            request_id=request_id,
            challenge=challenge,
            room_name=room_name,
            participant_identity=participant_identity,
            request=request,
        )
        expires_at = time.time() + timeout_seconds

        payload = json.dumps(
            {
                "request_id": request_id,
                "challenge": challenge,
                "fingerprint": fingerprint,
                "room_name": room_name,
                "participant_identity": participant_identity,
                "device": request.device,
                "action": request.action,
                "target": request.target,
                "summary": request.summary,
                "expires_at": expires_at,
            },
            ensure_ascii=False,
            separators=(",", ":"),
        )

        try:
            raw_response = await room.local_participant.perform_rpc(
                destination_identity=participant_identity,
                method=DEVICE_APPROVAL_RPC,
                payload=payload,
                response_timeout=timeout_seconds,
            )
        except TimeoutError as exc:
            store.mark_consumed(request_id, challenge)
            raise DeviceAuthorizationError(
                "Device confirmation timed out. Nothing was executed."
            ) from exc
        except Exception as exc:
            store.mark_consumed(request_id, challenge)
            raise DeviceAuthorizationError(
                "The Jarvis web client could not confirm this device action. Nothing was executed."
            ) from exc

        return verify_authorization_response(
            raw_response,
            request_id=request_id,
            challenge=challenge,
            fingerprint=fingerprint,
            room_name=room_name,
            participant_identity=participant_identity,
            request=request,
            expires_at=expires_at,
            store=store,
        )


__all__ = [
    "DEFAULT_DEVICE_APPROVAL_TIMEOUT_SECONDS",
    "DEVICE_APPROVAL_RPC",
    "DeviceAuthorization",
    "DeviceAuthorizationError",
    "DeviceAuthorizationStore",
    "compute_action_fingerprint",
    "request_device_authorization",
    "verify_authorization_response",
]
