"""Centralized tool registration and execution helpers for Jarvis."""

from __future__ import annotations

import json
import logging
from typing import Any

from livekit.agents import RunContext, function_tool, get_job_context
from livekit.agents.llm import ToolError

from browser.act_tools import ACT_TOOLS
from browser.read_tools import READ_TOOLS
from config import JarvisConfig
from memory.tools import MEMORY_TOOLS
from projects.tools import PROJECT_TOOLS
from tools import build_search_web_tool

logger = logging.getLogger("jarvis.tools")

ALLOWED_DEVICES = frozenset({"phone", "laptop", "both"})
DEVICE_RPC_METHOD = "deviceCommand"


async def execute_device_command(
    *,
    device: str,
    action: str,
    target: str | None = None,
    timeout_seconds: float = 8.0,
) -> str:
    """Validate and dispatch a ``deviceCommand`` RPC to connected participants."""
    normalized_device = (device or "").strip().lower()
    if normalized_device not in ALLOWED_DEVICES:
        allowed = ", ".join(sorted(ALLOWED_DEVICES))
        raise ToolError(f'Unknown device "{device}". Choose one of: {allowed}.')

    normalized_action = (action or "").strip().lower()
    if not normalized_action:
        raise ToolError("No device action was provided.")

    normalized_target = (
        target.strip() if isinstance(target, str) and target.strip() else None
    )

    try:
        room = get_job_context().room
    except Exception as exc:
        logger.warning(
            "control_device called without an active room context", exc_info=True
        )
        raise ToolError("No device connection is currently available.") from exc

    remote_participants = list(room.remote_participants.values())
    if not remote_participants:
        return "No device is currently connected."

    payload = json.dumps(
        {
            "device": normalized_device,
            "action": normalized_action,
            "target": normalized_target,
        }
    )

    results: list[str] = []
    for participant in remote_participants:
        identity = getattr(participant, "identity", "unknown")
        try:
            response = await room.local_participant.perform_rpc(
                destination_identity=identity,
                method=DEVICE_RPC_METHOD,
                payload=payload,
                response_timeout=timeout_seconds,
            )
            results.append(f"{identity}: {response}")
        except TimeoutError:
            logger.warning(
                "deviceCommand RPC timed out after %.1fs for %s",
                timeout_seconds,
                identity,
            )
            results.append(f"{identity}: timed out")
        except Exception as exc:
            logger.warning(
                "deviceCommand RPC failed for %s: %s",
                identity,
                exc,
                exc_info=True,
            )
            results.append(f"{identity}: failed ({type(exc).__name__}: {exc})")

    if not results:
        return "Could not reach any device."
    return " | ".join(results)


def build_control_device_tool(*, timeout_seconds: float = 8.0):
    """Build the ``control_device`` tool bound to the configured RPC timeout."""

    @function_tool()
    async def control_device(
        context: RunContext,
        device: str,
        action: str,
        target: str | None = None,
    ) -> str:
        """Send a command to control the user's phone or laptop.

        Args:
            device: Which device to control. Must be "phone", "laptop", or "both".
            action: What to do. Examples: "open_app", "open_folder", "open_program", "send_link", "open_link".
            target: The name of the app, folder, program, or the link/content to send.
        """
        return await execute_device_command(
            device=device,
            action=action,
            target=target,
            timeout_seconds=timeout_seconds,
        )

    return control_device


def build_tools(config: JarvisConfig) -> list[Any]:
    """Assemble the complete, ordered list of tools for a Jarvis session."""
    search_tool = build_search_web_tool(
        max_results=config.agent.search_max_results,
        timeout_seconds=config.agent.search_timeout_seconds,
    )
    device_tool = build_control_device_tool(
        timeout_seconds=config.agent.rpc_timeout_seconds,
    )
    tools: list[Any] = [search_tool, *READ_TOOLS, *ACT_TOOLS, device_tool]
    if config.memory.enabled:
        tools.extend(MEMORY_TOOLS)
    if config.projects.enabled:
        tools.extend(PROJECT_TOOLS)
    return tools


__all__ = [
    "ALLOWED_DEVICES",
    "DEVICE_RPC_METHOD",
    "build_control_device_tool",
    "build_tools",
    "execute_device_command",
]
