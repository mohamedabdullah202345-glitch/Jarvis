"""Sensitive-data protection rules for persistent memory.

Credentials, private keys, API tokens, and payment-like numbers must never be
stored in SQLite. Checks run before every create and update operation.
"""

from __future__ import annotations

import re

_SECRET_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "private key",
        re.compile(r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----", re.IGNORECASE),
    ),
    (
        "API key or token",
        re.compile(
            r"\b("
            r"sk-[A-Za-z0-9_-]{16,}|"
            r"AIza[A-Za-z0-9_-]{20,}|"
            r"gh[pousr]_[A-Za-z0-9]{20,}|"
            r"github_pat_[A-Za-z0-9_]{20,}|"
            r"AKIA[0-9A-Z]{16}|"
            r"xox[baprs]-[A-Za-z0-9-]{10,}|"
            r"glpat-[A-Za-z0-9_-]{20,}"
            r")\b"
        ),
    ),
    (
        "bearer token",
        re.compile(r"\bbearer\s+[A-Za-z0-9._~+/=-]{16,}\b", re.IGNORECASE),
    ),
    (
        "JWT token",
        re.compile(
            r"\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b"
        ),
    ),
    (
        "credential assignment",
        re.compile(
            r"\b(password|passwd|pwd|api[_-]?key|secret|token|access[_-]?token|"
            r"auth[_-]?token|client[_-]?secret|private[_-]?key)\b"
            r"\s*[:=]\s*['\"]?[^\s'\"]{4,}",
            re.IGNORECASE,
        ),
    ),
    (
        "embedded URL credentials",
        re.compile(r"\b[a-z][a-z0-9+.-]*://[^/\s:@]+:[^/\s@]+@", re.IGNORECASE),
    ),
    (
        "payment card number",
        re.compile(r"(?<!\d)(?:\d[ -]?){13,19}(?!\d)"),
    ),
)


class MemorySafetyError(ValueError):
    """Raised when attempting to store content that resembles a secret."""


def _looks_like_luhn(digits: str) -> bool:
    total = 0
    reverse = digits[::-1]
    for index, ch in enumerate(reverse):
        num = int(ch)
        if index % 2 == 1:
            num *= 2
            if num > 9:
                num -= 9
        total += num
    return total % 10 == 0


def detect_sensitive_reason(text: str) -> str | None:
    """Return a generic reason string if ``text`` looks sensitive, else ``None``.

    Never returns the matched secret value itself.
    """
    if not text:
        return None

    for reason, pattern in _SECRET_PATTERNS:
        match = pattern.search(text)
        if not match:
            continue
        if reason == "payment card number":
            digits = "".join(ch for ch in match.group(0) if ch.isdigit())
            if 13 <= len(digits) <= 19 and _looks_like_luhn(digits):
                return reason
            continue
        return reason

    return None


def assert_safe_for_memory(text: str) -> None:
    """Raise :class:`MemorySafetyError` if ``text`` appears to contain secrets."""
    reason = detect_sensitive_reason(text)
    if reason is not None:
        raise MemorySafetyError(
            f"Refused to store memory: content appears to contain a {reason}."
        )


__all__ = ["MemorySafetyError", "assert_safe_for_memory", "detect_sensitive_reason"]
