"""Strict allowlist and schema validation for Jarvis device control (M7)."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlsplit

ALLOWED_DEVICES = frozenset({"phone", "laptop", "both"})
ALLOWED_DEVICE_ACTIONS = frozenset({"open_link", "send_link", "copy_text"})

MAX_URL_LENGTH = 2048
MAX_COPY_TEXT_LENGTH = 500
MAX_EXTRA_ARGS = 0

_CONTROL_CHAR_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_DISALLOWED_URL_CHARS_RE = re.compile(r"[\x00-\x1f\x7f\s]")


class DevicePolicyError(ValueError):
    """Raised when a requested device action violates policy or schema rules."""


@dataclass(frozen=True)
class ValidatedDeviceRequest:
    """Immutable, policy-validated device action request."""

    device: str
    action: str
    target: str
    summary: str

    def to_canonical_args(self) -> dict[str, str]:
        """Return canonical arguments bound into the confirmation fingerprint."""
        return {
            "device": self.device,
            "action": self.action,
            "target": self.target,
        }


def _validate_http_url(raw_target: str) -> str:
    if len(raw_target) > MAX_URL_LENGTH:
        raise DevicePolicyError(
            f"Target URL exceeds maximum length of {MAX_URL_LENGTH} characters."
        )
    if _DISALLOWED_URL_CHARS_RE.search(raw_target):
        raise DevicePolicyError("Target URL contains whitespace or control characters.")

    parsed = urlsplit(raw_target)
    if parsed.scheme.lower() not in {"http", "https"}:
        raise DevicePolicyError("Only http and https URLs are permitted.")
    if not parsed.hostname:
        raise DevicePolicyError("Target URL must include a valid hostname.")
    if parsed.username is not None or parsed.password is not None:
        raise DevicePolicyError(
            "Target URLs containing embedded credentials are not allowed."
        )
    return raw_target


def _validate_copy_text(raw_target: str) -> str:
    if len(raw_target) > MAX_COPY_TEXT_LENGTH:
        raise DevicePolicyError(
            f"Text to copy exceeds maximum length of {MAX_COPY_TEXT_LENGTH} characters."
        )
    if _CONTROL_CHAR_RE.search(raw_target):
        raise DevicePolicyError("Text to copy contains disallowed control characters.")
    return raw_target


def _build_summary(device: str, action: str, target: str) -> str:
    if action in {"open_link", "send_link"}:
        host = urlsplit(target).hostname or "link"
        return f"Open link on {device}: {host}"
    if action == "copy_text":
        preview = target if len(target) <= 60 else f"{target[:57]}..."
        return f"Copy text on {device}: {preview}"
    return f"{action} on {device}"


def validate_device_request(
    *,
    device: Any,
    action: Any,
    target: Any = None,
    extra_args: dict[str, Any] | None = None,
) -> ValidatedDeviceRequest:
    """Validate device, action, target, and reject unexpected arguments.

    This module intentionally has NO shell, terminal, PowerShell, app-launch,
    or arbitrary command execution actions.
    """
    if extra_args and len(extra_args) > MAX_EXTRA_ARGS:
        keys = ", ".join(sorted(str(k) for k in extra_args))
        raise DevicePolicyError(f"Unexpected argument(s) rejected: {keys}.")

    if not isinstance(device, str) or not device.strip():
        allowed = ", ".join(sorted(ALLOWED_DEVICES))
        raise DevicePolicyError(f"Missing device. Choose one of: {allowed}.")
    normalized_device = device.strip().lower()
    if normalized_device not in ALLOWED_DEVICES:
        allowed = ", ".join(sorted(ALLOWED_DEVICES))
        raise DevicePolicyError(f'Unknown device "{device}". Choose one of: {allowed}.')

    if not isinstance(action, str) or not action.strip():
        raise DevicePolicyError("No device action was provided.")
    normalized_action = action.strip().lower()
    if normalized_action not in ALLOWED_DEVICE_ACTIONS:
        allowed = ", ".join(sorted(ALLOWED_DEVICE_ACTIONS))
        raise DevicePolicyError(
            f'Action "{normalized_action}" is not allowed. Supported actions: {allowed}.'
        )

    if not isinstance(target, str) or not target.strip():
        raise DevicePolicyError(
            f'Action "{normalized_action}" requires a non-empty target.'
        )
    normalized_target = target.strip()

    if normalized_action in {"open_link", "send_link"}:
        validated_target = _validate_http_url(normalized_target)
    elif normalized_action == "copy_text":
        validated_target = _validate_copy_text(normalized_target)
    else:  # pragma: no cover - defensive fail-closed guard
        raise DevicePolicyError(f'Action "{normalized_action}" is not supported.')

    return ValidatedDeviceRequest(
        device=normalized_device,
        action=normalized_action,
        target=validated_target,
        summary=_build_summary(normalized_device, normalized_action, validated_target),
    )


__all__ = [
    "ALLOWED_DEVICES",
    "ALLOWED_DEVICE_ACTIONS",
    "MAX_COPY_TEXT_LENGTH",
    "MAX_URL_LENGTH",
    "DevicePolicyError",
    "ValidatedDeviceRequest",
    "validate_device_request",
]
