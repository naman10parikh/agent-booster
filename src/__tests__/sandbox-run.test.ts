// The program that sandbox-run sends into the sandbox must run alone. It runs here as a plain node
// script: sandboxRun itself is never called, so no key and no network are used.
import { expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildDriver, serializeTransform } from "../sandbox-run.js";
import { transforms } from "../transforms.js";

it("the driver carries everything a transform needs", () => {
  const dir = mkdtempSync(join(tmpdir(), "booster-driver-"));
  const code = 'import b from "./b";\nimport a from "a";\nvar x = 1;\nconsole.log(x);\nasync function f() {\n  g();\n}\n';
  writeFileSync(join(dir, "input.src"), code);
  for (const [name, fn] of Object.entries(transforms)) {
    const driver = join(dir, "driver.mjs");
    writeFileSync(driver, buildDriver(serializeTransform(name)).replace('"/tmp/input.src"', JSON.stringify(join(dir, "input.src"))));
    expect(JSON.parse(execFileSync("node", [driver], { encoding: "utf8" })), name).toEqual(fn(code, "input.ts"));
  }
  rmSync(dir, { recursive: true });
}, 20000);

it("an unknown name stops before a sandbox is started", () => {
  expect(() => serializeTransform("toString")).toThrow("Unknown transform: toString");
});
