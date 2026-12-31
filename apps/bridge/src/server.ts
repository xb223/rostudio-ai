/**
 * RoStudio-AI bridge server.
 *
 * Fastify + ws server bound to 127.0.0.1 only. Holds provider adapters, the
 * agent loop, tool registry, and key storage. Exposes REST + WebSocket for
 * the Roblox Studio plugin and the desktop/web UI.
 */

import fastify, { FastifyInstance } from "fastify";
import fastifyCors from "fastify-cors";
import fastifyRateLimit from "fastify-rate-limit";
import fastifyWebsocket from "@fastify/websocket";
import { providersRoutes } from "./routes/providers";
import { chatRoutes } from "./routes/chat";
import { pluginWs } from "./transport/websocket";
import { httpRpc } from "./transport/http-rpc";
import "./tools/ping"; // register the ping tool implementation
import "./tools/read"; // register read tool implementations
import "./tools/edit"; // register edit tool implementations (+ undo)
import "./tools/playtest"; // register playtest tool implementations
import { initSession, getSessionToken } from "./auth/session";
import pino from "pino";

type App = ReturnType<typeof fastify>;

export async function buildServer(): Promise<App> {
  const app: App = fastify({
    logger: pino({ level: process.env.LOG_LEVEL ?? "info" }),
    // (listening host is restricted in .listen() below)
  });

  // CORS restricted to localhost origins used by the plugin/UI.
  app.register(fastifyCors as any, {
    origin: (origin: string | undefined, cb: (err: Error | null, ok?: boolean) => void) => {
      if (!origin) return cb(null, true);
      const allowed = /^https?:\/\/localhost(:\d+)?$/;
      if (allowed.test(origin)) return cb(null, true);
      return cb(new Error("CORS not allowed for this origin"), false);
    },
    credentials: true,
  });

  // Rate limit to protect against brute-force key testing.
  app.register(fastifyRateLimit as any, {
    max: 60,
    timeWindow: 60 * 1000,
  });

  // WebSocket must be registered before routes that use `websocket: true`.
  app.register(fastifyWebsocket as any);

  app.register(providersRoutes, { prefix: "/api/v1" });
  app.register(chatRoutes, { prefix: "/api/v1" });
  app.register(pluginWs, { prefix: "/api/v1" });
  app.register(httpRpc, { prefix: "/api/v1" });

  // Health endpoint (no auth required - localhost only anyway).
  app.get("/api/v1/health", async () => {
    return { status: "ok", session: !!getSessionToken(), version: "0.1.0" };
  });

  return app;
}

export async function start(opts: { port: number; host?: string }): Promise<App> {
  initSession();
  const app = await buildServer();
  const host = opts.host ?? "127.0.0.1";
  await app.listen({ port: opts.port, host });
  app.log.info(
    `RoStudio-AI bridge listening on http://${host}:${opts.port} | session token initialized`,
  );
  return app;
}

if (require.main === module) {
  const port = parseInt(process.env.PORT ?? "8765", 10);
  const host = process.env.HOST ?? "127.0.0.1";
  start({ port, host }).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
