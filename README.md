# AGwargon

**Agent Grind.** A local-first desktop agentic workspace: any provider, any model, any MCP server, 187 built-in tools, and a sculpted graphite interface with live WebGL ASCII effects.

AGwargon is an Electron app that puts a full autonomous agent loop on your own machine. You bring a key (or a local endpoint), pick a model, and the agent plans, calls real tools, reads the results and finishes the job — with every chat saved to disk the moment it changes.

---

## Highlights

- **Any provider, any model.** 20 preset providers (OpenAI, Anthropic, Google, OpenRouter, Groq, Mistral, DeepSeek, xAI, Cerebras, Together, Fireworks, Perplexity, Ollama, LM Studio, llama.cpp, vLLM and more) plus a custom provider wizard for any OpenAI-compatible, Anthropic, or Google-shaped endpoint — including proxy base URLs, custom headers and extra body fields.
- **Model discovery.** Fetch the model list from a provider with one click, or paste model ids by hand. Context windows, tool support and reasoning styles are detected where possible.
- **Logos that actually resolve.** Providers, individual models and MCP servers all get an icon. The resolver understands model families (GPT, Claude, Gemini, DeepSeek, Llama, Qwen and more), maps router providers such as Literouter, chains Simple Icons, unavatar, Google, DuckDuckGo and Clearbit, then falls back to a deterministic graphite monogram. Icons are cached on disk and can be refreshed per provider.
- **MCP, first class.** Paste a URL, a shell command or a full MCP JSON config and AGwargon sets it up. Import `mcpServers` files, add HTTP auth headers, test with save-and-connect, see live status and browse discovered tools. One-click presets (Roblox Studio, Figma, filesystem, memory, GitHub, Playwright, Postgres, Slack, Notion and more) add and connect without editing JSON.
- **187 tools.** Files, shell, code, archives, documents, data, media, browser automation, web search, virtual desktops and the agent's own planning tools. Every tool is available to every model through a single schema layer.
- **Search providers.** Red AI Search EU ships as a preset, alongside Brave, Tavily, Serper, Exa, DuckDuckGo, SearXNG, Google CSE and Perplexity. Models that search on their own can skip it.
- **SUPER ULTRA AI THING.** A multi-pass overdrive mode: plan, execute, critique, verify, repair — with more steps, more effort and a relentless self-checking loop.
- **Thought levels.** Instant, Low, Medium, High, Ultra and Super, each with its own colour, token budget and reasoning behaviour. The composer dropdown is the level picker.
- **Live thinking.** Streaming reasoning, tool calls with arguments and results, durations, errors and a step-by-step activity panel.
- **Cooldown aware.** Providers with a 7 second (or any) cooldown are respected: the app pauses, shows a live countdown, then continues the same task automatically. A setting controls the default interval and how many times a rate-limited request may relax and retry.
- **Instant persistence.** Chats, settings and secrets are written locally as they change. No account, no cloud, no telemetry.
- **Built for long sessions.** Export any chat as Markdown, jump to session search with Ctrl/Cmd+K, bulk-enable or disable whole tool categories, and let ambient WebGL totems keep empty states alive.

---

## Install (Windows)

1. Download the newest `AGwargon-Setup-*.exe` from the [latest release](../../releases/latest).
2. Run it. The installer is per-user friendly and lets you choose the install directory.
3. Launch **AGwargon**, open **Settings → Providers**, pick a preset, paste your API key and press **Apply**.

Windows SmartScreen may warn about an unsigned build — choose *More info → Run anyway*.

### Build from source

```bash
git clone https://github.com/<owner>/agwargon.git
cd agwargon
npm install
npm run dev          # Vite + Electron with hot reload
npm test             # unit tests
npm run typecheck
npm run build        # renderer + main bundles
npm run dist:win     # Windows NSIS installer into release/
```

Requires Node 20+. Cross-building the Windows installer from Linux works without Wine.

---

## First run

1. **Add a provider.** Settings → Providers → *Add provider*. Choose a preset or build a custom one. Paste the key; it is stored in an encrypted local vault, never in the settings file.
2. **Pick models.** Use *Fetch models* to pull the provider's list, or add ids manually and set context windows.
3. **Activate.** Set the provider and model as active, then close settings.
4. **Ask for something real.** The agent will plan, call tools, show you every step and report back.

Optional: connect MCP servers (Settings → MCP), add a search provider (Settings → Search), and tune tools and approvals (Settings → Tools).

---

## Providers

Supported shapes:

| Kind | Used for |
| --- | --- |
| `openai` | OpenAI and OpenAI-compatible APIs (chat completions, SSE streaming, tool calls) |
| `anthropic` | Anthropic Messages API (content blocks, tool use, thinking) |
| `google` | Gemini generateContent (function calling, streaming) |
| `openai-compatible` | Any proxy, gateway, router or self-hosted server that speaks OpenAI |

Custom providers accept a base URL, an auth style (bearer header, `x-api-key`, query parameter or none), arbitrary extra headers, and extra JSON merged into the request body — enough for gateways that need routing hints.

Keys live in an encrypted vault under the app's user data directory. Provider entries in `settings.json` only store a reference.

---

## MCP

- **stdio**: a command plus arguments and environment variables, e.g. `npx -y @modelcontextprotocol/server-filesystem .`
- **HTTP**: a URL, with optional headers for hosted servers.

Servers can auto-start with the app. Tool names are namespaced per server, and MCP tools appear to the model alongside built-in tools. Live status and discovered tool lists are shown per server. The agent can also list, add, connect and disconnect servers itself with the MCP control tools, then call the exposed tools in the same turn.

### Roblox Studio

Roblox Studio can expose its own MCP server, which gives the agent the studio tree, script editing and play-test control.

1. In Studio, open **Assistant → ⋯ → Manage MCP Servers** and enable **Studio as MCP server**.
2. In AGwargon, open **Settings → MCP → Design & game studios** and press **Add & connect** on **Roblox Studio**.

On Windows the server is launched through `cmd.exe /c %LOCALAPPDATA%\Roblox\mcp.bat`; on macOS it is the Studio app binary. If Studio is not installed, the cross-platform **Roblox Studio Bridge** preset (`npx -y @chrrxs/robloxstudio-mcp`) works with the matching Studio plugin, and needs **Allow HTTP Requests** enabled in the experience. See the [Roblox MCP documentation](https://create.roblox.com/docs/studio/mcp).

### Figma

1. In the Figma desktop app, switch to Dev Mode with **Shift + D**, then open the right sidebar and enable **Enable desktop MCP server**.
2. In AGwargon, add **Figma (desktop)** from **Design & game studios**. It connects to `http://127.0.0.1:3845/mcp` with no token.

Two alternatives are included: **Figma (remote)** for the hosted `https://mcp.figma.com/mcp` endpoint, which authorises through your browser, and **Figma (API token)** for `figma-developer-mcp`, which asks for a personal access token and works without the desktop app. See the [Figma MCP documentation](https://developers.figma.com/docs/figma-mcp-server/).

---

## Tools

187 tools across these families:

- **Filesystem** — read, write, patch, list, search, move, copy, delete, stat, glob.
- **Shell and system** — run commands, inspect processes, environment, disks, clipboard, notifications, virtual desktops.
- **Code** — run scripts, format, lint, test, analyse repositories, apply diffs.
- **Archives** — create and inspect zip, tar and gzip; unpack complex nested archives safely.
- **Documents and data** — read and write docx, xlsx, pdf, csv, json, markdown; query datasets.
- **Media** — image metadata, resize, convert, OCR-style inspection.
- **Browser and web** — navigate, click, type, screenshot, extract text, fetch pages, search the web.
- **Agent** — plan, todo list, scratchpad, delegate, wait, finish.
- **MCP control** — list, add, connect and disconnect MCP servers, then inspect every tool they expose.

Approval modes let you allow everything, ask before shell/network/delete operations, or restrict to an allowlist. Tools can be disabled individually.

---

## SUPER ULTRA AI THING

Toggle **SUPER** in the composer. The agent runs a multi-pass loop instead of a single answer:

1. **Plan** — decompose the request and pick tools.
2. **Execute** — do the work step by step.
3. **Critique** — review its own output for gaps and mistakes.
4. **Verify** — run, read back or test what it produced.
5. **Repair** — fix what failed and repeat until it holds.

SUPER raises the step ceiling, reasoning budget and retry tolerance. It is slower on purpose and visibly shows each pass.

---

## What's new in 1.2.1

- **Roblox Studio tools actually act on your place.** Studio addresses a specific instance through a `studio_id`, and every tool fails without the right one, which made the agent look busy while nothing changed. AGwargon now resolves the live Studio instance before each call and fills in a missing or stale `studio_id`, so the first call lands instead of the fifth.
- **Clearer answer when Studio is not reachable.** If no Studio instance answers, the tool now says to open a place with the MCP server enabled instead of passing along a raw "unknown studio_id" error.
- **The Studio launcher is bypassed when it is broken.** Roblox's generated `mcp.bat` goes stale after Studio updates and fails outright when the Windows user name contains a space. AGwargon now launches `StudioMCP.exe` from the newest installed Studio version and only falls back to the batch file.
- **Tool steps no longer overwrite each other.** Repeated calls to the same tool used to share a label and fight over one status, so the step list looked like it kept changing. Each step is now tied to its call.

---

## What's new in 1.2.0

- **Roblox Studio and Figma connect in one click.** Settings → MCP now opens with a Design & game studios section holding ready-made servers for Roblox Studio, the Roblox Studio bridge, the Figma desktop server, the Figma remote server and the Figma API. Each card explains what to switch on inside the host app and links to the vendor's setup page, so the only work left is pressing Add & connect.
- **Presets respect your platform.** Windows-only and macOS-only servers are filtered out of the list instead of failing after you add them, and every preset now carries setup guidance.
- **Connect all.** A single button dials every enabled server that is not already connected, instead of clicking through them one at a time.
- **Disabled MCP servers no longer hand tools to the model.** Turning a server off disconnects it immediately and removes its tool schemas, where before its tools stayed callable until restart. Hosted tools also honour strict approval mode now.
- **The Appearance settings actually work.** Density, motion and code font size were exposed but ignored; they now apply live to the interface, including a compact layout and a reduced-motion mode.
- **Saving settings can no longer wipe a group.** Partial updates to tools, appearance or data now merge with what is stored, and a damaged settings file is repaired at boot instead of crashing the app.
- **Less scroll stutter while streaming.** The chat follows a streaming answer instantly instead of queueing a smooth animation on every token, and the duplicate scroll controller in each message is gone.
- **Smaller fixes.** Tool cards show their real state (running, done, failed, denied) with matching colours and labels, the workspace folder picker refreshes after you choose a folder, MCP imports understand `streamable-http` configs, the SUPER critique pass is no longer shown as a user message, missing design tokens are defined, and a dead hardware-acceleration statement was removed.

---

## What's new in 1.1.4

- **The workspace now exists on first run.** AGwargon creates its workspace folder automatically. Windows was reporting that missing folder as `spawn ... ENOENT`, which made shell, Node and Python all look broken when the real problem was the missing working directory.
- **Process errors are honest.** A tool that cannot start now fails with the real reason instead of appearing as a successful empty result. A bad working directory is named as such and is never blamed on a missing executable.
- **Windows shell and process lookup is robust.** PowerShell is resolved from the Windows system folder rather than relying on PATH, and process listing falls back to native `tasklist` instead of returning zero processes when PowerShell cannot answer.
- **The agent can manage MCP itself.** New tools list configured servers, add a stdio command or HTTP endpoint, connect or disconnect one, and return every tool it exposes. Newly connected MCP tools become available on the next step of the same turn.
- **MCP tool calls now resolve correctly.** Tool schemas use the server name while the invocation index used the internal id, so calling an exposed MCP tool could miss. Both now use the same name.
- **No more tool-breakage spirals.** The agent is instructed to read the exact error, adapt once, and stop investigating the environment after a second environment failure instead of narrating broken tools.

---

## What's new in 1.1.3

- **Chat now reads in the order it happened.** Each assistant turn keeps a real sequence of text, tool calls and results, so an action can never jump to the top or appear after the answer it produced.
- **Easy to tell where a turn stands.** A clear Working, Done, Failed or Stopped pill sits on the message, and finished tool runs end with a completion summary showing the action count and duration.
- **Clean paragraphs between steps.** Text from separate agent steps is no longer glued together, fixing run-on sentences such as joined words and missing breaks.
- **Updates install over a running app.** The setup now closes a running AGwargon before replacing files, so Windows no longer stops with "Error opening file for writing".

---

## What's new in 1.1.2

- **No more silent stops.** A reply that ends without any text or tool call is now treated as a provider failure: AGwargon nudges the model to continue, and if it stays empty it shows a clear error instead of quietly ending the turn.
- **Truncated answers are detected.** OpenAI-compatible and Gemini stop reasons are now read correctly, so an answer cut off by the output limit continues automatically instead of looking finished after a few words.
- **No lost tool calls at the end of a stream.** The final text and tool calls now travel back with the request result as well as through live events, so a late IPC event can no longer vanish while the listener closes. This was the likely cause of the agent appearing to start a step and then do nothing.
- Regression tests cover truncated responses and final-event recovery.

---

## What's new in 1.1.1

- **Pause and resume on rate limits.** A 429, 500, 502 or 503 no longer ends the run after a couple of retries. AGwargon now relaxes through the provider's cooldown, shows a live countdown in the composer, and resumes the exact same request with all previous context intact.
- **The cooldown setting now actually works.** The default cooldown applies whenever a model or provider does not define its own, so a 7-second limit is respected without extra configuration.
- **New controls in Settings → General → Cooldown & rate limits.** Turn automatic pause-and-resume on or off, set the default cooldown in milliseconds, and choose how many pauses one request may use.
- **Safer retries.** A request that has already streamed part of an answer is never retried, so a late provider error cannot duplicate text. Rate-limit codes delivered inside a stream are recognised too.

---

## What's new in 1.1.0

- **34 new utility tools (183 total):** safe math evaluation, statistics, percentage helpers, cipher and number-base conversion, HMAC and password generation, HTML/JSON/URL/CSV/regex escaping, text extraction and redaction, readability, line processing, table parsing, JSON flatten/unflatten/schema/sort/group/pick/NDJSON, duration and timezone maths and cron explanations.
- **A much stronger logo engine.** Model-level icons are inferred from model families, Literouter is recognised as a provider, custom models fall back to their provider's domain, and the resolver now chains more sources before generating a monogram. Providers have a refresh-icon action.
- **Faster MCP setup.** One input accepts a URL, a shell command or JSON. Full config import, HTTP headers, optional descriptions, Save & connect, and presets that add and connect in one click.
- **Quality of life.** Export chats as Markdown from the top bar, Ctrl/Cmd+K focuses session search, and tool categories have bulk enable/disable controls.
- **More animated UI.** Ambient WebGL totems now anchor the MCP and activity empty states, inheriting the sculpted graphite style.

---

## What's new in 1.0.1

- The boot sequence is now a full-screen morph loader with an opaque splash, live phase labels and progress, so the workspace no longer flashes behind it.
- The composer dropdown stays reachable inside an active chat: it flips above the dock, sits on a solid panel and never leaves the screen.
- The sculpted WebGL switch and avatar are mounted across settings, provider rows, tool toggles and message headers — with correct canvas sizing so nothing clips.
- Code blocks get a proper header bar with the language label and copy control.
- Model search, provider search and settings inputs are themed to the graphite palette.
- The titlebar brand label is gone; the window is just the window.
- Long answers are continued automatically instead of being cut off at the token limit.
- Assorted spacing, avatar, toggle and panel-alignment fixes across the app.

---

## Architecture

```
electron/            main process
  main.ts            window, lifecycle, IPC registration
  preload.ts         contextBridge API surface
  services/
    llm.ts           provider adapters, streaming, tool-call parsing, cooldown handling
    agent.ts         the agent loop, SUPER passes, approvals
    tools/           149 tool definitions by family
    mcp.ts           MCP client lifecycle and tool bridging
    search.ts        search provider adapters
    settings.ts      settings schema, migration, secret seeding
    chats.ts         chat persistence
    secrets.ts       encrypted local vault
    logos.ts         logo resolution (slug map, favicon, monogram)
shared/              types and presets shared by both processes
src/                 React renderer
  components/        titlebar, sidebar, composer, thread, panels, settings, overlays
  store/             zustand store with autosave
  lib/               api bridge, markdown, agent helpers
  styles/            design tokens and layout
vendor/              the WebGL component set (scoped IIFEs)
public/vendor/       runtime copies served to the renderer
tests/               vitest unit tests
```

Security posture: renderer runs with `contextIsolation`, no `nodeIntegration`, and a narrow preload API. Secrets never enter the renderer. Markdown is sanitised before rendering.

---

## Privacy

Everything stays on your machine: chats, settings, vault, workspaces and tool output. The only network traffic is what you ask for — model calls to your provider, search calls to your search provider, and any MCP servers you connect.

---

## License

MIT. See [LICENSE](LICENSE).
