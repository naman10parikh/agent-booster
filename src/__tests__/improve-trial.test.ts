// The improvement loop tries the in-range updates on a CI runner. pnpm and npx are stand-ins, so
// nothing is installed and the network is not used.
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../../scripts/improve.mjs", import.meta.url));

// The eval run on the installed versions: writes the JSON report vitest would write.
const npx = (report: object) => `#!/usr/bin/env node
const out = process.argv.find((a) => a.startsWith("--outputFile=")).slice("--outputFile=".length);
require("fs").writeFileSync(out, ${JSON.stringify(JSON.stringify(report))});
`;

// As pnpm does after a frozen install: wanted is the lockfile's version, so it equals current.
const pnpm = (evalExit: number) => `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args[0] === "outdated") {
  const latest = args.includes("--compatible") ? "1.1.0" : "2.0.0";
  console.log(JSON.stringify({ dep: { current: "1.0.0", wanted: "1.0.0", latest, isDeprecated: false } }));
  process.exit(1);
}
if (args.join(" ") === "run eval") process.exit(${evalExit});
`;

const GREEN = { numPassedTests: 1, numFailedTests: 0, testResults: [] };
const RED = {
  numPassedTests: 0,
  numFailedTests: 1,
  testResults: [{ assertionResults: [{ status: "failed", fullName: "G0 broken" }] }],
};

/** Run a copy of the loop in a scratch folder: `before` is the eval report now, `evalExit` the eval after the update. */
function improve(before: object, evalExit: number) {
  const root = mkdtempSync(join(tmpdir(), "booster-improve-"));
  try {
    for (const dir of ["scripts", "eval", "bin"]) mkdirSync(join(root, dir));
    copyFileSync(SCRIPT, join(root, "scripts", "improve.mjs"));
    writeFileSync(join(root, "eval", "baseline.json"), JSON.stringify({ evals_passed: 1 }));
    writeFileSync(join(root, "bin", "npx"), npx(before), { mode: 0o755 });
    writeFileSync(join(root, "bin", "pnpm"), pnpm(evalExit), { mode: 0o755 });
    const { status } = spawnSync(process.execPath, [join(root, "scripts", "improve.mjs")], {
      encoding: "utf8",
      env: { ...process.env, CI: "true", PATH: join(root, "bin") + delimiter + (process.env.PATH ?? "") },
    });
    const report = JSON.parse(readFileSync(join(root, "logs", "improve", "latest.json"), "utf8"));
    return { status, trial: report.trial, proposals: report.proposals.join("\n") as string };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe("improvement loop trial", () => {
  it("tries an in-range update on CI and names the real command", () => {
    const { status, trial, proposals } = improve(GREEN, 0);
    expect(status).toBe(0);
    expect(trial).toEqual({ tried: ["dep@1.1.0"], ok: true });
    expect(proposals).toContain("run `pnpm update` in a pull request");
  });

  it("says to keep the current versions when only the update breaks the evals", () => {
    const { status, trial, proposals } = improve(GREEN, 1);
    expect(status).toBe(0);
    expect(trial).toEqual({ tried: ["dep@1.1.0"], ok: false });
    expect(proposals).toContain("fail, so keep the current versions");
  });

  it("does not blame the update for an eval that already failed", () => {
    const { status, trial, proposals } = improve(RED, 1);
    expect(status).toBe(1);
    expect(trial).toEqual({ tried: ["dep@1.1.0"], ok: false });
    expect(proposals).toContain("the evals already failed without them");
    expect(proposals).not.toContain("keep the current versions");
  });
});
