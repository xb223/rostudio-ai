"use client";

import { Terminal } from "lucide-react";

export function ConsoleTab() {
  return (
    <div className="flex-1 bg-slate-900 p-4 overflow-y-auto font-mono text-xs">
      <div className="flex items-center gap-2 mb-2">
        <Terminal className="h-4 w-4 text-slate-500" />
        <span className="text-slate-400 text-sm">Studio Console (live output during playtest)</span>
      </div>
      <div className="space-y-1 text-slate-300">
        <div>[22:55:01] Output: Place opened: Workspace</div>
        <div>[22:55:02] Output: Script loaded: ServerScriptService.Main</div>
        <div className="text-red-400">[22:55:03] Error: Main:12: attempt to index nil value</div>
        <div>[22:55:04] Output: Playtest started</div>
      </div>
    </div>
  );
}
