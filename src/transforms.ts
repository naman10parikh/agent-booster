/**
 * The six zero-LLM transforms, defined once. The CLI (`index.ts`), the MCP server
 * (`mcp-server.ts`), the routing loop (`route.ts`) and the sandbox runner (`sandbox-run.ts`)
 * all import them from here, so a new transform goes in this file only.
 *
 * Each function must stay self-contained (no outside references): `sandbox-run.ts` sends
 * its source text into the sandbox with `Function.prototype.toString()`.
 */

export interface TransformResult {
  code: string;
  changes: number;
  description: string;
}

export type TransformFn = (code: string, filename: string) => TransformResult;

export function varToConst(code: string): TransformResult {
  let changes = 0;
  // `[a, b] = [b, a]`, `({ a } = x)` and `for (a of list)` reassign a name with no `a =`.
  // The patterns are collected once, so a large data table in the file stays fast.
  const patterns = (code.match(/(?:^|[;{}(])\s*[\[{][^;=]*[\]}]\s*(?:=(?![=>])|of\b)/gm) ?? []).join("\n");
  const assignedByPattern = (name: string): boolean =>
    new RegExp(`\\b${name}\\b`).test(patterns) || new RegExp(`\\(\\s*${name}\\s+(?:of|in)\\b`).test(code);
  // A var is visible after its block closes; a const is not.
  const readPastBlock = (name: string, from: number): boolean => {
    let end = from;
    for (let depth = 0; end < code.length && depth >= 0; end++) {
      if (code[end] === "{") depth++;
      else if (code[end] === "}") depth--;
    }
    return new RegExp(`\\b${name}\\b`).test(code.slice(end));
  };
  // `var App = App || {}`, a var that repeats a parameter, a read above the line: a const throws.
  const readBeforeSet = (name: string, from: number): boolean =>
    new RegExp(`(?<![.\\w$])${name}\\b`).test(code.slice(0, from)) ||
    new RegExp(`^var\\s+${name}\\s*=\\s*[^;\\n]*(?<![.\\w$])${name}\\b`).test(code.slice(from));
  let result = code.replace(/\bvar\s+(\w+)\s*=/g, (_match, name: string, offset: number) => {
    const reassignPattern = new RegExp(`\\b${name}\\s*(?:[-+*/%&|^]|\\*\\*|<<|>>>?|&&|\\|\\||\\?\\?)?=(?!=)`, "g");
    const matches = code.match(reassignPattern);
    if (matches && matches.length <= 1 && !assignedByPattern(name) && !readPastBlock(name, offset) && !readBeforeSet(name, offset) && !new RegExp(`(?:\\+\\+|--)\\s*\\b${name}\\b|\\b${name}\\s*(?:\\+\\+|--)`).test(code)) {
      changes++;
      return `const ${name} =`;
    }
    return _match;
  });
  result = result.replace(/\blet\s+(\w+)\s*=/g, (_match, name: string) => {
    const reassignPattern = new RegExp(
      `(?<!(?:const|let|var)\\s*)\\b${name}\\s*(?:[-+*/%&|^]|\\*\\*|<<|>>>?|&&|\\|\\||\\?\\?)?=(?!=)`,
      "g",
    );
    const fullMatches = result.match(reassignPattern);
    if ((!fullMatches || fullMatches.length === 0) && !assignedByPattern(name) && !new RegExp(`(?:\\+\\+|--)\\s*\\b${name}\\b|\\b${name}\\s*(?:\\+\\+|--)`).test(result)) {
      changes++;
      return `const ${name} =`;
    }
    return _match;
  });
  return { code: result, changes, description: "var/let → const" };
}

export function removeConsole(code: string): TransformResult {
  let changes = 0;
  const result = code.replace(
    /^[ \t]*console\.(log|warn|error|debug|info|trace|dir|table|time|timeEnd|group|groupEnd)\([\s\S]*?\);[ \t]*\n?/gm,
    (match: string, _method: string, offset: number) => {
      // The call is the body of an unbraced if/else/loop/arrow: removing it would pull in the next statement.
      const before = code.slice(0, offset).replace(/(?:^|\s)\/\/.*$/gm, "").trimEnd();
      if (/(?:\)|=>|&&|\|\||[?=]|\belse|\bdo)$/.test(before)) return match;
      // The match stopped at a ");" inside a string or a callback: it is not the whole call.
      const bare = match.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`/g, "");
      if (/["'`]/.test(bare) || bare.split("(").length !== bare.split(")").length) return match;
      // The call closed earlier (`console.log(a), save();`, or no semicolon): the rest is other code.
      let end = bare.indexOf("(") + 1;
      for (let depth = 1; depth > 0; end++) depth += bare[end] === "(" ? 1 : bare[end] === ")" ? -1 : 0;
      if (!/^;\s*$/.test(bare.slice(end))) return match;
      changes++;
      return "";
    },
  );
  return { code: result, changes, description: "Removed console statements" };
}

export function addLogging(code: string, filename: string): TransformResult {
  let changes = 0;
  const module = filename.replace(/\.[^.]+$/, "");
  const result = code.replace(
    // The lookbehind skips a brace that opens an object type (`Promise<{`), not the body.
    /^(\s*)((?:export\s+)?(?:async\s+)?function\s+(\w+)\s*\([^)]*\)\s*(?::\s*[^{]+)?(?<!(?:[:<|&,(\[]|=>|\bis)\s*)\{)(?!\s*["']use )/gm,
    (_match, indent: string, declaration: string, funcName: string) => {
      changes++;
      return `${indent}${declaration}\n${indent}  console.debug("[${module}] ${funcName}() called");`;
    },
  );
  return { code: result, changes, description: "Added debug logging" };
}

export function addErrorHandling(code: string): TransformResult {
  let changes = 0;
  const result = code.replace(
    // The lookbehind skips a brace that opens an object type (`Promise<{`), not the body.
    /^([ \t]*)((?:export\s+)?async\s+function\s+(\w+)\s*\([^)]*\)\s*(?::\s*[^{]+)?(?<!(?:[:<|&,(\[]|=>|\bis)\s*)\{)(?!\s*["']use )\n([\s\S]*?)^(\1\})/gm,
    (
      _match,
      indent: string,
      declaration: string,
      funcName: string,
      body: string,
      closingBrace: string,
    ) => {
      if (body.includes("try {") || body.includes("try{")) return _match;
      // The braces do not pair up, so this is not the whole body: leave the function alone.
      let depth = 0;
      for (const char of body) {
        if (char === "{") depth++;
        else if (char === "}" && --depth < 0) return _match;
      }
      if (depth !== 0) return _match;
      changes++;
      const innerIndent = indent + "  ";
      // The body goes back as it was: indenting its lines again would change a multi-line string.
      return `${indent}${declaration}
${innerIndent}try {
${body}
${innerIndent}} catch (err) {
${innerIndent}  const error = err instanceof Error ? err : new Error(String(err));
${innerIndent}  console.error("[${funcName}]", error.message);
${innerIndent}  throw error;
${innerIndent}}
${closingBrace}`;
    },
  );
  return { code: result, changes, description: "Added error handling" };
}

export function formatImports(code: string): TransformResult {
  let changes = 0;
  const lines = code.split("\n");
  // Lines above the first import (#!, "use client", a licence comment) must stay above it.
  const leadingLines: string[] = [];
  const importLines: string[] = [];
  const otherLines: string[] = [];
  let pastImports = false;
  for (const line of lines) {
    if (!pastImports && /^\s*import\s/.test(line)) {
      importLines.push(line);
    } else {
      if (importLines.length > 0 && !pastImports && line.trim() === "") continue;
      if (importLines.length > 0 && line.trim() !== "" && !pastImports)
        pastImports = true;
      (importLines.length === 0 ? leadingLines : otherLines).push(line);
    }
  }
  // An import with no names (`import "./reset.css"`) runs for its effect, so the order matters.
  if (importLines.length < 2 || importLines.some((line) => /^\s*import\s+["']/.test(line)))
    return { code, changes: 0, description: "No import sorting needed" };
  const nodeImports: string[] = [];
  const externalImports: string[] = [];
  const relativeImports: string[] = [];
  for (const imp of importLines) {
    if (
      /from\s+["']node:/.test(imp) ||
      /from\s+["'](?:fs|path|os|url|http|https|crypto|stream|events|child_process|util|assert|buffer|net|tls|dns|cluster|worker_threads)["']/.test(
        imp,
      )
    ) {
      nodeImports.push(imp);
    } else if (/from\s+["']\./.test(imp)) {
      relativeImports.push(imp);
    } else {
      externalImports.push(imp);
    }
  }
  nodeImports.sort();
  externalImports.sort();
  relativeImports.sort();
  const sorted: string[] = [];
  if (nodeImports.length > 0) {
    sorted.push(...nodeImports, "");
    changes++;
  }
  if (externalImports.length > 0) {
    sorted.push(...externalImports, "");
    changes++;
  }
  if (relativeImports.length > 0) {
    sorted.push(...relativeImports, "");
    changes++;
  }
  const result = [...leadingLines, ...sorted, ...otherLines].join("\n");
  return { code: result, changes, description: "Sorted and grouped imports" };
}

export function addStrict(code: string): TransformResult {
  if (code.startsWith('"use strict"') || code.startsWith("'use strict'"))
    return { code, changes: 0, description: "Already has 'use strict'" };
  return {
    code: `"use strict";\n\n${code}`,
    changes: 1,
    description: "Added 'use strict'",
  };
}

/** The canonical registry of zero-LLM transforms, keyed by CLI name. */
export const transforms: Record<string, TransformFn> = {
  "var-to-const": varToConst,
  "remove-console": removeConsole,
  "add-logging": addLogging,
  "add-error-handling": addErrorHandling,
  "format-imports": formatImports,
  "add-strict": addStrict,
};

/** Transforms that genuinely need AST analysis — NOT in the registry; route to an LLM. */
export const LLM_ONLY_TRANSFORMS = ["add-types", "async-await"] as const;
