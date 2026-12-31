/**
 * Provider routes for the RoStudio-AI bridge.
 *
 *   GET    /providers                      - list all providers from registry
 *   GET    /providers/:id                  - get a single provider
 *   POST   /providers/:id/test-key         - test an API key (calls listModels)
 *   GET    /providers/:id/models           - list live models for a key
 *   POST   /keys                           - save a labeled key (encrypted)
 *   GET    /keys/:providerId               - list saved keys (values withheld)
 *   DELETE /keys/:providerId/:label        - remove a saved key
 *   POST   /keys/:providerId/:label/default - set default key for provider
 */

import { FastifyPluginAsync } from "fastify";
import {
  createAdapter,
  getProvider,
  listProviders,
  type ProviderEntry,
} from "@rostudio/providers";
import { keyStorage, type SavedKey } from "../storage/keychain";
import { requireSessionToken } from "../auth/session";

export const providersRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook("onRequest", (req, reply, done) => {
    const check = requireSessionToken(req.headers as Record<string, string | string[] | undefined>);
    if (!check.ok) {
      return reply.status(401).send({ error: check.error });
    }
    done();
  });

  // List all providers (registry metadata only - no keys).
  fastify.get("/providers", async (_req, reply) => {
    return listProviders();
  });

  // Get a single provider.
  fastify.get<{ Params: { id: string } }>(
    "/providers/:id",
    async (req, reply) => {
      const provider = getProvider(req.params.id);
      if (!provider) {
        return reply.status(404).send({ error: "Provider not found" });
      }
      return provider;
    },
  );

  // Test an API key against the provider's listModels endpoint.
  fastify.post<{
    Params: { id: string };
    Body: { apiKey: string; baseUrl?: string | null };
  }>("/providers/:id/test-key", async (req, reply) => {
    const provider = getProvider(req.params.id);
    if (!provider) {
      return reply.status(404).send({ error: "Provider not found" });
    }
    const adapter = createAdapter(provider);
    try {
      const result = await adapter.testKey(req.body.apiKey, {
        baseUrl: req.body.baseUrl ?? provider.baseUrl ?? undefined,
      });
      return result;
    } catch (err) {
      return reply.status(500).send({
        ok: false,
        providerId: provider.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // List live models for a provider using a given key.
  fastify.post<{
    Params: { id: string };
    Body: { apiKey: string; baseUrl?: string | null };
  }>("/providers/:id/models", async (req, reply) => {
    const provider = getProvider(req.params.id);
    if (!provider) {
      return reply.status(404).send({ error: "Provider not found" });
    }
    const adapter = createAdapter(provider);
    try {
      const models = await adapter.listModels(req.body.apiKey, {
        baseUrl: req.body.baseUrl ?? provider.baseUrl ?? undefined,
      });
      return {
        providerId: provider.id,
        models: models.map((m) => ({
          id: m.id,
          name: m.name,
          contextWindow: m.contextWindow,
          supportsTools: m.supportsTools,
          supportsVision: m.supportsVision,
          supportsReasoning: m.supportsReasoning,
        })),
      };
    } catch (err) {
      return reply.status(500).send({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // Save a labeled API key (encrypted at rest).
  fastify.post<{
    Body: { providerId: string; label: string; apiKey: string; isDefault?: boolean };
  }>("/keys", async (req, reply) => {
    const { providerId, label, apiKey, isDefault } = req.body;
    if (!providerId || !label || !apiKey) {
      return reply.status(400).send({ error: "providerId, label, and apiKey are required" });
    }
    try {
      await keyStorage.set(providerId, label, apiKey);
      if (isDefault) {
        await keyStorage.setDefault(providerId, label);
      }
      return { ok: true, providerId, label };
    } catch (err) {
      return reply.status(500).send({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // List saved keys for a provider (values withheld - never return the key).
  fastify.get<{ Params: { providerId: string } }>(
    "/keys/:providerId",
    async (req, reply) => {
      try {
        return await keyStorage.list(req.params.providerId);
      } catch (err) {
        return reply.status(500).send({
          error: err instanceof Error ? err.message : String(err),
        });
      }
    },
  );

  // Remove a saved key.
  fastify.delete<{ Params: { providerId: string; label: string } }>(
    "/keys/:providerId/:label",
    async (req, reply) => {
      try {
        await keyStorage.remove(req.params.providerId, req.params.label);
        return { ok: true };
      } catch (err) {
        return reply.status(500).send({
          error: err instanceof Error ? err.message : String(err),
        });
      }
    },
  );

  // Set the default key for a provider.
  fastify.post<{ Params: { providerId: string; label: string } }>(
    "/keys/:providerId/:label/default",
    async (req, reply) => {
      try {
        await keyStorage.setDefault(req.params.providerId, req.params.label);
        return { ok: true, providerId: req.params.providerId, label: req.params.label };
      } catch (err) {
        return reply.status(500).send({
          error: err instanceof Error ? err.message : String(err),
        });
      }
    },
  );
};
