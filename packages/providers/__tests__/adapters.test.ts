import { describe, it, expect } from "vitest";
import { createAdapter, getProvider } from "../src/index";

describe("adapters instantiate from registry", () => {
  const dedicated = ["anthropic", "gemini", "bedrock", "cohere", "vertex-ai", "azure-openai", "huggingface", "replicate", "cloudflare-workers-ai"];

  it("creates dedicated adapters with correct ids", () => {
    for (const id of dedicated) {
      const entry = getProvider(id);
      expect(entry).toBeDefined();
      const adapter = createAdapter(entry!);
      expect(adapter.id).toBe(id);
      expect(typeof adapter.listModels).toBe("function");
      expect(typeof adapter.chat).toBe("function");
      expect(typeof adapter.testKey).toBe("function");
    }
  });

  it("creates openai-compatible adapters from registry fields", () => {
    const entry = getProvider("openai")!;
    const adapter = createAdapter(entry);
    expect(adapter.id).toBe("openai");
    expect(adapter.baseUrl).toBe("https://api.openai.com/v1");
    expect(adapter.authType).toBe("bearer");
  });

  it("openrouter uses openai-compatible adapter", () => {
    const entry = getProvider("openrouter")!;
    const adapter = createAdapter(entry);
    expect(adapter.id).toBe("openrouter");
    expect(adapter.baseUrl).toBe("https://openrouter.ai/api/v1");
  });

  it("local providers have no authType bearer requirement", () => {
    const ollama = getProvider("ollama")!;
    const adapter = createAdapter(ollama);
    expect(adapter.authType).toBe("none");
    expect(adapter.baseUrl).toBe("http://localhost:11434/v1");
  });
});
