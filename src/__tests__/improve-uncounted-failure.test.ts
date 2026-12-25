import { afterEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../../scripts/improve.mjs", import.meta.url));
let root = "";

afterEach(() => rmSync(root, { recursive: true, force: true }));

/** Run a copy of the loop in a temporary repository, with stand-ins for npx and pnpm. No eval case fails. */
function improve(passed: number, evalExit: number) {
  root = mkdtempSync(join(tmpdir(), "booster-uncounted-"));
  for (const dir of ["scripts", "eval", "bin"]) mkdirSync(join(root, dir));
  copyFileSync(SCRIPT, join(root, "scripts", "improve.mjs"));
  writeFileSync(join(root, "eval", "baseline.json"), '{"evals_passed":1}');

  // What vitest reports when the cases pass and another file cannot load
  const report = JSON.stringify({
    numPassedTests: passed,
    numFailedTests: 0,
    testResults: [{ assertionResults: [{ status: "passed", title: "ok" }] }, { assertionResults: [] }],
  });
  const npx = [
    "#!/bin/sh",
    'for a in "$@"; do',
    '  case "$a" in',
    "    --outputFile=*) printf '%s' '" + report + "' > \"${a#*=}\" ;;",
    "  esac",
    "done",
    "exit " + String(evalExit),
  ].join("\n");
  writeFileSync(join(root, "bin", "npx"), npx + "\n", { mode: 0o755 });
  writeFileSync(join(root, "bin", "pnpm"), "#!/bin/sh\necho '{}'\n", { mode: 0o755 });

  return spawnSync(process.execPath, [join(root, "scripts", "improve.mjs")], {
    encoding: "utf8",
    env: { ...process.env, TMPDIR: root, PATH: join(root, "bin") + delimiter + (process.env.PATH ?? "") },
  });
}

describe("improvement loop", () => {
  it("reports a regression when the eval run failed without a failed case", () => {
    const run = improve(1, 1);
    expect(run.stdout).toContain("the eval run failed outside a test case (exit 1)");
    expect(run.stdout).not.toContain("No regression.");
    expect(run.status).toBe(1);
  });

  it("still proposes a higher baseline when only the baseline check failed", () => {
    const run = improve(2, 1);
    expect(run.stdout).toContain("Raise eval/baseline.json evals_passed from 1 to 2.");
    expect(run.status).toBe(1);
  });

  it("passes when the eval run passed", () => {
    const run = improve(1, 0);
    expect(run.stdout).toContain("No regression.");
    expect(run.status).toBe(0);
  });
});
