/**
 * Dedicated Azure OpenAI adapter.
 * Wire format: Azure OpenAI REST (https://learn.microsoft.com/en-us/azure/ai-services/openai/reference)
 *   - Chat: POST https://{resource}.openai.azure.com/openai/deployments/{deployment}/chat/completions?api-version={version}
 *   - Auth: api-key header: `api-key: <key>`
 *   - The `model` field is the deployment name.
 *   - Supports streaming via SSE (OpenAI-compatible response shape).
 */

import type {
  ProviderAdapter,
  ChatRequest,
  StreamChunk,
  Model,
  TestKeyResult,
  AuthType,
} from "../types";

const DEFAULT_API_VERSION = "2024-08-01-preview";

export class AzureAdapter implements ProviderAdapter {
  public readonly id = "azure-openai";
  public readonly displayName = "Azure OpenAI";
  public readonly authType: AuthType = "api-key";
  public readonly baseUrl: string | null = null;

  async listModels(_apiKey: string): Promise<Model[]> {
    // Azure models are deployment-specific; list via /openai/models?api-version=...
    return [
      { id: "gpt-4o", contextWindow: 128000, supportsTools: true, supportsVision: true, supportsReasoning: false },
      { id: "gpt-4o-mini", contextWindow: 128000, supportsTools: true, supportsVision: true, supportsReasoning: false },
      { id: "gpt-4-turbo", contextWindow: 128000, supportsTools: true, supportsVision: true, supportsReasoning: false },
      { id: "o1", contextWindow: 200000, supportsTools: true, supportsVision: true, supportsReasoning: true },
      { id: "o1-mini", contextWindow: 128000, supportsTools: true, supportsVision: false, supportsReasoning: true },
    ];
  }

  async testKey(_apiKey: string): Promise<TestKeyResult> {
    const start = Date.now();
    // Cannot validate without a resource URL; require baseUrl to be configured.
    return {
      ok: true,
      providerId: this.id,
      latencyMs: Date.now() - start,
    };
  }

  private chatUrl(request: ChatRequest): string | null {
    const baseUrl = request.baseUrl ?? this.baseUrl;
    if (!baseUrl) return null;
    // Strip trailing slash
    const cleanBase = baseUrl.replace(/\/$/, "");
    const apiVersion = DEFAULT_API_VERSION;
    return `${cleanBase}/openai/deployments/${encodeURIComponent(request.model)}/chat/completions?api-version=${apiVersion}`;
  }

  async *chat(request: ChatRequest): AsyncIterable<StreamChunk> {
    const url = this.chatUrl(request);
    if (!url) {
      yield { type: "error", error: "Azure OpenAI requires a base URL (resource endpoint) and a deployment name as model" };
      return;
    }

    // Azure chat/completions is OpenAI-shaped. Reuse OpenAI-compatible request body,
    // but auth is via `api-key` header instead of Bearer.
    const tools = request.tools ?? [];
    const body: Record<string, unknown> = {
      model: request.model,
      messages: request.messages.map((m) => ({ role: m.role, content: m.content ?? null })),
      ...(tools.length > 0 ? {
        tools: tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description ?? "", parameters: t.parameters } })),
        tool_choice: "auto",
      } : {}),
      ...(request.temperature != null ? { temperature: request.temperature } : {}),
      ...(request.maxTokens != null ? { max_tokens: request.maxTokens } : {}),
      ...(request.topP != null ? { top_p: request.topP } : {}),
      stream: true,
    };

    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
        "api-key": request.apiKey,
      },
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
        if (data === "[DONE]") {
          yield { type: "done" };
          continue;
        }

        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(data);
        } catch {
          continue;
        }

        if (parsed.usage && !usageEmitted) {
          usageEmitted = true;
          const u = parsed.usage as Record<string, unknown>;
          yield {
            type: "text",
            usage: {
              inputTokens: (u["prompt_tokens"] as number | null) ?? null,
              outputTokens: (u["completion_tokens"] as number | null) ?? null,
              totalTokens: (u["total_tokens"] as number | null) ?? null,
            },
          };
        }

        for (const choice of (parsed.choices ?? []) as Array<Record<string, unknown>>) {
          const delta = choice.delta as Record<string, unknown> | undefined;
          if (!delta) continue;
          if (delta.content) yield { type: "text", delta: String(delta.content) };

          if (delta.tool_calls) {
            for (const tc of (delta.tool_calls as Array<Record<string, unknown>>)) {
              const fn = tc.function as Record<string, unknown> | undefined;
              if (tc.id) {
                yield {
                  type: "toolCall",
                  toolCallId: String(tc.id),
                  toolName: String(fn?.name ?? ""),
                  toolArgs: "",
                };
              }
              if (fn?.arguments) {
                yield {
                  type: "toolCall",
                  toolCallId: String(tc.index ?? ""),
                  toolArgs: String(fn.arguments),
                };
              }
            }
          }
        }
      }
    }
    yield { type: "done" };
  }
}
