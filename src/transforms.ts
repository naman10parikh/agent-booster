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
 * templates and regular expressions become `_`, comments become spaces. The code in the `${ }` of a template
 * stays, in `[ ]`. Every character keeps its place.
 */
export function blankText(code: string): string {
  const blank = (text: string, by = "_"): string => text.replace(/[^\n]/g, by);
  // In code: the next comment, string or regular expression, or a character that opens or closes the rest.
  const inCode =
    /^#!.*|\/\/.*|\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'|\/(?<=(?:[=(,:[!&|?{;+>]|\breturn)\s*\/)(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/|[`{}]/g;
  const inTemplate = /\\[\s\S]|`|\$\{/g;
  const unclosed = new Set<number>(); // where a ` stands that nothing closes: it opens no template
  for (;;) {
    const open: number[] = []; // each open template by its place, and each open brace in its code as -1
    const inText = (): boolean => (open[open.length - 1] ?? -1) >= 0;
    let bare = "";
    for (let at = 0; at < code.length; ) {
      const isText = inText();
      const find = isText ? inTemplate : inCode;
      find.lastIndex = at;
      const { 0: token, index } = find.exec(code) ?? { 0: "", index: code.length };
      bare += isText ? blank(code.slice(at, index)) : code.slice(at, index);
      at = index + token.length;
      if (token === "`" && (isText || !unclosed.has(index))) {
        if (isText) open.pop();
        else open.push(index);
        bare += "_";
      } else if (isText) {
        if (token === "${") open.push(-1);
        bare += token === "${" ? "_[" : blank(token);
      } else if (/^[`{}]?$/.test(token)) {
        if (token === "{" && open.length > 0) open.push(-1);
        if (token === "}") open.pop();
        bare += token === "}" && inText() ? "]" : token;
      } else bare += blank(token, /^(?:#|\/[/*])/.test(token) ? " " : "_");
    }
    const left = open.filter((place) => place >= 0);
    if (left.length === 0) return bare;
    for (const place of left) unclosed.add(place);
  }
}

export function varToConst(code: string): TransformResult {
  let changes = 0;
  const bare = blankText(code);
  // `[a, b] = [b, a]`, `({ a = 1, b } = x)` and `for (a of list)` reassign a name with no `a =`.
  // So do `(a) = 1` and `++(a)`, and in TypeScript `a! += 1`, `(a as any)++` and `(<any>a) = 1`.
  // The patterns are collected once, so a large data table in the file stays fast.
  const patterns = (bare.match(/(?:(?:^|[;{}(=[]|=>|\breturn)\s*[\[{]|(?:\)|\belse)\s*\[)(?:[^;=]|=(?=[^,;=[\]{}()]+[,\]}]))*[\]}]\s*(?:=(?![=>])|of\b)/gm) ?? []).join("\n");
  const assignedByPattern = (name: string): boolean =>
    new RegExp(`\\b${name}\\b`).test(patterns) || new RegExp(`\\(\\s*${name}\\s+(?:of|in)\\b`).test(code) ||
    new RegExp(`\\b${name}(?:\\s*(?:!(?!=)|\\))|\\s+(?:as|satisfies)\\b[^=;()]*\\))+\\s*(?:(?:[-+*/%&|^]|\\*\\*|<<|>>>?|&&|\\|\\||\\?\\?)?=(?![=>])|\\+\\+|--)`).test(bare) ||
    new RegExp(`(?:\\+\\+|--)\\s*\\([(\\s]*(?:<[^<>()]*>\\s*)?${name}\\b`).test(bare);
  // The end of the statement that starts at `from`: a `;`, the end of its block, or a line that starts with a new word.
  const statementEnd = (from: number): number => {
    const nextLine = /(?<=[\w$)\]}][ \t\r]*)\n\s*(?!(?:in|instanceof|as|satisfies)\b)[\w$]/y;
    let end = from;
    for (let depth = 0; end < bare.length; end++) {
      nextLine.lastIndex = end;
      if ("([{".includes(bare[end])) depth++;
      else if (")]}".includes(bare[end]) && --depth < 0) break;
      else if (depth === 0 && (bare[end] === ";" || nextLine.test(bare))) break;
    }
    return end;
  };
  // The end of the function that starts at `from`. A brace that opens right behind another one is its body.
  const functionEnd = (from: number): number => {
    let end = from;
    for (let depth = 0; end < bare.length; end++) {
      if ("([{".includes(bare[end])) depth++;
      else if (")]}".includes(bare[end]) && --depth <= 0 && bare[end] === "}" && !/^\}\s*\{/.test(bare.slice(end, end + 99))) break;
    }
    return end;
  };
  // The end of the block that `from` is in.
  const blockEnd = (from: number): number => {
    let end = from;
    for (let depth = 0; end < bare.length && depth >= 0; end++) {
      if (bare[end] === "{") depth++;
      else if (bare[end] === "}") depth--;
    }
    return end;
  };
  // A var is visible after its block closes; a const is not.
  const readPastBlock = (name: string, from: number): boolean => new RegExp(`\\b${name}\\b`).test(code.slice(blockEnd(from)));
  // The name as a variable: `a` and `...a`, but not `b.a`.
  const uses = (name: string, text: string): boolean => new RegExp(`(?<!(?<!\\.\\.)\\.|[\\w$])${name}\\b`).test(text);
  // `var App = App || {}`, a var that repeats a parameter, a read above the line: a const throws.
  const readBeforeSet = (name: string, from: number): boolean =>
    uses(name, code.slice(0, from)) || uses(name, /^var\s+\w+(\s*=[^;\n]*)/.exec(code.slice(from))?.[1] ?? "");

  // One pass over the words and brackets, for what a var does and a const does not. A bracket keeps the word before
  // it, so the brace of `for (...) {` knows its `for`.
  const vars = new Map<number, { inLoop: boolean; block?: { word: string; at: number } }>();
  const functions: number[] = []; // where a function, a class or a method starts
  const open: { word: string; at: number; inLoop: boolean; around: boolean }[] = [];
  let [word, last, inLoop, around] = ["", "", false, false];
  for (const { 0: token, index } of bare.matchAll(/[\w$]+|=>|[^\s\w$]/g)) {
    if (token === "var") vars.set(index, { inLoop, block: open.filter(({ at }) => bare[at] === "{").pop() });
    const isLoop = last === "do" || (last === ")" && /^(?:for|while|await)$/.test(word));
    const isMethod = last === ")" && !/^(?:if|for|while|switch|catch|with|await)$/.test(word) && /^(?::[^;=?()]*)?\{/.test(bare.slice(index, index + 200));
    if (isMethod || /^(?:=>|function|class)$/.test(token)) functions.push(index);
    if ("([{".includes(token)) {
      open.push({ word, at: index, inLoop, around });
      around = inLoop ||= isLoop && token === "{";
      word = token;
    } else if (")]}".includes(token)) ({ word, inLoop, around } = open.pop() ?? { word: "", inLoop: false, around: false });
    else {
      // The body of a loop can also be one statement, up to its `;`.
      inLoop = token === ";" ? around : inLoop || isLoop;
      word = token;
    }
    last = token;
  }
  // Each turn of a loop makes a new const, but there is only one var: a function that keeps it sees its last value.
  const keptInLoop = (name: string, from: number): boolean => {
    const first = functions.find((at) => at > from) ?? code.length;
    return vars.get(from)?.inLoop === true && uses(name, code.slice(first, blockEnd(from)));
  };
  // `init(); var a = 1; function init() { use(a); }`: such a function can run above its own line, where a const throws.
  const readByCallAbove = (name: string, from: number): boolean => {
    const words = (text: string): string[] => text.match(/(?<!(?<!\.\.)\.|[\w$])[\w$]+/g) ?? [];
    const ran = new Set(words(bare.slice(vars.get(from)?.block?.at ?? 0, statementEnd(from))));
    const below = [...bare.slice(0, blockEnd(from)).matchAll(/\bfunction\b[\s*]*([\w$]+)/g)].filter((m) => m.index > from);
    // A Set also goes over what is added on the way: the functions that a called function calls.
    for (const called of ran) {
      for (const f of below) {
        if (f[1] !== called) continue;
        const inside = words(bare.slice(f.index, functionEnd(f.index)));
        if (inside.includes(name)) return true;
        inside.forEach((w) => ran.add(w));
      }
    }
    return false;
  };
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
  // In a `case`, the next `case` can read a var that was never set: a const throws.
  const isInCase = (from: number): boolean => vars.get(from)?.block?.word === "switch";
  // `if (x) var a = 1;`: a const cannot be the whole body of an if, an else or a loop.
  const isBody = (from: number): boolean => /\b(?:if|else|for|while|do|with)\b[^;{}]*$/.test(bare.slice(0, from));
  let result = code.replace(/\bvar\s+(\w+)\s*=/g, (_match, name: string, offset: number) => {
    // A blank here means that the declaration is text in a string or a comment.
    if (bare[offset] !== "v" || laterNames(bare, offset).length > 0 || isRepeated(name) || isBody(offset) || isInCase(offset)) return _match;
    const reassignPattern = new RegExp(`\\b${name}\\s*(?:[-+*/%&|^]|\\*\\*|<<|>>>?|&&|\\|\\||\\?\\?)?=(?!=)`, "g");
    const matches = code.match(reassignPattern);
    if (matches && matches.length <= 1 && !assignedByPattern(name) && !readPastBlock(name, offset) && !readBeforeSet(name, offset) && !keptInLoop(name, offset) && !readByCallAbove(name, offset) && !new RegExp(`(?:\\+\\+|--)\\s*\\b${name}\\b|\\b${name}\\s*(?:\\+\\+|--)`).test(code)) {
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
  // Calls that only read. A console call goes with the calls in its arguments, so it goes only when these are all.
  // The name of a method does not tell: `socket.join(room)`, `router.replace(url)` and `bill.split(users)` do work. So a
  // call is known by its full name, or by what only a text or a list takes: a separator, a pattern, a callback.
  const pattern = String.raw`\/(?![/*])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/\w*`;
  const callback = String.raw`(?:function\b|[\w$]+\s*=>|\((?:[^()]|\([^()]*\))*\)\s*(?::[^=()]*)?=>)`;
  const tint = "(?:(?:bg)?(?:[Bb]lack|[Rr]ed|[Gg]reen|[Yy]ellow|[Bb]lue|[Mm]agenta|[Cc]yan|[Ww]hite|[Gg]r[ae]y)(?:Bright)?|bold|dim|italic|underline|inverse)";
  const reads = new RegExp(
    [
      String.raw`(?<!(?<!\.\.)\.|[\p{ID_Continue}$])(?:function|return|typeof|if)\b`,
      String.raw`(?<!(?<!\.\.)\.|[\p{ID_Continue}$])(?:String|Number|Boolean|Date|Error|Set|Map|parseInt|parseFloat|Math\.\w+|JSON\.stringify|Object\.(?:keys|values|entries|fromEntries)|Array\.isArray|(?:Date|performance)\.now|util\.inspect|path\.join|(?:chalk|kleur|picocolors|pc|colors|ansis|c)(?:\.${tint})+)(?=\s*\()`,
      String.raw`\.(?:has|slice|concat|includes|indexOf|padStart|padEnd|substring|substr|charAt|startsWith|endsWith|toUpperCase|toLowerCase|toString|toFixed|toPrecision|toISOString|toLocale(?:Date|Time)?String)(?=\s*\()`,
      String.raw`\.(?:keys|values|entries|trim|trimStart|trimEnd)(?=\s*\(\s*\))`,
      String.raw`\.(?:join|split)(?=\s*\(\s*(["'\x60])(?:\\.|[^\p{L}\p{N}_\\])*?\1\s*[,)])`,
      String.raw`\.split(?=\s*\(\s*${pattern})`,
      String.raw`\.replace(?:All)?(?=\s*\(\s*${pattern}\s*,\s*(?:["'\x60]|${callback}))`,
      String.raw`\.(?:map|filter)(?=\s*\(\s*${callback})`,
      String.raw`(?<=["'\x60])\.repeat(?=\s*\()`,
    ].join("|"),
    "gu",
  );
  // The "(" of any other call stands behind a name, in any alphabet, or a bracket. TypeScript also writes `save<Order>(o)`
  // and `save!(o)`; a comparison such as `a > (b)` looks the same, and stays too.
  const work = /(?:[\p{ID_Continue}$)\]}]|(?<!=)>)\s*(?:!\s*)?(?:\?\.\s*)?\(|\bnew\b(?!\s*;)|\+\+|--|<<=|>>=|[^=!<>]=(?![=>])|\b(?:await|yield|delete|throw)\b/u;
  let above: { text: string; to: number } | undefined; // what stands above the last removed call, and where that call ended
  const result = code.replace(
    /^[ \t]*console\.(log|warn|error|debug|info|trace|dir|table|time|timeEnd|group|groupEnd)\([\s\S]*?\);[ \t]*\n?/gm,
    (match: string, _method: string, offset: number) => {
      // Only a call that follows a whole statement can go. As the body of an unbraced if, else, loop or
      // arrow, removing it would pull in the next statement.
      const before = above && !bare.slice(above.to, offset).trim() ? above.text : bare.slice(0, offset).trimEnd();
      if (!/(?:^|[;{}]|\b(?:case\b.*|default\s*):)$/.test(before.slice(before.lastIndexOf("\n") + 1))) return match;
      // The call also ends an `a = {}` above it that has no semicolon. Without the call, a line below that starts with a
      // bracket or a sign would go on it: `a = {}` and `(b)()` are one call.
      if (before.endsWith("}") && /^\s*[([<+\-/_]/.test(bare.slice(offset + match.length))) return match;
      // The match is text, or it stopped at a ");" inside a string or a callback: it is not the whole call.
      const call = bare.slice(offset, offset + match.length);
      if (!call.includes("(") || /["'`]/.test(call) || call.split("(").length !== call.split(")").length) return match;
      // The call closed earlier (`console.log(a), save();`, or no semicolon): the rest is other code.
      let end = call.indexOf("(") + 1;
      for (let depth = 1; depth > 0; end++) depth += call[end] === "(" ? 1 : call[end] === ")" ? -1 : 0;
      if (!/^;\s*$/.test(call.slice(end))) return match;
      // Blank the calls that only read. A separator shows only in the text as it was, so they are looked for there; a
      // name in a string or a comment is not the same in the blanked call.
      const chars = call.split("");
      for (const { 0: name, index } of match.matchAll(reads)) if (call[index] === match[index]) chars.fill(";", index, index + name.length);
      const rest = chars.join("");
      // `console.log(await save())` and `console.log(n++)` do work, and so does a tagged template: that must stay.
      const isTag = (m: RegExpExecArray): boolean => rest[m.index] === match[m.index];
      if (work.test(rest.slice(call.indexOf("(") + 1, end - 1)) || [...match.matchAll(/(?:[\p{ID_Continue}$)\]}]|(?<!=)>)\s*(?:!\s*)?`/gu)].some(isTag)) return match;
      changes++;
      above = { text: before, to: offset + match.length };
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
