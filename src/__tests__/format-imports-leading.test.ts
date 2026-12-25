import { describe, it, expect } from "vitest";
import { formatImports } from "../transforms.js";

describe("format-imports keeps the lines above the first import in place", () => {
  for (const first of ["#!/usr/bin/env node", '"use client";', "// Licence: MIT"]) {
    it(first, () => {
      const result = formatImports(`${first}\nimport z from "zod";\nimport fs from "node:fs";\nrun();\n`);
      expect(result.code).toBe(`${first}\nimport fs from "node:fs";\n\nimport z from "zod";\n\nrun();\n`);
    });
  }
});
