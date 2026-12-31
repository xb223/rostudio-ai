/**
 * RoStudio-AI providers package public API.
 *
 * Exports the unified ProviderAdapter interface, the declarative registry,
 * the adapter factory, and all adapter implementations.
 */

export type {
  AuthType,
  Model,
  ModelCapability,
  ProviderCapability,
  ProviderEntry,
  ProviderRegistry,
  ProviderAdapter,
  ChatRequest,
  StreamChunk,
  ChatResponse,
  TestKeyResult,
} from "./types";

export { loadRegistry, getProvider, listProviders, listOpenAICompatibleProviders, listDedicatedAdapterProviders, listLocalProviders, providerUsesOpenAICompatibleAdapter } from "./registry";
export { createAdapter } from "./factory";

// Adapter implementations (re-exported for tests/advanced usage).
export { OpenAICompatibleAdapter } from "./adapters/openai-compatible";
export { AnthropicAdapter } from "./adapters/anthropic";
export { GeminiAdapter } from "./adapters/gemini";
export { BedrockAdapter } from "./adapters/bedrock";
export { CohereAdapter } from "./adapters/cohere";
export { VertexAdapter } from "./adapters/vertex";
export { AzureAdapter } from "./adapters/azure";
export { HuggingFaceAdapter } from "./adapters/huggingface";
export { ReplicateAdapter } from "./adapters/replicate";
export { CloudflareAdapter } from "./adapters/cloudflare";
