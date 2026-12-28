import { describe, it, expect } from "vitest";
import { varToConst } from "../transforms.js";

describe("var-to-const leaves a binding that would throw as a const", () => {
  const unsafe = [
    "let a = 1;\nlet b = 2;\n[a, b] = [b, a];\n",
    "var a = 1;\n({ a } = next());\n",
    "let key = '';\nfor (key in map) use(key);\n",
    "let k = '';\nfor ([k] of map) use(k);\n",
    "function f(on) {\n  if (on) {\n    var msg = 'a';\n  }\n  return msg;\n}\n",
    "function f(on) {\n  if (on) {\n    var msg = '{';\n  }\n  return msg;\n}\n",
    "if (debug) var start = Date.now();\n",
    "var self = this, i, len;\n",
    "let a = 1, b = 2;\nb = 3;\n",
    "var key = 'x';\nfor (var key in map) use(key);\n",
    "var b = 1;\nvar a = [1, 2], b;\n",
    "let a = x;\nlet b = y;\nwhile (b) [a, b] = [b, a % b];\n",
    "let a = x;\nlet b = y;\nif (a < b) /* swap */ [a, b] = [b, a];\n",
    "let size = 10;\n({ page = 1, size } = query);\n",
    "show('var a = 1;');\n",
    "const swift = `\nlet b = 2\n`;\n",
  ];
  for (const code of unsafe) {
    it(JSON.stringify(code), () => {
      const result = varToConst(code);
      expect(result.code).toBe(code);
      expect(result.changes).toBe(0);
    });
  }

  it("still converts a name used as an index or read in its own block", () => {
    const code = "function f(list) {\n  var i = 1;\n  let j = 2;\n  list[i] = list[j];\n  return i;\n}\n";
    expect(varToConst(code)).toMatchObject({
      code: "function f(list) {\n  const i = 1;\n  const j = 2;\n  list[i] = list[j];\n  return i;\n}\n",
      changes: 2,
    });
  });
});
