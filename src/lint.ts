import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";

import type { Finding } from "./finding.ts";
import { runsVitePlusLint } from "./repo.ts";
import type { Pkg, Repo } from "./repo.ts";

const PRESET = "@cloudflare/oxlint-config";
/** The anti-slop rules the preset does not carry, as this package publishes them. */
const ANTI_SLOP = "@jfalava/ts-standard/oxlint";
/** Where repos vendored those rules before this package published them. */
const VENDORED = "tools/oxlint/anti-slop";

interface Plugin {
  /** The plugin name, which prefixes its rule ids. */
  readonly name: string;
  readonly specifier: string;
  /** The built file the specifier resolves to, inside this package. */
  readonly file: string;
  readonly rules: readonly string[];
}

const GENERIC: Plugin = {
  name: "anti-slop",
  specifier: ANTI_SLOP,
  file: "dist/oxlint/index.js",
  rules: ["no-module-mocking", "require-safety-comment-for-type-assertion"],
};

/** The anti-slop Effect plugin this package published until @effect/tsgo's rules replaced it. */
const REMOVED_EFFECT = `${ANTI_SLOP}/effect`;

const DEP_FIELDS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];
const dependsOn = (pkg: Pkg, name: string): boolean =>
  DEP_FIELDS.some((f) => pkg.json[f]?.[name] !== undefined);

/** The file `vp lint` and `vp check` read their `lint` block from, even in a package directory. */
const VITE_CONFIG = "vite.config.ts";

interface LintSource {
  readonly path: string;
  /** The config is the `lint` block of the root `vite.config.ts`, shared by every package. */
  readonly vite: boolean;
}

/**
 * The config a package's scripts lint with: the root `vite.config.ts` when a script runs
 * `vp lint` or `vp check`; else the `-c`/`--config` file an `oxlint` script passes, or the nearest
 * `oxlint.config.ts` up to the root. Undefined when no script lints.
 */
const lintSourceOf = (repo: Repo, pkg: Pkg): LintSource | undefined => {
  if (Object.values(pkg.scripts).some(runsVitePlusLint)) {
    return { path: join(repo.root, VITE_CONFIG), vite: true };
  }
  const path = oxlintConfigOf(repo, pkg);
  return path === undefined ? undefined : { path, vite: false };
};

const oxlintConfigOf = (repo: Repo, pkg: Pkg): string | undefined => {
  const runs = Object.values(pkg.scripts).filter((s) => /(?:^|[\s;&|(])oxlint(?:\s|$)/.test(s));
  if (runs.length === 0) {
    return undefined;
  }
  for (const script of runs) {
    const flag = /(?:^|\s)(?:-c|--config)[ =](\S+)/.exec(script);
    if (flag?.[1] !== undefined) {
      return resolve(pkg.abs, flag[1]);
    }
  }
  for (let dir = pkg.abs; ; dir = dirname(dir)) {
    const path = join(dir, "oxlint.config.ts");
    if (existsSync(path)) {
      return path;
    }
    if (dir === repo.root || dir === dirname(dir)) {
      return undefined;
    }
  }
};

type JsPlugin = string | { readonly name: string; readonly specifier: string };
type Level = "allow" | "off" | "warn" | "error" | "deny" | number;
type Rules = Readonly<Partial<Record<string, Level | readonly [Level, ...unknown[]]>>>;
interface Resolved {
  readonly plugins?: readonly string[];
  readonly jsPlugins?: readonly JsPlugin[];
  readonly rules?: Rules;
  readonly overrides?: readonly {
    readonly files?: readonly string[];
    readonly plugins?: readonly string[];
    readonly rules?: Rules;
  }[];
}

const specifierOf = (p: JsPlugin): string =>
  (typeof p === "string" ? p : p.specifier).replace(/^file:\/\//, "");
/** Whether a resolved specifier is `plugin.file` inside this package, however it was installed. */
const isFileOf = (spec: string, plugin: Plugin): boolean => {
  for (let dir = dirname(spec); dir !== dirname(dir); dir = dirname(dir)) {
    const manifest = join(dir, "package.json");
    if (existsSync(manifest)) {
      const { name } = JSON.parse(readFileSync(manifest, "utf8")) as { name?: string };
      return name === "@jfalava/ts-standard" && relative(dir, spec) === plugin.file;
    }
  }
  return false;
};
const loads = (config: Resolved, plugin: Plugin): JsPlugin | undefined =>
  (config.jsPlugins ?? []).find((p) => {
    const spec = specifierOf(p);
    return spec === plugin.specifier || (spec.startsWith("/") && isFileOf(spec, plugin));
  });

type Setting = Level | readonly [Level, ...unknown[]];
const levelOf = (value: Setting): Level => (typeof value === "object" ? value[0] : value);
const isWarn = (value: Setting): boolean => {
  const level = levelOf(value);
  return level === "warn" || level === 1;
};
/** Off, or a warning: a warning fails nothing, so it parks findings the same way off does. */
const isQuiet = (value: Setting): boolean => {
  const level = levelOf(value);
  return level === "off" || level === 0 || isWarn(value);
};
const ruleId = (rule: string): string =>
  rule.replaceAll("/", String.raw`\/`).replaceAll("-", String.raw`\-`);
const QUIET = `\\[?\\s*(?:["'](?:off|warn)["']|[01]\\b)`;

/**
 * The repo files a config is built from: the config and every file it imports by relative path,
 * such as a package config that spreads the root one.
 */
const sourcesOf = (path: string, seen = new Map<string, string>()): Map<string, string> => {
  if (seen.has(path) || !existsSync(path)) {
    return seen;
  }
  const text = readFileSync(path, "utf8");
  seen.set(path, text);
  for (const [, spec] of text.matchAll(/\bfrom\s+["'](\.{1,2}\/[^"']+)["']/g)) {
    if (spec !== undefined) {
      const target = resolve(dirname(path), spec);
      sourcesOf(existsSync(target) ? target : `${target}.ts`, seen);
    }
  }
  return seen;
};

/** A package's files, repo-relative, without `node_modules` or `.git`. */
const filesOf = (repo: Repo, pkg: Pkg): string[] => {
  const out: string[] = [];
  const visit = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === ".git") {
        continue;
      }
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(path);
      } else {
        out.push(relative(repo.root, path));
      }
    }
  };
  visit(pkg.abs);
  return out;
};

/**
 * Whether a root `lint.overrides` entry applies to a package: one of its `files` globs, which
 * resolve from the root, matches one of the package's files. A glob without a `/` is also tried
 * against each file name, as oxlint matches it in any directory.
 */
const reaches = (globs: readonly string[] | undefined, files: readonly string[]): boolean =>
  globs === undefined ||
  globs.some((glob) => {
    const pattern = new Bun.Glob(glob.replace(/^\.\//, ""));
    return files.some(
      (f) => pattern.match(f) || (!glob.includes("/") && pattern.match(basename(f))),
    );
  });

/**
 * A rule kept off or at `warn` on purpose sits in a pending map with its finding count, as
 * `"anti-slop/x": "off", // 4` or `"x": "warn", // 4`, in one of the files the package's config
 * is built from.
 */
const pendingIn = (texts: readonly string[], rule: string): boolean => {
  const marker = new RegExp(`["']${ruleId(rule)}["']\\s*:\\s*${QUIET}[^\\n]*?//\\s*\\d`);
  return texts.some((text) => marker.test(text));
};

/** Whether the repo's own config files set the rule to `warn`, rather than a preset. */
const warnedIn = (texts: readonly string[], rule: string): boolean => {
  const marker = new RegExp(`["']${ruleId(rule)}["']\\s*:\\s*\\[?\\s*(?:["']warn["']|1\\b)`);
  return texts.some((text) => marker.test(text));
};

/**
 * Loads each linted package's oxlint config, as oxlint would, and reads its `plugins`, `jsPlugins`,
 * `rules` and `overrides`: the anti-slop plugin everywhere, every rule of it on or pending,
 * overrides included, and oxlint's `react` plugin exactly where the package depends on `react`.
 */
const pluginRules = (repo: Repo): Finding[] => {
  const out: Finding[] = [];
  const f = (where: string, message: string) =>
    out.push({ rule: "lint/anti-slop", where, message });
  const pending = (where: string, message: string) =>
    out.push({ rule: "lint/pending", where, message });
  for (const pkg of [repo.rootPkg, ...repo.workspaces]) {
    const source = lintSourceOf(repo, pkg);
    // `lintRules` reports a missing `vite.config.ts` or `lint` block once for the repo.
    if (source === undefined || (source.vite && !existsSync(source.path))) {
      continue;
    }
    const { path } = source;
    const texts = [...sourcesOf(path).values()];
    let config: Resolved;
    try {
      // oxlint and Vite+ import the config the same way; it runs the repo's own code.
      const mod = import.meta.require(path);
      const exported = mod.default ?? mod;
      if (source.vite && exported.lint === undefined) {
        continue;
      }
      config = source.vite ? exported.lint : exported;
    } catch (error) {
      // Bun's own error names the package, not the export it lost.
      if (texts.some((text) => text.includes(REMOVED_EFFECT))) {
        out.push({
          rule: "lint/effect",
          where: `${pkg.dir}:anti-slop-effect`,
          message: `loads \`${REMOVED_EFFECT}\`, which ts-standard no longer ships; remove the \`anti-slop-effect\` plugin, its rules, and the \`oxlint-disable\` comments and \`standard.config.ts\` exceptions that name them. @effect/tsgo's diagnostics lint Effect code`,
        });
      } else {
        f(pkg.dir, `could not load \`${relative(repo.root, path)}\`: ${String(error)}`);
      }
      continue;
    }
    // A package config's overrides all apply to it. The root `lint` block's apply to a package
    // only where their globs reach its files. Each keeps its index for the messages.
    const files = source.vite ? filesOf(repo, pkg) : [];
    const overrides = (config.overrides ?? [])
      .map((override, i) => ({ override, i }))
      .filter(({ override }) => !source.vite || reaches(override.files, files));
    // A rule the repo sets to `warn` is pending work that passes the gate: it carries its count.
    // Warnings a preset sets, such as @effect/tsgo's diagnostics, are the preset's policy.
    const scopes = [
      { label: "", rules: config.rules },
      ...overrides.map(({ override, i }) => ({
        label: ` in \`overrides[${i}]\` (${(override.files ?? []).join(", ")})`,
        rules: override.rules,
      })),
    ];
    for (const { label, rules } of scopes) {
      for (const [rule, value] of Object.entries(rules ?? {})) {
        if (
          value !== undefined &&
          !rule.startsWith("anti-slop") &&
          isWarn(value) &&
          warnedIn(texts, rule) &&
          !pendingIn(texts, rule)
        ) {
          pending(
            `${pkg.dir}:${rule}`,
            `is \`warn\`${label} with no pending count; turn it on, or list it as \`"${rule}": "warn", // <findings>\``,
          );
        }
      }
    }
    // The preset turns oxlint's `react` plugin on, hooks rules included. Its rules assume React,
    // so it belongs exactly where the package depends on `react`; an override can enable it too.
    const react = dependsOn(pkg, "react");
    const reactOn = [config.plugins, ...overrides.map(({ override }) => override.plugins)].some(
      (plugins) => plugins?.includes("react") === true,
    );
    if (react && !reactOn) {
      out.push({
        rule: "lint/react",
        where: `${pkg.dir}:react`,
        message: source.vite
          ? `depends on \`react\` but no \`lint.overrides\` entry that reaches it enables oxlint's \`react\` plugin; add one with \`files: ["${pkg.dir === "." ? "" : `${pkg.dir}/`}**"]\`, as examples/vite-plus/web does`
          : "depends on `react` but does not enable oxlint's `react` plugin; add `react.plugin` and `react.rules` from the root config, as examples/workspace/web does",
      });
    } else if (!react && reactOn) {
      out.push({
        rule: "lint/react",
        where: `${pkg.dir}:react`,
        message:
          "enables oxlint's `react` plugin without depending on `react`; its rules assume React and report Solid's `class`, Effect's `Tag.use(...)` and other non-React code",
      });
    }
    const at = `${pkg.dir}:${GENERIC.name}`;
    const entry = loads(config, GENERIC);
    if (entry === undefined) {
      f(at, `does not load \`${GENERIC.specifier}\``);
      continue;
    }
    if (typeof entry !== "string" && entry.name !== GENERIC.name) {
      f(at, `loads \`${GENERIC.specifier}\` as "${entry.name}"; name it "${GENERIC.name}"`);
      continue;
    }
    for (const name of GENERIC.rules) {
      const rule = `${GENERIC.name}/${name}`;
      const value = config.rules?.[rule];
      if (value === undefined) {
        f(`${pkg.dir}:${rule}`, "is not configured, so it never runs; turn it on");
      } else if (isQuiet(value) && !pendingIn(texts, rule)) {
        f(
          `${pkg.dir}:${rule}`,
          `is \`${String(levelOf(value))}\` with no pending count; turn it on, or list it as \`"${rule}": "off", // <findings>\``,
        );
      }
      // An override that quiets a kept rule for some files is the same as quieting it.
      for (const { override, i } of overrides) {
        const local = override.rules?.[rule];
        if (local !== undefined && isQuiet(local) && !pendingIn(texts, rule)) {
          f(
            `${pkg.dir}:${rule}`,
            `is \`${String(levelOf(local))}\` in \`overrides[${i}]\` (${(override.files ?? []).join(", ")}) with no pending count; turn it on there, or list it as \`"${rule}": "off", // <findings>\``,
          );
        }
      }
    }
  }
  return out;
};

/**
 * What only a Vite+ repo needs: a `lint` block that type checks, no package `lint` or `fmt` block
 * that `vp check` would ignore, and no `oxlint.config.ts` that nothing lints with.
 */
const vitePlusConfigRules = (repo: Repo, rootConfig: string): Finding[] => {
  const out: Finding[] = [];
  const f = (where: string, message: string) =>
    out.push({ rule: "lint/vite-plus", where, message });
  let lint: { options?: { typeAware?: unknown; typeCheck?: unknown } } | undefined;
  let loaded = true;
  try {
    const mod = import.meta.require(rootConfig);
    lint = (mod.default ?? mod).lint;
  } catch {
    // `lint/anti-slop` reports the load error for each package that lints with it.
    loaded = false;
  }
  if (loaded && lint === undefined) {
    f(VITE_CONFIG, "has no `lint` block, so `vp lint` and `vp check` run oxlint's defaults");
  } else if (loaded && (lint?.options?.typeAware !== true || lint.options.typeCheck !== true)) {
    f(
      VITE_CONFIG,
      "`lint.options` must set `typeAware: true` and `typeCheck: true`; without both, `vp check` skips type checking and Effect diagnostics fail nothing",
    );
  }
  for (const pkg of repo.workspaces) {
    const path = join(pkg.abs, VITE_CONFIG);
    if (existsSync(path) && /^\s*(?:lint|fmt)\s*:/m.test(readFileSync(path, "utf8"))) {
      f(
        relative(repo.root, path),
        "has its own `lint` or `fmt` block, which `vp check` ignores; move it into a `lint.overrides` or `fmt.overrides` entry of the root config",
      );
    }
  }
  const used = new Set<string>();
  for (const pkg of [repo.rootPkg, ...repo.workspaces]) {
    const source = lintSourceOf(repo, pkg);
    if (source !== undefined && !source.vite) {
      for (const path of sourcesOf(source.path).keys()) {
        used.add(path);
      }
    }
  }
  for (const pkg of [repo.rootPkg, ...repo.workspaces]) {
    const path = join(pkg.abs, "oxlint.config.ts");
    if (existsSync(path) && !used.has(path)) {
      f(
        relative(repo.root, path),
        "nothing lints with it: Vite+ reads the root `vite.config.ts` `lint` block; delete it",
      );
    }
  }
  return out;
};

export const lintRules = (repo: Repo): Finding[] => {
  const out: Finding[] = [];
  const f = (rule: string, where: string, message: string) => out.push({ rule, where, message });

  // A Vite+ repo's preset lives in the root `vite.config.ts` `lint` block, the only one Vite+ reads.
  const file = repo.vitePlus ? VITE_CONFIG : "oxlint.config.ts";
  const rootConfig = join(repo.root, file);
  if (!existsSync(rootConfig)) {
    f(
      "lint/preset",
      file,
      repo.vitePlus ? "missing; `vp lint` and `vp check` read its `lint` block" : "missing",
    );
  } else {
    const text = readFileSync(rootConfig, "utf8");
    if (!new RegExp(`from\\s+["']${PRESET}["']`).test(text)) {
      f("lint/preset", file, `does not import \`${PRESET}\``);
    }
    // `options` (type-aware, unused directives) is root-only: oxlint rejects it from a config
    // that another config spreads, so it is split off the preset and spread back at the root.
    // Vite+ takes it as `lint.options`, so it is split off and spread there.
    const split = /const\s*\{\s*options\s*:\s*(\w+)\s*,\s*\.\.\.\s*\w+\s*\}\s*=/.exec(text);
    if (!split) {
      f(
        "lint/preset",
        file,
        "split the preset's root-only `options` off (`const { options: presetOptions, ...preset } = cloudflare`)",
      );
    } else if (!text.includes(`...${split[1]}`)) {
      f("lint/preset", file, `\`${split[1]}\` is never spread into \`options\``);
    }
    if (!/\bcorrectness\s*:/.test(text)) {
      f("lint/preset", file, "set `categories.correctness`; the preset turns the category off");
    }
    if (repo.vitePlus) {
      out.push(...vitePlusConfigRules(repo, rootConfig));
    }
  }
  for (const pkg of [repo.rootPkg, ...repo.workspaces]) {
    const path = join(pkg.abs, "oxlint.config.ts");
    if (existsSync(path) && /\bextends\s*:/.test(readFileSync(path, "utf8"))) {
      f(
        "lint/preset",
        relative(repo.root, path),
        "uses `extends`, which drops env, globals and overrides and lets the preset's rule aliases win; spread the config instead",
      );
    }
  }

  if (existsSync(join(repo.root, VENDORED))) {
    f("lint/anti-slop", VENDORED, `a vendored copy; load \`${ANTI_SLOP}\` and delete it`);
  }
  out.push(...pluginRules(repo));
  return out;
};
