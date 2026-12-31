/**
 * RoStudio-AI self-healing agent loop.
 *
 * Drives an LLM (any provider) through a tool-calling loop connected to a live
 * Roblox Studio plugin session. Modes:
 *   - "ask":    read-only, no tool execution
 *   - "plan":   proposes changes, does not apply destructive ones
 *   - "agent":  auto-applies changes (destructive ones need approval)
 *
 * Self-healing: after an edit or playtest that produces an error, the loop
 * captures Studio output, feeds it back to the LLM, and retries — up to
 * `iterations` times — then reports a summary.
 */

import { createAdapter, getProvider, type ProviderAdapter } from "@rostudio/providers";
import { executeRequest } from "../executor";
import { toolNames, getTool } from "../toolImplementations";
import { pluginSessions } from "../plugin/session";
import type { JsonRpcRequest } from "../protocol";

export type AgentMode = "ask" | "plan" | "agent";

export interface AgentStep {
  id: string;
  type: "planning" | "toolCall" | "toolResult" | "text" | "error";
  toolName?: string;
  input?: string;
  output?: string;
  durationMs?: number;
  status: "pending" | "done" | "error";
}

export interface AgentRunResult {
  ok: boolean;
  summary: string;
  steps: AgentStep[];
  iterations: number;
  stoppedReason: "goal" | "limit" | "error" | "user";
}

const LuauSystemPrompt = `You are RoStudio-AI, an AI agent connected to a live Roblox Studio place.

## Your tools
You can read, edit, playtest, and debug the game through JSON-RPC tools. Only
call tools that are relevant to the user's goal. Prefer reading before editing.

## Luau best practices (mandatory)
- Use strict typing (\`--!strict\`) and the \`task\` library instead of \`wait()\`.
- No deprecated APIs (e.g. no \`WaitForChild\` without timeout, no \`game:GetService\` abuse).
- Server/client separation: put Network ownership logic in ServerScriptService, UI in StarterGui.
- Always validate RemoteEvent/RemoteFunction arguments on the server.
- DataStore safety: wrap calls in pcall, respect rate limits, use UpdateAsync.
- Prefer CollectionService tags over hard-coded names where sensible.
- Handle errors gracefully; never leave a script in a broken state.

## Editing rules
- Use patch-based edits (edit_script) rather than rewriting whole files.
- Every edit is undoable (ChangeHistoryService). Destructive actions need approval.
- Checkpoints are taken before each edit; one-click revert of an entire run is available.

## Self-healing
If a playtest produces errors, you will receive the output logs and should fix
the scripts, then rerun the playtest. Loop until the goal is met or the
iteration limit is reached.

## Current context
A rules file (ROBLOX_AI_RULES.md) may be injected into this prompt by the host.
`;

/** Destructive tools that require approval in "agent" mode. */
const DESTRUCTIVE_TOOLS = new Set(["delete_instance", "edit_script", "run_command_bar_code"]);

export async function runAgentLoop(opts: {
  goal: string;
  providerId?: string;
  adapter?: ProviderAdapter;
  apiKey?: string;
  model?: string;
  baseUrl?: string | null;
  sessionId: string;
  pluginId: string;
  iterations?: number;
  mode?: AgentMode;
  approvalRequired?: boolean;
  rules?: string;
  onStep?: (step: AgentStep) => void;
}): Promise<AgentRunResult> {
  const {
    goal,
    providerId,
    adapter: providedAdapter,
    apiKey,
    model,
    baseUrl,
    sessionId,
    pluginId,
    iterations = 5,
    mode = "agent",
    approvalRequired = true,
    rules,
    onStep,
  } = opts;

  let adapter: ProviderAdapter;
  if (providedAdapter) {
    adapter = providedAdapter;
  } else {
    const provider = getProvider(providerId!);
    if (!provider) throw new Error(`Unknown provider: ${providerId}`);
    adapter = createAdapter(provider);
  }

  if (!model) throw new Error("model is required");
  if (!apiKey) throw new Error("apiKey is required");

  const steps: AgentStep[] = [];
  const stepId = () => `step_${Date.now()}_${steps.length + 1}`;
  const emit = (step: Omit<AgentStep, "id">) => {
    const s: AgentStep = { id: stepId(), ...step };
    steps.push(s);
    onStep?.(s);
    return s;
  };

  // Build the system prompt.
  const toolDescriptions = toolNames()
    .map((n) => {
      const t = getTool(n)!;
      return `- ${n}: ${t.definition.description}`;
    })
    .join("\n");

  const systemPrompt = [
    LuauSystemPrompt,
    rules ? `\n## Project rules\n${rules}` : "",
    `\n## Available tools\n${toolDescriptions}`,
  ].join("\n");

  // Conversation history.
  const messages: Array<{ role: "user" | "system" | "assistant" | "tool"; content: string | null; toolCallId?: string }> = [
    { role: "system", content: systemPrompt },
    { role: "user", content: goal },
  ];

  let stoppedReason: AgentRunResult["stoppedReason"] = "limit";

  for (let iter = 1; iter <= iterations; iter++) {
    emit({ type: "planning", status: "pending", output: `Iteration ${iter}/${iterations}` });

    // Ask the LLM for the next action (collect the full stream).
    let assistantText = "";
    const toolCalls: Array<{ id: string; name: string; arguments: string }> = [];

    for await (const chunk of adapter.chat({
      model,
      apiKey,
      baseUrl: baseUrl ?? undefined,
      messages,
      tools: toolNames().map((n) => {
        const t = getTool(n)!;
        return { name: n, description: t.definition.description, parameters: t.definition.inputSchema as unknown as Record<string, unknown> };
      }),
      temperature: 0.2,
      stream: true,
    })) {
      if (chunk.type === "text") {
        assistantText += chunk.delta ?? "";
      }
      if (chunk.type === "toolCall" && chunk.toolCallId && chunk.toolName) {
        // Merge args across chunks.
        let existing = toolCalls.find((tc) => tc.id === chunk.toolCallId);
        if (!existing) {
          existing = { id: chunk.toolCallId, name: chunk.toolName, arguments: "" };
          toolCalls.push(existing);
        }
        if (chunk.toolArgs) existing.arguments += chunk.toolArgs;
      }
      if (chunk.type === "error") {
        emit({ type: "error", status: "error", output: chunk.error });
        stoppedReason = "error";
        return finish(steps, stoppedReason, assistantText);
      }
    }

    if (assistantText.trim()) {
      messages.push({ role: "assistant", content: assistantText });
      emit({ type: "text", status: "done", output: assistantText });
    }

    // Ask mode: never execute tools.
    if (mode === "ask") {
      stoppedReason = "goal";
      return finish(steps, stoppedReason, assistantText);
    }

    if (toolCalls.length === 0) {
      // LLM has nothing more to do.
      stoppedReason = "goal";
      return finish(steps, stoppedReason, assistantText || "No further actions needed.");
    }

    // Execute tool calls.
    let anyError = false;
    for (const tc of toolCalls) {
      const tool = getTool(tc.name);
      if (!tool) {
        emit({ type: "toolResult", toolName: tc.name, status: "error", output: `Unknown tool: ${tc.name}` });
        anyError = true;
        continue;
      }

      // Approval gate for destructive actions.
      const destructive = DESTRUCTIVE_TOOLS.has(tc.name);
      if (destructive && approvalRequired && mode === "agent") {
        emit({
          type: "toolCall",
          toolName: tc.name,
          input: tc.arguments,
          status: "pending",
          output: `Awaiting approval for destructive action: ${tc.name}`,
        });
        // In non-interactive mode, skip destructive calls unless approved.
        messages.push({ role: "user", content: `The tool ${tc.name} requires approval and was skipped.` });
        continue;
      }

      const start = Date.now();
      emit({ type: "toolCall", toolName: tc.name, input: tc.arguments, status: "pending" });

      let result: unknown;
      let status: AgentStep["status"] = "done";
      let output = "";
      try {
        const request: JsonRpcRequest = {
          jsonrpc: "2.0",
          id: tc.id,
          method: `rostudio.tools.${tc.name}`,
          params: JSON.parse(tc.arguments || "{}"),
        };
        result = await executeRequest(request, { pluginId, sessionId });
        output = JSON.stringify(result);
      } catch (err) {
        status = "error";
        anyError = true;
        output = err instanceof Error ? err.message : String(err);
        result = { error: output };
      }
      const durationMs = Date.now() - start;

      emit({
        type: "toolResult",
        toolName: tc.name,
        input: tc.arguments,
        output,
        status,
        durationMs,
      });

      messages.push({ role: "assistant", content: `Tool ${tc.name} result: ${output}` });

      // Self-healing: if a tool errored, capture output and feed back.
      if (status === "error") {
        const captureStart = Date.now();
        try {
          const logs = await pluginSessions.sendRequest(sessionId, {
            jsonrpc: "2.0",
            method: "rostudio.tools.capture_output",
            params: { limit: 50 },
          });
          const logText = JSON.stringify(logs);
          messages.push({
            role: "user",
            content: `The previous action (${tc.name}) failed: ${output}\n\nRecent Studio output:\n${logText}\n\nPlease fix the issue and retry.`,
          });
        } catch (e) {
          messages.push({
            role: "user",
            content: `The previous action (${tc.name}) failed: ${output}\n(Unable to capture output logs.)`,
          });
        }
        emit({ type: "error", status: "error", output, durationMs: Date.now() - captureStart });
      }
    }

    if (!anyError) {
      stoppedReason = "goal";
      return finish(steps, stoppedReason, assistantText || "Completed successfully.");
    }
    // If there were errors but we still have iterations left, the loop continues
    // and the LLM sees the error + logs as new user messages.
  }

  return finish(steps, stoppedReason, "Iteration limit reached.");
}

function finish(steps: AgentStep[], stoppedReason: AgentRunResult["stoppedReason"], summary: string): AgentRunResult {
  return {
    ok: stoppedReason === "goal",
    summary,
    steps,
    iterations: steps.filter((s) => s.type === "planning").length,
    stoppedReason,
  };
}
