/**
 * Provider adapter factory.
 *
 * Maps a ProviderEntry from the declarative registry to a concrete ProviderAdapter
 * instance. The OpenAI-compatible adapter is parameterized from registry fields so
 * adding a new OpenAI-compatible provider requires no code change - only a registry
 * entry. Dedicated adapters are instantiated with their fixed endpoints.
 */

import { OpenAICompatibleAdapter } from "./adapters/openai-compatible";
import { AnthropicAdapter } from "./adapters/anthropic";
import { GeminiAdapter } from "./adapters/gemini";
import { BedrockAdapter } from "./adapters/bedrock";
import { CohereAdapter } from "./adapters/cohere";
import { VertexAdapter } from "./adapters/vertex";
import { AzureAdapter } from "./adapters/azure";
import { HuggingFaceAdapter } from "./adapters/huggingface";
import { ReplicateAdapter } from "./adapters/replicate";
import { CloudflareAdapter } from "./adapters/cloudflare";
import type { ProviderAdapter } from "./types";
import type { ProviderEntry } from "./types";

const DEDICATED: Record<string, () => ProviderAdapter> = {
  anthropic: () => new AnthropicAdapter(),
  gemini: () => new GeminiAdapter(),
  bedrock: () => new BedrockAdapter(),
  cohere: () => new CohereAdapter(),
  "vertex-ai": () => new VertexAdapter(),
  "azure-openai": () => new AzureAdapter(),
  huggingface: () => new HuggingFaceAdapter(),
  replicate: () => new ReplicateAdapter(),
  "cloudflare-workers-ai": () => new CloudflareAdapter(),
};

export function createAdapter(entry: ProviderEntry): ProviderAdapter {
  const dedicated = DEDICATED[entry.id];
  if (dedicated) return dedicated();

  // OpenAI-compatible (default). Parameterized entirely from the registry.
  return new OpenAICompatibleAdapter({
    id: entry.id,
    displayName: entry.displayName,
    authType: entry.authType,
    baseUrl: entry.baseUrl,
    keyEnv: entry.keyEnv,
    capabilities: {
      supportsTools: entry.capabilities.supportsTools,
      supportsVision: entry.capabilities.supportsVision,
      supportsReasoning: entry.capabilities.supportsReasoning,
      supportsStreaming: entry.capabilities.supportsStreaming,
    },
    fallbackModels: entry.models,
  });
}
