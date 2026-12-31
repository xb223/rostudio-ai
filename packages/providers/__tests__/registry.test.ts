import { describe, it, expect } from "vitest";
import {
  loadRegistry,
  getProvider,
  listProviders,
  createAdapter,
} from "../src/index";
import type { ProviderAdapter } from "../src/types";

describe("providers registry", () => {
  it("loads the declarative registry", () => {
    const reg = loadRegistry();
    expect(reg.version).toBe("1.0.0");
    expect(reg.providers.length).toBeGreaterThan(30);
  });

  it("exposes every required provider id", () => {
    const expected = [
      "openai", "anthropic", "gemini", "vertex-ai", "azure-openai", "bedrock",
      "cohere", "mistral", "deepseek", "xai", "groq", "together-ai", "perplexity",
      "fireworks-ai", "cerebras", "sambanova", "hyperbolic", "deepinfra", "novita",
      "nebius", "moonshot", "zhipu", "qwen", "minimax", "ernie", "doubao", "zero1",
      "ai21", "reka", "nvidia-nim", "huggingface", "replicate",
      "cloudflare-workers-ai", "github-models", "venice", "chutes",
      "openrouter", "litellm", "vercel-ai-gateway", "requesty", "portkey", "helicone",
      "ollama", "lm-studio", "llama-cpp-server", "vllm", "jan", "localai",
      "text-generation-webui", "custom-openai-compatible",
    ];
    const ids = listProviders().map((p) => p.id);
    for (const id of expected) {
      expect(ids).toContain(id);
    }
  });

  it("getProvider returns undefined for unknown ids", () => {
    expect(getProvider("nope")).toBeUndefined();
  });

  it("creates an adapter for every provider entry", () => {
    const reg = loadRegistry();
    for (const entry of reg.providers) {
      const adapter: ProviderAdapter = createAdapter(entry);
      expect(adapter.id).toBe(entry.id);
      expect(adapter.displayName).toBe(entry.displayName);
      expect(typeof adapter.listModels).toBe("function");
      expect(typeof adapter.chat).toBe("function");
      expect(typeof adapter.testKey).toBe("function");
    }
  });

  it("openai-compatible adapters carry registry capabilities", () => {
    const openai = getProvider("openai")!;
    const adapter = createAdapter(openai) as any;
    expect(adapter.capabilities.supportsTools).toBe(true);
    expect(adapter.capabilities.supportsVision).toBe(true);
    expect(adapter.baseUrl).toBe("https://api.openai.com/v1");
  });

  it("dedicated adapters are instantiated for special APIs", () => {
    const anthro = getProvider("anthropic")!;
    const a = createAdapter(anthro);
    expect(a.constructor.name).toBe("AnthropicAdapter");

    const gem = getProvider("gemini")!;
    const g = createAdapter(gem);
    expect(g.constructor.name).toBe("GeminiAdapter");

    const bed = getProvider("bedrock")!;
    const b = createAdapter(bed);
    expect(b.constructor.name).toBe("BedrockAdapter");
  });
});
