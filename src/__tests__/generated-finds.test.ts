// Inputs that broke a rule in properties.test.ts, kept as plain examples. The ones for var-to-const and
// remove-console are in their own safety tests.
import { describe, it, expect } from "vitest";
import { addErrorHandling, addLogging, addStrict, formatImports } from "../transforms.js";

describe("add-logging", () => {
  it("writes a path with a backslash or a quote as one string", () => {
    for (const file of ["src\\utils.ts", 'a"b.ts']) {
      const seen: string[] = [];
      new Function("console", addLogging("function f() {\n}\nf();\n", file).code)({ debug: (s: string) => seen.push(s) });
      expect(seen).toEqual([`[${file.slice(0, -3)}] f() called`]);
    }
  });

  it("adds nothing on a second run", () => {
    const once = addLogging("function f() {\n  return 1;\n}\n", "a.js").code;
    expect(addLogging(once, "a.js")).toMatchObject({ code: once, changes: 0 });
  });

  it("leaves a function in a template, and a signature with no body, alone", () => {
    for (const code of ["const code = `\nfunction f() {\n}\n`;\n", 'declare module "x" {\n  export function f(): void;\n  interface A {\n  }\n}\n']) {
      expect(addLogging(code, "a.ts")).toMatchObject({ code, changes: 0 });
    }
  });
});

describe("add-error-handling", () => {
  it("throws the same value on, also when it is not an Error", async () => {
    const notFound = { status: 404 };
    const { code } = addErrorHandling("async function load() {\n  throw notFound;\n}\n");
    const load = new Function("notFound", "console", `${code}return load();`);
    await expect(load(notFound, { error() {} })).rejects.toBe(notFound);
  });

  it("does not take a brace or a function in a template or a comment for code", () => {
    const old = "if (x) {\n/*\nasync function old() {\n*/\n  g();\n}\n";
    for (const code of ["async function f() {\n  return `\n}\n`;\n}\n", "async function f() {\n  /*\n}\n  */\n  g();\n}\n", old]) {
      expect(addErrorHandling(code)).toMatchObject({ code, changes: 0 });
    }
  });
});

describe("format-imports", () => {
  it("leaves an import that spans lines, and import lines in a template, alone", () => {
    for (const code of ['import a from "./a";\nimport {\n  b,\n} from "b";\nrun();\n', 'const code = `\nimport b from "./b";\nimport a from "a";\n`;\n']) {
      expect(formatImports(code)).toMatchObject({ code, changes: 0 });
    }
  });

  it("reports no change for imports that are already sorted", () => {
    const code = 'import fs from "node:fs";\n\nimport z from "zod";\n\nrun();\n';
    expect(formatImports(code)).toMatchObject({ code, changes: 0 });
  });
});

describe("add-strict", () => {
  it("keeps #!/usr/bin/env node as the first line", () => {
    const { code } = addStrict("#!/usr/bin/env node\nrun();\n");
    expect(code).toBe('#!/usr/bin/env node\n"use strict";\n\nrun();\n');
    expect(addStrict(code)).toMatchObject({ code, changes: 0 });
    expect(addStrict("#!/usr/bin/env node\r\nrun();\r\n").code).toMatch(/^#!.*\r\n"use strict";/);
  });
});
