import { describe, it, expect } from "vitest";
import { removeConsole } from "../transforms.js";

describe("remove-console keeps the code after the call", () => {
  it("leaves a call that is followed by a comma or has no semicolon", () => {
    for (const code of ['console.log("saving"), save(data);\n', 'console.log("saving")\nsave(data);\n']) {
      const result = removeConsole(code);
      expect(result.code).toBe(code);
      expect(result.changes).toBe(0);
    }
  });

  it("still removes a whole call with nested brackets", () => {
    expect(removeConsole("console.log(String(Number(1)), 2);\nsave();\n").code).toBe("save();\n");
  });
});
