/**
 * Dedicated Google Vertex AI adapter.
 * Wire format: Vertex AI prediction endpoints (https://cloud.google.com/vertex-ai/generative-ai/docs)
 *   - Chat: POST https://{location}-aiplatform.googleapis.com/v1/projects/{project}/locations/{location}/publishers/{publisher}/models/{model}:streamRawPredict
 *   - Auth: Bearer token from Google Cloud (Application Default Credentials / gcloud auth print-access-token)
 *   - Requires: GOOGLE_APPLICATION_CREDENTIALS or gcloud auth; project + location configured.
 */

import type {
  ProviderAdapter,
  ChatRequest,
  StreamChunk,
  Model,
  TestKeyResult,
  AuthType,
} from "../types";

const DEFAULT_LOCATION = "us-central1";
const DEFAULT_PUBLISHER = "google";

interface VertexCreds {
  project: string | null;
  location: string;
  accessToken: string | null;
}

function credsFromEnv(): VertexCreds {
  const project = process.env.GOOGLE_CLOUD_PROJECT ?? process.env.GCLOUD_PROJECT ?? null;
  const location = process.env.GOOGLE_CLOUD_LOCATION ?? DEFAULT_LOCATION;
  // Token is obtained out-of-band (gcloud auth print-access-token) and passed via header;
  // we read it from GOOGLE_ACCESS_TOKEN env if set.
  const accessToken = process.env.GOOGLE_ACCESS_TOKEN ?? null;
  return { project, location, accessToken };
}

export class VertexAdapter implements ProviderAdapter {
  public readonly id = "vertex-ai";
  public readonly displayName = "Google Vertex AI";
  public readonly authType: AuthType = "google-cloud";
  public readonly baseUrl: string | null = null;

  async listModels(_apiKey: string): Promise<Model[]> {
    // Vertex models are publisher-qualified; listing requires project creds.
    return [
      { id: "gemini-2.0-flash", contextWindow: 1048576, supportsTools: true, supportsVision: true, supportsReasoning: false },
      { id: "gemini-2.5-pro-preview", contextWindow: 2000000, supportsTools: true, supportsVision: true, supportsReasoning: true },
      { id: "gemini-1.5-pro", contextWindow: 2000000, supportsTools: true, supportsVision: true, supportsReasoning: false },
      { id: "gemini-1.5-flash", contextWindow: 1048576, supportsTools: true, supportsVision: true, supportsReasoning: false },
    ];
  }

  async testKey(_apiKey: string): Promise<TestKeyResult> {
    const start = Date.now();
    const c = credsFromEnv();
    if (!c.accessToken || !c.project) {
      return {
        ok: false,
        providerId: this.id,
        error: "Vertex requires GOOGLE_CLOUD_PROJECT + a GCP access token (GOOGLE_ACCESS_TOKEN or gcloud auth print-access-token)",
        latencyMs: Date.now() - start,
      };
    }
    return { ok: true, providerId: this.id, latencyMs: Date.now() - start };
  }

  private endpoint(request: ChatRequest, c: VertexCreds): string | null {
    if (!c.project || !c.accessToken) return null;
    // Model id may be publisher-qualified (e.g. gemini-2.0-flash) or full path.
    let model = request.model;
    let publisher = DEFAULT_PUBLISHER;
    if (model.includes("/")) {
      const parts = model.split("/");
      if (parts.length === 2) { publisher = parts[0]; model = parts[1]; }
    }
    return `https://${c.location}-aiplatform.googleapis.com/v1/projects/${c.project}/locations/${c.location}/publishers/${publisher}/models/${model}:streamRawPredict`;
  }

  async *chat(request: ChatRequest): AsyncIterable<StreamChunk> {
    const c = credsFromEnv();
    if (!c.accessToken || !c.project) {
      yield {
        type: "error",
        error: "Vertex requires GOOGLE_CLOUD_PROJECT + GOOGLE_ACCESS_TOKEN (or gcloud auth print-access-token)",
      };
      return;
    }

    const url = this.endpoint(request, c);
    if (!url) {
      yield { type: "error", error: "Vertex endpoint could not be built (missing project)" };
      return;
    }

    const systemText = request.messages
      .filter((m) => m.role === "system")
      .map((m) => m.content ?? "")
      .join("\n\n");

    const contents: Array<{ role: "user" | "model"; parts: Array<{ text?: string }> }> = [];
    for (const msg of request.messages) {
      if (msg.role === "system") continue;
      contents.push({
        role: msg.role === "assistant" ? "model" : "user",
        parts: [{ text: msg.content ?? "" }],
      });
    }

    const tools = request.tools ?? [];
    const body: Record<string, unknown> = {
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
    for (const k of Object.keys(body)) if (body[k] === undefined) delete body[k];
    if (body.generationConfig) for (const k of Object.keys(body.generationConfig as Record<string, unknown>)) if ((body.generationConfig as Record<string, unknown>)[k] === undefined) delete (body.generationConfig as Record<string, unknown>)[k];

    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${c.accessToken}`,
        "x-goog-user-project": c.project,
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
        if (!data) continue;

        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(data);
        } catch {
          continue;
        }

        if (parsed.usageMetadata && !usageEmitted) {
          usageEmitted = true;
          const u = parsed.usageMetadata as Record<string, unknown>;
          yield {
            type: "text",
            usage: {
              inputTokens: (u["promptTokenCount"] as number | null) ?? null,
              outputTokens: (u["candidatesTokenCount"] as number | null) ?? null,
              totalTokens: (u["totalTokenCount"] as number | null) ?? null,
            },
          };
        }

        for (const cand of (parsed.candidates ?? []) as Array<Record<string, unknown>>) {
          const content = (cand.content ?? {}) as Record<string, unknown>;
          for (const part of ((content.parts ?? []) as Array<Record<string, unknown>>)) {
            if (part.text) yield { type: "text", delta: String(part.text) };
            if (part.functionCall) {
              const fc = part.functionCall as Record<string, unknown>;
              yield {
                type: "toolCall",
                toolCallId: String(fc.name),
                toolName: String(fc.name),
                toolArgs: JSON.stringify(fc.args),
              };
              yield {
                type: "toolResult",
                toolCallId: String(fc.name),
                toolName: String(fc.name),
                toolArgs: JSON.stringify(fc.args),
              };
            }
          }
        }
      }
    }
    yield { type: "done" };
  }
}
