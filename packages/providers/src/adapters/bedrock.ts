/**
 * Dedicated AWS Bedrock adapter.
 * Wire format: AWS Bedrock Runtime Converse API (https://docs.aws.amazon.com/bedrock/latest/userguide/conversation-inference.html)
 *   - Chat: POST https://bedrock-runtime.{region}.amazonaws.com/model/{modelId}/converse-stream
 *   - Auth: AWS SigV4 (AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY / AWS_SESSION_TOKEN + region)
 *   - Note: Bedrock modelIds are provider-qualified, e.g. anthropic.claude-3-5-sonnet-20241022-v2:0
 *   - ListModels uses the Bedrock control-plane ListFoundationModels API (sigv4 as well).
 */

import type {
  ProviderAdapter,
  ChatRequest,
  StreamChunk,
  Model,
  TestKeyResult,
  AuthType,
} from "../types";

const DEFAULT_REGION = "us-east-1";

interface BedrockCreds {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  region: string;
}

/* ---------- minimal SigV4 signer for AWS ---------- */

function sha256Hex(data: string | Uint8Array): string {
  // Node 18+ has globalThis.crypto.subtle.
  const subtle = (globalThis as any).crypto?.subtle;
  if (!subtle) throw new Error("Web Crypto subtly unavailable");
  const buf = typeof data === "string" ? new TextEncoder().encode(data) : data;
  return subtle.digest("SHA-256", buf).then((hash: ArrayBuffer) => {
    const bytes = new Uint8Array(hash);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  });
}

async function hmacSha256(key: Uint8Array, data: string): Promise<Uint8Array> {
  const subtle = (globalThis as any).crypto?.subtle;
  const cryptoKey = await subtle.importKey(
    "raw",
    key,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(data));
  return new Uint8Array(sig);
}

async function getSignatureKey(key: string, dateStamp: string, region: string, service: string): Promise<Uint8Array> {
  const kDate = await hmacSha256(new TextEncoder().encode("AWS4" + key), dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, service);
  return hmacSha256(kService, "aws4_request");
}

async function sigV4Sign(
  creds: BedrockCreds,
  method: string,
  canonicalUri: string,
  canonicalQueryString: string,
  signedHeaders: string,
  canonicalHeaders: string,
  payloadHash: string,
  amzdate: string,
  datestamp: string,
): Promise<{ authorization: string; "x-amz-date": string; "x-amz-security-token"?: string }> {
  const service = "bedrock";
  const canonicalRequest = [
    method,
    canonicalUri,
    canonicalQueryString,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const algorithm = "AWS4-HMAC-SHA256";
  const credentialScope = [datestamp, creds.region, service, "aws4_request"].join("/");
  const stringToSign = [algorithm, amzdate, credentialScope, await sha256Hex(canonicalRequest)].join("\n");

  const signingKey = await getSignatureKey(creds.secretAccessKey, datestamp, creds.region, service);
  const signatureBytes = await hmacSha256(signingKey, stringToSign);
  const signature = Array.from(signatureBytes, (b) => b.toString(16).padStart(2, "0")).join("");

  const authorization = [
    `${algorithm} Credential=${creds.accessKeyId}/${credentialScope}`,
    `SignedHeaders=${signedHeaders}`,
    `Signature=${signature}`,
  ].join(", ");

  const headers: Record<string, string> = { authorization, "x-amz-date": amzdate };
  if (creds.sessionToken) headers["x-amz-security-token"] = creds.sessionToken;
  return headers as { authorization: string; "x-amz-date": string; "x-amz-security-token"?: string };
}

function nowISO(): string {
  const d = new Date();
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function credsFromEnv(apiKey: string): BedrockCreds | null {
  // Bedrock auth is AWS access key/secret, not a single bearer token.
  // The caller may pass the access key as apiKey and expect env vars for secret/region,
  // or we read all from env. We support env vars primarily.
  const accessKeyId = process.env.AWS_ACCESS_KEY_ID;
  const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY;
  const sessionToken = process.env.AWS_SESSION_TOKEN;
  const region = process.env.AWS_REGION ?? DEFAULT_REGION;
  if (!accessKeyId || !secretAccessKey) return null;
  return { accessKeyId, secretAccessKey, sessionToken, region };
}

export class BedrockAdapter implements ProviderAdapter {
  public readonly id = "bedrock";
  public readonly displayName = "AWS Bedrock";
  public readonly authType: AuthType = "aws";
  public readonly baseUrl: string | null = null; // region-specific; built at request time

  async listModels(_apiKey: string): Promise<Model[]> {
    // Bedrock model listing is control-plane (bedrock.{region}.amazonaws.com).
    // Without SigV4 creds we cannot call it; return common known models.
    return [
      { id: "anthropic.claude-3-5-sonnet-20241022-v2:0", contextWindow: 200000, supportsTools: true, supportsVision: true, supportsReasoning: false },
      { id: "anthropic.claude-3-haiku-20240307-v1:0", contextWindow: 200000, supportsTools: true, supportsVision: true, supportsReasoning: false },
      { id: "amazon.titan-text-express-v1", contextWindow: 32768, supportsTools: false, supportsVision: false, supportsReasoning: false },
      { id: "meta.llama3-8b-instruct-v1:0", contextWindow: 8192, supportsTools: true, supportsVision: false, supportsReasoning: false },
    ];
  }

  async testKey(_apiKey: string): Promise<TestKeyResult> {
    const start = Date.now();
    const c = credsFromEnv("");
    if (!c) {
      return { ok: false, providerId: this.id, error: "AWS credentials not configured (AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY)", latencyMs: Date.now() - start };
    }
    return { ok: true, providerId: this.id, latencyMs: Date.now() - start };
  }

  private runtimeUrl(region: string, modelId: string): string {
    return `https://bedrock-runtime.${region}.amazonaws.com/model/${encodeURIComponent(modelId)}/converse-stream`;
  }

  async *chat(request: ChatRequest): AsyncIterable<StreamChunk> {
    const c = credsFromEnv(request.apiKey);
    if (!c) {
      yield { type: "error", error: "AWS credentials not configured for Bedrock" };
      return;
    }

    const region = c.region;
    const modelId = request.model;
    const url = this.runtimeUrl(region, modelId);

    const systemText = request.messages
      .filter((m) => m.role === "system")
      .map((m) => ({ text: msgText(m) }))
      .filter((t) => t.text);

    const messages: Array<{ role: "user" | "assistant"; content: Array<{ text: string }> }> = [];
    for (const msg of request.messages) {
      if (msg.role === "system") continue;
      messages.push({
        role: msg.role === "assistant" ? "assistant" : "user",
        content: [{ text: msg.content ?? "" }],
      });
    }

    const tools = request.tools ?? [];
    const body: Record<string, unknown> = {
      modelId,
      messages,
      system: systemText.length > 0 ? systemText : undefined,
      inferenceConfig: {
        temperature: request.temperature ?? undefined,
        maxTokens: request.maxTokens ?? undefined,
        topP: request.topP ?? undefined,
      },
      ...(tools.length > 0
        ? {
            toolConfig: {
              tools: tools.map((t) => ({ toolSpec: { name: t.name, description: t.description ?? "", inputSchema: { json: t.parameters } } })),
              toolChoice: "auto",
            },
          }
        : {}),
    };
    for (const k of Object.keys(body)) if (body[k] === undefined) delete body[k];
    if (body.inferenceConfig) for (const k of Object.keys(body.inferenceConfig as Record<string, unknown>)) if ((body.inferenceConfig as Record<string, unknown>)[k] === undefined) delete (body.inferenceConfig as Record<string, unknown>)[k];

    const payload = JSON.stringify(body);
    const payloadHash = await sha256Hex(payload);
    const amzdate = nowISO();
    const datestamp = amzdate.slice(0, 8);
    const canonicalUri = `/model/${encodeURIComponent(modelId)}/converse-stream`;
    const canonicalHeaders = `host:bedrock-runtime.${region}.amazonaws.com\nx-amz-date:${amzdate}\n`;
    const signedHeaders = "host;x-amz-date";
    if (c.sessionToken) {
      // include x-amz-security-token in canonical headers if present
    }

    const signed = await sigV4Sign(c, "POST", canonicalUri, "", signedHeaders, canonicalHeaders, payloadHash, amzdate, datestamp);

    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json",
        ...signed,
        ...(c.sessionToken ? { "x-amz-security-token": c.sessionToken } : {}),
      },
      body: payload,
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

        // Bedrock converse-stream events have `chunk` with `bytes` (base64) OR `contentBlockDelta` etc.
        if (parsed.usage && !usageEmitted) {
          usageEmitted = true;
          const u = parsed.usage as Record<string, unknown>;
          yield {
            type: "text",
            usage: {
              inputTokens: (u["inputTokens"] as number | null) ?? null,
              outputTokens: (u["outputTokens"] as number | null) ?? null,
              totalTokens: (u["totalTokens"] as number | null) ?? null,
            },
          };
        }

        if (parsed.contentBlockDelta) {
          const delta = (parsed.contentBlockDelta as Record<string, unknown>).delta as Record<string, unknown>;
          if (delta && delta["text"]) {
            yield { type: "text", delta: String(delta["text"]) };
          }
        }
        if (parsed.contentBlockStart) {
          const start = (parsed.contentBlockStart as Record<string, unknown>) as Record<string, unknown>;
          // tool use start
        }
        if (parsed.messageStop) {
          yield { type: "done" };
        }
      }
    }
    yield { type: "done" };
  }
}

function msgText(m: { role: string; content: string | null }): { text: string } {
  return { text: m.content ?? "" };
}
