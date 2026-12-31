import { describe, it, expect } from "vitest";
import { z } from "zod";
import { registry } from "../src/index";

describe("tools registry smoke", () => {
  it("starts empty and can register a tool", () => {
    expect(registry.list()).toEqual([]);
    registry.register({
      name: "noop",
      description: "placeholder",
      inputSchema: z => z.object({}),
    } as any);
    expect(registry.get("noop")).toBeDefined();
    expect(registry.list().length).toBe(1);
  });
});
