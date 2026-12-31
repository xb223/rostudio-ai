/**
 * RoStudio-AI CLI API client.
 * Talks to the local bridge (http://127.0.0.1:8765 by default).
 */

import axios, { AxiosInstance } from "axios";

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

export function createApi(baseURL: string): AxiosInstance {
  return axios.create({
    baseURL,
    headers: { "Content-Type": "application/json" },
  });
}

export async function fetchProviders(baseURL: string): Promise<Provider[]> {
  const { data } = await axios.get<Provider[]>(`${baseURL}/api/v1/providers`);
  return data;
}

export async function fetchProvider(baseURL: string, id: string): Promise<Provider> {
  const { data } = await axios.get<Provider>(`${baseURL}/api/v1/providers/${id}`);
  return data;
}

export async function testKey(
  baseURL: string,
  providerId: string,
  apiKey: string,
): Promise<{ ok: boolean; modelCount?: number; error?: string; latencyMs?: number }> {
  const { data } = await axios.post(`${baseURL}/api/v1/providers/${providerId}/test-key`, {
    apiKey,
  });
  return data;
}

export async function fetchModels(
  baseURL: string,
  providerId: string,
  apiKey: string,
): Promise<{ providerId: string; models: Model[] }> {
  const { data } = await axios.post(`${baseURL}/api/v1/providers/${providerId}/models`, {
    apiKey,
  });
  return data;
}

export async function saveKey(
  baseURL: string,
  providerId: string,
  label: string,
  apiKey: string,
  isDefault?: boolean,
): Promise<{ ok: boolean; providerId: string; label: string }> {
  const { data } = await axios.post(`${baseURL}/api/v1/keys`, {
    providerId,
    label,
    apiKey,
    isDefault,
  });
  return data;
}

export async function listKeys(baseURL: string, providerId: string): Promise<SavedKey[]> {
  const { data } = await axios.get<SavedKey[]>(`${baseURL}/api/v1/keys/${providerId}`);
  return data;
}

export async function setDefaultKey(baseURL: string, providerId: string, label: string): Promise<void> {
  await axios.post(`${baseURL}/api/v1/keys/${providerId}/${encodeURIComponent(label)}/default`);
}

export async function chatStream(
  baseURL: string,
  body: {
    providerId: string;
    apiKey: string;
    model: string;
    messages: ChatMessage[];
    temperature?: number | null;
    stream?: boolean;
  },
  onChunk: (chunk: string) => void,
): Promise<void> {
  const res = await fetch(`${baseURL}/api/v1/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok || !res.body) {
    throw new Error(`Chat failed: HTTP ${res.status}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() ?? "";
    for (const part of parts) {
      onChunk(part + "\n\n");
    }
  }
  // flush remaining
  if (buffer.trim()) {
    onChunk(buffer);
  }
}

export async function fetchHealth(baseURL: string): Promise<{
  status: string;
  session: boolean;
  version: string;
}> {
  const { data } = await axios.get<{ status: string; session: boolean; version: string }>(
    `${baseURL}/api/v1/health`,
  );
  return data;
}
