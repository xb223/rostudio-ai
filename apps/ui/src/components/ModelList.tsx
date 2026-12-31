"use client";

import { useState } from "react";
import { Search, Zap, Eye, Brain, Code2 } from "lucide-react";
import type { Model } from "../lib/api";
import { useAppStore } from "../store/useAppStore";

interface ModelListProps {
  models: Model[];
  onSelect: (model: Model) => void;
}

export function ModelList({ models, onSelect }: ModelListProps) {
  const { selectedModel, setSelectedModel } = useAppStore();
  const [query, setQuery] = useState("");

  const filtered = models.filter(
    (m) =>
      m.id.toLowerCase().includes(query.toLowerCase()) ||
      (m.name ?? "").toLowerCase().includes(query.toLowerCase()),
  );

  const capabilityBadges = (m: Model) => (
    <div className="flex gap-1">
      {m.supportsTools && (
        <span className="text-[10px] bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded tooltip" data-tip="Tools">
          <Code2 className="h-2.5 w-2.5 mr-1" /> tools
        </span>
      )}
      {m.supportsVision && (
        <span className="text-[10px] bg-purple-100 text-purple-700 px-1.5 py-0.5 rounded tooltip" data-tip="Vision">
          <Eye className="h-2.5 w-2.5 mr-1" /> vision
        </span>
      )}
      {m.supportsReasoning && (
        <span className="text-[10px] bg-orange-100 text-orange-700 px-1.5 py-0.5 rounded tooltip" data-tip="Reasoning">
          <Brain className="h-2.5 w-2.5 mr-1" /> reasoning
        </span>
      )}
      <span className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">
        <Zap className="h-2.5 w-2.5 mr-1" />
        {m.contextWindow ? `${(m.contextWindow / 1000).toFixed(0)}k ctx` : "ctx ?"}
      </span>
    </div>
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <label className="text-sm font-semibold text-slate-700">Model</label>
        <span className="ml-auto text-xs text-slate-400">{models.length} available</span>
      </div>
      <div className="relative">
        <Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search models…"
          className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none bg-white"
        />
      </div>
      <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-lg bg-white">
        {filtered.length === 0 ? (
          <div className="px-4 py-3 text-sm text-slate-400">No models found</div>
        ) : (
          filtered.map((model) => {
            const isSelected = selectedModel?.id === model.id;
            return (
              <button
                key={model.id}
                onClick={() => {
                  setSelectedModel(model);
                  onSelect(model);
                }}
                className={`w-full flex items-center justify-between px-4 py-3 border-b border-slate-100 last:border-0 transition ${
                  isSelected
                    ? "bg-indigo-50 border-l-2 border-indigo-600"
                    : "hover:bg-slate-50"
                }`}
              >
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{model.name ?? model.id}</span>
                    <span className="text-xs text-slate-400">{model.id}</span>
                  </div>
                  <div className="mt-1">{capabilityBadges(model)}</div>
                </div>
                {isSelected && <Zap className="h-4 w-4 text-indigo-600" />}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
