import { describe, it, expect } from "vitest";
import { addErrorHandling, addLogging } from "../transforms.js";

describe("a brace in the return type is not the function body", () => {
  it("add-logging leaves an object return type alone", () => {
    for (const type of ["Promise<{ ok: boolean }>", "{ ok: boolean }", "null | { ok: boolean }"]) {
      const code = `async function load(id: string): ${type} {\n  return check(id);\n}\n`;
      expect(addLogging(code, "a.ts")).toMatchObject({ code, changes: 0 });
    }
  });

  it("add-error-handling leaves a multi-line object return type alone", () => {
    const code = "async function load(id: string): Promise<{\n  ok: boolean;\n}> {\n  return check(id);\n}\n";
    expect(addErrorHandling(code)).toMatchObject({ code, changes: 0 });
  });

  it("both still change a function with a named return type", () => {
    const code = "async function load(id: string): Promise<Row> {\n  return check(id);\n}\n";
    expect(addLogging(code, "a.ts").code).toContain('Promise<Row> {\n  console.debug("[a] load() called");');
    expect(addErrorHandling(code).changes).toBe(1);
  });
});
