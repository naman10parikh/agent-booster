import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CLI = join(__dirname, "../../dist/index.js");

describe("files that are not UTF-8", () => {
  it("are left byte for byte as they were, while the rest of the folder is changed", () => {
    const dir = mkdtempSync(join(tmpdir(), "booster-latin1-"));
    const latin1 = Buffer.from("const s = 'caf\u00e9';\nconsole.log(1);\n", "latin1");
    writeFileSync(join(dir, "a.js"), latin1);
    writeFileSync(join(dir, "b.js"), "const s = 'caf\u00e9';\nconsole.log(1);\n");

    const out = spawnSync("node", [CLI, "remove-console", dir], { encoding: "utf-8" });

    expect(readFileSync(join(dir, "a.js")).equals(latin1)).toBe(true);
    expect(readFileSync(join(dir, "b.js"), "utf-8")).toBe("const s = 'caf\u00e9';\n");
    expect(out.stderr).toContain("not UTF-8");
    expect(out.status).toBe(1);
  });

  it("are left byte for byte as they were by route too", () => {
    const file = join(mkdtempSync(join(tmpdir(), "booster-latin1-")), "a.js");
    const latin1 = Buffer.from("const s = 'caf\u{e9}';\nconsole.log(1);\n", "latin1");
    writeFileSync(file, latin1);

    const out = spawnSync("node", [CLI, "route", file, "--only=remove-console"], { encoding: "utf-8" });

    expect(readFileSync(file).equals(latin1)).toBe(true);
    expect(out.stderr).toContain("not UTF-8");
    expect(out.status).toBe(1);
  });

  it("do not fail a run that has nothing to change in them", () => {
    const dir = mkdtempSync(join(tmpdir(), "booster-latin1-"));
    writeFileSync(join(dir, "a.js"), Buffer.from("const s = 'caf\u00e9';\n", "latin1"));

    const out = spawnSync("node", [CLI, "remove-console", dir], { encoding: "utf-8" });

    expect(out.stderr).toBe("");
    expect(out.status).toBe(0);
  });
});
