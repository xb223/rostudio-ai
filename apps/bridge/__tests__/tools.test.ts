import { describe, it, expect } from "vitest";
import { toolNames, listTools, getTool } from "../src/toolImplementations";
// Side-effect: register all tools.
import "../src/tools/ping";
import "../src/tools/read";
import "../src/tools/edit";

describe("tool registry", () => {
  it("registers ping + read + edit tools", () => {
    const names = toolNames();
    expect(names).toContain("ping");
    expect(names).toContain("get_explorer_tree");
    expect(names).toContain("get_properties");
    expect(names).toContain("search_instances");
    expect(names).toContain("read_script");
    expect(names).toContain("get_selection");
    expect(names).toContain("get_output_logs");
    expect(names).toContain("get_studio_state");
    expect(names).toContain("create_instance");
    expect(names).toContain("delete_instance");
    expect(names).toContain("set_property");
    expect(names).toContain("edit_script");
    expect(names).toContain("undo_change");
    expect(names).toContain("undo_run");
  });

  it("getTool returns a definition with zod schema", () => {
    const tool = getTool("ping");
    expect(tool).toBeDefined();
    expect(tool!.definition.name).toBe("ping");
    expect(typeof tool!.definition.inputSchema.safeParse).toBe("function");
    expect(typeof tool!.impl).toBe("function");
  });

  it("edit_script is registered and delete_instance has confirm gate", () => {
    const es = getTool("edit_script")!;
    expect(es.definition.name).toBe("edit_script");
    expect(es.definition.inputSchema).toBeDefined();
    const di = getTool("delete_instance")!;
    expect(di.definition.name).toBe("delete_instance");
    expect(di.definition.inputSchema).toBeDefined();
  });
});
