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
    // A template inside a template, and a regular expression behind an arrow that holds a backtick.
    "const list = `<ul>${rows.map((r) => `\nvar zz = ${r};\n`)}</ul>`;\n",
    "const isTick = (s) => /`/.test(s);\nconst text = `\nvar zz = 1;\n`;\n",
    // One var for the whole loop: a function that keeps it sees its last value.
    "for (const i of list) {\n  var x = i;\n  fns.push(() => x);\n}\n",
    "while (more()) {\n  var x = next();\n  if (x) list.push({ get() { return x; } });\n}\n",
    "for (const i of list)\n  if (i) {\n    var x = i;\n    later(function () { log(x); });\n  }\n",
    // Read before it is set, by a function that is called above it.
    "init();\nvar config = 1;\nfunction init() {\n  use(config);\n}\n",
    "main();\nvar config = 1;\nfunction main() {\n  helper();\n}\nfunction helper() {\n  use(config);\n}\n",
    "var cache = build(\n  1,\n);\nfunction build() {\n  return cache;\n}\n",
    "use({ ...config });\nvar config = {};\n",
    // Read in a case that never set it.
    "switch (kind) {\n  case 1:\n    var msg = 'a';\n    break;\n  case 2:\n    use(msg);\n}\n",
    // Swapped in the middle of a statement.
    "let a = 1;\nlet b = 2;\nconst swap = () => {\n  return [a, b] = [b, a];\n};\n",
    "let a = 1;\nlet b = 2;\nshow(`${[a, b] = [b, a]}`);\n",
    // Something stands between the name and its sign.
    "let n = 0;\n(n) = 2;\n",
    "let n = 0;\n++(n);\n",
    "let n = seen.get(key);\nn!++;\n",
    "let n = seen.get(key);\nn! += 1;\n",
    "var n = 0;\n(n as any) = 2;\n",
    "var n = 0;\n(<any>n) = 2;\n",
  ];
  for (const code of unsafe) {
    it(JSON.stringify(code), () => {
      const result = varToConst(code);
      expect(result.code).toBe(code);
      expect(result.changes).toBe(0);
    });
  }

  it("still converts a var in a loop that no function keeps, and one that a function reads after it is set", () => {
    const loop = "for (const i of list) {\n  var x = i * 2;\n  if (x > 2) {\n    use(x);\n  }\n}\nlist.map((y) => y + 1);\n";
    expect(varToConst(loop).code).toBe(loop.replace("var", "const"));
    const read = "var config = 1;\nfunction init() {\n  use(config);\n}\ninit();\n";
    expect(varToConst(read).code).toBe(read.replace("var", "const"));
  });

  it("still converts a name that is only compared, or is also the parameter of a function", () => {
    const code = "let n = first();\nif ((n) != 1 && n != 2 && (n) == 3) list.map((n) => n);\n";
    expect(varToConst(code).code).toBe(code.replace("let", "const"));
  });

  it("still converts a name used as an index or read in its own block", () => {
    const code = "function f(list) {\n  var i = 1;\n  let j = 2;\n  list[i] = list[j];\n  return i;\n}\n";
    expect(varToConst(code)).toMatchObject({
      code: "function f(list) {\n  const i = 1;\n  const j = 2;\n  list[i] = list[j];\n  return i;\n}\n",
      changes: 2,
    });
  });
});
