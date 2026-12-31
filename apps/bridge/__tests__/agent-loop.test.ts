import { describe, it, expect } from "vitest";
import { runAgentLoop } from "../src/agent/loop";
import { pluginSessions } from "../src/plugin/session";
import { registerTool } from "../src/toolImplementations";
import { z } from "zod";
import type { ProviderAdapter, StreamChunk } from "@rostudio/providers";

function asyncIterable(chunks: StreamChunk[]) {
  let i = 0;
  return {
    [Symbol.asyncIterator]() {
      return this;
    },
    async next() {
      if (i >= chunks.length) return { done: true as const };
      return { value: chunks[i++] };
    },
  };
}

class FakeLLM implements ProviderAdapter {
  public readonly id = "fake";
  public readonly displayName = "Fake";
  public readonly authType = "none" as const;
  public readonly baseUrl = null;
  private calls = 0;
  async listModels(): Promise<any[]> { return []; }
  async testKey(): Promise<any> { return { ok: true, providerId: "fake" }; }
  chat(): AsyncIterable<StreamChunk> {
    this.calls++;
    const chunks: StreamChunk[] =
      this.calls === 1
        ? [
            { type: "toolCall", toolCallId: "tc1", toolName: "get_explorer_tree", toolArgs: "" },
            { type: "text", delta: "Explorer read." },
            { type: "done" },
          ]
        : [{ type: "text", delta: "Done." }, { type: "done" }];
    return asyncIterable(chunks);
  }
}

registerTool(
  {
    name: "get_explorer_tree",
    description: "fake",
    inputSchema: z.object({ path: z.string() }),
    outputSchema: z.object({ root: z.string(), instances: z.array(z.any()) }),
  },
  async () => ({ root: "Workspace", instances: [] }),
);

describe("agent loop with fake LLM", () => {
  it("executes one tool-calling iteration then completes", async () => {
    const session = pluginSessions.create("plugin-1", () => {});
    session.isAlive = true;

    let resolvePending: ((v: unknown) => void) | null = null;
    const orig = pluginSessions.registerRequest.bind(pluginSessions);
    (pluginSessions as any).registerRequest = (id: string) =>
      new Promise((resolve) => {
        resolvePending = resolve;
      });

    const promise = runAgentLoop({
      goal: "Read the explorer",
      adapter: new FakeLLM(),
      apiKey: "x",
      model: "m",
      sessionId: session.id,
      pluginId: "plugin-1",
      iterations: 3,
      mode: "agent",
      approvalRequired: false,
    } as any);

    await new Promise((r) => setImmediate(r));
    if (resolvePending) resolvePending({ root: "Workspace", instances: [] });
    (pluginSessions as any).registerRequest = orig;

    const result = await promise;
    expect(result.ok).toBe(true);
    expect(result.stoppedReason).toBe("goal");
    expect(result.steps.length).toBeGreaterThan(0);
  });
});
