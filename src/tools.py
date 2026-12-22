"""General web search for Jarvis, kept separate from browser control."""

from __future__ import annotations

import asyncio
import logging

from ddgs import DDGS
from livekit.agents import RunContext, function_tool
from livekit.agents.llm import ToolError

logger = logging.getLogger(__name__)

_MAX_RESULTS = 5
_TIMEOUT_SECONDS = 15.0


def _search(query: str, max_results: int = _MAX_RESULTS) -> list[dict[str, str]]:
    with DDGS() as ddgs:
        return list(ddgs.text(query, max_results=max_results))


async def _execute_search(
    query: str,
    *,
    max_results: int = _MAX_RESULTS,
    timeout_seconds: float = _TIMEOUT_SECONDS,
) -> str:
    cleaned = (query or "").strip()
    if not cleaned:
        raise ToolError("No search query was provided.")

    try:
        async with asyncio.timeout(timeout_seconds):
            results = await asyncio.to_thread(_search, cleaned, max_results)
    except TimeoutError as exc:
        logger.warning(
            "web search timed out after %.1fs for %r", timeout_seconds, cleaned
        )
        raise ToolError(
            "The web search took too long. Try again, or name a site to open."
        ) from exc
    except Exception as exc:
        logger.warning("web search failed for %r", cleaned, exc_info=True)
        raise ToolError(
            "The web search failed. Try again, or name a site to open."
        ) from exc

    if not results:
        return f'No results for "{cleaned}".'

    lines = [f'Results for "{cleaned}":']
    for index, result in enumerate(results, start=1):
        title = (result.get("title") or "Untitled").strip()
        href = (result.get("href") or "").strip()
        body = (result.get("body") or "").strip()
        lines.append(f"{index}. {title} - {href}")
        if body:
            lines.append(f"   {body[:240]}")

    logger.info("web search for %r returned %d results", cleaned, len(results))
    return "\n".join(lines)


def build_search_web_tool(
    *,
    max_results: int = _MAX_RESULTS,
    timeout_seconds: float = _TIMEOUT_SECONDS,
):
    """Build a ``search_web`` function tool bound to the given limits."""

    @function_tool
    async def search_web(context: RunContext, query: str) -> str:
        """Search the open internet and return result titles, links, and snippets.

        Use this only when no website, service, or domain is named. It does not open
        pages: pass a returned link to open_url when the user wants the page read or
        used. Results can be stale or wrong; mention uncertainty when they conflict.

        Args:
            query: Search terms, for example "current weather in London".
        """
        return await _execute_search(
            query,
            max_results=max_results,
            timeout_seconds=timeout_seconds,
        )

    return search_web


search_web = build_search_web_tool()

__all__ = ["build_search_web_tool", "search_web"]
