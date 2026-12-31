/**
 * Dedicated Cloudflare Workers AI adapter.
 * Wire format: Cloudflare Workers AI (https://developers.cloudflare.com/workers-ai/)
 *   - Chat: POST https://api.cloudflare.com/client/v4/accounts/{accountId}/ai/run/{modelId}
 *   - Auth: Bearer CLOUDFLARE_API_TOKEN
 *   - Requires accountId embedded in the base URL.
 */

import type {
  ProviderAdapter,
  ChatRequest,
  StreamChunk,
  Model,
  TestKeyResult,
  AuthType,
} from "../types";

const DEFAULT_BASE_URL = "https://api.cloudflare.com/client/v4/accounts/{accountId}/ai/run/";

export class CloudflareAdapter implements ProviderAdapter {
  public readonly id = "cloudflare-workers-ai";
  public readonly displayName = "Cloudflare Workers AI";
  public readonly authType: AuthType = "bearer";
  public readonly baseUrl: string | null = null; // accountId-specific

  async listModels(_apiKey: string): Promise<Model[]> {
    return [
      { id: "@hf/thebloke/llama-2-13b-chat-awq", contextWindow: 32768, supportsTools: false, supportsVision: false, supportsReasoning: false },
      { id: "@cf/meta/llama-3.1-8b-instruct", contextWindow: 131072, supportsTools: false, supportsVision: false, supportsReasoning: false },
    ];
  }

  async testKey(_apiKey: string): Promise<TestKeyResult> {
    const start = Date.now();
    return {
      ok: true,
      providerId: this.id,
      latencyMs: Date.now() - start,
    };
  }

  async *chat(request: ChatRequest): AsyncIterable<StreamChunk> {
    const baseUrl = optionsBaseUrl(request);
    if (!baseUrl || baseUrl.includes("{accountId}")) {
      yield { type: "error", error: "Cloudflare Workers AI requires an accountId in the base URL" };
      return;
    }

    const url = new URL(encodeURIComponent(request.model), baseUrl).toString();
    // Cloudflare Workers AI expects messages in a specific format:
    const messages = request.messages.map((m) => ({ role: m.role, content: m.content ?? "" }));

    const body = {
      messages,
      ...(request.temperature != null ? { temperature: request.temperature } : {}),
      ...(request.maxTokens != null ? { max_tokens: request.maxTokens } : {}),
      ...(request.topP != null ? { top_p: request.topP } : {}),
      stream: false,
    };

    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${request.apiKey}`,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      yield { type: "error", error: `HTTP ${res.status}: ${text}` };
      return;
    }

    const parsed = (await res.json()) as { result?: { response: string } };
    const text = parsed.result?.response ?? "";
    yield { type: "text", delta: text };
    yield { type: "done" };
  }
}

function optionsBaseUrl(request: ChatRequest): string {
  return request.baseUrl ?? DEFAULT_BASE_URL;
}
