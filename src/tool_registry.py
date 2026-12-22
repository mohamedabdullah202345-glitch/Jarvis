"""Centralized tool registration and execution helpers for Jarvis."""

from __future__ import annotations

import asyncio
import logging
from typing import Any

from livekit.agents import RunContext, function_tool, get_job_context
from livekit.agents.llm import ToolError

from browser.act_tools import ACT_TOOLS
from browser.read_tools import READ_TOOLS
from config import JarvisConfig
from devices import (
    ALLOWED_DEVICE_ACTIONS,
    ALLOWED_DEVICES,
    DEVICE_APPROVAL_RPC,
    DEVICE_RPC_METHOD,
    DeviceAuthorizationError,
    DeviceAuthorizationStore,
    DeviceExecutor,
    DevicePolicyError,
    LiveKitRpcDeviceExecutor,
    request_device_authorization,
    validate_device_request,
)
from memory.tools import MEMORY_TOOLS
from projects.tools import PROJECT_TOOLS
from tools import build_search_web_tool

logger = logging.getLogger("jarvis.tools")


async def execute_device_command(
    *,
    device: str,
    action: str,
    target: str | None = None,
    extra_args: dict[str, Any] | None = None,
    timeout_seconds: float = 8.0,
    approval_timeout_seconds: float = 60.0,
    lock: asyncio.Lock | None = None,
    store: DeviceAuthorizationStore | None = None,
    executor: DeviceExecutor | None = None,
) -> str:
    """Validate, authorize via one-shot confirmation, and execute a device action.

    Fails closed when validation, session resolution, authorization, or
    execution fails. Never allows arbitrary shell or command execution.
    """
    try:
        validated = validate_device_request(
            device=device,
            action=action,
            target=target,
            extra_args=extra_args,
        )
    except DevicePolicyError as exc:
        raise ToolError(str(exc)) from exc

    try:
        room = get_job_context().room
    except Exception as exc:
        logger.warning(
            "control_device called without an active room context", exc_info=True
        )
        raise ToolError("No device connection is currently available.") from exc

    approval_lock = lock if isinstance(lock, asyncio.Lock) else asyncio.Lock()
    auth_store = (
        store
        if isinstance(store, DeviceAuthorizationStore)
        else DeviceAuthorizationStore()
    )

    try:
        authorization = await request_device_authorization(
            room=room,
            request=validated,
            lock=approval_lock,
            store=auth_store,
            timeout_seconds=approval_timeout_seconds,
        )
    except DeviceAuthorizationError as exc:
        raise ToolError(str(exc)) from exc

    device_executor = executor or LiveKitRpcDeviceExecutor(room)
    result = await device_executor.execute(
        validated,
        authorization,
        timeout_seconds=timeout_seconds,
    )
    if result.status == "ok":
        return f"{result.participant_identity}: {result.message}"
    if result.status == "unsupported":
        return f"{result.participant_identity}: unsupported ({result.message})"
    raise ToolError(
        f"{result.participant_identity}: {result.status} ({result.message})"
    )


def build_control_device_tool(
    *,
    enabled: bool = True,
    timeout_seconds: float = 8.0,
    approval_timeout_seconds: float = 60.0,
):
    """Build the ``control_device`` tool bound to M7 authorization & timeouts."""

    @function_tool()
    async def control_device(
        context: RunContext[Any],
        device: str,
        action: str,
        target: str | None = None,
    ) -> str:
        """Request an allowlisted, user-confirmed action on the connected web client.

        Only "open_link", "send_link", and "copy_text" are allowed. Every call
        requires explicit approval in the connected Jarvis web UI; spoken
        agreement alone is never authorization. Arbitrary shell or terminal
        commands are strictly forbidden.

        Args:
            device: Target device label. Must be "phone", "laptop", or "both".
            action: Allowlisted action: "open_link", "send_link", or "copy_text".
            target: Validated http/https URL (for open_link/send_link) or bounded plain text (for copy_text).
        """
        if not enabled:
            raise ToolError("Device control is disabled for this session.")

        userdata = getattr(context, "userdata", None)
        lock = getattr(userdata, "device_approval_lock", None)
        store = getattr(userdata, "device_auth_store", None)
        if not isinstance(lock, asyncio.Lock) or not isinstance(
            store, DeviceAuthorizationStore
        ):
            raise ToolError("Device control requires the Jarvis web confirmation UI.")

        context.disallow_interruptions()
        return await execute_device_command(
            device=device,
            action=action,
            target=target,
            timeout_seconds=timeout_seconds,
            approval_timeout_seconds=approval_timeout_seconds,
            lock=lock,
            store=store,
        )

    return control_device


def build_tools(config: JarvisConfig) -> list[Any]:
    """Assemble the complete, ordered list of tools for a Jarvis session."""
    search_tool = build_search_web_tool(
        max_results=config.agent.search_max_results,
        timeout_seconds=config.agent.search_timeout_seconds,
    )
    device_tool = build_control_device_tool(
        enabled=config.devices.enabled,
        timeout_seconds=config.devices.execution_timeout_seconds,
        approval_timeout_seconds=config.devices.approval_timeout_seconds,
    )
    tools: list[Any] = [search_tool, *READ_TOOLS, *ACT_TOOLS, device_tool]
    if config.memory.enabled:
        tools.extend(MEMORY_TOOLS)
    if config.projects.enabled:
        tools.extend(PROJECT_TOOLS)
    return tools


__all__ = [
    "ALLOWED_DEVICES",
    "ALLOWED_DEVICE_ACTIONS",
    "DEVICE_APPROVAL_RPC",
    "DEVICE_RPC_METHOD",
    "build_control_device_tool",
    "build_tools",
    "execute_device_command",
]
