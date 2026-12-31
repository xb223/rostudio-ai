/**
 * Dedicated Google Gemini (AI Studio) adapter.
 * Wire format: Generative Language API (https://ai.google.dev/api/rest)
 *   - Models: GET /v1beta/models  (auth: Bearer or ?key=)
 *   - Chat: POST /v1beta/models/{model}:streamGenerateContent
 *   - Auth: Authorization: Bearer <key>  (also supports ?key=<key>)
 *   - Tools: native function calling via generationConfig.tools
 */

import type {
  ProviderAdapter,
  ChatRequest,
  StreamChunk,
  Model,
  TestKeyResult,
  AuthType,
} from "../types";

const DEFAULT_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";

interface GeminiModel {
  name: string; // "models/gemini-1.5-pro"
  displayName?: string;
  inputTokenLimit?: number;
  outputTokenLimit?: number;
}

interface GeminiContent {
  role: "user" | "model";
  parts: Array<{ text?: string; functionCall?: { name: string; args: Record<string, unknown> }; functionResponse?: { name: string; response: Record<string, unknown> } }>;
}

interface GeminiRequest {
  contents: GeminiContent[];
  systemInstruction?: { parts: Array<{ text: string }> };
  generationConfig?: {
    temperature?: number;
    topP?: number;
    maxOutputTokens?: number;
    tools?: Array<{ functionDeclarations: Array<{ name: string; description?: string; parameters: Record<string, unknown> }> }>;
    toolConfig?: { functionCallingConfig: { mode: "AUTO" | "ANY" | "NONE"; allowedFunctionNames?: string[] } };
  };
}

interface GeminiChunk {
  candidates?: Array<{
    content?: { parts: Array<{ text?: string; functionCall?: { name: string; args: Record<string, unknown> } }> };
    finishReason?: string;
  }>;
  usageMetadata?: { promptTokenCount: number; candidatesTokenCount: number; totalTokenCount: number };
}

export class GeminiAdapter implements ProviderAdapter {
  public readonly id = "gemini";
  public readonly displayName = "Google Gemini (AI Studio)";
  public readonly authType: AuthType = "bearer";
  public readonly baseUrl: string | null = DEFAULT_BASE_URL;

  async listModels(apiKey: string, options?: { baseUrl?: string }): Promise<Model[]> {
    const baseUrl = options?.baseUrl ?? DEFAULT_BASE_URL;
    const res = await fetch(new URL("/models", baseUrl).toString(), {
      headers: this.headers(apiKey),
    });
    if (!res.ok) {
      throw new Error(`Gemini listModels failed: HTTP ${res.status}`);
    }
    const data = (await res.json()) as { models?: GeminiModel[] };
    return (data.models ?? []).map((m) => {
      const id = m.name.replace(/^models\//, "");
      return {
        id,
        name: m.displayName ?? id,
        contextWindow: m.inputTokenLimit ?? null,
        supportsTools: true,
        supportsVision: true,
        supportsReasoning: false,
      };
    });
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
      "Content-Type": "application/json",
      // Gemini accepts Bearer or ?key=. We use Bearer here; the key may also be passed
      // as a query param by the caller via baseUrl.
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    };
  }

  private modelPath(model: string): string {
    return model.startsWith("models/") ? model : `models/${model}`;
  }

  async *chat(request: ChatRequest): AsyncIterable<StreamChunk> {
    const baseUrl = optionsBaseUrl(request);
    const url = new URL(`${this.modelPath(request.model)}:streamGenerateContent`, baseUrl).toString();

    // Append key as query param if present in baseUrl already or via apiKey fallback.
    // Gemini supports ?key= as an alternative to Bearer.
    const systemText = request.messages
      .filter((m) => m.role === "system")
      .map((m) => m.content ?? "")
      .join("\n\n");

    const contents: GeminiContent[] = [];
    for (const msg of request.messages) {
      if (msg.role === "system") continue;
      const role = msg.role === "assistant" ? "model" : "user";
      contents.push({ role, parts: [{ text: msg.content ?? "" }] });
    }

    const tools = request.tools ?? [];
    const body: GeminiRequest = {
      contents,
      systemInstruction: systemText ? { parts: [{ text: systemText }] } : undefined,
      generationConfig: {
        temperature: request.temperature ?? undefined,
        topP: request.topP ?? undefined,
        maxOutputTokens: request.maxTokens ?? undefined,
        ...(tools.length > 0
          ? {
              tools: [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description ?? "", parameters: t.parameters })) }],
              toolConfig: { functionCallingConfig: { mode: "AUTO" } },
            }
          : {}),
      },
    };

    // Remove undefined keys.
    const clean = (o: Record<string, unknown>) => {
      for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
      return o;
    };
    clean(body as unknown as Record<string, unknown>);
    if (body.generationConfig) clean(body.generationConfig as unknown as Record<string, unknown>);

    const res = await fetch(url, {
      method: "POST",
      headers: { ...this.headers(request.apiKey), "Content-Type": "application/json" },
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

        let parsed: GeminiChunk;
        try {
          parsed = JSON.parse(data);
        } catch {
          continue;
        }

        if (parsed.usageMetadata && !usageEmitted) {
          usageEmitted = true;
          yield {
            type: "text",
            usage: {
              inputTokens: parsed.usageMetadata.promptTokenCount ?? null,
              outputTokens: parsed.usageMetadata.candidatesTokenCount ?? null,
              totalTokens: parsed.usageMetadata.totalTokenCount ?? null,
            },
          };
        }

        for (const cand of parsed.candidates ?? []) {
          for (const part of cand.content?.parts ?? []) {
            if (part.text) {
              yield { type: "text", delta: part.text };
            }
            if (part.functionCall) {
              yield {
                type: "toolCall",
                toolCallId: part.functionCall.name,
                toolName: part.functionCall.name,
                toolArgs: JSON.stringify(part.functionCall.args),
              };
              yield {
                type: "toolResult",
                toolCallId: part.functionCall.name,
                toolName: part.functionCall.name,
                toolArgs: JSON.stringify(part.functionCall.args),
              };
            }
          }
          if (cand.finishReason) {
            yield { type: "done" };
          }
        }
      }
    }
    yield { type: "done" };
  }
}

function optionsBaseUrl(request: ChatRequest): string {
  return request.baseUrl ?? DEFAULT_BASE_URL;
}
