import { describe, it, expect } from "vitest";
import { addErrorHandling } from "../transforms.js";

describe("add-error-handling and a multi-line string", () => {
  it("keeps the text of a template string as it was", () => {
    const text = "`\njob:\n  steps:\n    - run\n`";
    const result = addErrorHandling(`async function render() {\n  return ${text};\n}\n`);
    expect(result.changes).toBe(1);
    expect(result.code).toContain("try {");
    expect(result.code).toContain(text);
  });
});
