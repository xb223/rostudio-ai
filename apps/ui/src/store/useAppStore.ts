/**
 * RoStudio-AI UI state store (Zustand).
 *
 * Holds provider selection, API keys, models, chat messages, and session state.
 */

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { Provider, Model, SavedKey } from "../lib/api";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "tool";
  content: string;
  toolCallId?: string;
  toolName?: string;
}

export interface AgentStep {
  id: string;
  type: "planning" | "toolCall" | "toolResult" | "text" | "error";
  toolName?: string;
  input?: string;
  output?: string;
  durationMs?: number;
  status: "pending" | "done" | "error";
}

interface AppState {
  // Provider / key
  providers: Provider[];
  selectedProvider: Provider | null;
  savedKeys: SavedKey[];
  selectedKeyLabel: string | null;
  directApiKey: string; // key typed but not yet saved (masked in UI)
  models: Model[];
  selectedModel: Model | null;
  modelsLoading: boolean;
  modelsError: string | null;
  keyTestStatus: "idle" | "testing" | "ok" | "error";
  keyTestMessage: string | null;

  // Session / bridge
  bridgeConnected: boolean;
  sessionToken: string | null;

  // Chat
  messages: ChatMessage[];
  input: string;
  streaming: boolean;

  // Agent
  agentSteps: AgentStep[];
  agentMode: "ask" | "plan" | "agent";
  approvalRequired: boolean;
  iterations: number;

  // Actions
  setProviders: (providers: Provider[]) => void;
  setSelectedProvider: (provider: Provider | null) => void;
  setSavedKeys: (keys: SavedKey[]) => void;
  setSelectedKeyLabel: (label: string | null) => void;
  setDirectApiKey: (key: string) => void;
  fetchModels: (apiKey?: string, baseUrl?: string | null) => Promise<void>;
  setSelectedModel: (model: Model | null) => void;
  testKey: (apiKey: string, baseUrl?: string | null) => Promise<void>;
  setBridgeConnected: (connected: boolean) => void;
  setSessionToken: (token: string | null) => void;
  addMessage: (message: ChatMessage) => void;
  setMessages: (messages: ChatMessage[]) => void;
  setInput: (input: string) => void;
  setStreaming: (streaming: boolean) => void;
  addAgentStep: (step: Omit<AgentStep, "id">) => void;
  setAgentSteps: (steps: AgentStep[]) => void;
  updateAgentStep: (id: string, patch: Partial<AgentStep>) => void;
  setAgentMode: (mode: "ask" | "plan" | "agent") => void;
  setApprovalRequired: (required: boolean) => void;
  setIterations: (n: number) => void;
  resetChat: () => void;
}

const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      providers: [],
      selectedProvider: null,
      savedKeys: [],
      selectedKeyLabel: null,
      directApiKey: "",
      models: [],
      selectedModel: null,
      modelsLoading: false,
      modelsError: null,
      keyTestStatus: "idle",
      keyTestMessage: null,
      bridgeConnected: false,
      sessionToken: null,
      messages: [],
      input: "",
      streaming: false,
      agentSteps: [],
      agentMode: "ask",
      approvalRequired: true,
      iterations: 5,

      setProviders: (providers) => set({ providers }),
      setSelectedProvider: (provider) =>
        set((state) => {
          const savedKeys = state.savedKeys.filter((k) => k.providerId === provider!.id);
          return {
            selectedProvider: provider,
            savedKeys,
            selectedKeyLabel: savedKeys.length > 0 ? savedKeys[0].label : null,
            directApiKey: "",
            models: [],
            selectedModel: null,
          };
        }),
      setSavedKeys: (keys) => set({ savedKeys: keys }),
      setSelectedKeyLabel: (label) => set({ selectedKeyLabel: label }),
      setDirectApiKey: (key) => set({ directApiKey: key }),
      setSelectedModel: (model) => set({ selectedModel: model }),
      setBridgeConnected: (connected) => set({ bridgeConnected: connected }),
      setSessionToken: (token) => set({ sessionToken: token }),

      fetchModels: async (apiKey, baseUrl) => {
        const state = get();
        const provider = state.selectedProvider;
        if (!provider) return;
        set({ modelsLoading: true, modelsError: null });
        try {
          const key = apiKey ?? state.directApiKey ?? (state.selectedKeyLabel ? null : null);
          // We need a real key; fetch via bridge. For now require direct key or selected saved key label.
          const resolvedKey = apiKey ?? state.directApiKey;
          if (!resolvedKey) {
            set({ modelsLoading: false, modelsError: "Enter an API key to fetch models" });
            return;
          }
          const res = await fetch(`${import.meta.env.VITE_BRIDGE_URL ?? "http://127.0.0.1:8765"}/api/v1/providers/${provider.id}/models`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ apiKey: resolvedKey, baseUrl: baseUrl ?? provider.baseUrl ?? undefined }),
          });
          if (!res.ok) throw new Error("Failed to fetch models");
          const data = await res.json();
          set({ models: data.models, selectedModel: data.models[0] ?? null, modelsLoading: false });
        } catch (err) {
          set({ modelsLoading: false, modelsError: err instanceof Error ? err.message : String(err) });
        }
      },

      testKey: async (apiKey, baseUrl) => {
        const provider = get().selectedProvider;
        if (!provider) return;
        set({ keyTestStatus: "testing", keyTestMessage: null });
        try {
          const res = await fetch(`${import.meta.env.VITE_BRIDGE_URL ?? "http://127.0.0.1:8765"}/api/v1/providers/${provider.id}/test-key`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ apiKey, baseUrl: baseUrl ?? provider.baseUrl ?? undefined }),
          });
          const data = await res.json();
          if (data.ok) {
            set({ keyTestStatus: "ok", keyTestMessage: `Valid - ${data.modelCount} models found` });
          } else {
            set({ keyTestStatus: "error", keyTestMessage: data.error ?? "Invalid key" });
          }
        } catch (err) {
          set({ keyTestStatus: "error", keyTestMessage: err instanceof Error ? err.message : String(err) });
        }
      },

      addMessage: (message) => set((state) => ({ messages: [...state.messages, message] })),
      setMessages: (messages) => set({ messages }),
      setInput: (input) => set({ input }),
      setStreaming: (streaming) => set({ streaming }),
      addAgentStep: (step) => set((state) => ({ agentSteps: [...state.agentSteps, { id: `step_${Date.now()}_${Math.random().toString(36).slice(2)}`, ...step }] })),
      setAgentSteps: (steps) => set({ agentSteps: steps }),
      updateAgentStep: (id, patch) =>
        set((state) => ({
          agentSteps: state.agentSteps.map((s) => (s.id === id ? { ...s, ...patch } : s)),
        })),
      setAgentMode: (mode) => set({ agentMode: mode }),
      setApprovalRequired: (required) => set({ approvalRequired: required }),
      setIterations: (n) => set({ iterations: n }),
      resetChat: () => set({ messages: [], agentSteps: [], input: "" }),
    }),
    {
      name: "rostudio-ai-ui",
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        selectedProvider: state.selectedProvider?.id ?? null,
        selectedKeyLabel: state.selectedKeyLabel,
        selectedModel: state.selectedModel?.id ?? null,
        agentMode: state.agentMode,
        approvalRequired: state.approvalRequired,
        iterations: state.iterations,
      }),
    },
  ),
);

export { useAppStore };
export default useAppStore;
