import { describe, it, expect } from "vitest";
import { removeConsole } from "../transforms.js";

describe("remove-console leaves a call it cannot remove safely", () => {
  const unsafe = [
    "if (dry)\n  console.log('dry run');\nsave();\n",
    "if (dry) // preview\n  console.log('dry run');\nsave();\n",
    "if (ok) go();\nelse\n  console.error('no');\nsave();\n",
    "list.forEach((x) =>\n  console.log(x));\nsave();\n",
    "console.log('a); b');\nsave();\n",
    "console.log(list.map((x) => { go(x); return x; }));\nsave();\n",
    "if (dry)\n  /* eslint-disable-next-line no-console */\n  console.log('dry run');\nsave();\n",
    "if (dry)// preview\n  console.log('dry run');\nsave();\n",
    "console.log(a /* ); */);\nsave();\n",
    "const x = ok ? 1 :\n  console.log('no');\nsave();\n",
    "const x = y\nconsole.log(x);\n(function () {})();\n",
    "const code = `\nfoo();\nconsole.log(1);\n`;\n",
    "const code = `${list.map(() => `\nrun();\nconsole.log(1);\n`)}`;\n",
    // The arguments do work, which would go with the call.
    "console.log(await save(order));\n",
    "console.log('saved', save(order));\n",
    "console.log(`saved ${save(order)}`);\n",
    "console.log(orders.map(save));\n",
    "console.log(orders.map((o) => save(o)));\n",
    "console.log(sql`insert into log values (1)`);\n",
    "console.log(count++);\n",
    "console.log((last = next));\n",
  ];
  for (const code of unsafe) {
    it(JSON.stringify(code), () => {
      const result = removeConsole(code);
      expect(result.code).toBe(code);
      expect(result.changes).toBe(0);
    });
  }

  it("still removes plain, nested and multi-line calls", () => {
    const code = "go();\nconsole.log(String(1), \"it's (\");\nconsole.warn(\n  'a',\n  Math.max(2, (3)),\n);\nsave();\n";
    expect(removeConsole(code)).toMatchObject({ code: "go();\nsave();\n", changes: 2 });
  });

  it("still removes a call whose arguments only read", () => {
    const calls = [
      "console.log(JSON.stringify(user, null, 2), users.length === 0, a <= b);\n",
      "console.log(`${users.map((u) => u.name).join(', ')} at ${new Date().toISOString()}`);\n",
      "console.error(chalk.red(`no ${name}`), Object.keys(map), total.toFixed(2));\n",
      "console.table(rows.filter(function (r) { return r.open; }));\n",
    ];
    for (const code of calls) expect(removeConsole(code), code).toMatchObject({ code: "", changes: 1 });
  });
});
