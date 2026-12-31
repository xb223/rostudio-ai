/**
 * RoStudio-AI Terminal CLI — Claude Code–style conversational chatbot.
 *
 * Just type and chat. The agent automatically reads, edits, playtests, and
 * debugs your Roblox game through tool calls. System-level slash commands:
 *   /provider  <name|#>   pick an LLM provider
 *   /key       <label>    save / test an API key
 *   /model     <name|#>   pick a live model
 *   /mode      <ask|plan|agent>   agent behavior
 *   /status              show configuration
 *   /help                show commands
 *   /exit                quit
 *
 * Anything else is sent as a chat message to the agent.
 */

import readline from "readline";
import chalk from "chalk";
import {
  fetchProviders,
  testKey,
  fetchModels,
  saveKey,
  listKeys,
  chatStream,
  fetchHealth,
  type Provider,
  type Model,
  type SavedKey,
  type ChatMessage,
} from "./api";

const BRIDGE_URL = process.env.ROSTUDIO_BRIDGE_URL ?? "http://127.0.0.1:8765";

// ---------------- state ----------------

let selectedProvider: Provider | null = null;
let selectedKeyLabel: string | null = null;
let apiKey: string | null = null;
let selectedModel: Model | null = null;
let mode: "ask" | "plan" | "agent" = "agent";
let bridgeConnected = false;
let messages: ChatMessage[] = [];

// ---------------- UI ----------------

const log = (msg: string) => process.stdout.write(msg + "\n");
const clearLine = () => process.stdout.write("\x1b[2K\x1b[1G");
const printPrompt = () => process.stdout.write(chalk.cyan.bold("> "));

const header = () => {
  log("");
  log(chalk.bold(chalk.magenta("╔════════════════════════════════════════╗")));
  log(chalk.bold(chalk.magenta("║     RoStudio-AI Terminal              ║")));
  log(chalk.bold(chalk.magenta("║   AI agent for Roblox Studio          ║")));
  log(chalk.bold(chalk.magenta("╚════════════════════════════════════════╝")));
  log(chalk.gray("Type a message to chat. Type /help for commands."));
  log("");
};

const statusLine = () => {
  const prov = selectedProvider ? chalk.green(selectedProvider.displayName) : chalk.red("none");
  const mod = selectedModel ? chalk.green(selectedModel.id) : chalk.red("none");
  const key = apiKey ? chalk.green("set") : chalk.red("unset");
  const conn = bridgeConnected ? chalk.green("connected") : chalk.yellow("disconnected");
  log(chalk.gray(`[provider: ${prov} | model: ${mod} | key: ${key} | mode: ${mode} | bridge: ${conn}]`));
};

const help = () => {
  log("");
  log(chalk.bold(chalk.cyan("Commands:")));
  log(`  ${chalk.yellow("/provider")} <name|#>   Pick an LLM provider`);
  log(`  ${chalk.yellow("/key")} <label>   Save & test an API key`);
  log(`  ${chalk.yellow("/model")} <name|#>  Pick a live model`);
  log(`  ${chalk.yellow("/mode")} <ask|plan|agent>   Set agent behavior`);
  log(`  ${chalk.yellow("/status")}          Show configuration`);
  log(`  ${chalk.yellow("/help")}            Show this help`);
  log(`  ${chalk.yellow("/exit")}            Quit`);
  log("");
  log(chalk.gray("Anything else is sent as a message to the agent."));
  log("");
};

// ---------------- provider / model listing ----------------

async function listProvidersSearch(search?: string) {
  let providers: Provider[];
  try {
    providers = await fetchProviders(BRIDGE_URL);
  } catch (err) {
    log(chalk.red(`Failed to fetch providers: ${err instanceof Error ? err.message : String(err)}`));
    return [];
  }
  if (search) {
    const s = search.toLowerCase();
    providers = providers.filter(
      (p) => p.displayName.toLowerCase().includes(s) || p.id.toLowerCase().includes(s),
    );
  }
  return providers;
}

async function selectProviderByIndex(index: number) {
  const providers = await listProvidersSearch();
  const p = providers[index - 1];
  if (!p) {
    log(chalk.red("Invalid selection."));
    return;
  }
  selectedProvider = p;
  selectedModel = null;
  apiKey = null;
  selectedKeyLabel = null;
  try {
    const keys = await listKeys(BRIDGE_URL, p.id);
    const def = keys.find((k) => k.isDefault) || keys[0];
    if (def) {
      selectedKeyLabel = def.label;
      log(chalk.gray(`Saved key: ${def.label} (${def.testOk === true ? "valid" : "untested"})`));
    }
  } catch {}
  log(chalk.green(`Provider: ${p.displayName}`));
  statusLine();
}

async function showProviders(search?: string) {
  const providers = await listProvidersSearch(search);
  if (providers.length === 0) {
    log(chalk.yellow("No providers found."));
    return;
  }
  log(chalk.bold(chalk.cyan(`Providers (${providers.length}):`)));
  providers.forEach((p, i) => {
    const cap: string[] = [];
    if (p.capabilities.supportsTools) cap.push("tools");
    if (p.capabilities.supportsVision) cap.push("vision");
    if (p.capabilities.supportsReasoning) cap.push("reasoning");
    log(`  ${chalk.gray(i + 1 + ".")} ${chalk.bold(p.displayName)} ${chalk.gray(`(${p.id})`)} ${chalk.gray(`[${cap.join(", ")}]`)}`);
  });
  log(chalk.gray("Use /provider <number> to select."));
}

async function handleKey(label?: string) {
  const provider = selectedProvider;
  if (!provider) {
    log(chalk.red("No provider selected. Use /provider first."));
    return;
  }

  if (!label) {
    try {
      const keys = await listKeys(BRIDGE_URL, provider.id);
      if (keys.length === 0) {
        log(chalk.yellow("No saved keys."));
      } else {
        log(chalk.bold(chalk.cyan(`Saved keys for ${provider.displayName}:`)));
        keys.forEach((k) => {
          const def = k.isDefault ? chalk.green(" [default]") : "";
          const ok = k.testOk === true ? chalk.green("valid") : k.testOk === false ? chalk.red("invalid") : chalk.gray("untested");
          log(`  ${chalk.bold(k.label)}${def} - ${ok}`);
        });
      }
    } catch (err) {
      log(chalk.red(`Failed to list keys: ${err instanceof Error ? err.message : String(err)}`));
    }
    return;
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const key = await new Promise<string | null>((resolve) => {
    rl.question(chalk.cyan(`API key for ${provider.displayName}: `), (ans) => {
      rl.close();
      resolve(ans.trim() || null);
    });
  });
  if (!key) {
    log(chalk.yellow("Cancelled."));
    return;
  }

  log(chalk.gray("Testing key…"));
  try {
    const result = await testKey(BRIDGE_URL, provider.id, key);
    if (result.ok) {
      log(chalk.green(`Key valid — ${result.modelCount ?? 0} models found.`));
      await saveKey(BRIDGE_URL, provider.id, label, key, true);
      apiKey = key;
      selectedKeyLabel = label;
      log(chalk.green(`Key saved as "${label}".`));
    } else {
      log(chalk.red(`Key invalid: ${result.error ?? "unknown error"}`));
    }
  } catch (err) {
    log(chalk.red(`Test failed: ${err instanceof Error ? err.message : String(err)}`));
  }
  statusLine();
}

async function showModels(search?: string) {
  if (!selectedProvider) {
    log(chalk.red("No provider selected. Use /provider first."));
    return;
  }
  if (!apiKey) {
    log(chalk.red("No API key set. Use /key <label> first."));
    return;
  }
  log(chalk.gray("Fetching live models…"));
  let models: Model[];
  try {
    const res = await fetchModels(BRIDGE_URL, selectedProvider.id, apiKey);
    models = res.models;
  } catch (err) {
    log(chalk.red(`Failed to fetch models: ${err instanceof Error ? err.message : String(err)}`));
    return;
  }
  if (search) {
    const s = search.toLowerCase();
    models = models.filter((m) => m.id.toLowerCase().includes(s) || (m.name ?? "").toLowerCase().includes(s));
  }
  if (models.length === 0) {
    log(chalk.yellow("No models found."));
    return;
  }
  log(chalk.bold(chalk.cyan(`Models for ${selectedProvider.displayName}:`)));
  models.forEach((m, i) => {
    const cap: string[] = [];
    if (m.supportsTools) cap.push("tools");
    if (m.supportsVision) cap.push("vision");
    if (m.supportsReasoning) cap.push("reasoning");
    const ctx = m.contextWindow ? `${(m.contextWindow / 1000).toFixed(0)}k ctx` : "ctx ?";
    log(`  ${chalk.gray(i + 1 + ".")} ${chalk.bold(m.id)} ${chalk.gray(`[${cap.join(", ")} | ${ctx}]`)}`);
  });
  log(chalk.gray("Use /model <number> to select."));
}

async function selectModelByIndex(index: number) {
  if (!selectedProvider || !apiKey) return;
  const res = await fetchModels(BRIDGE_URL, selectedProvider.id, apiKey);
  const m = res.models[index - 1];
  if (!m) {
    log(chalk.red("Invalid selection."));
    return;
  }
  selectedModel = m;
  log(chalk.green(`Model: ${m.id}`));
  statusLine();
}

async function handleMode(newMode?: string) {
  if (!newMode) {
    log(chalk.gray(`Mode: ${mode}`));
    return;
  }
  const m = newMode.toLowerCase() as "ask" | "plan" | "agent";
  if (!["ask", "plan", "agent"].includes(m)) {
    log(chalk.red("Use ask, plan, or agent."));
    return;
  }
  mode = m;
  log(chalk.green(`Mode: ${mode}`));
  statusLine();
}

async function handleStatus() {
  log("");
  log(chalk.bold(chalk.cyan("Status:")));
  log(`  Bridge: ${bridgeConnected ? chalk.green("connected") : chalk.yellow("disconnected")} (${BRIDGE_URL})`);
  log(`  Provider: ${selectedProvider ? chalk.green(selectedProvider.displayName) : chalk.red("none")}`);
  log(`  Model: ${selectedModel ? chalk.green(selectedModel.id) : chalk.red("none")}`);
  log(`  Key: ${apiKey ? chalk.green("set") : chalk.red("unset")}`);
  log(`  Mode: ${chalk.bold(mode)}`);
  log(`  Conversation: ${messages.length} messages`);
  log("");
}

// ---------------- chat ----------------

async function sendChat(text: string) {
  if (!selectedProvider) {
    log(chalk.red("No provider selected. Use /provider first."));
    return;
  }
  if (!selectedModel) {
    log(chalk.red("No model selected. Use /model first."));
    return;
  }
  if (!apiKey) {
    log(chalk.red("No API key set. Use /key <label> first."));
    return;
  }

  messages.push({ role: "user", content: text });

  log("");
  log(chalk.bold(chalk.green("RoStudio-AI:")));

  let toolResults: Array<{ name: string; input: string; output: string }> = [];
  let first = true;

  try {
    await chatStream(
      BRIDGE_URL,
      {
        providerId: selectedProvider.id,
        apiKey,
        model: selectedModel.id,
        messages,
        temperature: 0.2,
        stream: true,
      },
      (chunk) => {
        for (const line of chunk.split("\n")) {
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith("data:")) continue;
          const data = trimmed.slice(5).trim();
          if (data === "[DONE]") {
            if (!first) process.stdout.write("\n");
            first = false;
            continue;
          }
          try {
            const parsed = JSON.parse(data);
            if (parsed.type === "text" && parsed.delta) {
              process.stdout.write(parsed.delta);
              first = false;
            }
            if (parsed.type === "toolCall") {
              process.stdout.write(chalk.gray(`\n  [tool] ${parsed.toolName} …`));
            }
            if (parsed.type === "toolResult") {
              process.stdout.write(chalk.gray(` [done]`));
              toolResults.push({ name: parsed.toolName ?? "", input: parsed.toolArgs ?? "", output: parsed.toolArgs ?? "" });
            }
            if (parsed.type === "error") {
              process.stdout.write(chalk.red(`\n  [error] ${parsed.error}`));
            }
          } catch {
            // ignore malformed
          }
        }
      },
    );
    if (!first) process.stdout.write("\n");

    // Append assistant turn to history
    messages.push({ role: "assistant", content: "[streamed above]" });

    // Feed tool results back so the agent can self-heal / continue
    if (toolResults.length > 0 && mode === "agent") {
      const summary = toolResults
        .map((t) => `[tool] ${t.name}: ${t.output}`)
        .join("\n");
      messages.push({ role: "user", content: `Tool results:\n${summary}\nContinue if needed.` });
      log(chalk.gray(`(${toolResults.length} tool result(s) fed back to agent)`));
    }
  } catch (err) {
    log(chalk.red(`Chat failed: ${err instanceof Error ? err.message : String(err)}`));
  }
  log("");
  printPrompt();
}

// ---------------- main ----------------

async function main() {
  header();

  try {
    const { status } = await fetchHealth(BRIDGE_URL);
    bridgeConnected = status === "ok";
    log(chalk.green(`Bridge: ${BRIDGE_URL}`));
  } catch {
    log(chalk.yellow(`Bridge not reachable at ${BRIDGE_URL}`));
    log(chalk.gray("Start it:  pnpm --filter @rostudio/bridge dev"));
  }
  statusLine();
  log("");

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: chalk.cyan.bold("> "),
    historySize: 1000,
  });

  rl.prompt();

  rl.on("line", (raw) => {
    const line = raw.trim();
    if (!line) { rl.prompt(); return; }

    (async () => {
      if (line === "/exit" || line === "/quit") {
        log(chalk.gray("Goodbye."));
        rl.close();
        process.exit(0);
      }
      if (line === "/help") { help(); rl.prompt(); return; }
      if (line === "/status") { await handleStatus(); rl.prompt(); return; }

      if (line === "/provider") { await showProviders(); rl.prompt(); return; }
      if (line.startsWith("/provider ")) {
        const arg = line.slice(10).trim();
        const n = Number(arg);
        if (!isNaN(n) && n >= 1) { await selectProviderByIndex(n); }
        else { await showProviders(arg); }
        rl.prompt(); return;
      }

      if (line === "/key") { await handleKey(); rl.prompt(); return; }
      if (line.startsWith("/key ")) { await handleKey(line.slice(5).trim()); rl.prompt(); return; }

      if (line === "/model") { await showModels(); rl.prompt(); return; }
      if (line.startsWith("/model ")) {
        const arg = line.slice(7).trim();
        const n = Number(arg);
        if (!isNaN(n) && n >= 1) { await selectModelByIndex(n); }
        else { await showModels(arg); }
        rl.prompt(); return;
      }

      if (line === "/mode") { await handleMode(); rl.prompt(); return; }
      if (line.startsWith("/mode ")) { await handleMode(line.slice(6).trim()); rl.prompt(); return; }

      // Default: chat message
      await sendChat(line);
    })().catch((err) => {
      log(chalk.red(`Error: ${err instanceof Error ? err.message : String(err)}`));
      printPrompt();
    });
  });

  rl.on("close", () => {
    log(chalk.gray("Session ended."));
    process.exit(0);
  });
}

main().catch((err) => {
  console.error(chalk.red("Fatal:"), err);
  process.exit(1);
});
