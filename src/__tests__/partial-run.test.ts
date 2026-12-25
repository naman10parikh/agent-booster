import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readRuns, type RunLogEntry } from "../run-log.js";

const CLI = join(__dirname, "../../dist/index.js");
const SRC = "console.log(1);\nconst x = 1;\n";

/** The record of the run over `target`. Each test uses its own new folder, so the path is unique. */
function logged(target: string): RunLogEntry | undefined {
  return readRuns(Number.MAX_SAFE_INTEGER).find((e) => e.args[0] === target);
}

describe("a transform run that fails", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "booster-partial-"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("records the error and the files it had already changed", () => {
    const good = join(dir, "a.js");
    writeFileSync(good, SRC);
    // A link to nothing cannot be read by any user, root included.
    symlinkSync(join(dir, "gone"), join(dir, "b.js"));

    const out = spawnSync("node", [CLI, "remove-console", dir], { encoding: "utf8" });
    expect(out.status).toBe(1);
    expect(out.stderr).toContain("remove-console: ENOENT");
    const changed = readFileSync(good, "utf8") === SRC ? 0 : 1;
    expect(logged(dir)).toMatchObject({ outcome: "error", files: changed, changes: changed });
  });

  it("records a path that does not exist", () => {
    const missing = join(dir, "nope");
    const out = spawnSync("node", [CLI, "remove-console", missing], { encoding: "utf8" });
    expect(out.status).toBe(1);
    expect(logged(missing)).toMatchObject({ outcome: "error", files: 0 });
  });
});
