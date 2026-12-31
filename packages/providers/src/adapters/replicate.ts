/**
 * Dedicated Replicate adapter.
 * Wire format: Replicate HTTP API (https://replicate.com/docs/reference/http-api)
 *   - Create prediction: POST https://api.replicate.com/v1/models/{owner}/{name}/predictions
 *   - Poll result: GET {urls.get} until status == succeeded/failed
 *   - Auth: Bearer REPLICATE_API_TOKEN
 *   - Streaming: not SSE-native; we poll and emit the accumulated output.
 */

import type {
  ProviderAdapter,
  ChatRequest,
  StreamChunk,
  Model,
  TestKeyResult,
  AuthType,
} from "../types";

const DEFAULT_BASE_URL = "https://api.replicate.com/v1";

export class ReplicateAdapter implements ProviderAdapter {
  public readonly id = "replicate";
  public readonly displayName = "Replicate";
  public readonly authType: AuthType = "bearer";
  public readonly baseUrl: string | null = DEFAULT_BASE_URL;

  async listModels(_apiKey: string): Promise<Model[]> {
    // Replicate model listing needs owner/name; return common chat models.
    return [
      { id: "meta/meta-llama-3.1-8b-instruct", contextWindow: 131072, supportsTools: false, supportsVision: false, supportsReasoning: false },
      { id: "meta/meta-llama-3.1-70b-instruct", contextWindow: 131072, supportsTools: false, supportsVision: false, supportsReasoning: false },
    ];
  }

  async testKey(apiKey: string): Promise<TestKeyResult> {
    const start = Date.now();
    try {
      const res = await fetch(new URL("/models", this.baseUrl ?? DEFAULT_BASE_URL).toString(), {
        headers: { Authorization: `Bearer ${apiKey}`, Prefer: "count=exact" },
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
    const modelId = request.model; // owner/name format
    const createUrl = new URL(`/models/${encodeURIComponent(modelId)}/predictions`, baseUrl).toString();

    const prompt = request.messages.map((m) => `${m.role}: ${m.content ?? ""}`).join("\n");

    const body = {
      input: {
        prompt,
        temperature: request.temperature ?? undefined,
        max_tokens: request.maxTokens ?? undefined,
        top_p: request.topP ?? undefined,
      },
      stream: false,
    };

    const createRes = await fetch(createUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Prefer: "wait",
        Authorization: `Bearer ${request.apiKey}`,
      },
      body: JSON.stringify(body),
    });

    if (!createRes.ok) {
      const text = await createRes.text().catch(() => "");
      yield { type: "error", error: `HTTP ${createRes.status}: ${text}` };
      return;
    }

    const created = (await createRes.json()) as { id: string; status: string; output?: unknown; urls?: { get: string } };
    let status = created.status;
    let output = created.output;

    // Poll if still processing.
    let pollCount = 0;
    while ((status === "starting" || status === "processing") && pollCount < 60) {
      await new Promise((r) => setTimeout(r, 1000));
      const getUrl = created.urls?.get ?? new URL(`/predictions/${created.id}`, baseUrl).toString();
      const getRes = await fetch(getUrl, {
        headers: { Authorization: `Bearer ${request.apiKey}` },
      });
      if (!getRes.ok) {
        yield { type: "error", error: `HTTP ${getRes.status} polling prediction` };
        return;
      }
      const updated = (await getRes.json()) as { status: string; output?: unknown };
      status = updated.status;
      output = updated.output;
      pollCount++;
    }

    if (status !== "succeeded") {
      yield { type: "error", error: `Prediction failed with status: ${status}` };
      return;
    }

    const text = Array.isArray(output) ? output.join("") : String(output ?? "");
    yield { type: "text", delta: text };
    yield { type: "done" };
  }
}

function optionsBaseUrl(request: ChatRequest): string {
  return request.baseUrl ?? DEFAULT_BASE_URL;
}
