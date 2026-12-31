/**
 * Edit tool implementations.
 *
 * All edits run inside ChangeHistoryService in Studio (via the plugin) so they
 * are undoable. The bridge assigns each edit a `changeId` and records it in a
 * change history so the agent can undo/revert an entire run.
 */

import { z } from "zod";
import { registerTool } from "../toolImplementations";
import { pluginSessions } from "../plugin/session";

interface Ctx { sessionId: string }

export interface ChangeRecord {
  changeId: string;
  tool: string;
  params: Record<string, unknown>;
  result: unknown;
  timestamp: number;
  undoable: boolean;
}

const changeHistory = new Map<string, ChangeRecord[]>();
let changeCounter = 0;

export function nextChangeId(): string {
  return `change_${Date.now()}_${++changeCounter}`;
}

export function recordChange(pluginId: string, change: ChangeRecord): void {
  const list = changeHistory.get(pluginId) ?? [];
  list.push(change);
  changeHistory.set(pluginId, list);
}

export function getChanges(pluginId: string): ChangeRecord[] {
  return changeHistory.get(pluginId) ?? [];
}

export function clearChanges(pluginId: string): void {
  changeHistory.delete(pluginId);
}

function requireSession(ctx: { sessionId: string }) {
  const s = pluginSessions.get(ctx.sessionId);
  if (!s || !s.isAlive) {
    throw new Error(`Plugin session ${ctx.sessionId} is not connected`);
  }
  return s;
}

const editTools = [
  {
    definition: {
      name: "create_instance",
      description: "Create a new instance under a parent (undoable).",
      inputSchema: z.object({
        parentPath: z.string(),
        className: z.string(),
        name: z.string().optional(),
        properties: z.record(z.any()).optional(),
      }),
      outputSchema: z.object({ changeId: z.string(), path: z.string(), ok: z.boolean() }),
    },
    impl: async (params: any, ctx: Ctx) => {
      requireSession(ctx);
      const changeId = nextChangeId();
      const result = await pluginSessions.sendRequest(ctx.sessionId, {
        jsonrpc: "2.0",
        id: changeId,
        method: "rostudio.tools.create_instance",
        params,
      });
      recordChange(ctx.sessionId, { changeId, tool: "create_instance", params, result, timestamp: Date.now(), undoable: true });
      return { ...(result as Record<string, unknown>), changeId };
    },
  },
  {
    definition: {
      name: "delete_instance",
      description: "Delete an instance (destructive - requires approval).",
      inputSchema: z.object({
        path: z.string(),
        confirm: z.boolean().default(false),
      }),
      outputSchema: z.object({ changeId: z.string(), path: z.string(), ok: z.boolean() }),
    },
    impl: async (params: any, ctx: Ctx) => {
      if (!params.confirm) {
        throw new Error("delete_instance requires confirm=true (approval gate)");
      }
      requireSession(ctx);
      const changeId = nextChangeId();
      const result = await pluginSessions.sendRequest(ctx.sessionId, {
        jsonrpc: "2.0",
        id: changeId,
        method: "rostudio.tools.delete_instance",
        params: { path: params.path },
      });
      recordChange(ctx.sessionId, { changeId, tool: "delete_instance", params, result, timestamp: Date.now(), undoable: true });
      return { ...(result as Record<string, unknown>), changeId };
    },
  },
  {
    definition: {
      name: "set_property",
      description: "Set a single property on an instance (undoable).",
      inputSchema: z.object({
        path: z.string(),
        property: z.string(),
        value: z.any(),
      }),
      outputSchema: z.object({ changeId: z.string(), ok: z.boolean() }),
    },
    impl: async (params: any, ctx: Ctx) => {
      requireSession(ctx);
      const changeId = nextChangeId();
      const result = await pluginSessions.sendRequest(ctx.sessionId, {
        jsonrpc: "2.0",
        id: changeId,
        method: "rostudio.tools.set_property",
        params,
      });
      recordChange(ctx.sessionId, { changeId, tool: "set_property", params, result, timestamp: Date.now(), undoable: true });
      return { ...(result as Record<string, unknown>), changeId };
    },
  },
  {
    definition: {
      name: "move_instance",
      description: "Move an instance to a new parent (undoable).",
      inputSchema: z.object({
        path: z.string(),
        parentPath: z.string(),
      }),
      outputSchema: z.object({ changeId: z.string(), ok: z.boolean() }),
    },
    impl: async (params: any, ctx: Ctx) => {
      requireSession(ctx);
      const changeId = nextChangeId();
      const result = await pluginSessions.sendRequest(ctx.sessionId, {
        jsonrpc: "2.0",
        id: changeId,
        method: "rostudio.tools.move_instance",
        params,
      });
      recordChange(ctx.sessionId, { changeId, tool: "move_instance", params, result, timestamp: Date.now(), undoable: true });
      return { ...(result as Record<string, unknown>), changeId };
    },
  },
  {
    definition: {
      name: "clone_instance",
      description: "Clone an instance (undoable).",
      inputSchema: z.object({
        path: z.string(),
        parentPath: z.string(),
      }),
      outputSchema: z.object({ changeId: z.string(), clonePath: z.string(), ok: z.boolean() }),
    },
    impl: async (params: any, ctx: Ctx) => {
      requireSession(ctx);
      const changeId = nextChangeId();
      const result = await pluginSessions.sendRequest(ctx.sessionId, {
        jsonrpc: "2.0",
        id: changeId,
        method: "rostudio.tools.clone_instance",
        params,
      });
      recordChange(ctx.sessionId, { changeId, tool: "clone_instance", params, result, timestamp: Date.now(), undoable: true });
      return { ...(result as Record<string, unknown>), changeId };
    },
  },
  {
    definition: {
      name: "create_script",
      description: "Create a new Script/LocalScript/ModuleScript (undoable).",
      inputSchema: z.object({
        parentPath: z.string(),
        className: z.enum(["Script", "LocalScript", "ModuleScript"]),
        name: z.string(),
        source: z.string().default("-- RoStudio-AI script\n"),
      }),
      outputSchema: z.object({ changeId: z.string(), path: z.string(), ok: z.boolean() }),
    },
    impl: async (params: any, ctx: Ctx) => {
      requireSession(ctx);
      const changeId = nextChangeId();
      const result = await pluginSessions.sendRequest(ctx.sessionId, {
        jsonrpc: "2.0",
        id: changeId,
        method: "rostudio.tools.create_script",
        params,
      });
      recordChange(ctx.sessionId, { changeId, tool: "create_script", params, result, timestamp: Date.now(), undoable: true });
      return { ...(result as Record<string, unknown>), changeId };
    },
  },
  {
    definition: {
      name: "edit_script",
      description: "Patch-based script edit (diff, not full rewrite). Undoable.",
      inputSchema: z.object({
        path: z.string(),
        // Unified diff or { find, replace } pairs.
        patch: z.string().describe("Unified diff or find/replace payload"),
      }),
      outputSchema: z.object({ changeId: z.string(), path: z.string(), ok: z.boolean() }),
    },
    impl: async (params: any, ctx: Ctx) => {
      requireSession(ctx);
      const changeId = nextChangeId();
      const result = await pluginSessions.sendRequest(ctx.sessionId, {
        jsonrpc: "2.0",
        id: changeId,
        method: "rostudio.tools.edit_script",
        params,
      });
      recordChange(ctx.sessionId, { changeId, tool: "edit_script", params, result, timestamp: Date.now(), undoable: true });
      return { ...(result as Record<string, unknown>), changeId };
    },
  },
  {
    definition: {
      name: "insert_toolbox_asset",
      description: "Insert a Toolbox asset by asset ID.",
      inputSchema: z.object({
        assetId: z.string(),
        parentPath: z.string().default("Workspace"),
      }),
      outputSchema: z.object({ changeId: z.string(), path: z.string(), ok: z.boolean() }),
    },
    impl: async (params: any, ctx: Ctx) => {
      requireSession(ctx);
      const changeId = nextChangeId();
      const result = await pluginSessions.sendRequest(ctx.sessionId, {
        jsonrpc: "2.0",
        id: changeId,
        method: "rostudio.tools.insert_toolbox_asset",
        params,
      });
      recordChange(ctx.sessionId, { changeId, tool: "insert_toolbox_asset", params, result, timestamp: Date.now(), undoable: true });
      return { ...(result as Record<string, unknown>), changeId };
    },
  },
  {
    definition: {
      name: "set_lighting",
      description: "Set Lighting properties (undoable).",
      inputSchema: z.object({
        properties: z.record(z.any()),
      }),
      outputSchema: z.object({ changeId: z.string(), ok: z.boolean() }),
    },
    impl: async (params: any, ctx: Ctx) => {
      requireSession(ctx);
      const changeId = nextChangeId();
      const result = await pluginSessions.sendRequest(ctx.sessionId, {
        jsonrpc: "2.0",
        id: changeId,
        method: "rostudio.tools.set_lighting",
        params,
      });
      recordChange(ctx.sessionId, { changeId, tool: "set_lighting", params, result, timestamp: Date.now(), undoable: true });
      return { ...(result as Record<string, unknown>), changeId };
    },
  },
  {
    definition: {
      name: "set_terrain",
      description: "Edit Terrain via Terrain API (undoable).",
      inputSchema: z.object({
        operation: z.enum(["fill", "replace", "clear"]),
        region: z.object({ min: z.array(z.number()).length(3), max: z.array(z.number()).length(3) }).optional(),
        material: z.string().optional(),
      }),
      outputSchema: z.object({ changeId: z.string(), ok: z.boolean() }),
    },
    impl: async (params: any, ctx: Ctx) => {
      requireSession(ctx);
      const changeId = nextChangeId();
      const result = await pluginSessions.sendRequest(ctx.sessionId, {
        jsonrpc: "2.0",
        id: changeId,
        method: "rostudio.tools.set_terrain",
        params,
      });
      recordChange(ctx.sessionId, { changeId, tool: "set_terrain", params, result, timestamp: Date.now(), undoable: true });
      return { ...(result as Record<string, unknown>), changeId };
    },
  },
  {
    definition: {
      name: "run_command_bar_code",
      description: "Execute arbitrary Luau via the Studio command bar.",
      inputSchema: z.object({
        code: z.string(),
      }),
      outputSchema: z.object({ result: z.any(), ok: z.boolean() }),
    },
    impl: async (input: any, ctx: Ctx) => {
      const { code } = input;
      requireSession(ctx);
      return pluginSessions.sendRequest(ctx.sessionId, {
        jsonrpc: "2.0",
        method: "rostudio.tools.run_command_bar_code",
        params: { code },
      });
    },
  },
  {
    definition: {
      name: "undo_change",
      description: "Undo a specific change by changeId.",
      inputSchema: z.object({ changeId: z.string() }),
      outputSchema: z.object({ ok: z.boolean() }),
    },
    impl: async (input: any, ctx: Ctx) => {
      const { changeId } = input;
      requireSession(ctx);
      const changes = getChanges(ctx.sessionId);
      const change = changes.find((c) => c.changeId === changeId);
      if (!change) throw new Error(`Unknown changeId: ${changeId}`);
      if (!change.undoable) throw new Error(`Change ${changeId} is not undoable`);
      const result = await pluginSessions.sendRequest(ctx.sessionId, {
        jsonrpc: "2.0",
        method: "rostudio.tools.undo_change",
        params: { changeId },
      });
      return { ok: true, ...(result as Record<string, unknown>) };
    },
  },
  {
    definition: {
      name: "undo_run",
      description: "Undo all changes from the most recent agent run (checkpoint).",
      inputSchema: z.object({ pluginId: z.string() }),
      outputSchema: z.object({ undone: z.number(), ok: z.boolean() }),
    },
    impl: async (input: any, ctx: Ctx) => {
      const { pluginId } = input;
      const changes = getChanges(pluginId);
      let undone = 0;
      for (let i = changes.length - 1; i >= 0; i--) {
        const c = changes[i];
        if (c.undoable) {
          await pluginSessions.sendRequest(ctx.sessionId, {
            jsonrpc: "2.0",
            method: "rostudio.tools.undo_change",
            params: { changeId: c.changeId },
          });
          undone++;
        }
      }
      clearChanges(pluginId);
      return { undone, ok: true };
    },
  },
];

for (const { definition, impl } of editTools) {
  registerTool(definition, impl);
}
