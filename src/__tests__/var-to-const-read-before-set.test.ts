import { describe, it, expect } from "vitest";
import { varToConst } from "../transforms.js";

describe("var-to-const and a var that is read before it is set", () => {
  it("keeps var when a const would throw", () => {
    for (const code of [
      "var App = App || {};\n",
      "function f(opts) {\n  var opts = opts || {};\n  return opts;\n}\n",
      "if (!cache) start();\nvar cache = 1;\n",
    ]) {
      const result = varToConst(code);
      expect(result.code).toBe(code);
      expect(result.changes).toBe(0);
    }
  });

  it("still converts a var whose value only has a property of the same name", () => {
    expect(varToConst("var App = window.App;\n").code).toBe("const App = window.App;\n");
  });
});
