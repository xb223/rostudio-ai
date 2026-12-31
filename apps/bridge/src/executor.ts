/**
 * Tool executor: dispatches JSON-RPC tool method calls to the tool registry.
 */

import { type ZodType } from "zod";
import {
  makeResponse,
  makeError,
  toolNameFromMethod,
  ERROR_METHOD_NOT_FOUND,
  ERROR_INVALID_PARAMS,
  ERROR_TOOL_ERROR,
  ERROR_INTERNAL,
  type JsonRpcResponse,
  type JsonRpcRequest,
} from "./protocol";
import { getTool } from "./toolImplementations";

export interface ToolContext {
  pluginId: string;
  sessionId: string;
}

/** Execute a JSON-RPC request against the tool registry. */
export async function executeRequest(
  request: JsonRpcRequest,
  ctx: ToolContext,
): Promise<JsonRpcResponse | null> {
  // Notifications have no id and expect no response.
  if (request.id === undefined) {
    await dispatch(request, ctx);
    return null;
  }

  try {
    const result = await dispatch(request, ctx);
    return makeResponse(request.id, result);
  } catch (err) {
    if (err && typeof err === "object" && "code" in err && "message" in err) {
      return makeError(request.id, Number((err as { code: unknown }).code), String((err as { message: unknown }).message), (err as { data?: unknown }).data);
    }
    return makeError(request.id, ERROR_INTERNAL, err instanceof Error ? err.message : String(err));
  }
}

async function dispatch(request: JsonRpcRequest, ctx: ToolContext): Promise<unknown> {
  const method = request.method;
  const toolName = toolNameFromMethod(method);
  if (!toolName) {
    throw makeRpcError(ERROR_METHOD_NOT_FOUND, `Method not found: ${method}`);
  }

  const registered = getTool(toolName);
  if (!registered) {
    throw makeRpcError(ERROR_METHOD_NOT_FOUND, `Tool not registered: ${toolName}`);
  }

  const params = request.params ?? {};
  const input = validateParams(registered.definition.inputSchema as ZodType<unknown>, params);

  try {
    return await registered.impl(input, ctx);
  } catch (err) {
    if (err && typeof err === "object" && "code" in err && "message" in err) throw err;
    throw makeRpcError(ERROR_TOOL_ERROR, `Tool ${toolName} failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function validateParams(schema: ZodType<unknown>, params: unknown): unknown {
  const result = schema.safeParse(params);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(", ");
    throw makeRpcError(ERROR_INVALID_PARAMS, `Invalid params: ${issues}`);
  }
  return result.data;
}

function makeRpcError(code: number, message: string, data?: unknown): never {
  const err: any = new Error(message);
  err.code = code;
  err.data = data;
  throw err;
}
