"use client";

import { Command } from "lucide-react";
import { useAppStore } from "../store/useAppStore";

export function LogTab() {
  const { agentSteps } = useAppStore();

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="flex items-center gap-2 mb-4">
        <Command className="h-4 w-4 text-slate-500" />
        <h2 className="font-semibold text-slate-800">Action Timeline</h2>
      </div>
      {agentSteps.length === 0
        ? <div className="text-slate-400 text-sm italic">No actions yet.</div>
        : (
          <div className="space-y-3">
            {agentSteps.map((s) => (
              <div key={s.id} className="p-3 rounded bg-white border border-slate-200">
                <div className="text-sm text-slate-700">{String(s.type)}</div>
                {s.toolName && <div className="text-xs text-slate-400">{s.toolName}</div>}
                {s.output && <div className="text-xs text-slate-600">{s.output}</div>}
              </div>
            ))}
          </div>
        )}
    </div>
  );
}
