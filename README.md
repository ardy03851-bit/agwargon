# AGwargon

**Agent Grind.** A local-first desktop agentic workspace: any provider, any model, any MCP server, 149 built-in tools, and a sculpted graphite interface with live WebGL ASCII effects.

AGwargon is an Electron app that puts a full autonomous agent loop on your own machine. You bring a key (or a local endpoint), pick a model, and the agent plans, calls real tools, reads the results and finishes the job — with every chat saved to disk the moment it changes.

---

## Highlights

- **Any provider, any model.** 20 preset providers (OpenAI, Anthropic, Google, OpenRouter, Groq, Mistral, DeepSeek, xAI, Cerebras, Together, Fireworks, Perplexity, Ollama, LM Studio, llama.cpp, vLLM and more) plus a custom provider wizard for any OpenAI-compatible, Anthropic, or Google-shaped endpoint — including proxy base URLs, custom headers and extra body fields.
- **Model discovery.** Fetch the model list from a provider with one click, or paste model ids by hand. Context windows, tool support and reasoning styles are detected where possible.
- **Logos that actually resolve.** Every provider, search engine and MCP server gets an icon resolved from a bundled slug map, its domain favicon, or a generated monogram fallback.
- **MCP, first class.** Connect stdio or HTTP MCP servers, see live status, browse discovered tools and call them from the agent. Twelve one-click presets (filesystem, memory, GitHub, Playwright, Postgres, Slack, Notion and more).
- **149 tools.** Files, shell, code, archives, documents, data, media, browser automation, web search, virtual desktops and the agent's own planning tools. Every tool is available to every model through a single schema layer.
- **Search providers.** Red AI Search EU ships as a preset, alongside Brave, Tavily, Serper, Exa, DuckDuckGo, SearXNG, Google CSE and Perplexity. Models that search on their own can skip it.
- **SUPER ULTRA AI THING.** A multi-pass overdrive mode: plan, execute, critique, verify, repair — with more steps, more effort and a relentless self-checking loop.
- **Thought levels.** Instant, Low, Medium, High, Ultra and Super, each with its own colour, token budget and reasoning behaviour. The composer dropdown is the level picker.
- **Live thinking.** Streaming reasoning, tool calls with arguments and results, durations, errors and a step-by-step activity panel.
- **Cooldown aware.** Providers with a 7 second (or any) cooldown are respected: the app pauses, tells you, then lets the model continue the same task instead of failing.
- **Instant persistence.** Chats, settings and secrets are written locally as they change. No account, no cloud, no telemetry.

---

## Install (Windows)

1. Download `AGwargon-Setup-1.0.1.exe` from the [latest release](../../releases/latest).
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

Servers can auto-start with the app. Tool names are namespaced per server, and MCP tools appear to the model alongside built-in tools. Live status and discovered tool lists are shown per server.

---

## Tools

149 tools across these families:

- **Filesystem** — read, write, patch, list, search, move, copy, delete, stat, glob.
- **Shell and system** — run commands, inspect processes, environment, disks, clipboard, notifications, virtual desktops.
- **Code** — run scripts, format, lint, test, analyse repositories, apply diffs.
- **Archives** — create and inspect zip, tar and gzip; unpack complex nested archives safely.
- **Documents and data** — read and write docx, xlsx, pdf, csv, json, markdown; query datasets.
- **Media** — image metadata, resize, convert, OCR-style inspection.
- **Browser and web** — navigate, click, type, screenshot, extract text, fetch pages, search the web.
- **Agent** — plan, todo list, scratchpad, delegate, wait, finish.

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
