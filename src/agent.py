import asyncio
import contextlib
import logging

from dotenv import load_dotenv
from livekit.agents import (
    Agent,
    AgentServer,
    AgentSession,
    JobContext,
    TurnHandlingOptions,
    cli,
    inference,
    room_io,
)
from livekit.plugins import ai_coustics, google

from browser.controller import BrowserController
from config import AgentConfig, JarvisConfig, missing_required_env_vars
from context import JarvisUserData, create_session_userdata
from memory import MemoryStoreError, SQLiteMemoryStore
from persona import STARTUP_GREETING_INSTRUCTIONS, build_instructions
from projects import ProjectLimits, ProjectManager
from tool_registry import build_tools

logger = logging.getLogger("agent")

load_dotenv(".env.local")


def _configure_logging(level_name: str) -> None:
    level = getattr(logging, level_name.upper(), logging.INFO)
    logging.getLogger("agent").setLevel(level)
    logging.getLogger("jarvis").setLevel(level)


def _log_prewarm_done(task: asyncio.Task[None]) -> None:
    if task.cancelled():
        logger.debug("browser prewarm cancelled: %s", task.get_name())
        return
    exc = task.exception()
    if exc is not None:
        logger.warning(
            "browser prewarm ended with unexpected error: %s",
            task.get_name(),
            exc_info=exc,
        )
        return
    logger.debug("browser prewarm finished: %s", task.get_name())


def _create_memory_store(config: JarvisConfig) -> SQLiteMemoryStore | None:
    if not config.memory.enabled:
        return None
    try:
        return SQLiteMemoryStore(
            config.memory.db_path,
            max_content_chars=config.memory.max_content_chars,
            context_max_items=config.memory.context_max_items,
        )
    except MemoryStoreError:
        logger.warning("persistent memory failed to initialize", exc_info=True)
        return None


def _create_project_manager(config: JarvisConfig) -> ProjectManager | None:
    if not config.projects.enabled:
        return None
    limits = ProjectLimits(
        max_files_listed=config.projects.max_files_listed,
        max_file_bytes=config.projects.max_file_bytes,
        max_read_lines=config.projects.max_read_lines,
        max_search_matches=config.projects.max_search_matches,
        max_search_files_scanned=config.projects.max_search_files_scanned,
        max_summary_files=config.projects.max_summary_files,
    )
    return ProjectManager(roots=config.projects.roots, limits=limits)


class Assistant(Agent):
    def __init__(
        self,
        config: JarvisConfig | None = None,
        *,
        extra_context: str | None = None,
    ) -> None:
        cfg = config or JarvisConfig.from_env()
        self.config = cfg
        super().__init__(
            llm=google.beta.realtime.RealtimeModel(
                model=cfg.model.model,
                voice=cfg.model.voice,
                language=cfg.model.language,
            ),
            tools=build_tools(cfg),
            instructions=build_instructions(extra_context=extra_context),
        )


server = AgentServer()


@server.rtc_session(agent_name=AgentConfig.from_env().name)
async def my_agent(ctx: JobContext):
    config = JarvisConfig.from_env()
    _configure_logging(config.agent.log_level)

    missing = missing_required_env_vars()
    if missing:
        logger.warning("Missing required environment variables: %s", ", ".join(missing))

    ctx.log_context_fields = {
        "room": ctx.room.name,
    }

    # One Playwright browser per voice session. Register cleanup callbacks so
    # prewarm is cancelled BEFORE aclose() waits on the browser lock.
    browser = BrowserController(settings=config.browser)
    prewarm_task = asyncio.create_task(
        browser.prewarm(timeout=config.agent.prewarm_timeout_seconds),
        name="browser-prewarm",
    )
    prewarm_task.add_done_callback(_log_prewarm_done)

    async def _cancel_prewarm() -> None:
        if not prewarm_task.done():
            prewarm_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await prewarm_task

    ctx.add_shutdown_callback(_cancel_prewarm)
    ctx.add_shutdown_callback(browser.aclose)

    # M3: Persistent SQLite memory (implements MemoryProvider).
    memory = _create_memory_store(config)
    if memory is not None:
        ctx.add_shutdown_callback(memory.aclose)

    extra_context: str | None = None
    if memory is not None:
        try:
            extra_context = await memory.get_context()
        except Exception:
            logger.warning("memory context lookup failed", exc_info=True)

    # M4: Read-only project understanding over explicitly authorized roots.
    projects = _create_project_manager(config)

    session = AgentSession[JarvisUserData](
        userdata=create_session_userdata(
            browser=browser,
            config=config,
            memory=memory,
            projects=projects,
        ),
        # Browsing and project inspection are naturally multi-step.
        max_tool_steps=config.agent.max_tool_steps,
        turn_handling=TurnHandlingOptions(
            turn_detection=inference.TurnDetector(),
            interruption={"mode": "adaptive"},
            preemptive_generation={"enabled": True},
        ),
    )

    await session.start(
        agent=Assistant(config=config, extra_context=extra_context),
        room=ctx.room,
        room_options=room_io.RoomOptions(
            video_input=True,
            audio_input=room_io.AudioInputOptions(
                noise_cancellation=ai_coustics.audio_enhancement(
                    model=ai_coustics.EnhancerModel.QUAIL_VF_S
                ),
            ),
        ),
    )

    await ctx.connect()

    # Speak first: greet the user in character before they say anything.
    try:
        await session.generate_reply(instructions=STARTUP_GREETING_INSTRUCTIONS)
    except Exception:
        logger.warning("startup greeting failed", exc_info=True)


if __name__ == "__main__":
    cli.run_app(server)
