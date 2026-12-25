import { describe, it, expect } from "vitest";
import { formatImports } from "../transforms.js";

describe("format-imports and imports with no names", () => {
  it("keeps the order in which stylesheets and set-up files load", () => {
    for (const code of [
      'import "./reset.css";\nimport "./app.css";\n\nstart();\n',
      'import "./load-env.js";\nimport "./connect.js";\n\nstart();\n',
    ]) {
      expect(formatImports(code)).toMatchObject({ code, changes: 0 });
    }
  });
});
