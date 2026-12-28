import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CLI = join(__dirname, "../../dist/index.js");
const SRC = "var a = 1;\nconsole.log(a);\n";

function route(...flags: string[]): { status: number | null; code: string } {
  const file = join(mkdtempSync(join(tmpdir(), "booster-only-")), "sample.js");
  writeFileSync(file, SRC);
  const out = spawnSync("node", [CLI, "route", file, ...flags], { encoding: "utf8" });
  return { status: out.status, code: readFileSync(file, "utf8") };
}

describe("route --only", () => {
  it("stops and writes nothing when the list is empty, spaced or misspelled", () => {
    for (const flags of [["--only="], ["--only", "remove-console"], ["--only=remove-consol"]]) {
      expect(route(...flags), flags.join(" ")).toEqual({ status: 1, code: SRC });
    }
  });

  it("a name that every object has is not a transform", () => {
    const out = spawnSync("node", [CLI, "toString", "--stdin", "--json"], { input: SRC, encoding: "utf8" });
    expect(out.stderr).toContain("Unknown transform: toString");
    expect(out.status).toBe(1);
  });

  it("still runs the transform it names", () => {
    expect(route("--only=remove-console")).toEqual({ status: 0, code: "var a = 1;\n" });
  });
});
