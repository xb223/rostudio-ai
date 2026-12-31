/**
 * Read tool implementations.
 *
 * These send JSON-RPC requests to the connected Roblox Studio plugin session
 * and wait for the plugin to execute the Luau and return results. All reads
 * are safe (no state change).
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

const readTools = [
  {
    definition: {
      name: "get_explorer_tree",
      description: "Returns the Studio Explorer tree rooted at a path, up to a depth limit.",
      inputSchema: z.object({
        path: z.string().describe("Explorer path, e.g. Workspace or game.Players"),
        depth: z.number().min(1).max(10).default(3),
      }),
      outputSchema: z.object({
        root: z.string(),
        instances: z.array(z.object({
          name: z.string(),
          className: z.string(),
          path: z.string(),
          children: z.array(z.any()).optional(),
        })),
      }),
    },
    impl: async (input: any, ctx: Ctx) => {
      const { path, depth = 3 } = input;
      requireSession(ctx);
      return pluginSessions.sendRequest(ctx.sessionId, {
        jsonrpc: "2.0",
        method: "rostudio.tools.get_explorer_tree",
        params: { path, depth },
      });
    },
  },
  {
    definition: {
      name: "get_properties",
      description: "Returns the property bag of a single instance.",
      inputSchema: z.object({
        path: z.string().describe("Explorer path to the instance"),
      }),
      outputSchema: z.object({
        path: z.string(),
        className: z.string(),
        properties: z.record(z.any()),
      }),
    },
    impl: async (input: any, ctx: Ctx) => {
      const { path } = input;
      requireSession(ctx);
      return pluginSessions.sendRequest(ctx.sessionId, {
        jsonrpc: "2.0",
        method: "rostudio.tools.get_properties",
        params: { path },
      });
    },
  },
  {
    definition: {
      name: "search_instances",
      description: "Find instances by class name or name query.",
      inputSchema: z.object({
        query: z.string().optional(),
        className: z.string().optional(),
        limit: z.number().min(1).max(500).default(50),
      }),
      outputSchema: z.array(z.object({ path: z.string(), name: z.string(), className: z.string() })),
    },
    impl: async (input: any, ctx: Ctx) => {
      const { query, className, limit = 50 } = input;
      requireSession(ctx);
      return pluginSessions.sendRequest(ctx.sessionId, {
        jsonrpc: "2.0",
        method: "rostudio.tools.search_instances",
        params: { query, className, limit },
      });
    },
  },
  {
    definition: {
      name: "read_script",
      description: "Read the source of a Script/LocalScript/ModuleScript.",
      inputSchema: z.object({
        path: z.string().describe("Explorer path to the script"),
      }),
      outputSchema: z.object({
        path: z.string(),
        source: z.string(),
        size: z.number(),
      }),
    },
    impl: async (input: any, ctx: Ctx) => {
      const { path } = input;
      requireSession(ctx);
      return pluginSessions.sendRequest(ctx.sessionId, {
        jsonrpc: "2.0",
        method: "rostudio.tools.read_script",
        params: { path },
      });
    },
  },
  {
    definition: {
      name: "get_selection",
      description: "Returns the currently selected instances in Studio.",
      inputSchema: z.object({}),
      outputSchema: z.array(z.object({ path: z.string(), name: z.string(), className: z.string() })),
    },
    impl: async (_input: any, ctx: Ctx) => {
      requireSession(ctx);
      return pluginSessions.sendRequest(ctx.sessionId, {
        jsonrpc: "2.0",
        method: "rostudio.tools.get_selection",
        params: {},
      });
    },
  },
  {
    definition: {
      name: "get_output_logs",
      description: "Recent Studio Output window logs.",
      inputSchema: z.object({
        limit: z.number().min(1).max(1000).default(100),
        level: z.enum(["Error", "Warning", "Info", "Output"]).optional(),
      }),
      outputSchema: z.array(z.object({
        time: z.string(),
        level: z.string(),
        message: z.string(),
        source: z.string().optional(),
      })),
    },
    impl: async (input: any, ctx: Ctx) => {
      const { limit = 100, level } = input;
      requireSession(ctx);
      return pluginSessions.sendRequest(ctx.sessionId, {
        jsonrpc: "2.0",
        method: "rostudio.tools.get_output_logs",
        params: { limit, level },
      });
    },
  },
  {
    definition: {
      name: "get_studio_state",
      description: "Studio run/edit/playtest state and active place.",
      inputSchema: z.object({}),
      outputSchema: z.object({
        mode: z.enum(["edit", "run", "play", "serverClient"]),
        placeName: z.string().nullable(),
        placeId: z.number().nullable(),
      }),
    },
    impl: async (_input: any, ctx: Ctx) => {
      requireSession(ctx);
      return pluginSessions.sendRequest(ctx.sessionId, {
        jsonrpc: "2.0",
        method: "rostudio.tools.get_studio_state",
        params: {},
      });
    },
  },
];

for (const { definition, impl } of readTools) {
  registerTool(definition, impl);
}
