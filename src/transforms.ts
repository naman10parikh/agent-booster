/**
 * The six zero-LLM transforms, defined once. The CLI (`index.ts`), the MCP server
 * (`mcp-server.ts`), the routing loop (`route.ts`) and the sandbox runner (`sandbox-run.ts`)
 * all import them from here, so a new transform goes in this file only.
 *
 * Each function must stay self-contained (no outside references but `blankText`): `sandbox-run.ts`
 * sends its source text and `blankText` into the sandbox with `Function.prototype.toString()`.
 */

export interface TransformResult {
  code: string;
  changes: number;
  description: string;
}

export type TransformFn = (code: string, filename: string) => TransformResult;

/**
 * The code with its text blanked, so that words and brackets in it are never read as code: strings,
 * templates and regular expressions become `_`, comments become spaces. Every character keeps its place.
 */
export function blankText(code: string): string {
  return code.replace(
    /^#!.*|\/\/.*|\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'|`(?:\\[\s\S]|[^`\\])*`|\/(?<=(?:[=(,:[!&|?{;+]|\breturn)\s*\/)(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\//g,
    (text) => text.replace(/[^\n]/g, /^(?:#|\/[/*])/.test(text) ? " " : "_"),
  );
}

export function varToConst(code: string): TransformResult {
  let changes = 0;
  const bare = blankText(code);
  // `[a, b] = [b, a]`, `({ a = 1, b } = x)` and `for (a of list)` reassign a name with no `a =`.
  // The patterns are collected once, so a large data table in the file stays fast.
  const patterns = (bare.match(/(?:(?:^|[;{}(])\s*[\[{]|(?:\)|\belse)\s*\[)(?:[^;=]|=(?=[^,;=[\]{}()]+[,\]}]))*[\]}]\s*(?:=(?![=>])|of\b)/gm) ?? []).join("\n");
  const assignedByPattern = (name: string): boolean =>
    new RegExp(`\\b${name}\\b`).test(patterns) || new RegExp(`\\(\\s*${name}\\s+(?:of|in)\\b`).test(code);
  // A var is visible after its block closes; a const is not.
  const readPastBlock = (name: string, from: number): boolean => {
    let end = from;
    for (let depth = 0; end < bare.length && depth >= 0; end++) {
      if (bare[end] === "{") depth++;
      else if (bare[end] === "}") depth--;
    }
    return new RegExp(`\\b${name}\\b`).test(code.slice(end));
  };
  // `var App = App || {}`, a var that repeats a parameter, a read above the line: a const throws.
  const readBeforeSet = (name: string, from: number): boolean =>
    new RegExp(`(?<![.\\w$])${name}\\b`).test(code.slice(0, from)) ||
    new RegExp(`^var\\s+${name}\\s*=\\s*[^;\\n]*(?<![.\\w$])${name}\\b`).test(code.slice(from));
  // The names after a comma in `var a = 1, b;`. They are not checked, so such a list is left whole.
  const laterNames = (text: string, from: number): string[] => {
    const names: string[] = [];
    for (let i = from, depth = 0; i < text.length && depth >= 0; i++) {
      if ("([{".includes(text[i])) depth++;
      else if (")]}".includes(text[i])) depth--;
      else if (depth === 0 && text[i] === ";") break;
      else if (depth === 0 && text[i] === ",") {
        // The comma in `new Map<string, number>()` starts no name: `>` cannot follow one.
        const next = /^,\s*([[{]|[\w$]+(?=[ \t]*(?:[=,;:\n]|$)))/.exec(text.slice(i));
        if (next) names.push(next[1]);
      }
    }
    return names;
  };
  // `var a = 1; var a;` and `for (var a in b)`: a const cannot be declared again.
  const inLists = new Set([...bare.matchAll(/\bvar\s/g)].flatMap((m) => laterNames(bare, m.index + 4)));
  const isRepeated = (name: string): boolean =>
    inLists.has(name) || (bare.match(new RegExp(`\\b(?:var|function)\\s+${name}\\b`, "g")) ?? []).length > 1;
  // `if (x) var a = 1;`: a const cannot be the whole body of an if, an else or a loop.
  const isBody = (from: number): boolean => /\b(?:if|else|for|while|do|with)\b[^;{}]*$/.test(bare.slice(0, from));
  let result = code.replace(/\bvar\s+(\w+)\s*=/g, (_match, name: string, offset: number) => {
    // A blank here means that the declaration is text in a string or a comment.
    if (bare[offset] !== "v" || laterNames(bare, offset).length > 0 || isRepeated(name) || isBody(offset)) return _match;
    const reassignPattern = new RegExp(`\\b${name}\\s*(?:[-+*/%&|^]|\\*\\*|<<|>>>?|&&|\\|\\||\\?\\?)?=(?!=)`, "g");
    const matches = code.match(reassignPattern);
    if (matches && matches.length <= 1 && !assignedByPattern(name) && !readPastBlock(name, offset) && !readBeforeSet(name, offset) && !new RegExp(`(?:\\+\\+|--)\\s*\\b${name}\\b|\\b${name}\\s*(?:\\+\\+|--)`).test(code)) {
      changes++;
      return `const ${name} =`;
    }
    return _match;
  });
  const bareResult = blankText(result);
  result = result.replace(/\blet\s+(\w+)\s*=/g, (_match, name: string, offset: number) => {
    if (bareResult[offset] !== "l" || laterNames(bareResult, offset).length > 0) return _match;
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
  const bare = blankText(code);
  const result = code.replace(
    /^[ \t]*console\.(log|warn|error|debug|info|trace|dir|table|time|timeEnd|group|groupEnd)\([\s\S]*?\);[ \t]*\n?/gm,
    (match: string, _method: string, offset: number) => {
      // Only a call that follows a whole statement can go. As the body of an unbraced if, else, loop or
      // arrow, removing it would pull in the next statement.
      const before = bare.slice(0, offset).trimEnd();
      if (!/(?:^|[;{}]|\b(?:case\b.*|default\s*):)$/.test(before.slice(before.lastIndexOf("\n") + 1))) return match;
      // The match is text, or it stopped at a ");" inside a string or a callback: it is not the whole call.
      const call = bare.slice(offset, offset + match.length);
      if (!call.includes("(") || /["'`]/.test(call) || call.split("(").length !== call.split(")").length) return match;
      // The call closed earlier (`console.log(a), save();`, or no semicolon): the rest is other code.
      let end = call.indexOf("(") + 1;
      for (let depth = 1; depth > 0; end++) depth += call[end] === "(" ? 1 : call[end] === ")" ? -1 : 0;
      if (!/^;\s*$/.test(call.slice(end))) return match;
      changes++;
      return "";
    },
  );
  return { code: result, changes, description: "Removed console statements" };
}

export function addLogging(code: string, filename: string): TransformResult {
  let changes = 0;
  const bare = blankText(code);
  const module = filename.replace(/\.[^.]+$/, "");
  const result = code.replace(
    // The lookbehind skips a brace that opens an object type (`Promise<{`), not the body.
    /^(\s*)((?:export\s+)?(?:async\s+)?function\s+(\w+)\s*\([^)]*\)\s*(?::\s*[^{;]+)?(?<!(?:[:<|&,(\[]|=>|\bis)\s*)\{)(?!\s*(?:["']use |console\.debug\("\[))/gm,
    (_match, indent: string, declaration: string, funcName: string, offset: number) => {
      // The function is text in a string or a comment.
      if (bare[offset + indent.length] !== declaration[0]) return _match;
      changes++;
      // As JSON, so a quote or a backslash in the path (`src\utils.ts`) stays one string.
      return `${indent}${declaration}\n${indent}  console.debug(${JSON.stringify(`[${module}] ${funcName}() called`)});`;
    },
  );
  return { code: result, changes, description: "Added debug logging" };
}

export function addErrorHandling(code: string): TransformResult {
  let changes = 0;
  const bare = blankText(code);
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
      offset: number,
    ) => {
      if (body.includes("try {") || body.includes("try{")) return _match;
      const start = offset + indent.length;
      const end = offset + _match.length - 1;
      // The function, or the brace that seems to close it, is text in a string or a comment.
      if (bare[start] !== declaration[0] || bare[end] !== "}") return _match;
      // The braces do not pair up, so this is not the whole body: leave the function alone.
      let depth = 0;
      for (const char of bare.slice(start + declaration.length, end)) {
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
${innerIndent}  throw err;
${innerIndent}}
${closingBrace}`;
    },
  );
  return { code: result, changes, description: "Added error handling" };
}

export function formatImports(code: string): TransformResult {
  let changes = 0;
  const lines = code.split("\n");
  const bareLines = blankText(code).split("\n");
  // Lines above the first import (#!, "use client", a licence comment) must stay above it.
  const leadingLines: string[] = [];
  const importLines: string[] = [];
  const otherLines: string[] = [];
  let pastImports = false;
  for (const [i, line] of lines.entries()) {
    if (!pastImports && /^\s*import\s/.test(bareLines[i])) {
      importLines.push(line);
    } else {
      if (importLines.length > 0 && !pastImports && line.trim() === "") continue;
      if (importLines.length > 0 && line.trim() !== "" && !pastImports)
        pastImports = true;
      (importLines.length === 0 ? leadingLines : otherLines).push(line);
    }
  }
  // An import with no names (`import "./reset.css"`) runs for its effect, so the order matters.
  // An import with no path on its line goes on below it: moving that one line would split it.
  if (importLines.length < 2 || importLines.some((line) => /^\s*import\s+(?:["']|[^"']*$)/.test(line)))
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
  if (result === code) return { code, changes: 0, description: "Imports are already sorted" };
  return { code: result, changes, description: "Sorted and grouped imports" };
}

export function addStrict(code: string): TransformResult {
  // `#!/usr/bin/env node` only works as the first line, so the directive goes below it.
  const first = /^#!.*\r?\n/.exec(code)?.[0] ?? "";
  const rest = code.slice(first.length);
  if (rest.startsWith('"use strict"') || rest.startsWith("'use strict'"))
    return { code, changes: 0, description: "Already has 'use strict'" };
  return {
    code: `${first}"use strict";\n\n${rest}`,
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
