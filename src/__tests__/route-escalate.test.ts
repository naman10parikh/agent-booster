import { describe, it, expect } from "vitest";
import { routeCode } from "../route.js";

function needsTypes(code: string, filename = "a.ts"): boolean {
  return routeCode(code, filename, { dryRun: true }).escalated.some((e) => e.transform === "add-types");
}

describe("route: add-types escalation", () => {
  it("does not send typed functions to a model", () => {
    for (const params of [
      "a: number, b: number",
      "m: Map<string, number>, t: [string, number, boolean]",
      "cb: (a: string, b: string) => void",
      "{ a, b, c }: Props",
      "n = 1",
      "",
    ]) {
      expect(needsTypes(`function f(${params}) {}\n`), params).toBe(false);
    }
  });

  it("does not ask for type annotations in a JavaScript file", () => {
    expect(needsTypes("function f(a) {}\n", "a.js")).toBe(false);
  });

  it("still flags an untyped parameter in a TypeScript file", () => {
    for (const params of ["a", "a: number, b", "...rest", "{ a, b }"]) {
      expect(needsTypes(`function f(${params}) {}\n`), params).toBe(true);
    }
  });
});
