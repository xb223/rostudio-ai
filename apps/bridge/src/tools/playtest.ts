/**
 * Playtest tool implementations.
 *
 * These send JSON-RPC requests to the connected Roblox Studio plugin session,
 * which drives StudioTestService / RunService to play, run, and observe the
 * game live. Results (logs, errors, viewport state) stream back.
 */

import { z } from "zod";
import { registerTool } from "../toolImplementations";
import { pluginSessions } from "../plugin/session";

interface Ctx { sessionId: string }

function requireSession(ctx: Ctx) {
  const s = pluginSessions.get(ctx.sessionId);
  if (!s || !s.isAlive) {
    throw new Error(`Plugin session ${ctx.sessionId} is not connected`);
  }
  return s;
}

const playtestTools = [
  {
    definition: {
      name: "start_playtest",
      description: "Start a playtest (Play / Run / Play Here) in Studio.",
      inputSchema: z.object({
        mode: z.enum(["Play", "Run", "Play Here"]).default("Play"),
      }),
      outputSchema: z.object({
        playtestId: z.string(),
        mode: z.string(),
        started: z.boolean(),
      }),
    },
    impl: async (input: any, ctx: Ctx) => {
      const { mode = "Play" } = input;
      requireSession(ctx);
      return pluginSessions.sendRequest(ctx.sessionId, {
        jsonrpc: "2.0",
        method: "rostudio.tools.start_playtest",
        params: { mode },
      });
    },
  },
  {
    definition: {
      name: "stop_playtest",
      description: "Stop a running playtest.",
      inputSchema: z.object({ playtestId: z.string().optional() }),
      outputSchema: z.object({ stopped: z.boolean() }),
    },
    impl: async (input: any, ctx: Ctx) => {
      requireSession(ctx);
      return pluginSessions.sendRequest(ctx.sessionId, {
        jsonrpc: "2.0",
        method: "rostudio.tools.stop_playtest",
        params: input,
      });
    },
  },
  {
    definition: {
      name: "start_server_client_test",
      description: "Start a multi-client server+client test (N clients).",
      inputSchema: z.object({
        numClients: z.number().min(1).max(8).default(2),
      }),
      outputSchema: z.object({
        testId: z.string(),
        clients: z.number(),
        started: z.boolean(),
      }),
    },
    impl: async (input: any, ctx: Ctx) => {
      requireSession(ctx);
      return pluginSessions.sendRequest(ctx.sessionId, {
        jsonrpc: "2.0",
        method: "rostudio.tools.start_server_client_test",
        params: input,
      });
    },
  },
  {
    definition: {
      name: "capture_output",
      description: "Capture client + server logs, errors, warnings, stack traces.",
      inputSchema: z.object({
        playtestId: z.string().optional(),
        since: z.number().optional(), // ms since
        level: z.enum(["Error", "Warning", "Info", "Output"]).optional(),
      }),
      outputSchema: z.array(z.object({
        time: z.string(),
        level: z.string(),
        message: z.string(),
        source: z.string().optional(),
        stack: z.string().optional(),
        client: z.boolean().optional(),
      })),
    },
    impl: async (input: any, ctx: Ctx) => {
      requireSession(ctx);
      return pluginSessions.sendRequest(ctx.sessionId, {
        jsonrpc: "2.0",
        method: "rostudio.tools.capture_output",
        params: input,
      });
    },
  },
  {
    definition: {
      name: "run_luau_in_playtest",
      description: "Inject a Luau snippet into the running playtest (simulate input, fire remotes, assert).",
      inputSchema: z.object({
        playtestId: z.string(),
        source: z.string(),
        runOn: z.enum(["server", "client", "all"]).default("server"),
      }),
      outputSchema: z.object({
        result: z.any(),
        passed: z.boolean().optional(),
        message: z.string().optional(),
      }),
    },
    impl: async (input: any, ctx: Ctx) => {
      requireSession(ctx);
      return pluginSessions.sendRequest(ctx.sessionId, {
        jsonrpc: "2.0",
        method: "rostudio.tools.run_luau_in_playtest",
        params: input,
      });
    },
  },
  {
    definition: {
      name: "take_screenshot",
      description: "Take a screenshot of the running playtest viewport.",
      inputSchema: z.object({ playtestId: z.string().optional() }),
      outputSchema: z.object({ imageUrl: z.string(), ok: z.boolean() }),
    },
    impl: async (input: any, ctx: Ctx) => {
      requireSession(ctx);
      return pluginSessions.sendRequest(ctx.sessionId, {
        jsonrpc: "2.0",
        method: "rostudio.tools.take_screenshot",
        params: input,
      });
    },
  },
  {
    definition: {
      name: "get_viewport_state",
      description: "Read live viewport/camera state during play.",
      inputSchema: z.object({ playtestId: z.string().optional() }),
      outputSchema: z.object({
        cameraPosition: z.array(z.number()).length(3).optional(),
        viewportSize: z.array(z.number()).length(2).optional(),
      }),
    },
    impl: async (input: any, ctx: Ctx) => {
      requireSession(ctx);
      return pluginSessions.sendRequest(ctx.sessionId, {
        jsonrpc: "2.0",
        method: "rostudio.tools.get_viewport_state",
        params: input,
      });
    },
  },
  {
    definition: {
      name: "read_live_game_state",
      description: "Read live game state during play (workspace values, player data, remote traffic).",
      inputSchema: z.object({
        playtestId: z.string(),
        paths: z.array(z.string()).optional(),
      }),
      outputSchema: z.object({ state: z.record(z.any()) }),
    },
    impl: async (input: any, ctx: Ctx) => {
      requireSession(ctx);
      return pluginSessions.sendRequest(ctx.sessionId, {
        jsonrpc: "2.0",
        method: "rostudio.tools.read_live_game_state",
        params: input,
      });
    },
  },
];

for (const { definition, impl } of playtestTools) {
  registerTool(definition, impl);
}
