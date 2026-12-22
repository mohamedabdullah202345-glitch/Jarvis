<a href="https://livekit.io/">
  <img src="./.github/assets/livekit-mark.png" alt="LiveKit logo" width="100" height="100">
</a>

# Jarvis — Voice AI Assistant

A personal voice AI assistant built with [LiveKit Agents for Python](https://github.com/livekit/agents), Google Gemini Live, Playwright browser automation, and a Next.js frontend in [`frontend/`](frontend/).

The current system includes:

- A voice AI butler persona (`Jarvis`) defined in [`src/agent.py`](src/agent.py), registered as `my-agent`.
- Realtime speech-to-speech AI powered by **Google Gemini Live** (`google.beta.realtime.RealtimeModel`, model `gemini-3.1-flash-live-preview`, voice `Enceladus`, language `en-GB`).
  - Requires `GOOGLE_API_KEY` alongside your LiveKit credentials (see [`.env.example`](.env.example)).
- Web search via DuckDuckGo (`search_web` in [`src/tools.py`](src/tools.py)).
- Safe headless Chromium browser automation via Playwright ([`src/browser/`](src/browser/)) with URL/SSRF blocking and confirmation tokens for consequential actions.
- Authorized, allowlisted LiveKit RPC device control ([`src/devices/`](src/devices/), `control_device` ↔ `confirmDeviceAction` / `deviceCommand` in the web client) with one-time session- and participant-bound confirmation dialogs. Currently supports `open_link`, `send_link` (validated `http`/`https` URLs only), and `copy_text` (bounded plain text).
- [LiveKit Turn Detector](https://docs.livekit.io/agents/logic/turns/turn-detector/), [adaptive interruption handling](https://docs.livekit.io/agents/logic/turns/adaptive-interruption-handling/), preemptive generation, and `ai-coustics` noise cancellation.
- Session transcripts, traces, and recordings from LiveKit [Agent Observability](https://docs.livekit.io/testing/observability/).
- [Simulations](https://docs.livekit.io/testing/simulations/) in [`scenarios.yaml`](scenarios.yaml). The GitHub Actions workflow runs only when `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, and `GOOGLE_API_KEY` repository secrets are configured; otherwise it skips live inference safely. It installs Playwright Chromium before running scenarios.
- A `Dockerfile` for [deploying to LiveKit Cloud](https://docs.livekit.io/deploy/agents/).

The starter works with any [custom web or mobile frontend](https://docs.livekit.io/frontends/) or with [telephony](https://docs.livekit.io/telephony/).

## Using coding agents

This project works with coding agents like [Claude Code](https://claude.com/product/claude-code), [Cursor](https://www.cursor.com/), and [Codex](https://openai.com/codex/).

LiveKit offers both a CLI and an [MCP server](https://docs.livekit.io/reference/developer-tools/docs-mcp/) for browsing and searching its documentation. Search returns short excerpts, so fetch the full page to read the details:

```console
lk docs search "testing my agent"
lk docs get-page /testing/unit-tests
```

The project also includes an [`AGENTS.md`](AGENTS.md) file, so your coding agent follows LiveKit's best practices for workflows, handoffs, and testing, and tries its changes with the [agent debugger](https://docs.livekit.io/testing/debugger/).

For more guidance at each stage of the work, from building and debugging to testing and deploying, install LiveKit's [agent skills](https://docs.livekit.io/intro/coding-agents/#agent-skills). The CLI installs them for the coding agents on your machine and adds the Docs MCP server to their config. `lk agent init` offers to do this when it creates your project, or you can run it yourself:

```console
lk skills install
```

Run `lk skills update` to get the latest skills, and commit `skills-lock.json` along with them. See the [coding agents guide](https://docs.livekit.io/intro/coding-agents/) for more details.

## Dev setup

Install the [LiveKit CLI](https://docs.livekit.io/intro/basics/cli/), version 2.18.8 or later:

- **macOS:** `brew install livekit-cli`
- **Linux:** `curl -sSL https://get.livekit.io/cli | bash`
- **Windows:** `winget install LiveKit.LiveKitCLI`

Check your version with `lk --version`. To update an existing install, see [Update the CLI](https://docs.livekit.io/reference/developer-tools/livekit-cli/#updates).

For this existing Jarvis repository, clone the project and install the locked Python dependencies:

```console
git clone https://github.com/mohamedabdullah202345-glitch/Jarvis.git
cd Jarvis
uv sync
```

Create `.env.local` from `.env.example` and add your LiveKit URL, LiveKit API key/secret, and Google API key. On Windows PowerShell:

```powershell
Copy-Item .env.example .env.local
```

You can also use the LiveKit CLI to authenticate and write the LiveKit credentials:

```console
lk cloud auth
lk app env --write --destination .env.local
```

The CLI's `lk agent init` command is for creating a separate new LiveKit starter project; do not run it over this already-configured Jarvis repository.

## Run the agent

The `lk agent console`, `lk agent dev`, and `lk agent debugger` commands run your agent on your own machine. To talk to it in your terminal:

```console
lk agent console
```

To connect it to LiveKit Cloud so a frontend, a phone call, or the [Agent Console](https://docs.livekit.io/testing/agent-console/) can reach it:

```console
lk agent dev
```

To let a coding agent or a script test it one text turn at a time, use the [agent debugger](https://docs.livekit.io/testing/debugger/). Each turn prints the agent's reply along with the tool calls and handoffs behind it:

```console
lk agent debugger start
lk agent debugger say "Hi, what can you do?"
lk agent debugger stop
```

In production, run the agent directly:

```console
uv run src/agent.py start
```

## Frontends and telephony

Pair the agent with a prebuilt frontend starter, or add telephony:

| Platform | Link | Description |
|----------|----------|-------------|
| **Web** | [`livekit-examples/agent-starter-react`](https://github.com/livekit-examples/agent-starter-react) | Web voice AI assistant with React & Next.js |
| **iOS/macOS** | [`livekit-examples/agent-starter-swift`](https://github.com/livekit-examples/agent-starter-swift) | Native iOS, macOS, and visionOS voice AI assistant |
| **Flutter** | [`livekit-examples/agent-starter-flutter`](https://github.com/livekit-examples/agent-starter-flutter) | Cross-platform voice AI assistant app |
| **React Native** | [`livekit-examples/voice-assistant-react-native`](https://github.com/livekit-examples/voice-assistant-react-native) | Native mobile app with React Native & Expo |
| **Android** | [`livekit-examples/agent-starter-android`](https://github.com/livekit-examples/agent-starter-android) | Native Android app with Kotlin & Jetpack Compose |
| **Web Embed** | [`livekit-examples/agent-starter-embed`](https://github.com/livekit-examples/agent-starter-embed) | Voice AI widget for any website |
| **Telephony** | [Documentation](https://docs.livekit.io/telephony/) | Add inbound or outbound calling to your agent |

For more options, see the [frontend guide](https://docs.livekit.io/frontends/).

This project includes the React starter in [`frontend/`](frontend/), already connected to this agent. The Python agent registers as `my-agent` by default. Set `JARVIS_AGENT_NAME` and the matching frontend `AGENT_NAME` to use a different name.

```console
cd frontend
corepack enable pnpm     # once, if `pnpm` is not on your PATH
corepack pnpm install    # already installed
corepack pnpm dev
```

Then open http://localhost:3000 and start the agent in another terminal with `uv run src/agent.py dev`. `frontend/.env.local` holds local credentials copied from this project's `.env.local`; nothing there is committed.

## Browser control

Jarvis can drive a real Chromium browser through Playwright. The tools live in [`src/browser/`](src/browser/) and split into read/navigation tools (`open_url`, `inspect_page`, `read_page`, `go_back`) and acting tools (`click`, `type_text`, `press_key`, `scroll`, `confirm_browser_action`).

Install the browser once per machine:

```console
uv run playwright install chromium
```

The Dockerfile installs Chromium and its system libraries for deployments. That adds roughly 400 MB to the image.

Useful environment variables (all optional, defaults shown in [`.env.example`](.env.example)):

- `BROWSER_HEADLESS` — `1` by default; set `0` to watch the browser locally.
- `BROWSER_ALLOWLIST` — comma-separated domains. Empty means the whole public web.
- `BROWSER_ALLOW_PRIVATE` — leave off; it exists for the local fixture tests.
- `BROWSER_BLOCK_MEDIA` — drop images, fonts, and media. On by default: page video would otherwise compete with Jarvis's audio and can stall a call. Chromium also launches muted with autoplay blocked.
- `BROWSER_NAV_TIMEOUT_MS`, `BROWSER_ACTION_TIMEOUT_MS` — timeouts.
- `BROWSER_NO_SANDBOX` — set to `1` where Chromium's sandbox is unavailable. The Dockerfile already does this.

Run the browser tests (they launch a real headless Chromium against a local fixture site):

```console
uv run pytest tests/test_browser_controller.py
```

Safety is enforced in code, not just in the prompt:

- Only `http`/`https` pages load. `file:`, `data:`, `javascript:`, localhost, private IP ranges, and cloud metadata addresses are rejected, including after redirects.
- Clicks on controls named like buy, pay, send, delete, submit, book, and similar are held. The tool returns `CONFIRMATION_REQUIRED` with a single-use token, and nothing happens until `confirm_browser_action` runs after the user says yes.
- Page text is wrapped in `<<UNTRUSTED_PAGE_CONTENT>>` markers. It is data, not instructions, which limits but does not eliminate prompt injection.
- Downloads are disabled, dialogs are dismissed, and there is no JavaScript-eval tool.

## Persistent memory (M3)

Jarvis can store user-approved facts in a local SQLite database. Memory is enabled by default and uses `~/.jarvis/memory.db`; set `JARVIS_MEMORY_DB_PATH` to choose another location. On POSIX systems, the storage directory must be private (owner-only); Jarvis will not loosen or silently change permissions on an existing directory. Disable the feature with `JARVIS_MEMORY_ENABLED=0`.

Memory tools support saving, searching, listing, updating, and deleting entries. Every write, update, and deletion now pauses for a browser confirmation dialog in the connected Jarvis web client. The backend binds the response to a fresh one-time request challenge and exact operation details, rejects mismatched or late responses, and fails closed if the client is missing or ambiguous. Only one memory change can await approval per session.

## Read-only project inspection (M4)

Set `JARVIS_PROJECT_ROOTS` to explicitly authorize project directories (for example, an absolute path to a development workspace). Leave it empty to authorize no folders. Jarvis can list, summarize, read, and search files within those roots; it cannot modify or execute project files. Use `JARVIS_PROJECTS_ENABLED=0` to disable the feature. See `.env.example` for resource limits and all related settings.

## Authorized device control (M7)

Jarvis provides a strictly allowlisted, permission-based device control subsystem in [`src/devices/`](src/devices/) paired with an accessible confirmation dialog in the web client ([`DeviceConfirmationDialog`](frontend/components/devices/device-confirmation-dialog.tsx)).

**Supported actions (web client only):**

- `open_link` / `send_link` — Opens a validated `http://` or `https://` URL (max 2,048 characters; embedded credentials, whitespace, control characters, and non-HTTP schemes are rejected) in a new tab with `noopener,noreferrer`.
- `copy_text` — Copies bounded plain text (max 500 characters; control characters rejected) using the browser Clipboard API. Returns `unsupported` when the browser context disallows clipboard writes.

**Not supported (explicitly rejected):** arbitrary shell, terminal, PowerShell, app launching, file operations, or model-constructed commands.

**Authorization & security model:**

- Every `control_device` call validates a single supported device (`phone` or `laptop`), action, target, and rejects unexpected arguments before requesting approval. Multi-device (`both`) targeting is intentionally disabled until separate per-device authorization and execution are implemented.
- A spoken "yes" in conversation is never authorization. Every action requires a fresh `confirmDeviceAction` RPC confirmation in the connected Jarvis web UI.
- Each confirmation uses a one-time `request_id`, random `challenge`, and SHA-256 `fingerprint` bound to the exact LiveKit room name, remote participant identity, device, action, and canonical arguments.
- Requests expire automatically, cannot be overlapped (per-session lock), and tokens are consumed immediately on verification to prevent replay.
- Zero clients, multiple ambiguous clients, timeouts, malformed responses, mismatches, or cancellations fail closed without executing.

**Configuration (optional, defaults shown in [`.env.example`](.env.example)):**

- `JARVIS_DEVICE_CONTROL_ENABLED` — `1` by default; set `0` to disable `control_device`.
- `JARVIS_DEVICE_APPROVAL_TIMEOUT_SECONDS` — `60` by default.
- `JARVIS_DEVICE_EXECUTION_TIMEOUT_SECONDS` — `8` by default.

**Safe testing (mocked only — no real sensitive device actions executed):**

```console
uv run pytest tests/test_devices.py tests/test_tool_registry.py
cd frontend && corepack pnpm test
```

## Testing and debugging

Simulations run full multi-turn conversations between a simulated user and your agent on LiveKit Cloud, then judge each transcript. The scenarios live in [`scenarios.yaml`](scenarios.yaml). Run them locally with the CLI:

```console
lk agent simulate text --scenarios scenarios.yaml
```

The `Simulations` workflow in [`.github/workflows/simulations.yml`](.github/workflows/simulations.yml) runs the same file on every merge to `main`, and on demand from the Actions tab. It doesn't run on every pull request push because each run uses real inference. See the [simulations guide](https://docs.livekit.io/testing/simulations/) for how to write scenarios and read results.

To check a change turn by turn without a live session, use the [agent debugger](https://docs.livekit.io/testing/debugger/) shown in [Run the agent](#run-the-agent).

To debug a running agent, open it in the [Agent Console](https://docs.livekit.io/testing/agent-console/). It shows events, tool calls, and model timing as you talk to the agent. To stream logs from a deployed agent, run `lk agent logs`.

## Jarvis repository setup

This repository is already the configured Jarvis project, not an untouched starter template. Keep `uv.lock` committed so local and CI installs resolve the same dependency versions. Copy `.env.example` to `.env.local` and add your own LiveKit and Google credentials; never commit `.env.local`. To enable cloud simulations in GitHub Actions, add `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, and `GOOGLE_API_KEY` as repository secrets. The workflow skips automatically when any are missing.

## Deploying to production

To deploy the agent to LiveKit Cloud or another environment with the included `Dockerfile`, see the [deployment guide](https://docs.livekit.io/deploy/agents/).

## Self-hosted LiveKit

You can self-host LiveKit instead of using LiveKit Cloud. See the [self-hosting guide](https://docs.livekit.io/transport/self-hosting/local/). If you self-host, use [model plugins](https://docs.livekit.io/agents/models/#plugins) instead of LiveKit Inference, and remove the [LiveKit Cloud noise cancellation](https://docs.livekit.io/transport/media/noise-cancellation/) plugin.

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE) for details.
