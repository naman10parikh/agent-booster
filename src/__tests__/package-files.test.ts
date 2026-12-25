import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

const ROOT = join(__dirname, "../..");

describe("the published package", () => {
  it("carries the notes that memory-search reads", () => {
    const out = execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], {
      cwd: ROOT,
      encoding: "utf8",
    });
    for (const file of ["memory/MEMORY.md", "memory/LEARNINGS.md", "brain/MOC - agent-booster.md", "docs/README.md"]) {
      expect(out).toContain(`"${file}"`);
    }
  }, 30000);
});
