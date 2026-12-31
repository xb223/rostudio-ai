/**
 * HTTP RPC transport for the Roblox Studio plugin (HttpService-friendly).
 *
 *   POST /api/v1/rpc   (Authorization: Bearer <session-token>)
 *   Body: { id, method, params }   (JSON-RPC request)
 *   Returns: { id, result } | { id, error }
 *
 * The request blocks until the tool completes or the request timeout elapses.
 * This is the fallback when WebSocket is unavailable in Studio.
 */

import { FastifyPluginAsync } from "fastify";
import { executeRequest } from "../executor";
import { pluginSessions } from "../plugin/session";
import { requireSessionToken } from "../auth/session";
import {
  makeError,
  ERROR_PARSE,
  ERROR_INVALID_REQUEST,
  ERROR_INTERNAL,
} from "../protocol";

export const httpRpc: FastifyPluginAsync = async (fastify) => {
  fastify.post<{ Body: unknown }>("/rpc", async (req, reply) => {
    const check = requireSessionToken(req.headers as Record<string, string | string[] | undefined>);
    if (!check.ok) {
      return reply.status(401).send({ error: check.error });
    }

    let parsed: any;
    try {
      parsed = typeof req.body === "string" ? JSON.parse(req.body) : (req.body as any);
    } catch {
      return reply.status(400).send(makeError(null, ERROR_PARSE, "Invalid JSON"));
    }

    if (!parsed || typeof parsed.method !== "string") {
      return reply.status(400).send(makeError(parsed?.id ?? null, ERROR_INVALID_REQUEST, "Not a valid JSON-RPC request"));
    }

    // Handshake over HTTP: create or resume a session.
    if (parsed.method === "rostudio.handshake") {
      const session = pluginSessions.create("http-plugin", (m: string) => {
        // No persistent send channel for pure HTTP; responses are inline.
      });
      const hs = pluginSessions.handshake(session, parsed.params);
      return reply.send({ jsonrpc: "2.0", id: parsed.id, result: hs, sessionId: session.id });
    }

    const ctx = { pluginId: "http-plugin", sessionId: "http" };
    try {
      const response = await executeRequest(parsed, ctx);
      if (response) return reply.send(response);
      return reply.status(204).send();
    } catch (err) {
      return reply.status(500).send(makeError(parsed.id, ERROR_INTERNAL, err instanceof Error ? err.message : String(err)));
    }
  });
};
