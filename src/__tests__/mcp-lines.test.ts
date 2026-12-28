import { it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const MCP = join(__dirname, "../../dist/mcp-server.js");

it("the MCP server answers each request once, a notification never, and a line that is no request with -32600", () => {
  const code = 'var a = "\u{2028}\u{2029}";';
  const lines = [
    "null",
    "12",
    "[]",
    { id: 1, method: "tools/call" },
    { id: 2, method: "tools/call", params: { name: "toString", arguments: { code } } },
    { id: 3, method: "toString" },
    { id: 4, method: "tools/call", params: { name: "transform_var_to_const", arguments: { code } } }, // the two line ends go as they are
    { method: "notifications/cancelled", params: { requestId: 4 } },
    { method: "tools/list" },
    { id: 6, method: "ping" },
    { id: 5, method: "tools/list" }, // sent with no newline after it
  ].map((line) => (typeof line === "string" ? line : JSON.stringify({ jsonrpc: "2.0", ...line })));

  const out = spawnSync("node", [MCP], { input: lines.join("\n"), encoding: "utf8" });
  const answers = out.stdout.split("\n").filter(Boolean).map((line) => JSON.parse(line));

  expect(answers.map((a) => [a.id, a.error?.code])).toEqual([
    [null, -32600],
    [null, -32600],
    [null, -32600],
    [1, -32602],
    [2, -32602],
    [3, -32601],
    [4, undefined],
    [6, undefined],
    [5, undefined],
  ]);
  expect(answers[7].result).toEqual({}); // the MCP standard asks for an empty result
  expect(JSON.parse(answers[6].result.content[0].text).code).toBe(code.replace("var", "const"));
});
