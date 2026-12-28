import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe("scripts/memory-search.sh on a line that is not clean UTF-8", () => {
  let repo = "";

  beforeEach(() => {
    // The script searches the folder above its own.
    repo = mkdtempSync(join(tmpdir(), "memory-search-"));
    mkdirSync(join(repo, "scripts"));
    mkdirSync(join(repo, "memory"));
    copyFileSync(join(__dirname, "../../scripts/memory-search.sh"), join(repo, "scripts", "memory-search.sh"));
  });

  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  const search = (query: string) =>
    execFileSync("bash", [join(repo, "scripts", "memory-search.sh"), query], { encoding: "utf8", env: { ...process.env, LC_ALL: "en_US.UTF-8" } });

  it("finds the line, prints it, and still reads capitals in other alphabets", () => {
    // In latin1 each character is one byte: "\xe9" alone, and an emoji cut in half, are not UTF-8.
    const text = Buffer.concat([Buffer.from("caf\xe9 harness \xf0\x9f\n", "latin1"), Buffer.from("next line\nПравило \n"), Buffer.from("\xe9 end\n", "latin1")]);
    writeFileSync(join(repo, "memory", "LEARNINGS.md"), text);
    expect(search("harness")).toMatch(/memory\/LEARNINGS\.md[\s\S]*caf harness/);
    expect(search("правило")).toMatch(/memory\/LEARNINGS\.md[\s\S]*Правило/);
    expect(search("nothing-like-it")).toContain("No results found");
  });
});
