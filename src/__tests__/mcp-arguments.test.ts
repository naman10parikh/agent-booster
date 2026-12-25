import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const MCP = join(__dirname, "../../dist/mcp-server.js");

function call(args: Record<string, unknown> | undefined): { result?: unknown; error?: { code: number } } {
  const request = {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: "transform_add_strict", arguments: args },
  };
  const out = spawnSync("node", [MCP], { input: JSON.stringify(request) + "\n", encoding: "utf-8" });
  return JSON.parse(out.stdout);
}

describe("MCP tool arguments", () => {
  it("answers a call without a code string with an error, not with transformed text", () => {
    for (const args of [undefined, {}, { source: "const x = 1;" }, { code: null }]) {
      const reply = call(args);
      expect(reply.result).toBeUndefined();
      expect(reply.error?.code).toBe(-32602);
    }
  });

  it("still accepts an empty file", () => {
    expect(call({ code: "" }).error).toBeUndefined();
  });
});
