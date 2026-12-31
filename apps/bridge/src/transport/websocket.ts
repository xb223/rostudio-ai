/**
 * WebSocket transport for the Roblox Studio plugin.
 *
 *   GET /api/v1/plugin/ws   (Authorization: Bearer <session-token>)
 *
 * Frames are JSON-RPC messages. The bridge responds with JSON-RPC responses.
 * Heartbeat (rostudio.heartbeat) keeps the connection alive.
 */

import { FastifyPluginAsync } from "fastify";
import { pluginSessions } from "../plugin/session";
import { executeRequest } from "../executor";
import { requireSessionToken } from "../auth/session";
import {
  makeError,
  makeNotification,
  ERROR_PARSE,
  ERROR_INVALID_REQUEST,
  ERROR_INTERNAL,
} from "../protocol";

export const pluginWs: FastifyPluginAsync = async (fastify) => {
  fastify.get("/plugin/ws", { websocket: true } as any, async (conn: any, req: any) => {
    const check = requireSessionToken(req.headers as Record<string, string | string[] | undefined>);
    if (!check.ok) {
      conn.socket.close(4001, check.error);
      return;
    }

    let session: any = null;

    conn.socket.on("message", (raw: Buffer | string) => {
      const text = typeof raw === "string" ? raw : raw.toString("utf8");
      let parsed: any;
      try {
        parsed = JSON.parse(text);
      } catch {
        conn.socket.send(JSON.stringify(makeError(null, ERROR_PARSE, "Invalid JSON")));
        return;
      }

      // If this is a response to a request the bridge sent to the plugin, route it.
      if (parsed.id != null && (parsed.result !== undefined || parsed.error)) {
        if (session) pluginSessions.handleResponse(session.id, parsed);
        return;
      }

      if (parsed.method === "rostudio.handshake" && !session) {
        const hs = pluginSessions.handshake(
          { id: "", pluginId: "unknown", send: (m: string) => {} } as any,
          parsed.params,
        );
        session = pluginSessions.create("unknown", (m: string) => conn.socket.send(m));
        pluginSessions.handshake(session, parsed.params);
        conn.socket.send(JSON.stringify({ jsonrpc: "2.0", id: parsed.id, result: hs }));
        conn.socket.send(JSON.stringify(makeNotification("rostudio.session:established", { sessionId: session.id })));
        return;
      }

      if (!session) {
        conn.socket.send(JSON.stringify(makeError(parsed.id, ERROR_INVALID_REQUEST, "Handshake required")));
        return;
      }

      if (parsed.method === "rostudio.heartbeat") {
        pluginSessions.heartbeat(session.id);
        conn.socket.send(JSON.stringify({ jsonrpc: "2.0", id: parsed.id, result: { ok: true } }));
        return;
      }

      const ctx = { pluginId: session.pluginId, sessionId: session.id };
      executeRequest(parsed, ctx).then((response: any) => {
        if (response) conn.socket.send(JSON.stringify(response));
      }).catch((err: Error) => {
        conn.socket.send(JSON.stringify(makeError(parsed.id, ERROR_INTERNAL, err.message)));
      });
    });

    conn.socket.on("close", () => {
      if (session) pluginSessions.destroy(session.id);
    });
    conn.socket.on("error", () => {
      if (session) pluginSessions.destroy(session.id);
    });
  });
};
