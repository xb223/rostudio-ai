"use client";

import { useState, type FormEvent } from "react";
import { Bot, Play, ShieldCheck, RefreshCw, Wifi, Command, Terminal, Square, Trash2 } from "lucide-react";
import { DiffViewer } from "./DiffViewer";
import { useAppStore } from "../store/useAppStore";

export function ChatTab() {
  const {
    selectedProvider,
    selectedModel,
    streaming,
    setStreaming,
    messages,
    input,
    setInput,
    agentSteps,
    addAgentStep,
    agentMode,
    setAgentMode,
    approvalRequired,
    setApprovalRequired,
    iterations,
    setIterations,
    bridgeConnected,
  } = useAppStore();
  const [pendingDiff, setPendingDiff] = useState<{ oldText: string; newText: string; path: string } | null>(null);
  const configured = !!selectedModel && !!selectedProvider;

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    addAgentStep({ type: "text", status: "done", output: input });
    setInput("");
    setStreaming(true);
    await new Promise((r) => setTimeout(r, 800));
    addAgentStep({
      type: "toolCall",
      toolName: "get_explorer_tree",
      input: JSON.stringify({ path: "Workspace", depth: 2 }),
      status: "done",
      output: JSON.stringify({ root: "Workspace", instances: [] }),
      durationMs: 320,
    });
    addAgentStep({
      type: "toolResult",
      toolName: "get_explorer_tree",
      output: JSON.stringify({ root: "Workspace", instances: [] }),
      status: "done",
    });
    setStreaming(false);
  };

  if (!configured) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-slate-400">
        <Wifi className="h-8 w-8 mb-2 opacity-50" />
        <p className="text-sm">Complete setup to start chatting</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto p-6 space-y-4">
        {messages.map((m) => (
          <div key={m.id} className={`max-w-2xl p-3 rounded-lg ${
            m.role === "user" ? "ml-auto bg-indigo-600 text-white" : "mr-auto bg-white border border-slate-200"
          }`}>
            <span className="text-xs font-bold opacity-60">{m.role}</span>: {m.content}
          </div>
        ))}
        {streaming && (
          <div className="mr-auto p-3 rounded-lg bg-slate-100">
            <span className="animate-pulse">RoStudio-AI is working…</span>
          </div>
        )}
        {pendingDiff && (
          <div className="mx-auto">
            <DiffViewer
              change={pendingDiff}
              onAccept={() => {
                addAgentStep({ type: "toolResult", toolName: "edit_script", output: "Edit applied", status: "done" });
                setPendingDiff(null);
              }}
              onReject={() => {
                addAgentStep({ type: "toolResult", toolName: "edit_script", output: "Edit rejected", status: "done" });
                setPendingDiff(null);
              }}
            />
          </div>
        )}
      </div>
      <div className="border-t border-slate-200 bg-white p-4">
        <form onSubmit={handleSend} className="flex gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask RoStudio-AI to read, edit, or playtest your Roblox game…"
            className="flex-1 border border-slate-300 rounded-lg px-4 py-2 focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none"
          />
          <button
            disabled={streaming || !input.trim()}
            className="px-4 py-2 rounded-lg bg-indigo-600 text-white disabled:opacity-50 disabled:cursor-not-allowed hover:bg-indigo-700"
          >
            {streaming ? "Working…" : "Send"}
          </button>
        </form>
        <div className="mt-3 flex items-center gap-3 text-xs text-slate-500">
          <div className="flex items-center gap-1">
            <Play className="h-3 w-3" /><span>Mode: {agentMode}</span>
          </div>
          <div className="flex items-center gap-1">
            <ShieldCheck className="h-3 w-3" /><span>Approval: {approvalRequired ? "on" : "off"}</span>
          </div>
          <div className="flex items-center gap-1">
            <RefreshCw className="h-3 w-3" /><span>Iterations: {iterations}</span>
          </div>
          <button
            onClick={() => setPendingDiff(null)}
            className="ml-2 px-3 py-1.5 bg-white border border-slate-300 rounded text-xs text-slate-700 hover:bg-slate-50"
          >
            <Square className="h-3 w-3 mr-1" /> Clear
          </button>
        </div>
      </div>
    </div>
  );
}
