"use client";

import { useState } from "react";
import { FileDiff, Check, X } from "lucide-react";

interface DiffChange {
  oldText: string;
  newText: string;
  path: string;
}

interface DiffViewerProps {
  change: DiffChange;
  onAccept: () => void;
  onReject: () => void;
}

export function DiffViewer({ change, onAccept, onReject }: DiffViewerProps) {
  const [decided, setDecided] = useState<"accept" | "reject" | null>(null);

  // Very simple line-level diff: treat oldText/newText as full-file strings.
  const oldLines = change.oldText.split("\n");
  const newLines = change.newText.split("\n");

  return (
    <div className="border border-slate-200 rounded-lg bg-white overflow-hidden flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 bg-slate-50">
        <div className="flex items-center gap-2">
          <FileDiff className="h-4 w-4 text-slate-500" />
          <span className="font-medium text-slate-800">Proposed edit</span>
          <span className="ml-auto text-xs text-slate-400">{change.path}</span>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="text-red-600">{oldLines.length} lines (old)</span>
          <span className="text-green-600">{newLines.length} lines (new)</span>
        </div>
      </div>
      <div className="flex h-[400px]">
        <div className="flex-1 border-r border-slate-200 bg-slate-50 p-4 font-mono text-xs overflow-auto select-none">
          <div className="text-red-600 font-semibold mb-1">− Original</div>
          {oldLines.map((line, i) => (
            <div key={i} className="text-red-600/70 select-text">
              − {line}
            </div>
          ))}
        </div>
        <div className="flex-1 border-l border-slate-200 bg-slate-50 p-4 font-mono text-xs overflow-auto select-none">
          <div className="text-green-600 font-semibold mb-1">+ Proposed</div>
          {newLines.map((line, i) => (
            <div key={i} className="text-green-600/70 select-text">
              + {line}
            </div>
          ))}
        </div>
      </div>
      <div className="border-t border-slate-200 bg-white px-4 py-3 flex justify-end gap-2">
        {!decided && (
          <>
            <button
              onClick={() => { setDecided("reject"); onReject(); }}
              className="px-4 py-2 text-sm bg-white border border-slate-300 rounded text-slate-700 hover:bg-slate-50"
            >
              <X className="h-3 w-3 mr-1" /> Reject
            </button>
            <button
              onClick={() => { setDecided("accept"); onAccept(); }}
              className="px-4 py-2 text-sm bg-indigo-600 text-white rounded hover:bg-indigo-700"
            >
              <Check className="h-3 w-3 mr-1" /> Accept Edit
            </button>
          </>
        )}
        {decided === "accept" && (
          <span className="px-4 py-2 text-sm text-green-700 font-medium flex items-center gap-2">
            <Check className="h-3 w-3" /> Edit accepted
          </span>
        )}
        {decided === "reject" && (
          <span className="px-4 py-2 text-sm text-red-700 font-medium flex items-center gap-2">
            <X className="h-3 w-3" /> Edit rejected
          </span>
        )}
      </div>
    </div>
  );
}
