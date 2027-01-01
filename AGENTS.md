# AGENTS.md: Agent Booster

> The one set of instructions for every coding agent (Codex, Cursor, OpenCode, Copilot, Claude Code,
> Gemini CLI) and for people. `CLAUDE.md` and `GEMINI.md` import this file. The brain hub is
> [`brain/MOC - agent-booster.md`](./brain/MOC%20-%20agent-booster.md).

## What it does

`agent-booster` does mechanical code edits with deterministic, regex-based transforms instead of a
model: strip `console` calls, turn `var` and `let` into `const` where nothing reassigns them, sort
imports, wrap async functions in try/catch, add debug logging, add `"use strict"`. A local run costs
nothing, makes no network call and gives the same output for the same input. The point: route the
boring edits here and keep the model for edits that need reasoning. Inspired by Ruflo's Agent Booster
module; this is a pure TypeScript and regex reimplementation (no WASM).

## Its tools and how to call them

**Command line.** Run `npx -y -p github:naman10parikh/agent-booster agent-booster <command>`. The
npm name `agent-booster` belongs to a different project, so do not `npm i agent-booster`.

| Command | What it does |
| --- | --- |
| `<transform> <file-or-dir>... [--dry-run] [--json]` | Run one transform over files or folders. In a folder it takes `.ts .tsx .js .jsx .mjs .cjs` and skips `node_modules`, `dist`, dotfiles and links. A path you name is taken as it is, even a `.json` file or a link, so pass `src/`, never `src/*`. |
| `<transform> --stdin [--json]` | Read code from stdin, write the result (or `{code, changes, description}`) to stdout. |
| `list` | List the six transforms. |
| `route <file> [--dry-run] [--json] [--only=t1,t2]` | Find the mechanical edits in a file, run them for free, and name the edits that need a model. |
| `memory-search "<query>"` | BM25 search over this repository's own knowledge (memory/, brain/, docs/, and a root MEMORY.md if there is one). |
| `sandbox-run <transform> <file>` | Run a transform inside an E2B microVM instead of on the host. Needs `E2B_API_KEY`. |
| `log [N]` | Show the last N runs from the run log (`logs/runs.jsonl`). |
| `--help`, `--version` | Help and version. |

The six transforms: `var-to-const`, `remove-console`, `add-logging`, `add-error-handling`,
`format-imports`, `add-strict`. Two more, `add-types` and `async-await`, are on the roadmap: they need
the TypeScript compiler API, not regex.

**MCP server.** `npx -y -p github:naman10parikh/agent-booster agent-booster-mcp` speaks JSON-RPC over
stdio with one tool per transform. Each takes `{ "code": "<source>" }` (`transform_add_logging` also takes an
optional `filename` for its label) and returns
`{code, changes, description}`.

| Tool | What it does |
| --- | --- |
| `transform_var_to_const` | Untyped `var x =` and `let x =` to `const` where `x` is never reassigned. |
| `transform_remove_console` | Strip common `console.*` statements that start a line and end in `;`, unless their arguments may do work. |
| `transform_add_logging` | Add a `console.debug` line at the entry of `function name()` declarations. |
| `transform_add_error_handling` | Wrap an `async function name()` that lacks try/catch. |
| `transform_format_imports` | Sort and group imports: builtins, external, relative. |
| `transform_add_strict` | Prepend `"use strict"` once. |

**Skills** (in [`skills/`](skills/)): `route-the-boring-path` and `sandbox-untrusted-transform` (for
any agent using the tool) and `add-a-transform` (for working on Agent Booster itself).

**Sub-agents** (in `.claude/agents/`): `transform-reviewer` (hunts for inputs a transform rewrites
wrongly) and `edit-router` (splits a requested change into free transforms and model work), plus two
general ones: `performance-analyzer` and `security-reviewer`. They read and report; the parent edits.

## Build, test, run

```bash
pnpm install      # Node >= 18; also builds dist/ (the prepare script)
pnpm build        # tsc to dist/; run it after every src/ change, or the next two check the old build
pnpm test         # the tests in src/__tests__/; some of them run the compiled CLI
pnpm eval         # the golden evals; the accepted count is in eval/baseline.json
pnpm improve      # the self-improvement loop; writes logs/improve/latest.md
echo 'var x = 5;' | node dist/index.js var-to-const --stdin
```

Never claim a `src/` change works until `pnpm build && pnpm test && pnpm eval` are green and you have
run the real CLI on sample input.

## What not to do

- Never make a network call or require an API key in a transform.
- Never let a transform rewrite code it is unsure about. Two known gaps, where the output can be wrong: in a script that a
  page loads without modules, a top-level `var` is also `window.name` for the other scripts, and a `const` is not. And
  `remove-console` takes a `Map` or `String` of the file's own for the built-in one, and a getter or a spread generator in
  the arguments for plain reading.
- Left alone on purpose:
  - `var-to-const`: `let a = 1, b = 2`, a `var` in a loop that a function keeps, one that a function called above it
    reads, and one in a `case`.
  - `remove-console`: a call whose arguments may do work, such as `console.log(await save())`. A call to a function that
    it does not know counts as work, such as `socket.join(room)`. But it takes a method such as `has`, `slice` or `trim()` of the file's own for the built-in one, so `console.log(cache.trim())` goes.
  - `format-imports`: a file with an import that spans lines.
- An option that a transform or `route` does not have, such as a mistyped `--dry-run`, stops the run before anything is written.
- Never trust `--dry-run` alone: it prints counts, not the new code. Run on committed files, then read `git diff`.
- Never run `route` blindly: `remove-console` and `add-logging` undo each other, so pass `--only=`. Keep the
  equals sign: `--only x`, an empty `--only=` or a misspelled name stops with an error and writes nothing.

## Where the harness is

The maintainer harness is in `.claude/`. `rules/core.md` loads in every chat; the other rules load only
for matching files. `skills/`, `agents/` and `hooks/` sit beside it, and `settings.json` wires the hooks.
The harness it replaced is in `archive/2026-12-25-lean-harness/`.

Smaller models: read the four files in `.claude/rules/steps/` before you start. To load them in every Claude
Code chat, set `claudeMdExcludes` to `[]` in `.claude/settings.json`. Do not commit that change with other work.

## Where things live

| Path | What lives here |
| --- | --- |
| `src/index.ts` | The CLI: argument parsing and the file walker. It imports the transforms. |
| `src/transforms.ts` | The six transforms, defined once. The CLI, the MCP server, the router and the sandbox runner import them. |
| `src/mcp-server.ts` | The MCP server: one tool per transform, each calling the function from `src/transforms.ts`. |
| `src/route.ts`, `src/run-log.ts`, `src/memory-search.ts`, `src/sandbox-run.ts` | The router (dispatch), the run log (observability), BM25 memory search, the E2B runner. |
| `src/__tests__/`, `eval/` | The tests, and 17 golden evals (including CLI and MCP agreement). |
| `identity/`, `memory/`, `brain/` | Booster's SOUL, BRAND, HEARTBEAT and MEMORY; long-term memory and append-only LEARNINGS; the Obsidian brain. |
| `skills/`, `hooks/`, `.claude/` | Skills, the plugin's hook, and the maintainer harness (rules, agents, settings). |
| `.claude-plugin/`, `gemini-extension.json`, `.well-known/agent-card.json` | Claude Code plugin, Gemini CLI extension, A2A agent card. |
| `dsip.json`, `scripts/improve.mjs`, `.github/workflows/` | The self-improvement contract, its loop, CI and the daily loop. |

## Editing rules

- **Honesty bar:** document exactly what is in the `transforms` registry. Do not advertise a transform
  that is not there, and publish no invented benchmarks (no "352x", no "WASM": this is pure regex).
- **Conservative, not clever.** Transforms are heuristic, not AST. When in doubt, skip the edit. A
  reassignment check covers every assignment operator and `++`/`--`; generated code must parse as plain
  JavaScript. List what is safe, never what is dangerous: TypeScript (`save<Order>(o)`, `save!(o)`) and names in
  other alphabets get past a list of dangers.
- **One copy.** A transform lives only in `src/transforms.ts`; every other file imports it. A transform
  change lands there, with a golden case in `eval/golden.test.ts` that failed before the change. Golden
  case G16 fails if another `src/` file declares the same function.
- **Adding a transform:** add the function and its `transforms` entry in `src/transforms.ts`, a tool in
  `TOOLS` in `src/mcp-server.ts`, a line in the `--help` text and a row in the README table, then a
  golden case and the tool's name in G14. Keep zero runtime dependencies in the transforms.

## Commit grammar

```
feat(skill):    a new or changed capability
feat(employee): an agent-role or persona change
feat(company):  a repository-wide structural change
fix: / docs: / refactor: / test: / chore:  conventional commits
```

## Memory and brain

- A new durable decision: one line in [memory/MEMORY.md](./memory/MEMORY.md) under the right header.
- An error fixed: correct the file that owns the topic. If none does, add a dated entry to
  [memory/LEARNINGS.md](./memory/LEARNINGS.md): what broke, the cause, the rule.
- Anything worth finding later: link it from the [MOC](./brain/MOC%20-%20agent-booster.md).
