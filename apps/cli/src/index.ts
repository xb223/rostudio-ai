/**
 * RoStudio-AI Terminal CLI — Claude Code–style conversational chatbot.
 *
 * Just type and chat. The agent automatically reads, edits, playtests, and
 * debugs your Roblox game through tool calls. The local bridge is started
 * automatically as a background process — nothing opens in a browser.
 *
 * Slash commands:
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

import { spawn, ChildProcess } from "child_process";
import path from "path";
import readline from "readline";
import chalk from "chalk";
import { fetchProviders, testKey, saveKey, listKeys, fetchHealth, type Provider, type Model, type SavedKey, type ChatMessage } from "./api";

const BRIDGE_URL = process.env.ROSTUDIO_BRIDGE_URL ?? "http://127.0.0.1:8765";
let bridgeProc: ChildProcess | null = null;

// ---------------- state ----------------

let selectedProvider: Provider | null = null;
let selectedKeyLabel: string | null = null;
let apiKey: string | null = null;
let selectedModel: Model | null = null;
let mode: "ask" | "plan" | "agent" = "agent";
let bridgeConnected = false;
let messages: ChatMessage[] = [];

// ---------------- bridge lifecycle ----------------

async function ensureBridgeRunning(): Promise<boolean> {
  // Quick health check
  try {
    const res = await fetch(`${BRIDGE_URL}/api/v1/health`, { signal: AbortSignal.timeout(1500) });
    if (res.ok) {
      bridgeConnected = true;
      return true;
    }
  } catch {
    // bridge not running
  }

  // Start bridge as background process
  log(chalk.gray("Starting bridge…"));
  const bridgeScript = path.join(__dirname, "..", "..", "bridge", "dist", "index.js");
  bridgeProc = spawn("node", [bridgeScript], {
    stdio: ["ignore", "pipe", "pipe"],
    detached: false,
    env: { ...process.env, PORT: "8765", HOST: "127.0.0.1" },
  });

  bridgeProc.stdout?.on("data", (d) => {
    const t = d.toString();
    if (t.includes("listening")) {
      bridgeConnected = true;
    }
  });
  bridgeProc.stderr?.on("data", () => {});
  bridgeProc.on("exit", () => {
    bridgeConnected = false;
    bridgeProc = null;
  });

  // Wait up to 15 seconds for it to come up
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 500));
    try {
      const res = await fetch(`${BRIDGE_URL}/api/v1/health`, { signal: AbortSignal.timeout(1000) });
      if (res.ok) {
        bridgeConnected = true;
        log(chalk.green("Bridge ready."));
        return true;
      }
    } catch {
      // keep waiting
    }
  }

  log(chalk.yellow("Bridge didn't start in time. You can still configure providers, but chat will fail."));
  return false;
}

function stopBridge() {
  if (bridgeProc) {
    try { bridgeProc.kill(); } catch {}
    bridgeProc = null;
  }
}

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

async function listProvidersSearch(search?: string): Promise<Provider[]> {
  let providers: Provider[];
  try {
    const res = await fetch(`${BRIDGE_URL}/api/v1/providers`, { signal: AbortSignal.timeout(5000) });
    providers = (await res.json()) as Provider[];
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
    const keys = await listKeys(p.id);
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
  if (!selectedProvider) {
    log(chalk.red("No provider selected. Use /provider first."));
    return;
  }

  const provider = selectedProvider;

  if (!label) {
    try {
      const keys = await listKeys(provider.id);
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
    const result = await testKey(provider.id, key);
    if (result.ok) {
      log(chalk.green(`Key valid — ${result.modelCount ?? 0} models found.`));
      await saveKey(provider.id, label, key, true);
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
    const res = await fetch(`${BRIDGE_URL}/api/v1/providers/${selectedProvider.id}/models`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ apiKey }),
      signal: AbortSignal.timeout(10000),
    });
    models = (await res.json()) as { providerId: string; models: Model[] }["models"];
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
  const res = await fetch(`${BRIDGE_URL}/api/v1/providers/${selectedProvider.id}/models`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ apiKey }),
    signal: AbortSignal.timeout(10000),
  });
  const models = (await res.json()) as { providerId: string; models: Model[] }["models"];
  const m = models[index - 1];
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
  if (!bridgeConnected) {
    log(chalk.red("Bridge not connected. Start the bridge first."));
    return;
  }

  messages.push({ role: "user", content: text });

  log("");
  log(chalk.bold(chalk.green("RoStudio-AI:")));

  let first = true;

  try {
    const res = await fetch(`${BRIDGE_URL}/api/v1/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        providerId: selectedProvider.id,
        apiKey,
        model: selectedModel.id,
        messages,
        temperature: 0.2,
        stream: true,
      }),
      signal: AbortSignal.timeout(120000),
    });

    if (!res.ok || !res.body) {
      throw new Error(`Chat failed: HTTP ${res.status}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split("\n\n");
      buffer = parts.pop() ?? "";
      for (const part of parts) {
        renderChunk(part);
        first = false;
      }
    }
    if (buffer.trim()) {
      renderChunk(buffer);
      first = false;
    }
    if (!first) process.stdout.write("\n");

    messages.push({ role: "assistant", content: "[streamed above]" });
  } catch (err) {
    log(chalk.red(`Chat failed: ${err instanceof Error ? err.message : String(err)}`));
  }
  log("");
  printPrompt();

  function renderChunk(chunk: string) {
    for (const line of chunk.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || !trimmed.startsWith("data:")) continue;
      const data = trimmed.slice(5).trim();
      if (data === "[DONE]") continue;
      try {
        const parsed = JSON.parse(data);
        if (parsed.type === "text" && parsed.delta) {
          process.stdout.write(parsed.delta);
        }
        if (parsed.type === "toolCall") {
          process.stdout.write(chalk.gray(`\n  [tool] ${parsed.toolName} …`));
        }
        if (parsed.type === "toolResult") {
          process.stdout.write(chalk.gray(` [done]`));
        }
        if (parsed.type === "error") {
          process.stdout.write(chalk.red(`\n  [error] ${parsed.error}`));
        }
      } catch {
        // ignore malformed
      }
    }
  }
}

// ---------------- main ----------------

async function main() {
  header();

  await ensureBridgeRunning();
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
        stopBridge();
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

      await sendChat(line);
    })().catch((err) => {
      log(chalk.red(`Error: ${err instanceof Error ? err.message : String(err)}`));
      printPrompt();
    });
  });

  rl.on("close", () => {
    stopBridge();
    log(chalk.gray("Session ended."));
    process.exit(0);
  });

  process.on("SIGINT", () => {
    stopBridge();
    log(chalk.gray("\nInterrupted. Goodbye."));
    process.exit(0);
  });
}

main().catch((err) => {
  console.error(chalk.red("Fatal:"), err);
  stopBridge();
  process.exit(1);
});
