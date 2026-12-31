"use client";

import { useState } from "react";
import { Eye, EyeOff, CheckCircle, AlertCircle, Save, Copy, Trash2 } from "lucide-react";
import type { SavedKey } from "../lib/api";
import {
  testKey,
  saveKey,
  listKeys,
  removeKey,
  setDefaultKey,
  type Provider,
} from "../lib/api";
import { useAppStore } from "../store/useAppStore";

interface KeyInputProps {
  provider: Provider;
  baseUrl?: string | null;
}

export function KeyInput({ provider, baseUrl }: KeyInputProps) {
  const {
    directApiKey,
    setDirectApiKey,
    selectedKeyLabel,
    setSelectedKeyLabel,
    savedKeys,
    setSavedKeys,
  } = useAppStore();
  const [showKey, setShowKey] = useState(false);
  const [newLabel, setNewLabel] = useState("");
  const [status, setStatus] = useState<"idle" | "ok" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);

  const handleTest = async () => {
    if (!directApiKey) {
      setMessage("Enter an API key");
      setStatus("error");
      return;
    }
    setStatus("idle");
    setMessage("Testing…");
    try {
      const res = await testKey(provider.id, directApiKey, baseUrl ?? provider.baseUrl ?? undefined);
      if (res.ok) {
        setStatus("ok");
        setMessage(`Valid — ${res.modelCount ?? 0} models found`);
      } else {
        setStatus("error");
        setMessage(res.error ?? "Invalid key");
      }
    } catch (err) {
      setStatus("error");
      setMessage(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSave = async () => {
    if (!directApiKey) return;
    const label = newLabel.trim() || `Key ${savedKeys.length + 1}`;
    try {
      await saveKey(provider.id, label, directApiKey, savedKeys.length === 0);
      const keys = await listKeys(provider.id);
      setSavedKeys(keys);
      setSelectedKeyLabel(label);
      setNewLabel("");
      setMessage("Key saved securely");
      setStatus("ok");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
      setStatus("error");
    }
  };

  const handleRemove = async (label: string) => {
    await removeKey(provider.id, label);
    const keys = await listKeys(provider.id);
    setSavedKeys(keys);
    if (selectedKeyLabel === label) {
      setSelectedKeyLabel(keys.length > 0 ? keys[0].label : null);
    }
  };

  const handleSetDefault = async (label: string) => {
    await setDefaultKey(provider.id, label);
    const keys = await listKeys(provider.id);
    setSavedKeys(keys);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <label className="text-sm font-semibold text-slate-700">API Key</label>
        {provider.keyEnv && (
          <span className="text-xs text-slate-400">{provider.keyEnv}</span>
        )}
      </div>
      <div className="relative">
        <input
          type={showKey ? "text" : "password"}
          value={directApiKey}
          onChange={(e) => setDirectApiKey(e.target.value)}
          placeholder={provider.keyEnv ?? "sk-…"}
          className="w-full pr-12 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none bg-white"
        />
        <button
          onClick={() => setShowKey(!showKey)}
          className="absolute right-3 top-2 h-6 w-6 text-slate-400 hover:text-slate-600"
          aria-label={showKey ? "Hide key" : "Show key"}
        >
          {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      <div className="flex items-center gap-2">
        {(() => {
          let testClass = "flex-1 py-2 border rounded-lg text-sm disabled:opacity-50 disabled:cursor-not-allowed transition ";
          if (status === "ok") testClass += "border-green-200 bg-green-50 text-green-800";
          else if (status === "error") testClass += "border-red-200 bg-red-50 text-red-800";
          else testClass += "border-slate-300 bg-white text-slate-700 hover:bg-slate-50";
          let testLabel = "Test key (fetch models)";
          if (status === "ok") testLabel = "Key valid";
          else if (status === "error") testLabel = "Invalid key";
          return (
            <button
              onClick={handleTest}
              disabled={!directApiKey}
              className={testClass}
            >
              {testLabel}
            </button>
          );
        })()}
        <button
          onClick={handleSave}
          disabled={!directApiKey}
          className="px-3 py-2 bg-indigo-600 text-white rounded-lg text-sm disabled:opacity-50 hover:bg-indigo-700 disabled:cursor-not-allowed"
        >
          <Save className="h-3 w-3 mr-1" /> Save
        </button>
      </div>
      {message && (
        <div
          className={`text-sm px-3 py-2 rounded ${
            status === "ok"
              ? "bg-green-50 text-green-700 border border-green-200"
              : "bg-red-50 text-red-700 border border-red-200"
          }`}
        >
          {message}
        </div>
      )}
      <div className="mt-2">
        <label className="text-xs font-semibold text-slate-600 uppercase tracking-wider">Saved keys</label>
        <div className="space-y-1 mt-1">
          {savedKeys.length === 0 ? (
            <div className="text-xs text-slate-400 italic">No saved keys</div>
          ) : (
            savedKeys.map((key: SavedKey) => (
              <div
                key={key.label}
                className="flex items-center justify-between px-3 py-2 border border-slate-200 rounded bg-white text-sm"
              >
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setSelectedKeyLabel(key.label)}
                    className={`flex items-center gap-1 text-xs ${selectedKeyLabel === key.label ? "text-indigo-600 font-medium" : "text-slate-600 hover:text-slate-900"}`}
                  >
                    {selectedKeyLabel === key.label ? <CheckCircle className="h-3 w-3 fill-indigo-600" /> : <Copy className="h-3 w-3" />}
                    {key.label}
                  </button>
                  {key.testOk === true && (
                    <span className="text-[10px] bg-green-100 text-green-700 px-1.5 py-0.5 rounded">valid</span>
                  )}
                  {key.testOk === false && (
                    <span className="text-[10px] bg-red-100 text-red-700 px-1.5 py-0.5 rounded">invalid</span>
                  )}
                  {key.isDefault && <span className="text-[10px] bg-indigo-100 text-indigo-700 px-1.5 py-0.5 rounded">default</span>}
                </div>
                <div className="flex gap-1">
                  <button
                    onClick={() => handleSetDefault(key.label)}
                    className="p-1 text-slate-400 hover:text-indigo-600"
                    title="Set default"
                  >
                    <span className="sr-only">Set default</span>
                    <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M12 2L2 7l10 5 10-5-10-5z" />
                      <path d="M2 17l10 5 10-5" />
                    </svg>
                  </button>
                  <button
                    onClick={() => handleRemove(key.label)}
                    className="p-1 text-slate-400 hover:text-red-600"
                    title="Remove"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
      {savedKeys.length > 0 && (
        <div className="mt-2">
          <label className="text-xs font-semibold text-slate-600 uppercase tracking-wider">New key label</label>
          <input
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder="e.g. My OpenAI key"
            className="w-full py-1.5 border border-slate-300 rounded text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none"
          />
        </div>
      )}
    </div>
  );
}
