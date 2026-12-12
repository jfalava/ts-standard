import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

import type { Finding } from "./finding.ts";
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

// Its rules match code shape, such as any `x._tag === "A"`, not imports from `effect`: a package
// without Effect that loads it gets false positives, and one with Effect that does not loses them.
const EFFECT: Plugin = {
  name: "anti-slop-effect",
  specifier: `${ANTI_SLOP}/effect`,
  file: "dist/oxlint/effect/index.js",
  rules: [
    "no-manual-effect-error-tag",
    "no-manual-tag-comparison",
    "no-manual-tagged-construction",
    "no-service-constructor-imports",
    "prefer-effect-match",
  ],
};

const DEP_FIELDS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];
const dependsOn = (pkg: Pkg, name: string): boolean =>
  DEP_FIELDS.some((f) => pkg.json[f]?.[name] !== undefined);

/**
 * The oxlint config a package's scripts lint with: the `-c`/`--config` one scripts pass, or else
 * the nearest `oxlint.config.ts` up to the root. Undefined when no script runs oxlint.
 */
const lintConfigOf = (repo: Repo, pkg: Pkg): string | undefined => {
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
 * `rules` and `overrides`: the anti-slop plugin everywhere, the Effect plugin exactly where the
 * package depends on `effect`, every rule of a loaded plugin on or pending, overrides included,
 * and oxlint's `react` plugin exactly where the package depends on `react`.
 */
const pluginRules = (repo: Repo): Finding[] => {
  const out: Finding[] = [];
  const f = (where: string, message: string) =>
    out.push({ rule: "lint/anti-slop", where, message });
  const pending = (where: string, message: string) =>
    out.push({ rule: "lint/pending", where, message });
  for (const pkg of [repo.rootPkg, ...repo.workspaces]) {
    const path = lintConfigOf(repo, pkg);
    if (path === undefined) {
      continue;
    }
    let config: Resolved;
    try {
      // oxlint imports the config the same way; it runs the repo's own code.
      const mod = import.meta.require(path);
      config = mod.default ?? mod;
    } catch (error) {
      f(pkg.dir, `could not load \`${relative(repo.root, path)}\`: ${String(error)}`);
      continue;
    }
    const texts = [...sourcesOf(path).values()];
    // A rule the repo sets to `warn` is pending work that passes the gate: it carries its count.
    // Warnings a preset sets, such as @effect/tsgo's diagnostics, are the preset's policy.
    const scopes = [
      { label: "", rules: config.rules },
      ...(config.overrides ?? []).map((o, i) => ({
        label: ` in \`overrides[${i}]\` (${(o.files ?? []).join(", ")})`,
        rules: o.rules,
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
    const reactOn = [config.plugins, ...(config.overrides ?? []).map((o) => o.plugins)].some(
      (plugins) => plugins?.includes("react") === true,
    );
    if (react && !reactOn) {
      out.push({
        rule: "lint/react",
        where: `${pkg.dir}:react`,
        message:
          "depends on `react` but does not enable oxlint's `react` plugin; add `react.plugin` and `react.rules` from the root config, as examples/workspace/web does",
      });
    } else if (!react && reactOn) {
      out.push({
        rule: "lint/react",
        where: `${pkg.dir}:react`,
        message:
          "enables oxlint's `react` plugin without depending on `react`; its rules assume React and report Solid's `class`, Effect's `Tag.use(...)` and other non-React code",
      });
    }
    const effect = dependsOn(pkg, "effect");
    for (const plugin of [GENERIC, EFFECT]) {
      const at = `${pkg.dir}:${plugin.name}`;
      const entry = loads(config, plugin);
      if (entry === undefined) {
        if (plugin === GENERIC) {
          f(at, `does not load \`${GENERIC.specifier}\``);
        } else if (effect) {
          f(at, `depends on \`effect\` but does not load \`${EFFECT.specifier}\``);
        }
        continue;
      }
      if (plugin === EFFECT && !effect) {
        f(
          at,
          `loads \`${EFFECT.specifier}\` without depending on \`effect\`; its rules match code shape and report code that is not Effect`,
        );
        continue;
      }
      if (typeof entry !== "string" && entry.name !== plugin.name) {
        f(at, `loads \`${plugin.specifier}\` as "${entry.name}"; name it "${plugin.name}"`);
        continue;
      }
      for (const name of plugin.rules) {
        const rule = `${plugin.name}/${name}`;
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
        for (const [i, override] of (config.overrides ?? []).entries()) {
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
  }
  return out;
};

export const lintRules = (repo: Repo): Finding[] => {
  const out: Finding[] = [];
  const f = (rule: string, where: string, message: string) => out.push({ rule, where, message });

  const rootConfig = join(repo.root, "oxlint.config.ts");
  if (!existsSync(rootConfig)) {
    f("lint/preset", "oxlint.config.ts", "missing");
  } else {
    const text = readFileSync(rootConfig, "utf8");
    if (!new RegExp(`from\\s+["']${PRESET}["']`).test(text)) {
      f("lint/preset", "oxlint.config.ts", `does not import \`${PRESET}\``);
    }
    // `options` (type-aware, unused directives) is root-only: oxlint rejects it from a config
    // that another config spreads, so it is split off the preset and spread back at the root.
    const split = /const\s*\{\s*options\s*:\s*(\w+)\s*,\s*\.\.\.\s*\w+\s*\}\s*=/.exec(text);
    if (!split) {
      f(
        "lint/preset",
        "oxlint.config.ts",
        "split the preset's root-only `options` off (`const { options: presetOptions, ...preset } = cloudflare`)",
      );
    } else if (!text.includes(`...${split[1]}`)) {
      f("lint/preset", "oxlint.config.ts", `\`${split[1]}\` is never spread into \`options\``);
    }
    if (!/\bcorrectness\s*:/.test(text)) {
      f(
        "lint/preset",
        "oxlint.config.ts",
        "set `categories.correctness`; the preset turns the category off",
      );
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
    f(
      "lint/anti-slop",
      VENDORED,
      `a vendored copy; load \`${ANTI_SLOP}\` (and \`${ANTI_SLOP}/effect\`) and delete it`,
    );
  }
  out.push(...pluginRules(repo));
  return out;
};
