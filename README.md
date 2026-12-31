# RoStudio-AI

**AI agent connected to Roblox Studio.** Pick an LLM provider, enter your API key,
fetch models live, and chat with an agent that can read, edit, playtest, and
debug your Roblox game live — all from inside Studio.

![RoStudio-AI demo](docs/demo.gif)

## What it does

RoStudio-AI is a local bridge between an LLM and Roblox Studio. The agent can:

- **Read** the Explorer tree, instance properties, scripts, output logs, and selection.
- **Edit** instances and scripts (patch-based diffs, all undoable via ChangeHistoryService).
- **Playtest** — start/stop Play/Run/Play Here, server+client tests, capture client+server logs, inject Luau, take screenshots, read live game state.
- **Self-heal** — edit → playtest → read errors → fix → rerun, up to N iterations, then report a summary.

## Architecture

```
┌─────────────────┐     HTTP/WebSocket (localhost)     ┌──────────────────┐
│  Desktop UI     │ ◄─────────────────────────────────► │  Bridge Server   │
│  React + Vite   │                                     │  Node + Fastify  │
│  + Tailwind     │                                     │  + ws            │
└─────────────────┘                                     └────────┬─────────┘
                                                               │ Luau
                                                  ┌────────────▼────────────┐
                                                  │  Roblox Studio Plugin   │
                                                  │  (Luau / Rojo project)  │
                                                  └─────────────────────────┘
```

1. **Roblox Studio Plugin (Luau)** — runs inside Studio, talks to the bridge over
   HTTP long-polling or WebSocket on `127.0.0.1`.
2. **Local Bridge Server (Node.js + TypeScript, Fastify + ws)** — holds provider
   adapters, the agent loop, tool registry, and encrypted key storage.
3. **Desktop/Web UI (React + Vite + Tailwind)** — provider picker, API key input,
   model dropdown, chat panel, live action log, diff viewer.

## Providers

RoStudio-AI supports **50 providers** via a declarative `providers.json` registry.
OpenAI-compatible providers need no code change to add — just a registry entry.

**Dedicated adapters** (wire format differs from OpenAI):
OpenAI (reference), Anthropic, Gemini (AI Studio), Vertex AI, Azure OpenAI,
AWS Bedrock, Cohere, Hugging Face Inference, Replicate, Cloudflare Workers AI

**OpenAI-compatible** (generic adapter):
Mistral, DeepSeek, xAI (Grok), DeepInfra, Groq, Together AI, Perplexity,
Fireworks AI, Cerebras, SambaNova, Hyperbolic, Nebius, Novita, Moonshot (Kimi),
Zhipu (GLM), Alibaba Qwen (DashScope), MiniMax, Baidu ERNIE, ByteDance Doubao,
01.AI, AI21, Reka, NVIDIA NIM, Venice, Chutes, GitHub Models, Ollama, LM Studio,
llama.cpp server, vLLM, Jan, LocalAI, text-generation-webui,
Custom OpenAI-compatible endpoint

**Aggregators / gateways:**
OpenRouter, LiteLLM, Vercel AI Gateway, Requesty, Portkey, Helicone

**Local / self-hosted:**
Ollama, LM Studio, llama.cpp server, vLLM, Jan, LocalAI, text-generation-webui,
Custom OpenAI-compatible endpoint

## Quickstart

### Prerequisites
- Node.js ≥ 20
- pnpm (`npm install -g pnpm`)
- (Optional) Rojo CLI for building the `.rbxm` plugin: `npm install -g rojo`

### 1. Install

```bash
git clone https://github.com/xb223/rostudio-ai.git
cd rostudio-ai
pnpm install
```

### 2. Run

```bash
pnpm dev
```

This starts the bridge (`http://127.0.0.1:8765`) and the terminal CLI.

### 3. Install the Studio plugin

- **From source:** `cd plugin && pnpm run build` (requires Rojo) → `dist/RoStudioAI.rbxm`
- **Or use a release:** download `RoStudioAI.rbxm` from the Releases page and
  install it in Roblox Studio.

### 4. Use the terminal CLI

```
> /provider
Providers (50):
  1. OpenAI (openai) [tools, vision, reasoning]
  2. Anthropic (anthropic) [tools, vision]
  ...
> /provider 1
Provider: OpenAI
> /key my-key
API key for OpenAI: sk-...
Key valid — 6 models found.
Key saved as "my-key".
> /model
Models for OpenAI:
  1. gpt-4o [tools | vision | 128k ctx]
  ...
> /model 1
Model: gpt-4o
> Make a red part in Workspace and playtest it

RoStudio-AI: I'll create a red Part in Workspace...
  [tool] create_instance … [done]
  [tool] start_playtest … [done]
```

**Commands:**
- `/provider <name|#>` — pick an LLM provider
- `/key <label>` — save & test an API key
- `/model <name|#>` — pick a live model
- `/mode <ask|plan|agent>` — set agent behavior
- `/status` — show configuration
- `/help` — show commands
- `/exit` — quit

Anything typed without a leading `/` is sent as a chat message to the agent.
The agent automatically reads, edits, playtests, and debugs your Roblox game
through tool calls, streaming results live in your terminal.

## Security

- API keys are stored in the OS keychain (keytar) or an AES-256-GCM encrypted
  local file — never plaintext, never logged.
- Bridge binds to `127.0.0.1` only with a random per-session token.
- See [`SECURITY.md`](SECURITY.md) for full details.

## Project structure

```
/apps/cli          Terminal CLI (chatbot interface)
/apps/bridge       Fastify + ws bridge server (adapters, agent loop, tools)
/plugin            Roblox Studio plugin (Luau / Rojo)
/packages/providers   Provider registry + adapters
/packages/tools   Zod-based Roblox tool registry
/docs             Protocol documentation
/.github/workflows CI/CD
```

## Protocol

All plugin↔bridge communication is JSON-RPC 2.0 over WebSocket (preferred) or
HTTP long-polling. See [`docs/protocol.md`](docs/protocol.md) for the full
protocol and a JSON schema for every tool.

## Tests

```bash
pnpm test            # unit tests (providers, tools, agent loop)
pnpm typecheck       # TypeScript strict mode
pnpm lint            # linting
pnpm build           # build all packages
```

Provider adapters are tested with mocked HTTP; tool schemas use Zod validation;
the agent loop is tested with a fake LLM.

## CI

GitHub Actions runs lint, typecheck, tests, UI build, plugin (.rbxm) build, and
release artifacts on every push and PR.

## License

[MIT](LICENSE)

## Code of conduct

See [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md).

## FAQ

**Q: Which providers need dedicated adapters?**
A: Only Anthropic, Gemini, Vertex AI, Azure OpenAI, AWS Bedrock, Cohere,
Hugging Face Inference, Replicate, and Cloudflare Workers AI — because their
wire format differs from OpenAI. Everything else uses the generic
OpenAI-compatible adapter driven by `providers.json`.

**Q: Are my API keys safe?**
A: Yes. Keys live in your OS keychain or an AES-256 encrypted file, are never
logged, and are sent only to the provider you choose.

**Q: Can I use a local model?**
A: Yes — Ollama, LM Studio, llama.cpp, vLLM, Jan, LocalAI, and
text-generation-webui are all supported via their OpenAI-compatible endpoints.

**Q: Is everything undoable?**
A: Yes. Edits run inside Studio's ChangeHistoryService, and the agent takes
checkpoints before each edit. You can undo an entire agent run with one click.

**Q: How does self-healing work?**
A: After an edit, the agent playtests, captures output/errors, feeds them back
to the LLM, and retries — up to your configured iteration limit — then reports
a summary.
