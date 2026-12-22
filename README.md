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
- Basic LiveKit RPC device command routing (`control_device` ↔ `deviceCommand` in the web client; currently opens validated `http`/`https` links only).
- [LiveKit Turn Detector](https://docs.livekit.io/agents/logic/turns/turn-detector/), [adaptive interruption handling](https://docs.livekit.io/agents/logic/turns/adaptive-interruption-handling/), preemptive generation, and `ai-coustics` noise cancellation.
- Session transcripts, traces, and recordings from LiveKit [Agent Observability](https://docs.livekit.io/testing/observability/).
- [Simulations](https://docs.livekit.io/testing/simulations/) in [`scenarios.yaml`](scenarios.yaml). *(Note: `.github/workflows/simulations.yml` still needs Playwright Chromium installation and `GOOGLE_API_KEY` secret configuration before browser/live scenarios can run in CI.)*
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

Then create a project from this template. The CLI clones the template and configures your environment:

```console
lk cloud auth
lk agent init my-agent --template agent-starter-python
```

<details>
<summary>Set up the project manually</summary>

Clone the repository and install dependencies into a virtual environment with [uv](https://docs.astral.sh/uv/):

```console
git clone https://github.com/livekit-examples/agent-starter-python.git
cd agent-starter-python
uv sync
```

Sign up for [LiveKit Cloud](https://cloud.livekit.io/), then copy `.env.example` to `.env.local` and fill it in. To have the CLI write your project's URL and API keys into the file instead, run:

```console
lk cloud auth
lk app env --write --destination .env.local
```

</details>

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

This project includes the React starter in [`frontend/`](frontend/), already connected to this agent. The Python agent registers as `my-agent`, and `frontend/.env.local` sets `AGENT_NAME=my-agent` so the app dispatches to it.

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

Memory tools support saving, searching, listing, updating, and deleting entries. The agent is instructed to ask for a separate affirmative user response before any write, update, or deletion. This approval is currently enforced by the conversational/tool policy; it is not yet backed by a separate trusted frontend confirmation control.

## Read-only project inspection (M4)

Set `JARVIS_PROJECT_ROOTS` to explicitly authorize project directories (for example, an absolute path to a development workspace). Leave it empty to authorize no folders. Jarvis can list, summarize, read, and search files within those roots; it cannot modify or execute project files. Use `JARVIS_PROJECTS_ENABLED=0` to disable the feature. See `.env.example` for resource limits and all related settings.

## Testing and debugging

Simulations run full multi-turn conversations between a simulated user and your agent on LiveKit Cloud, then judge each transcript. The scenarios live in [`scenarios.yaml`](scenarios.yaml). Run them locally with the CLI:

```console
lk agent simulate text --scenarios scenarios.yaml
```

The `Simulations` workflow in [`.github/workflows/simulations.yml`](.github/workflows/simulations.yml) runs the same file on every merge to `main`, and on demand from the Actions tab. It doesn't run on every pull request push because each run uses real inference. See the [simulations guide](https://docs.livekit.io/testing/simulations/) for how to write scenarios and read results.

To check a change turn by turn without a live session, use the [agent debugger](https://docs.livekit.io/testing/debugger/) shown in [Run the agent](#run-the-agent).

To debug a running agent, open it in the [Agent Console](https://docs.livekit.io/testing/agent-console/). It shows events, tool calls, and model timing as you talk to the agent. To stream logs from a deployed agent, run `lk agent logs`.

## Using this template for your own project

After you create your own project from this template:

- **Commit `uv.lock`.** The template doesn't track it, but your project should, for reproducible builds. If you deploy to LiveKit Cloud, commit `livekit.toml` too.
- **Add repository secrets.** Add `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` as [repository secrets](https://docs.github.com/en/actions/how-tos/writing-workflows/choosing-what-your-workflow-does/using-secrets-in-github-actions) so the simulations can run in CI.

## Deploying to production

To deploy the agent to LiveKit Cloud or another environment with the included `Dockerfile`, see the [deployment guide](https://docs.livekit.io/deploy/agents/).

## Self-hosted LiveKit

You can self-host LiveKit instead of using LiveKit Cloud. See the [self-hosting guide](https://docs.livekit.io/transport/self-hosting/local/). If you self-host, use [model plugins](https://docs.livekit.io/agents/models/#plugins) instead of LiveKit Inference, and remove the [LiveKit Cloud noise cancellation](https://docs.livekit.io/transport/media/noise-cancellation/) plugin.

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE) for details.
