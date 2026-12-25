# agent-booster — Session Context

Current state of the repo. Read this at session start; deeper docs are linked at the bottom.

## Where we are

- **Status:** working v1.0.0 CLI. `pnpm build` is green; `pnpm test` is green (7 tests passing).
  6 transforms implemented (`var-to-const`, `remove-console`, `add-logging`, `add-error-handling`,
  `format-imports`, `add-strict`); 2 transforms on the roadmap (`add-types`, `async-await` — need
  AST analysis, not regex).
- **Product:** the TypeScript CLI at `src/index.ts`. The transforms are defined once, in
  `src/transforms.ts`, with no dependencies; only `sandbox-run` loads the E2B SDK.
- **Harness:** inherited Energy agent-native scaffold (identity / memory / brain / skills / hooks /
  rules / sub-agents). Forged 2026-05-25 via harness-forge (CP103); docs standardized to the
  agent-native doc standard (CP104, 2026-05-26). Made lean 2026-12-25: `.claude/rules/core.md` loads in
  every chat, the other rules only for matching files.

## What's next

- Implement the 2 roadmap transforms (`add-types`, `async-await`) using the TypeScript compiler
  API for AST-level correctness — this is the next milestone.
- Publish to npm (the `prepublishOnly` script gates on build + test).

## Deeper docs

- [README.md](./README.md) — full transform table, maturity notes, why zero-LLM.
- [QUICKSTART.md](./QUICKSTART.md) — build + run commands inline.
- [AGENTS.md](./AGENTS.md): the one set of instructions, with commands, the directory map and editing rules.
- [CLAUDE.md](./CLAUDE.md): only what is specific to Claude Code.
- [`brain/MOC - agent-booster.md`](./brain/MOC%20-%20agent-booster.md) — knowledge-graph hub.
