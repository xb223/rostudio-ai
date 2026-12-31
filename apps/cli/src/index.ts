/**
 * RoStudio-AI Terminal CLI
 *
 * Interactive terminal interface for the RoStudio-AI bridge.
 * Commands:
 *   /provider [search]   - list or search providers, then select one
 *   /key <label>         - save / test an API key for the selected provider
 *   /model [search]      - list or search live models, then select one
 *   /mode <ask|plan|agent> - set agent mode
 *   /status              - show current configuration and bridge status
 *   /help                - show all commands
 *   /quit                - exit
 *
 * Anything typed without a leading / is sent as a chat message to the bridge.
 */

import readline from "readline";
import { createInterface } from "readline";
import chalk from "chalk";
import { fetchProviders, fetchProvider, testKey, fetchModels, saveKey, listKeys, setDefaultKey, chatStream, fetchHealth, type Provider, type Model, type SavedKey, type ChatMessage } from "./api";

const BRIDGE_URL = process.env.ROSTUDIO_BRIDGE_URL ?? "http://127.0.0.1:8765";

// ---------------- state ----------------

let selectedProvider: Provider | null = null;
let selectedKeyLabel: string | null = null;
let apiKey: string | null = null;
let selectedModel: Model | null = null;
let mode: "ask" | "plan" | "agent" = "agent";
let bridgeConnected = false;
let sessionToken: string | null = null;

// ---------------- UI helpers ----------------

const log = (msg: string) => process.stdout.write(msg + "\n");
const clearLine = () => process.stdout.write("\x1b[2K\x1b[1G");
const printPrompt = () => {
  clearLine();
  process.stdout.write(chalk.cyan("> "));
};

const header = () => {
  log(chalk.bold(chalk.magenta("╔════════════════════════════════════════╗")));
  log(chalk.bold(chalk.magenta("║     RoStudio-AI Terminal CLI          ║")));
  log(chalk.bold(chalk.magenta("║   AI agent for Roblox Studio          ║")));
  log(chalk.bold(chalk.magenta("╚════════════════════════════════════════╝")));
  log("");
};

const statusLine = () => {
  const prov = selectedProvider ? chalk.green(selectedProvider.displayName) : chalk.red("none");
  const mod = selectedModel ? chalk.green(selectedModel.id) : chalk.red("none");
  const key = apiKey ? chalk.green("set") : chalk.red("unset");
  const conn = bridgeConnected ? chalk.green("connected") : chalk.yellow("disconnected");
  log(chalk.gray(`[provider: ${prov} | model: ${mod} | key: ${key} | mode: ${mode} | bridge: ${conn}]`));
  log("");
};

const help = () => {
  log(chalk.bold(chalk.cyan("Commands:")));
  log(`  ${chalk.yellow("/provider")} [search]  List or search providers`);
  log(`  ${chalk.yellow("/key")} <label>   Save / test an API key for the selected provider`);
  log(`  ${chalk.yellow("/model")} [search]  List or search live models`);
  log(`  ${chalk.yellow("/mode")} <ask|plan|agent>  Set agent mode`);
  log(`  ${chalk.yellow("/status")}         Show configuration and bridge status`);
  log(`  ${chalk.yellow("/help")}           Show this help`);
  log(`  ${chalk.yellow("/quit")}          Exit`);
  log("");
  log(chalk.gray("Type any message without / to chat with the agent."));
  log("");
};

// ---------------- commands ----------------

async function cmdProvider(search?: string) {
  log(chalk.bold("Fetching providers…"));
  let providers: Provider[];
  try {
    providers = await fetchProviders(BRIDGE_URL);
  } catch (err) {
    log(chalk.red(`Failed to fetch providers: ${err instanceof Error ? err.message : String(err)}`));
    log(chalk.gray("Is the bridge running at " + BRIDGE_URL + "?"));
    return;
  }

  let filtered = providers;
  if (search) {
    const s = search.toLowerCase();
    filtered = providers.filter(
      (p) => p.displayName.toLowerCase().includes(s) || p.id.toLowerCase().includes(s),
    );
  }

  if (filtered.length === 0) {
    log(chalk.yellow("No providers found."));
    return;
  }

  log(chalk.bold(chalk.cyan(`Providers (${filtered.length}):`)));
  filtered.forEach((p, i) => {
    const cap = [];
    if (p.capabilities.supportsTools) cap.push("tools");
    if (p.capabilities.supportsVision) cap.push("vision");
    if (p.capabilities.supportsReasoning) cap.push("reasoning");
    log(`  ${chalk.gray(i + 1 + ".")} ${chalk.bold(p.displayName)} ${chalk.gray(`(${p.id})`)} ${chalk.gray(`[${cap.join(", ")}]`)}`);
  });
  log("");
  log(chalk.gray("Type /provider <number> to select, or /provider <name> to search."));
}

async function selectProviderByIndex(index: number) {
  const providers = await fetchProviders(BRIDGE_URL);
  const p = providers[index - 1];
  if (!p) {
    log(chalk.red("Invalid selection."));
    return;
  }
  selectedProvider = p;
  selectedModel = null;
  apiKey = null;
  selectedKeyLabel = null;
  // load saved keys
  try {
    const keys = await listKeys(BRIDGE_URL, p.id);
    const def = keys.find((k) => k.isDefault) || keys[0];
    if (def) {
      selectedKeyLabel = def.label;
      log(chalk.gray(`Saved key found: ${def.label} (${def.testOk ? "valid" : "untested"})`));
    }
  } catch {}
  log(chalk.green(`Selected provider: ${p.displayName}`));
  log(chalk.gray("Use /key <label> to set an API key, then /model to pick a model."));
  statusLine();
}

async function cmdKey(label?: string) {
  if (!selectedProvider) {
    log(chalk.red("No provider selected. Use /provider first."));
    return;
  }

  if (!label) {
    // show saved keys
    try {
      const keys = await listKeys(BRIDGE_URL, selectedProvider.id);
      if (keys.length === 0) {
        log(chalk.yellow("No saved keys."));
      } else {
        log(chalk.bold(chalk.cyan(`Saved keys for ${selectedProvider.displayName}:`)));
        keys.forEach((k) => {
          const def = k.isDefault ? chalk.green(" [default]") : "";
          const ok = k.testOk === true ? chalk.green("valid") : k.testOk === false ? chalk.red("invalid") : chalk.gray("untested");
          log(`  ${chalk.bold(k.label)}${def} - ${ok}`);
        });
      }
    } catch (err) {
      log(chalk.red(`Failed to list keys: ${err instanceof Error ? err.message : String(err)}`));
    }
    log(chalk.gray("Usage: /key <label>  - enter and test a new key"));
    return;
  }

  // prompt for key
  const provider = selectedProvider;
  if (!provider) {
    log(chalk.red("No provider selected."));
    return;
  }

  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  const key = await new Promise<string | null>((resolve) => {
    rl.question(chalk.cyan(`API key for ${provider.displayName} (label "${label}": `), (ans) => {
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
      log(chalk.green(`Key saved as "${label}" and set as default.`));
      statusLine();
    } else {
      log(chalk.red(`Key invalid: ${result.error ?? "unknown error"}`));
    }
  } catch (err) {
    log(chalk.red(`Test failed: ${err instanceof Error ? err.message : String(err)}`));
  }
}

async function cmdModel(search?: string) {
  if (!selectedProvider) {
    log(chalk.red("No provider selected. Use /provider first."));
    return;
  }
  if (!apiKey) {
    log(chalk.red("No API key set. Use /key <label> first."));
    return;
  }

  log(chalk.bold("Fetching live models…"));
  let models: Model[];
  try {
    const res = await fetchModels(BRIDGE_URL, selectedProvider.id, apiKey);
    models = res.models;
  } catch (err) {
    log(chalk.red(`Failed to fetch models: ${err instanceof Error ? err.message : String(err)}`));
    return;
  }

  let filtered = models;
  if (search) {
    const s = search.toLowerCase();
    filtered = models.filter(
      (m) => m.id.toLowerCase().includes(s) || (m.name ?? "").toLowerCase().includes(s),
    );
  }

  if (filtered.length === 0) {
    log(chalk.yellow("No models found."));
    return;
  }

  log(chalk.bold(chalk.cyan(`Models for ${selectedProvider.displayName} (${filtered.length}):`)));
  filtered.forEach((m, i) => {
    const cap = [];
    if (m.supportsTools) cap.push("tools");
    if (m.supportsVision) cap.push("vision");
    if (m.supportsReasoning) cap.push("reasoning");
    const ctx = m.contextWindow ? `${(m.contextWindow / 1000).toFixed(0)}k ctx` : "ctx ?";
    log(`  ${chalk.gray(i + 1 + ".")} ${chalk.bold(m.id)} ${chalk.gray(`[${cap.join(", ")} | ${ctx}]`)}`);
  });
  log("");
  log(chalk.gray("Type /model <number> to select."));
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
  log(chalk.green(`Selected model: ${m.id}`));
  statusLine();
}

async function cmdMode(newMode?: string) {
  if (!newMode) {
    log(chalk.gray(`Current mode: ${mode}`));
    log(chalk.gray("Usage: /mode <ask|plan|agent>"));
    return;
  }
  const m = newMode.toLowerCase() as "ask" | "plan" | "agent";
  if (!["ask", "plan", "agent"].includes(m)) {
    log(chalk.red("Invalid mode. Use ask, plan, or agent."));
    return;
  }
  mode = m;
  log(chalk.green(`Mode set to: ${mode}`));
  statusLine();
}

async function cmdStatus() {
  log(chalk.bold(chalk.cyan("Status:")));
  log(`  Bridge: ${bridgeConnected ? chalk.green("connected") : chalk.yellow("disconnected")} (${BRIDGE_URL})`);
  log(`  Provider: ${selectedProvider ? chalk.green(selectedProvider.displayName) : chalk.red("none")}`);
  log(`  Model: ${selectedModel ? chalk.green(selectedModel.id) : chalk.red("none")}`);
  log(`  Key: ${apiKey ? chalk.green("set") : chalk.red("unset")}`);
  log(`  Mode: ${chalk.bold(mode)}`);
  log("");
}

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

  log("");
  log(chalk.bold(chalk.cyan("You:")) + " " + text);
  log("");
  log(chalk.bold(chalk.green("RoStudio-AI:")));

  let first = true;
  try {
    await chatStream(
      BRIDGE_URL,
      {
        providerId: selectedProvider.id,
        apiKey,
        model: selectedModel.id,
        messages: [{ role: "user", content: text }],
        temperature: 0.2,
        stream: true,
      },
      (chunk) => {
        // chunk is SSE text like "data: {...}\n\n"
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
              process.stdout.write(chalk.gray(`\n[tool] ${parsed.toolName} …`));
            }
            if (parsed.type === "toolResult") {
              process.stdout.write(chalk.gray(` [done]`));
            }
            if (parsed.type === "error") {
              process.stdout.write(chalk.red(`\n[error] ${parsed.error}`));
            }
          } catch {
            // ignore malformed
          }
        }
      },
    );
    if (!first) process.stdout.write("\n");
    log("");
    log(chalk.gray("— end of stream —"));
  } catch (err) {
    log(chalk.red(`Chat failed: ${err instanceof Error ? err.message : String(err)}`));
  }
  log("");
}

// ---------------- main loop ----------------

async function main() {
  header();

  // Check bridge status
  try {
    const { status, session } = await fetchHealth(BRIDGE_URL);
    bridgeConnected = status === "ok";
    sessionToken = session ? "set" : null;
    log(chalk.green(`Bridge connected at ${BRIDGE_URL}`));
  } catch {
    log(chalk.yellow(`Bridge not reachable at ${BRIDGE_URL}. Start it with: pnpm --filter @rostudio/bridge dev`));
    log(chalk.gray("You can still browse providers, but chat will fail until the bridge is up."));
  }
  log("");

  help();
  statusLine();

  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: chalk.cyan("> "),
  });

  rl.prompt();

  rl.on("line", (raw) => {
    const line = raw.trim();
    if (!line) {
      rl.prompt();
      return;
    }

    (async () => {
      if (line === "/quit" || line === "/exit") {
        log(chalk.gray("Goodbye."));
        rl.close();
        process.exit(0);
      }

      if (line === "/help") {
        help();
        rl.prompt();
        return;
      }

      if (line === "/status") {
        await cmdStatus();
        rl.prompt();
        return;
      }

      if (line === "/mode") {
        await cmdMode();
        rl.prompt();
        return;
      }

      if (line.startsWith("/mode ")) {
        await cmdMode(line.slice(6).trim());
        rl.prompt();
        return;
      }

      if (line === "/provider") {
        await cmdProvider();
        rl.prompt();
        return;
      }

      if (line.startsWith("/provider ")) {
        const arg = line.slice(10).trim();
        const n = Number(arg);
        if (!isNaN(n) && n >= 1) {
          await selectProviderByIndex(n);
        } else {
          await cmdProvider(arg);
        }
        rl.prompt();
        return;
      }

      if (line === "/key") {
        await cmdKey();
        rl.prompt();
        return;
      }

      if (line.startsWith("/key ")) {
        await cmdKey(line.slice(5).trim());
        rl.prompt();
        return;
      }

      if (line === "/model") {
        await cmdModel();
        rl.prompt();
        return;
      }

      if (line.startsWith("/model ")) {
        const arg = line.slice(7).trim();
        const n = Number(arg);
        if (!isNaN(n) && n >= 1) {
          await selectModelByIndex(n);
        } else {
          await cmdModel(arg);
        }
        rl.prompt();
        return;
      }

      // Default: treat as chat message
      await sendChat(line);
      rl.prompt();
    })().catch((err) => {
      log(chalk.red(`Error: ${err instanceof Error ? err.message : String(err)}`));
      rl.prompt();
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
