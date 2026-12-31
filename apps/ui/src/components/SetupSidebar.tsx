"use client";

import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import type { Provider } from "../lib/api";
import { ProviderPicker } from "./ProviderPicker";
import { KeyInput } from "./KeyInput";
import { ModelList } from "./ModelList";
import { useAppStore } from "../store/useAppStore";

export function SetupSidebar() {
  const {
    providers,
    selectedProvider,
    selectedKeyLabel,
    directApiKey,
    setSavedKeys,
    selectedModel,
    models,
    modelsError,
    setProviders,
    setSelectedProvider,
    savedKeys,
    setDirectApiKey,
  } = useAppStore();
  const [setupStage, setSetupStage] = useState<"provider" | "key" | "model" | "done">("provider");

  useEffect(() => {
    let mounted = true;
    import("../lib/api").then(({ fetchProviders }) => {
      fetchProviders()
        .then((list) => {
          if (!mounted) return;
          setProviders(list);
          if (list.length > 0 && !selectedProvider) {
            setSelectedProvider(list[0]);
            setSetupStage("key");
          }
        })
        .catch(() => {});
    });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (!selectedProvider) return;
    (async () => {
      try {
        const { listKeys } = await import("../lib/api");
        const keys = await listKeys(selectedProvider.id);
        setSavedKeys(keys);
      } catch {}
    })();
  }, [selectedProvider, setSavedKeys]);

  return (
    <aside className="w-80 border-r border-slate-200 bg-white flex flex-col">
      <div className="p-4 border-b border-slate-200">
        <h2 className="font-semibold text-slate-800 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-indigo-600" /> Setup
        </h2>
        <p className="text-xs text-slate-500 mt-1">
          {setupStage === "provider" ? "Pick a provider"
            : setupStage === "key" ? "Enter & test API key"
            : setupStage === "model" ? "Select a model"
            : "Ready to chat"}
        </p>
      </div>
      <div className="p-4 overflow-y-auto">
        {setupStage === "provider" && <ProviderPicker onSelect={() => setSetupStage("key")} />}
        {setupStage === "key" && selectedProvider && (
          <div>
            <div className="mb-3">
              <span className="text-xs font-semibold text-slate-600 uppercase tracking-wider">{selectedProvider.displayName}</span>
            </div>
            <KeyInput provider={selectedProvider} />
            <div className="mt-3">
              <button
                onClick={() => (selectedKeyLabel || directApiKey ? setSetupStage("model") : null)}
                disabled={!(selectedKeyLabel || directApiKey)}
                className="w-full py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed hover:bg-indigo-700"
              >
                Continue to model
              </button>
            </div>
          </div>
        )}
        {setupStage === "model" && selectedProvider && (
          <div>
            <ModelList models={models} onSelect={() => setSetupStage("done")} />
            <div className="mt-3">
              <button
                onClick={() => setSetupStage("done")}
                disabled={!selectedModel}
                className="w-full py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed hover:bg-indigo-700"
              >
                Start chatting
              </button>
            </div>
          </div>
        )}
        {setupStage === "done" && (
          <div className="text-xs text-slate-500 text-center pt-4">Configured. Use the tabs above.</div>
        )}
      </div>
    </aside>
  );
}
