/**
 * Dedicated Cohere adapter.
 * Wire format: Cohere Chat API (https://docs.cohere.com/reference/chat)
 *   - Models: GET /v1/models
 *   - Chat: POST /v1/chat  (streaming: stream=true + text/event-stream)
 *   - Auth: Authorization: Bearer
 *   - Tools: native tool calling via `tools` array
 */

import type {
  ProviderAdapter,
  ChatRequest,
  StreamChunk,
  Model,
  TestKeyResult,
  AuthType,
} from "../types";

const DEFAULT_BASE_URL = "https://api.cohere.ai/v1";

interface CohereModel {
  name: string;
  context_length?: number;
}

interface CohereMessage {
  role: "USER" | "CHATBOT" | "SYSTEM" | "TOOL";
  message: string;
  tool_call_id?: string;
}

interface CohereTool {
  name: string;
  description?: string;
  parameter_definitions?: Record<string, unknown>;
}

interface CohereRequest {
  message: string;
  model: string;
  chat_history?: CohereMessage[];
  preamble?: string;
  temperature?: number;
  max_tokens?: number;
  top_p?: number;
  stream?: boolean;
  tools?: CohereTool[];
  tool_choice?: "required" | "none" | "auto";
}

interface CohereStreamEvent {
  event_type: string;
  text?: string;
  tool_calls?: Array<{ index: number; tool_name: string; parameters: Record<string, unknown>; call_id?: string }>;
  response?: { token_count?: { input_tokens: number; output_tokens: number } };
  finish_reason?: string;
}

export class CohereAdapter implements ProviderAdapter {
  public readonly id = "cohere";
  public readonly displayName = "Cohere";
  public readonly authType: AuthType = "bearer";
  public readonly baseUrl: string | null = DEFAULT_BASE_URL;

  async listModels(apiKey: string, options?: { baseUrl?: string }): Promise<Model[]> {
    const baseUrl = options?.baseUrl ?? DEFAULT_BASE_URL;
    const res = await fetch(new URL("/models", baseUrl).toString(), {
      headers: this.headers(apiKey),
    });
    if (!res.ok) {
      throw new Error(`Cohere listModels failed: HTTP ${res.status}`);
    }
    const data = (await res.json()) as { models?: CohereModel[] };
    return (data.models ?? []).map((m) => ({
      id: m.name,
      name: m.name,
      contextWindow: m.context_length ?? null,
      supportsTools: true,
      supportsVision: false,
      supportsReasoning: false,
    }));
  }

  async testKey(apiKey: string, options?: { baseUrl?: string }): Promise<TestKeyResult> {
    const start = Date.now();
    try {
      const models = await this.listModels(apiKey, options);
      return { ok: true, providerId: this.id, modelCount: models.length, latencyMs: Date.now() - start };
    } catch (err) {
      return { ok: false, providerId: this.id, error: err instanceof Error ? err.message : String(err), latencyMs: Date.now() - start };
    }
  }

  private headers(apiKey: string): Record<string, string> {
    return {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    };
  }

  async *chat(request: ChatRequest): AsyncIterable<StreamChunk> {
    const baseUrl = optionsBaseUrl(request);
    const url = new URL("/chat", baseUrl).toString();

    // Cohere chat takes a single message + history. Put system in preamble.
    const systemText = request.messages
      .filter((m) => m.role === "system")
      .map((m) => m.content ?? "")
      .join("\n\n");

    const history: CohereMessage[] = [];
    let lastUserMessage = "";
    for (const msg of request.messages) {
      if (msg.role === "system") continue;
      if (msg.role === "user") {
        lastUserMessage = msg.content ?? "";
        history.push({ role: "USER", message: msg.content ?? "" });
      } else if (msg.role === "assistant") {
        history.push({ role: "CHATBOT", message: msg.content ?? "" });
      } else if (msg.role === "tool") {
        history.push({ role: "TOOL", message: msg.content ?? "", tool_call_id: msg.toolCallId });
      }
    }

    const tools = request.tools ?? [];
    const body: CohereRequest = {
      message: lastUserMessage || " ",
      model: request.model,
      chat_history: history.slice(0, -1), // exclude the last user message (it's `message`)
      preamble: systemText || undefined,
      temperature: request.temperature ?? undefined,
      max_tokens: request.maxTokens ?? undefined,
      top_p: request.topP ?? undefined,
      stream: true,
      ...(tools.length > 0
        ? {
            tools: tools.map((t) => ({ name: t.name, description: t.description ?? "", parameter_definitions: t.parameters })),
            tool_choice: "auto",
          }
        : {}),
    };

    const clean = (o: Record<string, unknown>) => {
      for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
      return o;
    };
    clean(body as unknown as Record<string, unknown>);

    const res = await fetch(url, {
      method: "POST",
      headers: this.headers(request.apiKey),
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
    let buffer = "";
    let usageEmitted = false;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith("data:")) continue;
        const data = trimmed.slice(5).trim();
        if (!data) continue;

        let parsed: CohereStreamEvent;
        try {
          parsed = JSON.parse(data);
        } catch {
          continue;
        }

        if (parsed.response?.token_count && !usageEmitted) {
          usageEmitted = true;
          yield {
            type: "text",
            usage: {
              inputTokens: parsed.response.token_count.input_tokens ?? null,
              outputTokens: parsed.response.token_count.output_tokens ?? null,
              totalTokens: ((parsed.response.token_count.input_tokens ?? 0) + (parsed.response.token_count.output_tokens ?? 0)) || null,
            },
          };
        }

        if (parsed.event_type === "text-generation" && parsed.text) {
          yield { type: "text", delta: parsed.text };
        }

        if (parsed.event_type === "tool_calls_generation" && parsed.tool_calls) {
          for (const tc of parsed.tool_calls) {
            yield {
              type: "toolCall",
              toolCallId: tc.call_id ?? String(tc.index),
              toolName: tc.tool_name,
              toolArgs: JSON.stringify(tc.parameters),
            };
            yield {
              type: "toolResult",
              toolCallId: tc.call_id ?? String(tc.index),
              toolName: tc.tool_name,
              toolArgs: JSON.stringify(tc.parameters),
            };
          }
        }

        if (parsed.finish_reason) {
          yield { type: "done" };
        }
      }
    }
    yield { type: "done" };
  }
}

function optionsBaseUrl(request: ChatRequest): string {
  return request.baseUrl ?? DEFAULT_BASE_URL;
}
