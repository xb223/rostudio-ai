/**
 * Bridge-level tool registry.
 *
 * Holds each tool's Zod schema definition AND its async implementation.
 * This is the bridge's source of truth for executable tools; the @rostudio/tools
 * package provides the shared ToolDefinition type and schema helpers.
 */

import { type ToolDefinition } from "@rostudio/tools";

export type ToolImpl<Input = unknown, Output = unknown> = (
  input: Input,
  ctx: { pluginId: string; sessionId: string },
) => Promise<Output>;

interface RegisteredTool {
  definition: ToolDefinition;
  impl: ToolImpl<any, any>;
}

const tools = new Map<string, RegisteredTool>();

export function registerTool(
  definition: ToolDefinition,
  impl: ToolImpl<any, any>,
) {
  tools.set(definition.name, { definition, impl });
}

export function getTool(name: string): RegisteredTool | undefined {
  return tools.get(name);
}

export function listTools(): RegisteredTool[] {
  return Array.from(tools.values());
}

export function toolNames(): string[] {
  return Array.from(tools.keys());
}
