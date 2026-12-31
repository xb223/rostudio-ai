/**
 * Dedicated Hugging Face Inference adapter.
 * Wire format: HF Inference API (https://huggingface.co/docs/api-inference)
 *   - Chat: POST https://api-inference.huggingface.co/models/{modelId}
 *   - Auth: Bearer HF_TOKEN
 *   - Task-specific URLs; streaming via `?stream=true` on supported models.
 *   - Tool calling: not native; JSON-schema fallback via OpenAICompatibleAdapter would
 *     normally be used, but this dedicated adapter implements basic text generation.
 */

import type {
  ProviderAdapter,
  ChatRequest,
  StreamChunk,
  Model,
  TestKeyResult,
  AuthType,
} from "../types";

const DEFAULT_BASE_URL = "https://api-inference.huggingface.co";

export class HuggingFaceAdapter implements ProviderAdapter {
  public readonly id = "huggingface";
  public readonly displayName = "Hugging Face Inference";
  public readonly authType: AuthType = "bearer";
  public readonly baseUrl: string | null = DEFAULT_BASE_URL;

  async listModels(_apiKey: string): Promise<Model[]> {
    // HF inference models are chosen by task URL; return common chat models.
    return [
      { id: "meta-llama/Llama-3.1-8B-Instruct", contextWindow: 131072, supportsTools: false, supportsVision: false, supportsReasoning: false },
      { id: "meta-llama/Llama-3.1-70B-Instruct", contextWindow: 131072, supportsTools: false, supportsVision: false, supportsReasoning: false },
      { id: "google/gemma-2-9b-it", contextWindow: 8192, supportsTools: false, supportsVision: false, supportsReasoning: false },
    ];
  }

  async testKey(apiKey: string): Promise<TestKeyResult> {
    const start = Date.now();
    try {
      const res = await fetch(new URL("/models", this.baseUrl ?? DEFAULT_BASE_URL).toString(), {
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      return {
        ok: res.ok,
        providerId: this.id,
        error: res.ok ? undefined : `HTTP ${res.status}`,
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return { ok: false, providerId: this.id, error: err instanceof Error ? err.message : String(err), latencyMs: Date.now() - start };
    }
  }

  async *chat(request: ChatRequest): AsyncIterable<StreamChunk> {
    const baseUrl = optionsBaseUrl(request);
    const url = new URL(`/models/${encodeURIComponent(request.model)}`, baseUrl).toString();

    // Build a prompt from messages (HF inference expects a single prompt string).
    const prompt = request.messages.map((m) => `${m.role}: ${m.content ?? ""}`).join("\n");

    const body = {
      inputs: prompt,
      parameters: {
        temperature: request.temperature ?? undefined,
        max_new_tokens: request.maxTokens ?? undefined,
        top_p: request.topP ?? undefined,
        stream: true,
        return_full_text: false,
      },
      options: { wait_for_model: true },
    };

    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
        Authorization: `Bearer ${request.apiKey}`,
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
        try {
          const parsed = JSON.parse(data);
          if (parsed.token?.text) yield { type: "text", delta: parsed.token.text };
          if (parsed.generated_text) yield { type: "text", delta: parsed.generated_text };
        } catch {
          // ignore non-JSON lines
        }
      }
    }
    yield { type: "done" };
  }
}

function optionsBaseUrl(request: ChatRequest): string {
  return request.baseUrl ?? DEFAULT_BASE_URL;
}
