import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CLI = join(__dirname, "../../dist/index.js");
const MCP = join(__dirname, "../../dist/mcp-server.js");
const BIG = `// ${"x".repeat(96)}\n`.repeat(20000); // 2 MB, far more than a pipe holds
const MAX = 32 * 1024 * 1024;

describe("large output through a pipe", () => {
  it("route --json prints the whole plan", () => {
    const file = join(mkdtempSync(join(tmpdir(), "booster-big-")), "big.js");
    writeFileSync(file, BIG);
    const out = spawnSync("node", [CLI, "route", file, "--json", "--dry-run", "--only=remove-console"], {
      encoding: "utf-8",
      maxBuffer: MAX,
    });
    expect(out.status).toBe(0);
    expect(out.stdout.endsWith("}\n")).toBe(true);
    expect(JSON.parse(out.stdout).code.length).toBe(BIG.length);
  }, 20000);

  it("the MCP server sends its whole reply when the client closes stdin", () => {
    const request = {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "transform_add_strict", arguments: { code: BIG } },
    };
    const out = spawnSync("node", [MCP], {
      input: JSON.stringify(request) + "\n",
      encoding: "utf-8",
      maxBuffer: MAX,
    });
    expect(out.status).toBe(0);
    expect(out.stdout.endsWith("}\n")).toBe(true);
    const text = JSON.parse(out.stdout).result.content[0].text;
    expect(JSON.parse(text).code.endsWith(BIG)).toBe(true);
  }, 20000);
});
