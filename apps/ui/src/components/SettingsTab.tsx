"use client";

import { Square, Trash2 } from "lucide-react";
import { useAppStore } from "../store/useAppStore";

export function SettingsTab() {
  const { agentMode, setAgentMode, approvalRequired, setApprovalRequired, iterations, setIterations } = useAppStore();

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <h2 className="font-semibold text-slate-800 mb-4">Settings</h2>
      <div className="space-y-4">
        <div className="p-4 bg-white border border-slate-200 rounded">
          <h3 className="font-medium text-slate-800 mb-2">Agent behavior</h3>
          <div className="flex items-center gap-3">
            <label className="text-sm text-slate-700">Approval required for destructive actions</label>
            <button
              onClick={() => setApprovalRequired(!approvalRequired)}
              className={`rounded-lg p-1.5 transition ${approvalRequired ? "bg-indigo-600" : "bg-slate-200"}`}
            >
              <div className={`w-5 h-5 rounded-full ${approvalRequired ? "text-white" : "text-slate-400"} transition`}></div>
            </button>
          </div>
          <div className="mt-2 flex items-center gap-3">
            <label className="text-sm text-slate-700">Max self-healing iterations</label>
            <input
              type="number"
              value={iterations}
              onChange={(e) => setIterations(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
              className="w-20 border border-slate-300 rounded px-2 py-1 text-sm"
            />
          </div>
          <div className="mt-2 flex items-center gap-3">
            <label className="text-sm text-slate-700">Mode</label>
            <select
              value={agentMode}
              onChange={(e) => setAgentMode(e.target.value as any)}
              className="border border-slate-300 rounded px-2 py-1 text-sm bg-white"
            >
              <option value="ask">Ask (read-only)</option>
              <option value="plan">Plan (propose)</option>
              <option value="agent">Agent (auto-apply)</option>
            </select>
          </div>
        </div>
        <div className="p-4 bg-white border border-slate-200 rounded">
          <h3 className="font-medium text-slate-800 mb-2">Checkpoints</h3>
          <p className="text-sm text-slate-600 mb-3">Every edit creates an undoable checkpoint in ChangeHistoryService.</p>
          <div className="flex gap-2">
            <button onClick={() => {}} className="px-4 py-2 bg-white border border-slate-300 rounded text-sm text-slate-700 hover:bg-slate-50">
              <Trash2 className="h-3 w-3 mr-1" /> Undo last agent run
            </button>
            <button onClick={() => {}} className="px-4 py-2 bg-white border border-slate-300 rounded text-sm text-slate-700 hover:bg-slate-50">
              <Square className="h-3 w-3 mr-1" /> Clear pending diff
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
