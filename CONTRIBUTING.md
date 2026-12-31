# Contributing to RoStudio-AI

Thanks for your interest in contributing to RoStudio-AI! This project is an AI
agent bridge for Roblox Studio. We welcome bug reports, feature requests, new
provider adapters, documentation improvements, and code contributions.

## Getting started

```bash
# Clone the repo
git clone https://github.com/rostudio-ai/rostudio-ai.git
cd rostudio-ai

# Install dependencies
pnpm install

# Run the bridge and UI in dev mode
pnpm dev
```

## Project layout

```
/apps/ui          React + Vite + Tailwind desktop/web UI
/apps/bridge      Node.js + TypeScript + Fastify + ws bridge server
/plugin           Roblox Studio plugin (Luau / Rojo project)
/packages/providers   LLM provider registry + adapters
/packages/tools   Roblox tool registry (Zod schemas)
/docs             Protocol and integration docs
/.github/workflows CI/CD
```

## How to contribute

1. **Fork** the repository and create a feature branch from `main`.
2. **Add a provider** — the fastest way to contribute is adding a new entry to
   `packages/providers/src/providers.json`. If the provider uses an
   OpenAI-compatible API, no code change is needed — just add a registry entry.
   For non-OpenAI-compatible APIs, add a dedicated adapter under
   `packages/providers/src/adapters/` and wire it into the factory.
3. **Write tests** — provider adapters use mocked HTTP, tool schemas use Zod
   validation, and the agent loop is tested with a fake LLM.
4. **Run checks** — `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`.
5. **Open a pull request** — describe the change, link the issue, and note any
   provider endpoint references you verified against official docs.

## Provider contributions

When adding a provider, verify its current endpoints and auth scheme from the
official documentation before coding. Do not guess. Add the entry to
`providers.json` with:
- `id`, `displayName`, `authType`, `adapter`, `baseUrl`
- `modelsEndpoint`, `chatEndpoint`, `keyEnv`, `logo`
- `capabilities` (supportsTools, supportsVision, supportsReasoning, supportsStreaming)
- `defaultModel`, `contextWindow`, `pricingUrl`, `docsUrl`
- `models` (static known models) and `notes`

## Code style

- TypeScript strict mode throughout.
- Prettier formatting (`pnpm format`).
- Zod schemas for all tool inputs.
- Never log or persist API keys in plaintext.

## License

MIT. By contributing you agree your contributions are licensed under MIT.
