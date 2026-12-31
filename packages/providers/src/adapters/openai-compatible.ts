/**
 * Base OpenAI-compatible provider adapter.
 *
 * Used by the majority of providers in the registry (Groq, Together, DeepSeek,
 * OpenRouter, Ollama, LM Studio, vLLM, custom endpoints, etc.). Dedicated
 * adapters (Anthropic, Gemini, Bedrock, Cohere, Vertex, Azure, etc.) extend
 * or replace this where the wire format differs.
 *
 * Features:
 *   - Live model listing from /models
 *   - Streaming chat/completions via SSE
 *   - Exponential backoff + retry on 429/5xx
 *   - Native tool calling when the model supports it
 *   - JSON-schema prompted tool fallback when native tools are absent
 *   - Token usage reporting
 */

import type {
  ProviderAdapter,
  ChatRequest,
  StreamChunk,
  Model,
  TestKeyResult,
  AuthType,
} from "../types";

const DEFAULT_TIMEOUT_MS = 60000;
const MAX_RETRIES = 5;
const INITIAL_BACKOFF_MS = 500;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface OpenAICompatibleAdapterOptions {
  id: string;
  displayName: string;
  authType: AuthType;
  baseUrl: string | null;
  keyEnv?: string | null;
  /** Override capabilities when registry data is absent (e.g. custom endpoint). */
  capabilities?: {
    supportsTools?: boolean;
    supportsVision?: boolean;
    supportsReasoning?: boolean;
    supportsStreaming?: boolean;
  };
  /** Optional static fallback model list used if /models is unreachable. */
  fallbackModels?: Model[];
}

interface OpenAIModelDatum {
  id: string;
  object?: string;
  created?: number;
  owned_by?: string;
}

interface OpenAIChatCompletionsRequest {
  model: string;
  messages: Array<{ role: string; content: string | null; tool_call_id?: string; name?: string }>;
  tools?: Array<{
    type: "function";
    function: { name: string; description?: string; parameters: Record<string, unknown> };
  }>;
  tool_choice?: "none" | "required" | "auto" | { type: "function"; function: { name: string } };
  temperature?: number;
  max_tokens?: number;
  top_p?: number;
  stream?: boolean;
}

interface OpenAIDelta {
  content?: string | null;
  tool_calls?: Array<{
    index: number;
    id?: string;
    type?: string;
    function: { name?: string; arguments: string };
  }>;
}

interface OpenAIChatCompletionChunk {
  id?: string;
  object?: string;
  created?: number;
  model?: string;
  choices?: Array<{
    index: number;
    delta: OpenAIDelta;
    finish_reason: string | null;
  }>;
  usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
}

/**
 * JSON-schema system prompt appended when a model lacks native tool calling.
 * Instructs the model to emit a JSON object describing the tool call.
 */
const TOOL_FALLBACK_SYSTEM_PROMPT = `
You have access to the following tools, but this model does not support native
function/tool calling. To invoke a tool, reply with EXACTLY one JSON object in
a code block, like:

\`\`\`json
{
  "tool": "tool_name",
  "arguments": { "arg1": "value1" }
}
\`\`\`

Do not add any other text. Wait for the tool result before continuing.
Available tools: {{TOOLS_JSON}}
`.trim();

export class OpenAICompatibleAdapter implements ProviderAdapter {
  public readonly id: string;
  public readonly displayName: string;
  public readonly authType: AuthType;
  public readonly baseUrl: string | null;
  public readonly capabilities: Required<{
    supportsTools: boolean;
    supportsVision: boolean;
    supportsReasoning: boolean;
    supportsStreaming: boolean;
  }>;

  private readonly keyEnv: string | null;
  private readonly fallbackModels: Model[];

  constructor(opts: OpenAICompatibleAdapterOptions) {
    this.id = opts.id;
    this.displayName = opts.displayName;
    this.authType = opts.authType;
    this.baseUrl = opts.baseUrl;
    this.keyEnv = opts.keyEnv ?? null;
    this.fallbackModels = opts.fallbackModels ?? [];
    this.capabilities = {
      supportsTools: opts.capabilities?.supportsTools ?? true,
      supportsVision: opts.capabilities?.supportsVision ?? false,
      supportsReasoning: opts.capabilities?.supportsReasoning ?? false,
      supportsStreaming: opts.capabilities?.supportsStreaming ?? true,
    };
  }

  /** Resolve the full base URL, preferring an explicit override then the instance value. */
  private resolveBaseUrl(options?: { baseUrl?: string | null }): string | null {
    if (options?.baseUrl) return options.baseUrl;
    return this.baseUrl;
  }

  /** Build headers for an authenticated request. */
  private buildHeaders(apiKey: string): Record<string, string> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    };
    if (apiKey && (this.authType === "bearer" || this.authType === "api-key")) {
      headers["Authorization"] = `Bearer ${apiKey}`;
    }
    return headers;
  }

  /** Fetch with exponential backoff on 429/5xx/network errors. */
  private async fetchWithRetry(url: string, init: RequestInit): Promise<Response> {
    let lastError: unknown = null;
    for (let i = 0; i < MAX_RETRIES; i++) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
        const res = await fetch(url, { ...init, signal: controller.signal });
        clearTimeout(timeout);

        if (res.status === 429 || res.status >= 500) {
          const retryAfter = res.headers.get("retry-after");
          const waitMs = retryAfter ? parseInt(retryAfter, 10) * 1000 : INITIAL_BACKOFF_MS * 2 ** i;
          await sleep(Math.min(waitMs, 30000));
          lastError = new Error(`HTTP ${res.status} (retry ${i + 1}/${MAX_RETRIES})`);
          continue;
        }
        return res;
      } catch (err) {
        lastError = err;
        if (i < MAX_RETRIES - 1) {
          await sleep(INITIAL_BACKOFF_MS * 2 ** i);
        }
      }
    }
    throw lastError ?? new Error("Request failed after retries");
  }

  async listModels(apiKey: string, options?: { baseUrl?: string }): Promise<Model[]> {
    const baseUrl = this.resolveBaseUrl(options);
    if (!baseUrl) {
      return this.fallbackModels;
    }

    const url = new URL("/models", baseUrl).toString();
    const res = await this.fetchWithRetry(url, {
      method: "GET",
      headers: this.buildHeaders(apiKey),
    });

    if (!res.ok) {
      throw new Error(`Failed to list models: HTTP ${res.status}`);
    }

    const data = (await res.json()) as { data?: OpenAIModelDatum[] };
    const models = (data.data ?? [])
      .map((m) => ({
        id: m.id,
        contextWindow: null,
        supportsTools: this.capabilities.supportsTools,
        supportsVision: this.capabilities.supportsVision,
        supportsReasoning: this.capabilities.supportsReasoning,
        name: m.id,
      } as Model));

    return models.length > 0 ? models : this.fallbackModels;
  }

  async testKey(apiKey: string, options?: { baseUrl?: string }): Promise<TestKeyResult> {
    const start = Date.now();
    try {
      const models = await this.listModels(apiKey, options);
      return {
        ok: true,
        providerId: this.id,
        modelCount: models.length,
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return {
        ok: false,
        providerId: this.id,
        error: err instanceof Error ? err.message : String(err),
        latencyMs: Date.now() - start,
      };
    }
  }

  /** Convert our normalized tool spec into OpenAI function format. */
  private toOpenAITools(tools?: ChatRequest["tools"]): OpenAIChatCompletionsRequest["tools"] {
    if (!tools || !this.capabilities.supportsTools) return undefined;
    return tools.map((t) => ({
      type: "function",
      function: {
        name: t.name,
        description: t.description ?? "",
        parameters: t.parameters,
      },
    }));
  }

  /** Build messages, injecting the JSON tool fallback prompt when needed. */
  private buildMessages(request: ChatRequest): OpenAIChatCompletionsRequest["messages"] {
    const tools = request.tools ?? [];
    const needsFallback = tools.length > 0 && !this.capabilities.supportsTools;

    const messages: OpenAIChatCompletionsRequest["messages"] = [];

    for (const msg of request.messages) {
      if (msg.role === "system" && needsFallback) {
        // Inject tool schema into the system prompt.
        messages.push({
          role: "system",
          content:
            (msg.content ?? "") +
            "\n\n" +
            TOOL_FALLBACK_SYSTEM_PROMPT.replace("{{TOOLS_JSON}}", JSON.stringify(tools, null, 2)),
        });
      } else if (msg.role === "tool") {
        messages.push({
          role: "tool",
          content: msg.content ?? "",
          tool_call_id: msg.toolCallId ?? undefined,
        });
      } else {
        messages.push({
          role: msg.role,
          content: msg.content ?? null,
        });
      }
    }

    return messages;
  }

  async *chat(request: ChatRequest): AsyncIterable<StreamChunk> {
    const baseUrl = this.resolveBaseUrl({ baseUrl: request.baseUrl });
    if (!baseUrl) {
      yield { type: "error", error: "No base URL configured for provider" };
      return;
    }

    const url = new URL("/chat/completions", baseUrl).toString();
    const tools = this.toOpenAITools(request.tools);
    const needsFallback = request.tools && request.tools.length > 0 && !this.capabilities.supportsTools;

    const body: OpenAIChatCompletionsRequest = {
      model: request.model,
      messages: this.buildMessages(request),
      tools,
      tool_choice:
        tools && tools.length > 0 && this.capabilities.supportsTools ? "auto" : "none",
      temperature: request.temperature ?? undefined,
      max_tokens: request.maxTokens ?? undefined,
      top_p: request.topP ?? undefined,
      stream: true,
    };

    // Remove undefined keys so JSON is clean.
    const bodyRecord = body as unknown as Record<string, unknown>;
    for (const k of Object.keys(body)) {
      if (bodyRecord[k] === undefined) {
        delete bodyRecord[k];
      }
    }

    let buffer = "";
    let pendingToolCall: { id: string; name: string; args: string } | null = null;
    let usageEmitted = false;

    try {
      const res = await this.fetchWithRetry(url, {
        method: "POST",
        headers: this.buildHeaders(request.apiKey),
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const text = await res.text().catch(() => "");
        yield { type: "error", error: `HTTP ${res.status}: ${text}` };
        return;
      }

      if (!res.body) {
        yield { type: "error", error: "Empty response body" };
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? ""; // keep incomplete line in buffer

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || trimmed === ":") continue;
          if (!trimmed.startsWith("data:")) continue;

          const data = trimmed.slice(5).trim();
          if (data === "[DONE]") {
            yield { type: "done" };
            continue;
          }

          let parsed: OpenAIChatCompletionChunk;
          try {
            parsed = JSON.parse(data);
          } catch {
            continue; // ignore malformed SSE data
          }

          // Usage reporting (some providers send it in the final chunk).
          if (parsed.usage && !usageEmitted) {
            usageEmitted = true;
            yield {
              type: "text",
              usage: {
                inputTokens: parsed.usage.prompt_tokens ?? null,
                outputTokens: parsed.usage.completion_tokens ?? null,
                totalTokens: parsed.usage.total_tokens ?? null,
              },
            };
          }

          for (const choice of parsed.choices ?? []) {
            const delta = choice.delta;
            if (!delta) continue;

            // Text content.
            if (delta.content) {
              yield { type: "text", delta: delta.content };
            }

            // Native tool calls.
            if (delta.tool_calls && this.capabilities.supportsTools) {
              for (const tc of delta.tool_calls) {
                if (tc.id) {
                  pendingToolCall = { id: tc.id, name: tc.function.name ?? "", args: "" };
                  yield {
                    type: "toolCall",
                    toolCallId: tc.id,
                    toolName: tc.function.name ?? "",
                    toolArgs: "",
                  };
                }
                if (tc.function.arguments) {
                  if (pendingToolCall) pendingToolCall.args += tc.function.arguments;
                  yield {
                    type: "toolCall",
                    toolCallId: pendingToolCall?.id ?? String(tc.index),
                    toolArgs: tc.function.arguments,
                  };
                }
                if (choice.finish_reason === "tool_calls" && pendingToolCall) {
                  yield {
                    type: "toolResult",
                    toolCallId: pendingToolCall.id,
                    toolName: pendingToolCall.name,
                    toolArgs: pendingToolCall.args,
                  };
                  pendingToolCall = null;
                }
              }
            }
          }
        }
      }

      if (pendingToolCall) {
        yield { type: "toolResult", ...pendingToolCall };
      }
      yield { type: "done" };
    } catch (err) {
      yield {
        type: "error",
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}
