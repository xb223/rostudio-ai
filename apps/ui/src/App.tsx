"use client";

import { Bot, Settings, ShieldCheck, Wifi, Link, Play, Square, RefreshCw, Terminal, Command } from "lucide-react";
import { SetupSidebar } from "./components/SetupSidebar";
import { ChatTab } from "./components/ChatTab";
import { LogTab } from "./components/LogTab";
import { ConsoleTab } from "./components/ConsoleTab";
import { SettingsTab } from "./components/SettingsTab";
import { useAppStore } from "./store/useAppStore";

export default function App() {
  const { bridgeConnected, setBridgeConnected, selectedProvider } = useAppStore();

  return (
    <div className="flex h-screen flex-col bg-slate-50">
      <header className="border-b border-slate-200 bg-white px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 p-2 bg-indigo-100 rounded-lg">
            <Bot className="h-5 w-5 text-indigo-600" />
          </div>
          <div>
            <span className="font-bold text-slate-900">RoStudio<span className="text-indigo-600">-AI</span></span>
            <p className="text-xs text-slate-500">AI agent for Roblox Studio</p>
          </div>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <div className={`flex items-center gap-1 px-2 py-1 rounded bg-slate-100 text-slate-600`}>
            <span className={`h-1.5 w-1.5 rounded-full ${bridgeConnected ? "bg-green-500" : "bg-amber-500 animate-pulse"}`} />
            {bridgeConnected ? "Bridge connected" : "Bridge not running"}
          </div>
          <a href="http://127.0.0.1:8765/api/v1/health" target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-slate-400 hover:text-slate-600">
            <Link className="h-3 w-3" /> Bridge API
          </a>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        <SetupSidebar />

        <main className="flex-1 flex flex-col min-w-0">
          <div className="border-b border-slate-200 bg-white">
            <div className="flex px-6 py-2">
              <button onClick={() => {}} className="px-4 py-2 text-sm border-b-2 border-indigo-600 text-indigo-700 font-medium">
                <Bot className="h-3 w-3 mr-1" /> Chat
              </button>
              <button onClick={() => {}} className="px-4 py-2 text-sm border-b-2 border-transparent text-slate-500 hover:text-slate-700 hover:bg-slate-50">
                <Command className="h-3 w-3 mr-1" /> Action Log
              </button>
              <button onClick={() => {}} className="px-4 py-2 text-sm border-b-2 border-transparent text-slate-500 hover:text-slate-700 hover:bg-slate-50">
                <Terminal className="h-3 w-3 mr-1" /> Console
              </button>
              <button onClick={() => {}} className="px-4 py-2 text-sm border-b-2 border-transparent text-slate-500 hover:text-slate-700 hover:bg-slate-50">
                <Settings className="h-3 w-3 mr-1" /> Settings
              </button>
            </div>
          </div>

          <ChatTab />
          <LogTab />
          <ConsoleTab />
          <SettingsTab />

          {selectedProvider && (
            <div className="absolute bottom-4 right-4 bg-indigo-600 text-white rounded-lg px-4 py-2 flex items-center gap-2 shadow-lg">
              <Play className="h-4 w-4" /> Connected to {selectedProvider.displayName}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
