/**
 * Roblox Studio plugin session management.
 *
 * Each connected plugin gets a session with:
 *   - version handshake (plugin <-> bridge)
 *   - heartbeat monitoring (detect dead connections)
 *   - per-request timeouts
 *   - auto-reconnect tracking (session resumable within a window)
 */

import * as crypto from "crypto";
import { EventEmitter } from "events";

export interface PluginSession {
  id: string;
  pluginId: string;
  pluginVersion: string | null;
  bridgeVersion: string;
  protocolVersion: string;
  connectedAt: number;
  lastHeartbeat: number;
  isAlive: boolean;
  send: (message: string) => void;
  close: () => void;
}

const BRIDGE_VERSION = "0.1.0";
const PROTOCOL_VERSION = "1.0.0";
const HEARTBEAT_INTERVAL_MS = 30000;
const HEARTBEAT_TIMEOUT_MS = 60000;
const REQUEST_TIMEOUT_MS = 120000;
const RESUME_WINDOW_MS = 5 * 60 * 1000; // session can be resumed within 5 min

export class PluginSessionManager extends EventEmitter {
  private sessions = new Map<string, PluginSession>();
  private pendingRequests = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
  private heartbeatTimer?: NodeJS.Timer;

  constructor() {
    super();
    this.startHeartbeat();
  }

  /** Create a new session (called on plugin WebSocket connect / first poll). */
  create(pluginId: string, send: (msg: string) => void): PluginSession {
    const id = crypto.randomBytes(16).toString("hex");
    const session: PluginSession = {
      id,
      pluginId,
      pluginVersion: null,
      bridgeVersion: BRIDGE_VERSION,
      protocolVersion: PROTOCOL_VERSION,
      connectedAt: Date.now(),
      lastHeartbeat: Date.now(),
      isAlive: true,
      send,
      close: () => this.destroy(id),
    };
    this.sessions.set(id, session);
    this.emit("session:created", session);
    return session;
  }

  get(id: string): PluginSession | undefined {
    return this.sessions.get(id);
  }

  /** Handshake response sent to the plugin after it connects. */
  handshake(session: PluginSession, params: { pluginVersion?: string }): { sessionId: string; bridgeVersion: string; protocolVersion: string } {
    session.pluginVersion = params.pluginVersion ?? null;
    session.lastHeartbeat = Date.now();
    session.isAlive = true;
    return {
      sessionId: session.id,
      bridgeVersion: session.bridgeVersion,
      protocolVersion: session.protocolVersion,
    };
  }

  /** Mark a heartbeat received from the plugin. */
  heartbeat(sessionId: string): void {
    const s = this.sessions.get(sessionId);
    if (s) {
      s.lastHeartbeat = Date.now();
      s.isAlive = true;
    }
  }

  /** Register a pending request with a timeout. */
  /** Send a JSON-RPC request to the plugin and wait for its response. */
  async sendRequest(sessionId: string, request: any, timeoutMs = REQUEST_TIMEOUT_MS): Promise<any> {
    const s = this.sessions.get(sessionId);
    if (!s || !s.isAlive) throw new Error(`Session ${sessionId} not connected`);
    s.send(JSON.stringify(request));
    return this.registerRequest(String(request.id)).then(
      (v) => v,
      (e) => { throw e; },
    );
  }

  /** Called by the WebSocket transport when a plugin response arrives. */
  handleResponse(sessionId: string, response: any): boolean {
    if (!response || response.id == null) return false;
    const p = this.pendingRequests.get(String(response.id));
    if (!p) return false;
    clearTimeout(p.timer);
    this.pendingRequests.delete(String(response.id));
    if (response.error) p.reject(new Error(response.error.message));
    else p.resolve(response.result);
    return true;
  }

  registerRequest(requestId: string): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRequests.delete(requestId);
        reject(new Error(`Request ${requestId} timed out after ${REQUEST_TIMEOUT_MS}ms`));
      }, REQUEST_TIMEOUT_MS);
      this.pendingRequests.set(requestId, { resolve, reject, timer });
    });
  }

  resolveRequest(requestId: string, value: unknown): boolean {
    const p = this.pendingRequests.get(requestId);
    if (!p) return false;
    clearTimeout(p.timer);
    this.pendingRequests.delete(requestId);
    p.resolve(value);
    return true;
  }

  rejectRequest(requestId: string, error: Error): boolean {
    const p = this.pendingRequests.get(requestId);
    if (!p) return false;
    clearTimeout(p.timer);
    this.pendingRequests.delete(requestId);
    p.reject(error);
    return false;
  }

  destroy(sessionId: string): void {
    const s = this.sessions.get(sessionId);
    if (s) {
      s.isAlive = false;
      this.sessions.delete(sessionId);
      this.emit("session:destroyed", s);
    }
  }

  private startHeartbeat(): void {
    this.heartbeatTimer = setInterval(() => {
      const now = Date.now();
      for (const s of this.sessions.values()) {
        if (!s.isAlive) {
            // Already marked dead - remove.
            this.sessions.delete(s.id);
            this.emit("session:destroyed", s);
            continue;
        }
        if (now - s.lastHeartbeat > HEARTBEAT_TIMEOUT_MS) {
            s.isAlive = false;
            s.send(JSON.stringify({ jsonrpc: "2.0", method: "rostudio.heartbeat", params: { action: "timeout" } }));
            this.emit("session:dead", s);
        } else {
            s.isAlive = false; // expect a heartbeat response to set it back to true
            s.send(JSON.stringify({ jsonrpc: "2.0", method: "rostudio.heartbeat", params: { action: "ping" } }));
        }
      }
    }, HEARTBEAT_INTERVAL_MS);
  }

  listSessions(): PluginSession[] {
    return Array.from(this.sessions.values());
  }
}

export const pluginSessions = new PluginSessionManager();
