/**
 * Dedicated Anthropic adapter.
 * Wire format: Anthropic Messages API (https://docs.anthropic.com/claude/reference/messages-post)
 *   - Auth: x-api-key header (+ anthropic-version header)
 *   - Models: GET /v1/models
 *   - Chat: POST /v1/messages  (streaming: text/event-stream)
 *   - Tool use: native `tools` array + `tool_choice`
 */

import type {
  ProviderAdapter,
  ChatRequest,
  StreamChunk,
  Model,
  TestKeyResult,
  AuthType,
} from "../types";

const DEFAULT_BASE_URL = "https://api.anthropic.com/v1";

interface AnthropicModel {
  id: string;
  name?: string;
  type?: string;
  created_at?: string;
}

interface AnthropicMessageRequest {
  model: string;
  max_tokens: number;
  messages: Array<{
    role: "user" | "assistant";
    content: Array<{ type: "text"; text: string }> | string;
    tool_call_id?: string;
  }>;
  system?: string;
  temperature?: number;
  top_p?: number;
  stream?: boolean;
  tools?: Array<{
    name: string;
    description?: string;
    input_schema: Record<string, unknown>;
  }>;
  tool_choice?: "auto" | "required" | { type: "tool"; name: string };
}

interface AnthropicMessageChunk {
  type: string;
  index?: number;
  text?: string;
  delta?: { type: string; text?: string };
  content_block_delta?: { delta: { type: string; text?: string } };
  content_block_start?: { content_block: { type: string; input?: string; name?: string; id?: string } };
  content_block_stop?: { index: number };
  message?: { usage: { input_tokens: number; output_tokens: number } };
  stop_reason?: string | null;
  stop_sequence?: string | null;
  usage?: { input_tokens: number; output_tokens: number };
}

export class AnthropicAdapter implements ProviderAdapter {
  public readonly id = "anthropic";
  public readonly displayName = "Anthropic";
  public readonly authType: AuthType = "bearer";
  public readonly baseUrl: string | null = DEFAULT_BASE_URL;

  async listModels(apiKey: string, options?: { baseUrl?: string }): Promise<Model[]> {
    const baseUrl = options?.baseUrl ?? DEFAULT_BASE_URL;
    const res = await fetch(new URL("/models", baseUrl).toString(), {
      headers: this.headers(apiKey),
    });
    if (!res.ok) {
      throw new Error(`Anthropic listModels failed: HTTP ${res.status}`);
    }
    const data = (await res.json()) as { data?: AnthropicModel[] };
    return (data.data ?? []).map((m) => ({
      id: m.id,
      name: m.name ?? m.id,
      contextWindow: null,
      supportsTools: true,
      supportsVision: true,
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
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    };
  }

  private toAnthropicMessages(request: ChatRequest): AnthropicMessageRequest["messages"] {
    const messages: AnthropicMessageRequest["messages"] = [];
    let systemText = "";

    for (const msg of request.messages) {
      if (msg.role === "system") {
        systemText = (systemText ? systemText + "\n\n" : "") + (msg.content ?? "");
        continue;
      }
      if (msg.role === "tool") {
        messages.push({
          role: "user",
          content: `Result of tool ${msg.toolCallId ?? "unknown"}: ${msg.content ?? ""}`,
        });
        continue;
      }
      messages.push({
        role: msg.role === "assistant" ? "assistant" : "user",
        content: typeof msg.content === "string" ? msg.content : "",
      });
    }

    return messages;
  }

  async *chat(request: ChatRequest): AsyncIterable<StreamChunk> {
    const baseUrl = optionsBaseUrl(request);
    const url = new URL("/messages", baseUrl).toString();

    const systemText = request.messages
      .filter((m) => m.role === "system")
      .map((m) => m.content ?? "")
      .join("\n\n");

    const tools = request.tools ?? [];
    const body: AnthropicMessageRequest = {
      model: request.model,
      max_tokens: request.maxTokens ?? 1024,
      messages: this.toAnthropicMessages(request),
      system: systemText || undefined,
      temperature: request.temperature ?? undefined,
      top_p: request.topP ?? undefined,
      stream: true,
      tools: tools.length > 0 ? tools.map((t) => ({ name: t.name, description: t.description ?? "", input_schema: t.parameters })) : undefined,
      tool_choice: tools.length > 0 ? "auto" : undefined,
    };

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
    let pendingTool: { id: string; name: string; args: string } | null = null;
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

        let parsed: AnthropicMessageChunk;
        try {
          parsed = JSON.parse(data);
        } catch {
          continue;
        }

        if (parsed.message?.usage && !usageEmitted) {
          usageEmitted = true;
          yield {
            type: "text",
            usage: {
              inputTokens: parsed.message.usage.input_tokens ?? null,
              outputTokens: parsed.message.usage.output_tokens ?? null,
              totalTokens: (parsed.message.usage.input_tokens ?? 0) + (parsed.message.usage.output_tokens ?? 0) || null,
            },
          };
        }

        if (parsed.type === "content_block_delta" && parsed.delta?.text) {
          yield { type: "text", delta: parsed.delta.text };
        }

        if (parsed.type === "content_block_start" && parsed.content_block_start) {
          const cb = parsed.content_block_start.content_block;
          if (cb.type === "tool_use") {
            pendingTool = { id: cb.id ?? "", name: cb.name ?? "", args: "" };
            yield {
              type: "toolCall",
              toolCallId: pendingTool.id,
              toolName: pendingTool.name,
              toolArgs: "",
            };
          }
        }

        if (parsed.type === "content_block_delta" && parsed.content_block_delta?.delta?.type === "input_json_delta") {
          const delta = parsed.content_block_delta.delta as { partial_json?: string };
          if (delta.partial_json) {
            if (pendingTool) pendingTool.args += delta.partial_json;
            yield {
              type: "toolCall",
              toolCallId: pendingTool?.id ?? "",
              toolArgs: delta.partial_json,
            };
          }
        }

        if (parsed.type === "content_block_stop" && pendingTool) {
          yield {
            type: "toolResult",
            toolCallId: pendingTool.id,
            toolName: pendingTool.name,
            toolArgs: pendingTool.args,
          };
          pendingTool = null;
        }

        if (parsed.type === "message_stop") {
          if (pendingTool) {
            yield { type: "toolResult", ...pendingTool };
            pendingTool = null;
          }
          yield { type: "done" };
        }
      }
    }
    yield { type: "done" };
  }
}

function optionsBaseUrl(request: ChatRequest): string {
  return request.baseUrl ?? "https://api.anthropic.com/v1";
}
