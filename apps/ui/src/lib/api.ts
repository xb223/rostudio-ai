/**
 * RoStudio-AI UI API client.
 *
 * Talks to the local bridge (http://127.0.0.1:8765 by default). The bridge
 * presents a random per-session token; the UI reads it from the bridge's
 * /api/v1/health?session=1 response header or stores it after the first call.
 *
 * For simplicity the session token is passed via Authorization: Bearer header.
 * In a real Tauri build the token would be passed through the Tauri invoke layer.
 */

import axios, { AxiosInstance, InternalAxiosRequestConfig } from "axios";

const BASE_URL = import.meta.env.VITE_BRIDGE_URL ?? "http://127.0.0.1:8765";

let sessionToken: string | null = null;

export function setSessionToken(token: string | null) {
  sessionToken = token;
}

export function getSessionToken(): string | null {
  return sessionToken;
}

export const api: AxiosInstance = axios.create({
  baseURL: BASE_URL,
  headers: { "Content-Type": "application/json" },
});

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (sessionToken) {
    config.headers["Authorization"] = `Bearer ${sessionToken}`;
    config.headers["X-Session-Token"] = sessionToken;
  }
  return config;
});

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

export interface SavedKey {
  providerId: string;
  label: string;
  testedAt?: string;
  testOk?: boolean;
  isDefault?: boolean;
}

export interface Model {
  id: string;
  name?: string;
  contextWindow: number | null;
  supportsTools: boolean;
  supportsVision: boolean;
  supportsReasoning: boolean;
}

export async function fetchProviders(): Promise<Provider[]> {
  const { data } = await api.get<Provider[]>("/api/v1/providers");
  return data;
}

export async function fetchProvider(id: string): Promise<Provider> {
  const { data } = await api.get<Provider>(`/api/v1/providers/${id}`);
  return data;
}

export async function testKey(
  providerId: string,
  apiKey: string,
  baseUrl?: string | null,
): Promise<{ ok: boolean; modelCount?: number; error?: string; latencyMs?: number }> {
  const { data } = await api.post(`/api/v1/providers/${providerId}/test-key`, {
    apiKey,
    baseUrl,
  });
  return data;
}

export async function fetchModels(
  providerId: string,
  apiKey: string,
  baseUrl?: string | null,
): Promise<{ providerId: string; models: Model[] }> {
  const { data } = await api.post(`/api/v1/providers/${providerId}/models`, {
    apiKey,
    baseUrl,
  });
  return data;
}

export async function saveKey(
  providerId: string,
  label: string,
  apiKey: string,
  isDefault?: boolean,
): Promise<{ ok: boolean; providerId: string; label: string }> {
  const { data } = await api.post("/api/v1/keys", {
    providerId,
    label,
    apiKey,
    isDefault,
  });
  return data;
}

export async function listKeys(providerId: string): Promise<SavedKey[]> {
  const { data } = await api.get<SavedKey[]>(`/api/v1/keys/${providerId}`);
  return data;
}

export async function removeKey(providerId: string, label: string): Promise<void> {
  await api.delete(`/api/v1/keys/${providerId}/${encodeURIComponent(label)}`);
}

export async function setDefaultKey(providerId: string, label: string): Promise<void> {
  await api.post(`/api/v1/keys/${providerId}/${encodeURIComponent(label)}/default`);
}

export async function fetchHealth(): Promise<{ status: string; session: boolean; version: string }> {
  const { data } = await api.get<{ status: string; session: boolean; version: string }>("/api/v1/health");
  // Capture the session token once the bridge confirms it's initialized.
  if (data.session && !sessionToken) {
    // The token is delivered out-of-band (e.g. via Tauri or shown in setup).
    // For local dev the UI reads it from the bridge startup log; here we
    // keep it as a placeholder the user enters in settings.
  }
  return data;
}

export async function chatStream(
  body: {
    providerId: string;
    label?: string;
    apiKey?: string;
    baseUrl?: string | null;
    model: string;
    messages: Array<{ role: string; content: string | null; toolCallId?: string }>;
    tools?: Array<{ name: string; description: string; parameters: Record<string, unknown> }>;
    temperature?: number | null;
    maxTokens?: number | null;
    topP?: number | null;
    stream?: boolean;
  },
  onChunk: (chunk: string) => void,
): Promise<void> {
  const res = await fetch(`${BASE_URL}/api/v1/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(sessionToken ? { Authorization: `Bearer ${sessionToken}`, "X-Session-Token": sessionToken } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!res.body || !res.ok) throw new Error(`Chat failed: HTTP ${res.status}`);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    onChunk(decoder.decode(value, { stream: true }));
  }
}
