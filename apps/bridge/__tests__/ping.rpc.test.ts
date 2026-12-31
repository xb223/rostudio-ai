import { describe, it, expect } from "vitest";
import { executeRequest } from "../src/executor";
// Side-effect: registers the ping tool implementation.
import "../src/tools/ping";

describe("JSON-RPC ping end-to-end", () => {
  const ctx = { pluginId: "test-plugin", sessionId: "test-session" };

  it("ping round-trips through the JSON-RPC executor", async () => {
    const response = await executeRequest(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "rostudio.tools.ping",
        params: { message: "hello" },
      },
      ctx,
    );
    expect(response).toBeDefined();
    expect((response as any).jsonrpc).toBe("2.0");
    expect((response as any).id).toBe(1);
    expect((response as any).result).toMatchObject({ pong: "pong", echo: "hello" });
    expect(typeof (response as any).result.bridgeTime).toBe("number");
  });

  it("unknown method returns method-not-found error", async () => {
    const response = await executeRequest(
      { jsonrpc: "2.0", id: 2, method: "rostudio.tools.doesNotExist" },
      ctx,
    );
    expect((response as any).error).toBeDefined();
    expect((response as any).error.code).toBe(-32601);
  });

  it("invalid params return invalid-params error", async () => {
    const response = await executeRequest(
      {
        jsonrpc: "2.0",
        id: 3,
        method: "rostudio.tools.ping",
        params: { message: 123 },
      },
      ctx,
    );
    expect((response as any).error).toBeDefined();
    expect((response as any).error.code).toBe(-32602);
  });

  it("notification with no id returns no response", async () => {
    const response = await executeRequest(
      { jsonrpc: "2.0", method: "rostudio.tools.ping", params: { message: "x" } },
      ctx,
    );
    expect(response).toBeNull();
  });
});
