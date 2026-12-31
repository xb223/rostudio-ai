import { z } from "zod";

/**
 * RoStudio-AI tool registry scaffold.
 *
 * Every Roblox capability exposed to the agent (read, edit, playtest, debug)
 * is registered here with a Zod input schema so the bridge can validate and
 * execute tool calls from any LLM provider.
 */

export interface ToolDefinition<Input = unknown, Output = unknown> {
  name: string;
  description: string;
  inputSchema: z.ZodType<Input>;
  outputSchema?: z.ZodType<Output>;
}

export class ToolRegistry {
  private tools = new Map<string, ToolDefinition>();

  register(tool: ToolDefinition) {
    this.tools.set(tool.name, tool);
  }

  get(name: string): ToolDefinition | undefined {
    return this.tools.get(name);
  }

  list(): ToolDefinition[] {
    return Array.from(this.tools.values());
  }
}

export const registry = new ToolRegistry();
