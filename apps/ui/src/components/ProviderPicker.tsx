"use client";

import { useState } from "react";
import { Search, ChevronRight, ExternalLink } from "lucide-react";
import type { Provider } from "../lib/api";
import { useAppStore } from "../store/useAppStore";

interface ProviderPickerProps {
  onSelect: (provider: Provider) => void;
}

export function ProviderPicker({ onSelect }: ProviderPickerProps) {
  const { providers, selectedProvider, setSelectedProvider } = useAppStore();
  const [query, setQuery] = useState("");

  const filtered = providers.filter(
    (p: Provider) =>
      p.displayName.toLowerCase().includes(query.toLowerCase()) ||
      p.id.toLowerCase().includes(query.toLowerCase()),
  );

  return (
    <div className="space-y-3">
      <label className="text-sm font-semibold text-slate-700">Provider</label>
      <div className="relative">
        <Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search providers…"
          className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none bg-white"
        />
      </div>
      <div className="max-h-60 overflow-y-auto border border-slate-200 rounded-lg bg-white">
        {filtered.length === 0 ? (
          <div className="px-4 py-3 text-sm text-slate-400">No providers found</div>
        ) : (
          filtered.map((provider: Provider) => {
            const isSelected = selectedProvider?.id === provider.id;
            return (
              <button
                key={provider.id}
                onClick={() => {
                  setSelectedProvider(provider);
                  onSelect(provider);
                }}
                className={`w-full flex items-center gap-3 px-4 py-2.5 text-left border-b border-slate-100 last:border-0 transition ${
                  isSelected
                    ? "bg-indigo-50 text-indigo-700 border-l-2 border-indigo-600"
                    : "text-slate-700 hover:bg-slate-50"
                }`}
              >
                {provider.logo && (
                  <img
                    src={provider.logo}
                    alt=""
                    className="h-5 w-5 rounded"
                    onError={(e) => (e.target as HTMLImageElement).classList.add("hidden")}
                  />
                )}
                <span className="font-medium">{provider.displayName}</span>
                <span className="ml-auto text-xs text-slate-400">{provider.authType}</span>
                <ChevronRight className="h-3 w-3 text-slate-400" />
              </button>
            );
          })
        )}
      </div>
      {selectedProvider && (
        <div className="flex items-center gap-2 px-2 py-2 bg-slate-50 rounded border border-slate-200 text-xs text-slate-600">
          <ExternalLink className="h-3 w-3" />
          <span>Selected: {selectedProvider.displayName}</span>
        </div>
      )}
    </div>
  );
}
