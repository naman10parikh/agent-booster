#!/usr/bin/env node

/**
 * Agent Booster — Zero-LLM Code Transforms
 *
 * Handles simple code transformations without any API calls.
 * Inspired by Ruflo's Agent Booster WASM module.
 *
 * Transforms (defined once, in src/transforms.ts):
 *   var-to-const    — Convert var/let to const where safe
 *   add-logging     — Inject debug logging statements
 *   remove-console  — Strip console.log/warn/error
 *   add-error-handling — Wrap async functions in try/catch
 *   format-imports  — Sort and group imports
 *   add-strict      — Add 'use strict'
 * add-types and async-await need a model: the router only flags them (LLM_ONLY_TRANSFORMS).
 *
 * Usage:
 *   agent-booster var-to-const file.ts
 *   agent-booster remove-console src/
 *   cat file.ts | agent-booster format-imports --stdin
 */

import { readFileSync, realpathSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import { search, formatHits } from "./memory-search.js";
import { routeFile, formatPlan } from "./route.js";
import { recordRun, readRuns } from "./run-log.js";
// The one copy of the transforms, shared with the MCP server, the router and the sandbox runner.
import { transforms } from "./transforms.js";

// ─── File Processing ───

function getFiles(path: string): string[] {
  const stat = statSync(path);
  if (stat.isFile()) return [path];

  const files: string[] = [];
  const entries = readdirSync(path, { withFileTypes: true });
  for (const entry of entries) {
    if (
      entry.name.startsWith(".") ||
      entry.name === "node_modules" ||
      entry.name === "dist"
    )
      continue;
    const fullPath = join(path, entry.name);
    if (entry.isDirectory()) {
      files.push(...getFiles(fullPath));
    } else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name)) {
      // A link can lead to a file outside this folder, which nobody asked to change. A linked folder is left out too.
      if (entry.isSymbolicLink()) console.error(`  ${fullPath}: skipped, it is a link to ${realpathSync(fullPath)}`);
      else files.push(fullPath);
    }
  }
  return files;
}

/** Stop at an option that the command does not have: a mistyped --dry-run must never write to a file. */
function checkOptions(command: string, args: string[], known: string[]): void {
  const isKnown = (a: string): boolean => known.some((k) => a === k || (k.endsWith("=") && a.startsWith(k)));
  const unknown = args.find((a) => a.startsWith("-") && !isKnown(a));
  if (unknown === undefined) return;
  console.error(`${command}: unknown option ${unknown}, so nothing was done. It takes ${known.join(", ")}`);
  process.exit(1);
}

// ─── CLI ───

function main(): void {
  const args = process.argv.slice(2);

  if (args.length === 0 || args[0] === "--help" || args[0] === "-h") {
    console.log(`
Agent Booster — Zero-LLM Code Transforms

Usage:
  agent-booster <transform> <file-or-dir>...
  agent-booster <transform> --stdin
  agent-booster list

Transforms:
  var-to-const       Convert var/let to const where safe
  remove-console     Strip console.log/warn/error statements
  add-logging        Inject debug logging at function entries
  add-error-handling Wrap async functions in try/catch
  format-imports     Sort and group import statements
  add-strict         Add 'use strict' directive

Commands:
  route <file>           Classify edits → run mechanical ones for $0, escalate the rest to an LLM
                         (--only=t1,t2 limits it to the transforms you name)
  memory-search "<q>"    BM25 search over this repo's brain (MEMORY.md, memory/, brain/, docs/)
  sandbox-run <t> <f>    Run transform <t> over file <f> inside an isolated E2B sandbox
  log [N]                Show the last N runs from the observability trail (logs/runs.jsonl)
  list                   List available transforms

Options:
  --dry-run          Show changes without writing
  --stdin            Read from stdin
  --json             Output results as JSON

Examples:
  agent-booster var-to-const src/
  agent-booster remove-console src/utils.ts --dry-run
  agent-booster route src/utils.ts --dry-run --only=remove-console,format-imports
  agent-booster memory-search "zero-LLM regex transforms"
  cat file.ts | agent-booster format-imports --stdin
`);
    process.exit(0);
  }

  if (args[0] === "list") {
    console.log("Available transforms:");
    for (const [name] of Object.entries(transforms)) {
      console.log(`  ${name}`);
    }
    process.exit(0);
  }

  if (args[0] === "--version" || args[0] === "-v") {
    console.log("agent-booster v1.0.0");
    process.exit(0);
  }

  // ─── Meta-commands (route / memory-search / log / sandbox-run) ───
  // These run BEFORE the transform-registry lookup so they don't collide with transform names.

  if (args[0] === "memory-search") {
    const start = Date.now();
    const query = args.slice(1).filter((a) => !a.startsWith("-")).join(" ");
    const jsonOut = args.includes("--json");
    const hits = search(query, 5);
    recordRun({
      ts: new Date().toISOString(),
      command: "memory-search",
      args: [query],
      durationMs: Date.now() - start,
      outcome: "ok",
      note: `${hits.length} hit(s)`,
    });
    console.log(jsonOut ? JSON.stringify(hits) : formatHits(query, hits));
    process.exit(0);
  }

  if (args[0] === "log") {
    // `log 5` and `log -5` (as in `git log -5`) both mean the last five.
    const n = Math.abs(Number(args.slice(1).find((a) => !a.startsWith("--")))) || 20;
    const runs = readRuns(n);
    if (args.includes("--json")) {
      console.log(JSON.stringify(runs));
    } else if (runs.length === 0) {
      console.log(
        "No runs logged yet — every agent-booster invocation appends one entry to logs/runs.jsonl.",
      );
    } else {
      console.log(`agent-booster run-log — last ${runs.length} run(s):`);
      for (const r of runs) {
        const detail =
          r.files !== undefined
            ? ` files=${r.files} changes=${r.changes ?? 0}`
            : r.note
              ? ` (${r.note})`
              : "";
        console.log(
          `  ${r.ts}  ${r.command.padEnd(16)} ${r.outcome.padEnd(5)} ${r.durationMs}ms${detail}`,
        );
      }
    }
    return; // not process.exit: it would cut off output still queued for a pipe
  }

  if (args[0] === "route") {
    const start = Date.now();
    checkOptions("route", args, ["--dry-run", "--json", "--only=", "--only"]);
    const dryRun = args.includes("--dry-run");
    const jsonOut = args.includes("--json");
    const [file, ...more] = args.slice(1).filter((a) => !a.startsWith("-"));
    const onlyArg = args.find((a) => a === "--only" || a.startsWith("--only="));
    const only = onlyArg ? onlyArg.slice("--only=".length).split(",").filter(Boolean) : undefined;
    if (!file) {
      console.error("route: no file specified. Usage: agent-booster route <file>");
      process.exit(1);
    }
    if (more.length > 0 && onlyArg !== "--only") {
      console.error(`route: give one file, not ${more.length + 1}. Nothing was done`);
      process.exit(1);
    }
    try {
      const plan = routeFile(file, { dryRun, ...(only ? { only } : {}) });
      recordRun({
        ts: new Date().toISOString(),
        command: "route",
        args: [file],
        durationMs: Date.now() - start,
        outcome: "ok",
        files: 1,
        changes: plan.totalChanges,
        note: `${plan.mechanical.length} mechanical, ${plan.escalated.length} escalated`,
      });
      console.log(jsonOut ? JSON.stringify(plan) : formatPlan(plan));
      return; // not process.exit: it would cut off output still queued for a pipe
    } catch (err: unknown) {
      const error = err instanceof Error ? err : new Error(String(err));
      recordRun({
        ts: new Date().toISOString(),
        command: "route",
        args: [file],
        durationMs: Date.now() - start,
        outcome: "error",
        error: error.message,
      });
      console.error(`route: ${error.message}`);
      process.exit(1);
    }
  }

  if (args[0] === "sandbox-run") {
    void runSandbox(args.slice(1));
    return;
  }

  const transformName = args[0] as string;
  // hasOwn, because every object has a "toString" and a "constructor".
  const transform = Object.hasOwn(transforms, transformName) ? transforms[transformName] : undefined;

  if (!transform) {
    console.error(`Unknown transform: ${transformName}`);
    console.error(`Available: ${Object.keys(transforms).join(", ")}`);
    process.exit(1);
  }

  checkOptions(transformName, args, ["--dry-run", "--json", "--stdin"]);
  const dryRun = args.includes("--dry-run");
  const jsonOutput = args.includes("--json");
  const useStdin = args.includes("--stdin");

  if (useStdin) {
    let input = "";
    process.stdin.setEncoding("utf-8");
    process.stdin.on("data", (chunk: string) => {
      input += chunk;
    });
    process.stdin.on("end", () => {
      const result = transform(input, "stdin.ts");
      if (jsonOutput) {
        console.log(JSON.stringify(result));
      } else {
        process.stdout.write(result.code);
      }
    });
    return;
  }

  // More than one, as the shell gives for `src/*.ts`.
  const targets = args.slice(1).filter((a) => !a.startsWith("-"));
  if (targets.length === 0) {
    console.error("No file or directory specified");
    process.exit(1);
  }

  const runStart = Date.now();
  let totalChanges = 0;
  const results: Array<{ file: string; changes: number; description: string }> =
    [];

  try {
    // The whole list first, so a path that does not exist stops the run before a file is changed.
    for (const file of new Set(targets.flatMap(getFiles))) {
      const raw = readFileSync(file);
      const code = raw.toString("utf-8");
      const result = transform(code, file);

      // Bytes that are not UTF-8 would be written back as U+FFFD, so leave such a file alone.
      if (result.changes > 0 && !Buffer.from(code, "utf-8").equals(raw)) {
        console.error(`  ${file}: skipped, it is not UTF-8 text`);
        process.exitCode = 1;
        continue;
      }

      if (result.changes > 0) {
        // Write first, so a file that failed to write is never counted as changed.
        if (!dryRun) {
          writeFileSync(file, result.code);
        }

        totalChanges += result.changes;
        results.push({
          file,
          changes: result.changes,
          description: result.description,
        });

        if (!jsonOutput) {
          const action = dryRun ? "would change" : "changed";
          console.log(
            `  ${file}: ${result.changes} ${action} (${result.description})`,
          );
        }
      }
    }
  } catch (err: unknown) {
    // Files before the failure may already be rewritten: record them before stopping.
    const error = err instanceof Error ? err : new Error(String(err));
    recordRun({
      ts: new Date().toISOString(),
      command: transformName,
      args: targets,
      durationMs: Date.now() - runStart,
      outcome: "error",
      files: results.length,
      changes: totalChanges,
      error: error.message,
      note: dryRun ? "dry-run" : undefined,
    });
    console.error(
      `${transformName}: ${error.message} (stopped after ${results.length} file(s) ${dryRun ? "that would change" : "changed"})`,
    );
    process.exitCode = 1;
    return;
  }

  // ─── Observability: append one audit record for this transform run. ───
  recordRun({
    ts: new Date().toISOString(),
    command: transformName,
    args: targets,
    durationMs: Date.now() - runStart,
    outcome: "ok",
    files: results.length,
    changes: totalChanges,
    note: dryRun ? "dry-run" : undefined,
  });

  if (jsonOutput) {
    console.log(
      JSON.stringify({
        transform: transformName,
        files: results,
        totalChanges,
        dryRun,
      }),
    );
  } else {
    console.log(
      `\n${dryRun ? "[DRY RUN] " : ""}${totalChanges} changes across ${results.length} files`,
    );
  }
}

/** sandbox-run command: dynamically import the E2B path so the SDK only loads when used. */
async function runSandbox(rest: string[]): Promise<void> {
  const start = Date.now();
  checkOptions("sandbox-run", rest, ["--json"]);
  const positional = rest.filter((a) => !a.startsWith("-"));
  const [transformName, file] = positional;
  const jsonOut = rest.includes("--json");
  if (!transformName || !file || positional.length > 2) {
    console.error(
      "sandbox-run: usage: agent-booster sandbox-run <transform> <file>",
    );
    process.exit(1);
  }
  try {
    const { sandboxRun } = await import("./sandbox-run.js");
    const res = await sandboxRun(transformName, file);
    recordRun({
      ts: new Date().toISOString(),
      command: "sandbox-run",
      args: [transformName, file],
      durationMs: Date.now() - start,
      outcome: "ok",
      changes: res.changes,
      note: `sandbox=${res.sandboxId}`,
    });
    if (jsonOut) {
      console.log(JSON.stringify(res));
    } else {
      console.log(
        `sandbox-run: ${transformName} on ${file} inside E2B sandbox ${res.sandboxId} ` +
          `(${res.changes} change(s), ${res.durationMs}ms)\n`,
      );
      process.stdout.write(res.code);
    }
    // Exit only once everything written above has been flushed.
    process.stdout.write("", () => process.exit(0));
  } catch (err: unknown) {
    const error = err instanceof Error ? err : new Error(String(err));
    recordRun({
      ts: new Date().toISOString(),
      command: "sandbox-run",
      args: [transformName, file],
      durationMs: Date.now() - start,
      outcome: "error",
      error: error.message,
    });
    console.error(`sandbox-run failed: ${error.message}`);
    process.exit(1);
  }
}

main();
