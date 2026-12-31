/**
 * RoStudio-AI Provider types.
 *
 * Unified ProviderAdapter interface used by the bridge server. Every provider
 * (native or OpenAI-compatible) exposes the same surface so the agent loop and
 * UI stay provider-agnostic.
 */

export type AuthType =
  | "bearer"
  | "api-key"
  | "aws"
  | "google-cloud"
  | "none";

export interface ModelCapability {
  supportsTools: boolean;
  supportsVision: boolean;
  supportsReasoning: boolean;
}

export interface Model {
  id: string;
  /** Context window in tokens (null = unknown / provider-dependent). */
  contextWindow: number | null;
  supportsTools: boolean;
  supportsVision: boolean;
  supportsReasoning: boolean;
  /** Human-readable display name (falls back to id). */
  name?: string;
  /** Pricing per 1M tokens, input/output (null = unknown). */
  pricing?: { inputUsdPer1M: number | null; outputUsdPer1M: number | null } | null;
}

export interface ProviderCapability {
  supportsTools: boolean;
  supportsVision: boolean;
  supportsReasoning: boolean;
  supportsStreaming: boolean;
}

export interface ProviderEntry {
  id: string;
  displayName: string;
  authType: AuthType;
  adapter:
    | "openai-compatible"
    | "anthropic"
    | "gemini"
    | "bedrock"
    | "cohere"
    | "vertex"
    | "azure"
    | "huggingface"
    | "replicate"
    | "cloudflare";
  baseUrl: string | null;
  modelsEndpoint: string;
  chatEndpoint: string;
  keyEnv: string | null;
  logo: string | null;
  capabilities: ProviderCapability;
  defaultModel: string | null;
  contextWindow: number | null;
  pricingUrl: string | null;
  docsUrl: string | null;
  models: Model[];
  notes: string | null;
}

export interface ProviderRegistry {
  version: string;
  providers: ProviderEntry[];
}

export interface ChatRequest {
  model: string;
  apiKey: string;
  /** Optional explicit base URL override (custom endpoints, local providers). */
  baseUrl?: string | null;
  messages: Array<{ role: "system" | "user" | "assistant" | "tool"; content: string | null; toolCallId?: string }>;
  tools?: Array<{
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  }>;
  temperature?: number | null;
  maxTokens?: number | null;
  topP?: number | null;
  stream?: boolean;
  /** Provider-specific override for model capabilities when live data is absent. */
  capabilities?: ModelCapability;
  /** Optional planner/executor split hint used by the agent loop. */
  role?: "planner" | "executor";
}

export interface StreamChunk {
  type: "text" | "toolCall" | "toolResult" | "done" | "error";
  delta?: string;
  toolCallId?: string;
  toolName?: string;
  toolArgs?: string;
  usage?: { inputTokens: number | null; outputTokens: number | null; totalTokens: number | null };
  error?: string;
}

export interface ChatResponse {
  text: string;
  toolCalls?: Array<{ id: string; name: string; arguments: string }>;
  usage?: { inputTokens: number | null; outputTokens: number | null; totalTokens: number | null };
  raw?: unknown;
}

export interface TestKeyResult {
  ok: boolean;
  providerId: string;
  modelCount?: number;
  error?: string;
  latencyMs?: number;
}

export interface ProviderAdapter {
  id: string;
  displayName: string;
  authType: AuthType;
  baseUrl: string | null;
  listModels(apiKey: string, options?: { baseUrl?: string }): Promise<Model[]>;
  chat(request: ChatRequest): AsyncIterable<StreamChunk>;
  testKey(apiKey: string, options?: { baseUrl?: string }): Promise<TestKeyResult>;
}
