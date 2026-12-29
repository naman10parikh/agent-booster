// Three rules that must hold for any input, each tried on 1,000 or more generated inputs. The seed is
// fixed, so a failure repeats, and its message is the input that broke the rule.
import { expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { routeFile } from "../route.js";
import { transforms } from "../transforms.js";

let seed = 1;
const rnd = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
const pick = <T>(list: readonly T[]): T => list[rnd(list.length)];
const some = <T>(max: number, make: () => T): T[] => Array.from({ length: rnd(max + 1) }, () => make());
function attempt<T>(make: () => T): T | undefined {
  try {
    return make();
  } catch {
    return undefined; // Intentionally silent: a refusal is an outcome that the rules check.
  }
}
const CODE_AS_TEXT = '\nconsole.log(1);\nvar a = 1;\nlet b = 2;\nasync function t() {\n}\nimport x from "./x"\nimport y from "y"\n';
const value = (): string =>
  pick(["-0.5", "NaN", '"{"', '"}"', '"it\'s é😀"', "'var a = 1;'", "'a); b'", "/[\"'/]{/", "[1, 2]", "{ status: 404 }", "new Error('no')", `\`${CODE_AS_TEXT}\``, `\`{\${[1].map(() => \`${CODE_AS_TEXT}\`)}\``, '((s) => /`/.test(s))("`")']);
const comment = (): string => pick(["", " // it's {", "// n", " /* } */", `/*${CODE_AS_TEXT}\`*/`]);
// What a program can call besides out(): functions of its own, with the names of some that only read.
const OWN = ["join", "split", "replace", "repeat", "now", "green"];
const GIVEN = `const my = { ${OWN.map((name) => `${name}: out`).join(", ")} }, now = out, имя = out; class Out { constructor() { out(18); } }\n`;
/** A statement inside function f1 only calls functions with a higher number, so no program calls itself for ever. */
function statement(depth = 0, inside = -1): string {
  const [x, y, z] = [pick(["a", "b", "c"]), pick(["a", "b", "c"]), value()];
  const when = pick(["if (1)", "if (0)", 'if (/^x:\\/\\//.test("x://"))']);
  const loop = "for (const i of [1, 2])";
  const f = inside + 1 + rnd(3);
  const u = `u${rnd(1e6)}`; // a name that nothing else uses, so nothing else keeps its var
  const block = (within = inside): string => `{\n${some(4, () => statement(depth + 1, within)).join("\n")}\n}`;
  if (depth < 2 && rnd(4) === 0)
    return pick([
      `${when} ${block()}`, `function f${f}() ${block(f)}`, `${loop} ${block()}`, `${loop} ${when} ${block()}`, `do ${block()} while (0);`,
      `switch (${1 + rnd(2)}) {\ncase 1:\n${statement(2, inside)}\n${pick(["", "break;"])}\ncase 2:\n${statement(2, inside)}\n}`,
    ]);
  return pick([
    `var ${x} = ${z};`, `let ${x} = ${z};`, `var ${x};`, `var ${x} = 1, ${y}`, `let ${x} = { a: 1,\n b: 2 }, ${y} = 2;`,
    `${x} = ${z};`, `${x} += 1;`, `--${x};`, `(${x}) += 1;`, `++(${x});`, `${x}!++;`, `(${x} as any) = 3;`, `${x} = ${y}`, `[${x}, ${y}] = [${y}, ${x}];`, `({ k: a = 1, ${x} } = { b: 2 });`,
    `${when} var ${x} = 2;`, `${when} [${x}, ${y}] = [1, 2];`, `for (${x} of [1, 2]) out(3);`, `for (var ${x} in { k: 1 }) out(4);`,
    `out(${x});`, `out(${z});`, `out(\`\${${x}++}\`);`, "(out(5));", comment(), `out({ ...${x} });`, `out(\`\${[${x}, ${y}] = [${y}, ${x}]}\`);`,
    `${loop} { var ${x} = i; keep.push(${pick([`() => out(${x})`, `{ f() { out(${x}); } }.f`])}); }`, "keep.splice(0).forEach((k) => k());",
    `switch (${1 + rnd(2)}) { case 1: var ${u} = 1; case 2: out(typeof ${u}); }`, `out({ ...${u} });\nvar ${u} = 1;`,
    `g${u}();\nvar ${u} = 1;\nfunction g${u}() { ${pick([`out(typeof ${u});`, `h${u}(); }\nfunction h${u}() { out(typeof ${u});`])} }`,
    `typeof f${f} === "function" && f${f}();`, `var ${x} = typeof f${f} === "function" ? f${f}() : 1;`,
    `console.log(${z});`, `${when}${comment()}\nconsole.log(${z});`, `${when} out(6); else\nconsole.error(1);`,
    `console.log(${pick(["out(7)", "\`\${out(8)}\`", "[9].map(out)", `${x}++`, `${x} = 4`, "String(1)", "out\`10\`"])});`,
    `console.log(${pick(["out<number>(11)", "out!(12)", "out<string>\`13\`", "new Out", "new Out<number>", `my.${pick(OWN)}(14)`, "now(15)", "имя(16)", '"a".replace(/a/g, out)'])});`,
    `${x} = { k: 2 }\nconsole.log(${z});\n(out(17));`,
  ]);
}
const IMPORT = /^import [^;`]*;.*\n/gm;
const imports = ['import p from "./p";', 'import q from "q"; // it\'s', "import {\n  r,\n} from 'r';", 'import "./s.css";'];
const program = (): string => {
  const head = [...pick([[], ["#!/usr/bin/env node"]]), ...some(3, () => pick(imports)), ...some(6, statement)];
  const body = [...some(4, statement), "keep.forEach((k) => k());", `${pick(["return", "throw"])} ${value()};`];
  return [...head, `async function load(${pick(["", "id = 1", "id = (1)"])}) {`, ...body, "}", "return load();\n"].join("\n");
};
const AsyncFunction = (async () => {}).constructor as FunctionConstructor;
/** What a program does: each value it hands to out(), then what it returns or throws. Undefined if it does not parse. */
async function run(code: string): Promise<string | undefined> {
  const seen: string[] = [];
  const note = (how: string) => (x: unknown) => void seen.push(`${how} ${typeof x} ${x instanceof Error ? x : JSON.stringify(x)}`);
  const js = code.replace(/^#!.*/, "").replace(IMPORT, "").replace(/(?<=\w)(?:<\w+>|!)| as any\b/g, ""); // the types of TypeScript do not run
  const main = attempt(() => new AsyncFunction("out", "console", "keep", '"use strict";' + GIVEN + js));
  Object.assign(globalThis, { a: 0, b: 0, c: 0 }); // so a program goes on past a name it never declared
  await main?.(note("out"), { log() {}, error() {}, debug() {} }, []).then(note("returned"), note("threw"));
  return main && seen.join("\n");
}

it("a transform keeps what a program does, reports 0 changes only for the same code, and has nothing left to do on a second run", async () => {
  for (let programs = 0; programs < 1000; ) {
    const code = program();
    const before = await run(code);
    if (before === undefined) continue; // such as two lets with one name
    const file = pick(["a.js", "src\\utils.ts", 'it"s.ts', "é\n😀.js"]);
    for (const [transform, fn] of Object.entries(transforms)) {
      const input = `${transform} on ${JSON.stringify(file)}:\n${code}`;
      const result = fn(code, file);
      expect(result.changes === 0, input).toBe(result.code === code);
      if (result.changes === 0) continue;
      expect(await run(result.code), input).toBe(before);
      expect(result.code.match(IMPORT)?.sort(), input).toEqual(code.match(IMPORT)?.sort());
      expect(fn(result.code, file), input).toMatchObject({ code: result.code, changes: 0 });
    }
    programs++;
  }
}, 60000);
type Line = [text: string, answer: { id: unknown; code?: number } | null];
const rpc = (message: object): string => JSON.stringify({ jsonrpc: "2.0", ...message });
/** A line for the MCP server and its answer: null for none, no code for a success. */
function line(): Line {
  const id = pick([rnd(9), -1, 0.5, 1e21, "", "é😀\u{2028}\u{2029}", null]);
  const good = { name: "transform_var_to_const", arguments: { code: `var a = "${"é😀".repeat(rnd(9) ? 1 : 9999)}\u{2028}\u{2029}";` } };
  const bad = pick([null, undefined, 12, "x", [], { name: 12 }, { name: { toString: 1 } }, { name: "toString", arguments: { code: "" } }, { name: good.name, arguments: { code: null } }]);
  return pick<Line>([
    [rpc({ id, method: pick(["initialize", "tools/list", "ping"]), params: bad }), { id }],
    [rpc({ id, method: "tools/call", params: good }), { id }],
    [rpc({ id, method: "tools/call", params: bad }), { id, code: -32602 }],
    [rpc({ id, method: pick(["toString", "", "notifications/initialized"]), params: bad }), { id, code: -32601 }],
    [pick(["", "\r", rpc({ method: pick(["notifications/cancelled", "tools/list", "tools/call", "x"]), params: pick([bad, good]) })]), null],
    [pick(["null", "12", "[]", "{}", '"x"', "true", rpc({ id }), rpc({ id, method: 1 }), rpc({ id: {}, method: "tools/list" })]), { id: null, code: -32600 }],
    [pick(["x", "NaN", rpc({ id, method: "tools/list" }).slice(0, -1 - rnd(20))]), { id: null, code: -32700 }],
  ]);
}
it("the MCP server gives a request one answer under its own id, a notification none, any other line an error, and goes on", () => {
  const lines: Line[] = [...Array.from({ length: 1200 }, line), [rpc({ id: "last", method: "tools/list" }), { id: "last" }]];
  const server = join(__dirname, "../../dist/mcp-server.js");
  const out = spawnSync("node", [server], { input: lines.map(([text]) => text).join("\n"), encoding: "utf8", maxBuffer: 2 ** 28 });
  const answers = out.stdout.split("\n").filter(Boolean).map((text) => JSON.parse(text));
  const asked = lines.filter(([, answer]) => answer);
  asked.forEach(([text, answer], i) => expect({ id: answers[i]?.id, code: answers[i]?.error?.code }, text).toEqual(answer));
  expect(answers.length).toBe(asked.length);
}, 60000);

it("route --only runs only what it names, and a refusal, a dry run or a file that is not UTF-8 leaves every byte as it was", () => {
  const file = join(mkdtempSync(join(tmpdir(), "booster-rules-")), "a.js");
  const names = [...Object.keys(transforms), "add-types"];
  const parts = ["var a = 1;\n", "console.log(1);\r\n", "é😀\n", "function f() {\n}\n", "\xe9", "\xf0\x9f"];
  for (let i = 0; i < 1000; i++) {
    const before = Buffer.concat(some(5, () => pick(parts)).map((s) => Buffer.from(s, s.length < 3 ? "latin1" : "utf8")));
    const only = some(4, () => pick(rnd(8) ? names : ["toString", "", "remove-consol"]));
    const dryRun = rnd(4) === 0;
    const input = JSON.stringify({ latin1: before.toString("latin1"), only, dryRun });
    writeFileSync(file, before);
    const plan = attempt(() => routeFile(file, { only, dryRun }));
    if (only.length === 0 || only.some((n) => !names.includes(n))) expect(plan, input).toBeUndefined();
    expect(plan?.mechanical.filter((m) => !only.includes(m.transform)) ?? [], input).toEqual([]);
    const written = plan && !dryRun && Buffer.from(before.toString()).equals(before) ? Buffer.from(plan.code) : before;
    expect(readFileSync(file).equals(written), input).toBe(true);
  }
  rmSync(join(file, ".."), { recursive: true });
}, 60000);
