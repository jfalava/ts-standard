// Just enough shell parsing for package.json script bodies: split on && || ; |,
// honour quotes, and peel leading VAR=value assignments.

export interface Command {
  readonly env: ReadonlyMap<string, string>;
  readonly argv: readonly string[];
  readonly raw: string;
}

const tokenize = (body: string): string[][] => {
  const commands: string[][] = [];
  let current: string[] = [];
  let token = "";
  let hasToken = false;
  let quote: "'" | '"' | null = null;
  const pushToken = () => {
    if (hasToken) {
      current.push(token);
    }
    token = "";
    hasToken = false;
  };
  const pushCommand = () => {
    pushToken();
    if (current.length > 0) {
      commands.push(current);
    }
    current = [];
  };
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (quote) {
      if (c === quote) {
        quote = null;
      } else {
        token += c;
      }
      continue;
    }
    // GitHub expressions such as `${{ matrix.target }}` are one word.
    if (c === "$" && body.startsWith("${{", i)) {
      const end = body.indexOf("}}", i);
      const stop = end < 0 ? body.length : end + 2;
      token += body.slice(i, stop);
      hasToken = true;
      i = stop - 1;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      hasToken = true;
      continue;
    }
    if (c === "&" && body[i + 1] === "&") {
      pushCommand();
      i++;
      continue;
    }
    if (c === "|" || c === ";") {
      pushCommand();
      if (body[i + 1] === "|") {
        i++;
      }
      continue;
    }
    if (c === " " || c === "\t" || c === "\n") {
      pushToken();
      continue;
    }
    token += c;
    hasToken = true;
  }
  pushCommand();
  return commands;
};

export const parseScript = (body: string): Command[] =>
  tokenize(body).map((tokens) => {
    const env = new Map<string, string>();
    let i = 0;
    for (; i < tokens.length; i++) {
      const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(tokens[i]!);
      if (!m) {
        break;
      }
      env.set(m[1]!, m[2]!);
    }
    const argv = tokens.slice(i);
    return { env, argv, raw: tokens.join(" ") };
  });

export interface BunRun {
  readonly workspaces: boolean;
  readonly ifPresent: boolean;
  readonly cwd: string | undefined;
  readonly filter: string | undefined;
  readonly script: string;
  readonly args: readonly string[];
}

/** `bun run [flags] <script> [args]`, or undefined for anything else (including `bun run file.ts`). */
export const asBunRun = (cmd: Command): BunRun | undefined => {
  const [bin, sub, ...rest] = cmd.argv;
  if (bin !== "bun" || sub !== "run") {
    return undefined;
  }
  let workspaces = false;
  let ifPresent = false;
  let cwd: string | undefined;
  let filter: string | undefined;
  let i = 0;
  for (; i < rest.length; i++) {
    const a = rest[i]!;
    if (a === "--workspaces") {
      workspaces = true;
    } else if (a === "--if-present") {
      ifPresent = true;
    } else if (a === "--sequential" || a === "--silent" || a === "--bun") {
      continue;
    } else if (a === "--cwd") {
      cwd = rest[++i];
    } else if (a.startsWith("--cwd=")) {
      cwd = a.slice(6);
    } else if (a === "--filter" || a === "-F") {
      filter = rest[++i];
    } else if (a.startsWith("--filter=")) {
      filter = a.slice(9);
    } else {
      break;
    }
  }
  const script = rest[i];
  if (script === undefined || /\.(m?[jt]s|tsx?)$/.test(script)) {
    return undefined;
  }
  return { workspaces, ifPresent, cwd, filter, script, args: rest.slice(i + 1) };
};

/** Commands that rewrite tracked files. */
export const isWriter = (argv: readonly string[]): boolean => {
  const [bin, sub] = argv;
  const has = (flag: string) => argv.includes(flag);
  if (has("--fix") || has("--write") || has("-w")) {
    return true;
  }
  if (bin === "oxfmt") {
    return !has("--check") && !has("--list-different");
  }
  if (bin === "vp" && sub === "fmt") {
    return !has("--check");
  }
  if (bin === "cargo" && sub === "fmt") {
    return !has("--check");
  }
  if (bin === "biome" && (sub === "format" || sub === "check")) {
    return has("--write");
  }
  return false;
};

export const isBareBunTest = (argv: readonly string[]): boolean =>
  argv[0] === "bun" && argv[1] === "test";

export const isBunx = (argv: readonly string[]): boolean =>
  argv[0] === "bunx" || (argv[0] === "bun" && argv[1] === "x");
