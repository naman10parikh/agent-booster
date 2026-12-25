import { describe, it, expect } from "vitest";
import { addErrorHandling, addLogging } from "../transforms.js";

describe("a function that starts with a directive", () => {
  const code = 'async function save(form) {\n  "use server";\n  await db.save(form);\n}\n';

  it("is left alone by add-logging, so the directive stays first", () => {
    expect(addLogging(code, "actions.ts")).toMatchObject({ code, changes: 0 });
  });

  it("is left alone by add-error-handling, so the directive stays first", () => {
    expect(addErrorHandling(code)).toMatchObject({ code, changes: 0 });
  });
});
