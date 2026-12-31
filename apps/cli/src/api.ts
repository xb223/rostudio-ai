/**
 * RoStudio-AI CLI API client.
 * Uses native fetch (Node 18+). No axios needed.
 */

const BRIDGE_URL = process.env.ROSTUDIO_BRIDGE_URL ?? "http://127.0.0.1:8765";

export interface Provider {
  id: string;
  displayName: string;
  authType: string;
  adapter: string;
  baseUrl: string | null;
  keyEnv: string | null;
  logo: string | null;
  capabilities: {
    supportsTools: boolean;
    supportsVision: boolean;
    supportsReasoning: boolean;
    supportsStreaming: boolean;
  };
  defaultModel: string | null;
  contextWindow: number | null;
  models: Array<{
    id: string;
    contextWindow: number | null;
    supportsTools: boolean;
    supportsVision: boolean;
    supportsReasoning: boolean;
  }>;
}

export interface Model {
  id: string;
  name?: string;
  contextWindow: number | null;
  supportsTools: boolean;
  supportsVision: boolean;
  supportsReasoning: boolean;
}

export interface SavedKey {
  providerId: string;
  label: string;
  testedAt?: string;
  testOk?: boolean;
  isDefault?: boolean;
}

export interface ChatMessage {
  role: string;
  content: string | null;
  toolCallId?: string;
}

async function request(path: string, opts: Record<string, unknown> = {}): Promise<unknown> {
  const res = await fetch(`${BRIDGE_URL}${path}`, {
    headers: { "Content-Type": "application/json", ...(opts.headers as Record<string, string>) },
    ...opts,
  } as RequestInit);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const ct = res.headers.get("content-type") ?? "";
  if (ct.includes("application/json")) return res.json();
  return res.text();
}

export async function fetchProviders(): Promise<Provider[]> {
  return (await request("/api/v1/providers")) as Provider[];
}

export async function testKey(providerId: string, apiKey: string): Promise<{ ok: boolean; modelCount?: number; error?: string; latencyMs?: number }> {
  return (await request(`/api/v1/providers/${providerId}/test-key`, {
    method: "POST",
    body: JSON.stringify({ apiKey }),
  })) as { ok: boolean; modelCount?: number; error?: string; latencyMs?: number };
}

export async function fetchModels(providerId: string, apiKey: string): Promise<{ providerId: string; models: Model[] }> {
  return (await request(`/api/v1/providers/${providerId}/models`, {
    method: "POST",
    body: JSON.stringify({ apiKey }),
  })) as { providerId: string; models: Model[] };
}

export async function saveKey(providerId: string, label: string, apiKey: string, isDefault?: boolean): Promise<{ ok: boolean; providerId: string; label: string }> {
  return (await request(`/api/v1/keys`, {
    method: "POST",
    body: JSON.stringify({ providerId, label, apiKey, isDefault }),
  })) as { ok: boolean; providerId: string; label: string };
}

export async function listKeys(providerId: string): Promise<SavedKey[]> {
  return (await request(`/api/v1/keys/${providerId}`)) as SavedKey[];
}

export async function fetchHealth(): Promise<{ status: string; session: boolean; version: string }> {
  return (await request("/api/v1/health")) as { status: string; session: boolean; version: string };
}
