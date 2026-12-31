/**
 * RoStudio-AI JSON-RPC protocol.
 *
 * Messages flow between the Roblox Studio plugin (Luau) and the bridge over
 * WebSocket (preferred) or HTTP long-polling (HttpService).
 *
 *   Request:   { id, method, params }
 *   Response:  { id, result }  |  { id, error: { code, message, data } }
 *   Notification: { method, params }  (no id, no response expected)
 *
 * Every tool exposed to the agent is registered as a JSON-RPC method:
 *   method = "rostudio.tools.<name>"
 *   params = tool input object
 */

export type JsonRpcId = string | number;

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id: JsonRpcId;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcNotification {
  jsonrpc: "2.0";
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcSuccess {
  jsonrpc: "2.0";
  id: JsonRpcId;
  result: unknown;
}

export interface JsonRpcError {
  code: number;
  message: string;
  data?: unknown;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: JsonRpcId | null;
  result?: unknown;
  error?: JsonRpcError;
}

export const ERROR_PARSE = -32700;
export const ERROR_INVALID_REQUEST = -32600;
export const ERROR_METHOD_NOT_FOUND = -32601;
export const ERROR_INVALID_PARAMS = -32602;
export const ERROR_INTERNAL = -32603;
export const ERROR_TOOL_ERROR = -32000;

export function makeResponse(id: JsonRpcId, result: unknown): JsonRpcResponse {
  return { jsonrpc: "2.0", id, result };
}

export function makeError(
  id: JsonRpcId | null,
  code: number,
  message: string,
  data?: unknown,
): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: { code, message, data } };
}

export function makeNotification(method: string, params?: Record<string, unknown>): JsonRpcNotification {
  return { jsonrpc: "2.0", method, params };
}

/** Tool method prefix. */
export function toolMethod(name: string): string {
  return `rostudio.tools.${name}`;
}

export function isToolMethod(method: string): boolean {
  return method.startsWith("rostudio.tools.");
}

export function toolNameFromMethod(method: string): string | null {
  if (!isToolMethod(method)) return null;
  return method.slice("rostudio.tools.".length);
}
