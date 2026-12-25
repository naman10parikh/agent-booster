import { describe, it, expect } from "vitest";
import { Script } from "node:vm";
import { addErrorHandling } from "../transforms.js";

describe("add-error-handling and a nested block", () => {
  it("wraps the whole body of a function that holds an if block", () => {
    const result = addErrorHandling(
      "async function load(id) {\n  if (!id) {\n    return null;\n  }\n  return await db.get(id);\n}\n",
    );
    expect(result.changes).toBe(1);
    expect(() => new Script(result.code)).not.toThrow();
    expect(result.code.indexOf("catch (err)")).toBeGreaterThan(result.code.indexOf("db.get(id)"));
  });

  it("leaves a function alone when its closing brace cannot be found by indentation", () => {
    const code = "  async function a() {\n    await x();\n}\n  function b() {\n    y();\n  }\n";
    expect(addErrorHandling(code)).toMatchObject({ code, changes: 0 });
  });
});
