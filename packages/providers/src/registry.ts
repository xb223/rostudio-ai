/**
 * Provider registry loader.
 *
 * Reads the declarative providers.json registry so new providers can be added
 * by PR without touching code. Provides lookup by id and category helpers.
 *
 * The registry file is resolved robustly because this module runs both from
 * compiled dist (packages/providers/dist) and from source under vitest
 * (packages/providers/src).
 */

import { readFileSync, statSync } from "fs";
import { join, resolve } from "path";
import type { ProviderRegistry, ProviderEntry } from "./types";

function resolveRegistryPath(): string {
  const candidates = [
    join(__dirname, "providers.json"), // src/ or dist/
    join(__dirname, "..", "providers.json"), // package root
    join(__dirname, "..", "src", "providers.json"), // dist -> src
    resolve(process.cwd(), "packages/providers/src/providers.json"), // cwd-based
  ];
  for (const c of candidates) {
    try {
      if (statSync(c).isFile()) return c;
    } catch {}
  }
  return candidates[0];
}

const REGISTRY_PATH = resolveRegistryPath();

let cachedRegistry: ProviderRegistry | null = null;

export function loadRegistry(): ProviderRegistry {
  if (cachedRegistry) return cachedRegistry;
  const raw = readFileSync(REGISTRY_PATH, "utf-8");
  cachedRegistry = JSON.parse(raw) as ProviderRegistry;
  return cachedRegistry;
}

export function getProvider(id: string): ProviderEntry | undefined {
  return loadRegistry().providers.find((p) => p.id === id);
}

export function listProviders(): ProviderEntry[] {
  return loadRegistry().providers;
}

export function listOpenAICompatibleProviders(): ProviderEntry[] {
  return listProviders().filter((p) => p.adapter === "openai-compatible");
}

export function listDedicatedAdapterProviders(): ProviderEntry[] {
  return listProviders().filter((p) => p.adapter !== "openai-compatible");
}

export function listLocalProviders(): ProviderEntry[] {
  return listProviders().filter(
    (p) =>
      p.authType === "none" ||
      (p.baseUrl != null && p.baseUrl.startsWith("http://localhost")) ||
      p.id === "custom-openai-compatible",
  );
}

export function providerUsesOpenAICompatibleAdapter(entry: ProviderEntry): boolean {
  return entry.adapter === "openai-compatible";
}
