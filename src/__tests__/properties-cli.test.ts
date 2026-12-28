// One rule for the command line, tried on 1,000 generated ones over a small tree of files: 500, each with and without
// --dry-run. The seed is fixed, so a failure repeats, and its message is the command line that broke the rule.
import { expect, it, onTestFinished, vi } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { transforms } from "../transforms.js";

// Nothing goes into this repository's log, and `log` reads these runs.
const RUNS = Array.from({ length: 30 }, (_, i) => ({ ts: `run ${i}`, command: "route", args: [], durationMs: 1, outcome: "ok" }));
vi.mock("../run-log.js", () => ({ recordRun: () => {}, readRuns: (limit: number) => RUNS.slice(-limit) }));

let seed = 1;
const rnd = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
const pick = <T>(list: readonly T[]): T => list[rnd(list.length)];
const some = <T>(max: number, make: () => T): T[] => Array.from({ length: rnd(max + 1) }, () => make());

class Exit extends Error {
  constructor(readonly code: number) {
    super(`exit ${code}`);
  }
}
/** Runs the command line in this process, which is much faster than one new process for each. */
async function booster(args: string[]): Promise<{ code: number; out: string }> {
  let out = "";
  vi.spyOn(console, "log").mockImplementation((text) => void (out += text));
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(process, "exit").mockImplementation((code) => {
    throw new Exit(Number(code));
  });
  process.argv = ["node", "agent-booster", ...args];
  vi.resetModules();
  try {
    await import("../index.js");
    return { code: Number(process.exitCode ?? 0), out };
  } catch (err) {
    if (err instanceof Exit) return { code: err.code, out };
    throw err;
  } finally {
    process.exitCode = undefined;
    vi.restoreAllMocks();
  }
}

it("a run changes only the files it was given, a preview says what the run then does, and an unknown option or path stops it before it writes", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "booster-cli-")));
  const argv = process.argv;
  onTestFinished(() => {
    process.argv = argv;
    rmSync(root, { recursive: true });
  });
  // Which files a run over src/ and one over src/sub/ may change. The rest is no code, hidden, built, or a link.
  const inSrc = ["src/a.js", "src/b.ts", "src/sub/c.mjs", "src/sub/d.tsx"];
  const files = [...inSrc, "src/notes.md", "src/.hidden.js", "src/node_modules/e.js", "src/dist/f.js", "src/sub/.git/g.js", "other/h.js"];
  for (const file of files) mkdirSync(dirname(join(root, file)), { recursive: true });
  const texts = ["console.log(1);\nvar a = 1;\n", "let b = 2;\n", "run();\n", "", "console.log('caf\xe9');\n"];
  const now = (file: string): string => readFileSync(join(root, file), "latin1");
  files.forEach((file) => writeFileSync(join(root, file), ""));
  symlinkSync("../other/h.js", join(root, "src/link.js"));
  symlinkSync("../../src/a.js", join(root, "src/sub/link.js"));

  for (let i = 0; i < 500; i++) {
    const before = new Map(files.map((file) => [file, pick(texts)]));
    for (const [file, text] of before) if (now(file) !== text) writeFileSync(join(root, file), text, "latin1");
    const route = rnd(4) === 0;
    const name = pick(["var-to-const", "remove-console"]);
    const paths = [pick(["src", "src/sub", "src/a.js"]), ...some(2, () => pick(["src/sub", "src/a.js", "src/b.ts", "src/notes.md", "src/link.js", "src/gone.js"]))];
    const wrong = rnd(3) ? [] : [pick(["--dryrun", "--dry_run", "--dry-run=true", "-n", "-dry-run", "--help", "--onyl=add-strict"])];
    const words = [...paths.map((path) => join(root, path)), ...some(1, () => "--json"), ...wrong, ...(route ? [`--only=${name}`] : [])];
    words.sort(() => rnd(3) - 1);
    const args = [route ? "route" : name, ...words];
    const input = `${args.join(" ").replaceAll(root + "/", "")}\n${JSON.stringify([...before])}`;

    const preview = await booster([...args, "--dry-run"]);
    for (const [file, text] of before) expect(now(file), `--dry-run changed ${file}: ${input}`).toBe(text);
    const run = await booster(args);

    const given = new Set(paths.flatMap((path) => (path === "src" ? inSrc : path === "src/sub" ? inSrc.slice(2) : path === "src/link.js" ? "other/h.js" : path)));
    const refused = wrong.length > 0 || paths.includes("src/gone.js") || (route && (paths.length > 1 || paths[0] !== "src/a.js"));
    let skipped = false;
    for (const [file, text] of before) {
      const next = transforms[name](text, file).code;
      const isUtf8 = Buffer.from(text, "latin1").equals(Buffer.from(Buffer.from(text, "latin1").toString()));
      const changes = !refused && given.has(file) && next !== text;
      if (changes && !isUtf8) skipped = true;
      expect(now(file), `${file}: ${input}`).toBe(changes && isUtf8 ? next : text);
    }
    expect([preview.code, run.code], input).toEqual(refused || skipped ? [1, 1] : [0, 0]);
    const report = (text: string): string => text.replace(/would change/g, "changed").replace("\n[DRY RUN] ", "\n").replace('"dryRun":true', '"dryRun":false');
    if (!route) expect(report(preview.out), input).toBe(run.out);
  }
}, 60000);

it("log 3, log -3 and log --json 3 all give the last three runs", async () => {
  for (const args of [["3", "--json"], ["-3", "--json"], ["--json", "3"]]) {
    expect(JSON.parse((await booster(["log", ...args])).out), args.join(" ")).toEqual(RUNS.slice(-3));
  }
});
