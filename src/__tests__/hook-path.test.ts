import { describe, it, expect } from "vitest";
import { execSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const HOOK = join(__dirname, "../../hooks/suggest-transforms.cjs");

describe("suggest-transforms hook", () => {
  it("suggests commands whose path survives the shell", () => {
    const dir = join(mkdtempSync(join(tmpdir(), "booster-hook-")), "My (new) Project's");
    mkdirSync(dir);
    const file = join(dir, "app.ts");
    writeFileSync(file, "var a = 1;\nconsole.log(a);\n");

    const out = spawnSync("node", [HOOK], {
      input: JSON.stringify({ tool_name: "Edit", tool_input: { file_path: file } }),
      encoding: "utf-8",
    });
    const note: string = JSON.parse(out.stdout).hookSpecificOutput.additionalContext;

    for (const transform of ["remove-console", "var-to-const"]) {
      const arg = note.match(new RegExp(`agent-booster ${transform} (.*?)\``))?.[1];
      expect(arg).toBeDefined();
      expect(execSync(`printf %s ${arg}`, { encoding: "utf-8" })).toBe(file);
    }
  });
});
