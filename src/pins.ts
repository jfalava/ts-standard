import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import type { Finding } from "./finding.ts";
import { catalogs, readJsonc } from "./repo.ts";
import type { Pkg, Repo } from "./repo.ts";
import { parseScript } from "./shell.ts";

const EXACT = /^(npm:(@[\w.-]+\/)?[\w.-]+@)?\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/;
const PINNED_GIT = /^(github:|git\+[a-z]+:\/\/|https:\/\/github\.com\/)[^#]+#[0-9a-f]{40}$/;
const PREPARE = "effect-tsgo patch --no-typescript --tsrs --oxlint";
const ROOT_TOOLS = [
  "@cloudflare/oxlint-config",
  "@effect/tsgo",
  "@oxlint/plugins",
  "oxfmt",
  "oxlint",
  "tsrs",
];
/** Vite+ pins its own oxlint, @oxlint/plugins, oxfmt and tsrs, and `effect-tsgo patch` patches them. */
const VITE_PLUS_ROOT_TOOLS = ["@cloudflare/oxlint-config", "@effect/tsgo", "vite-plus"];
/** Tools Vite+ installs; a repo of its own adds a second version that only a direct script uses. */
const VITE_PLUS_BUNDLED = new Set(["oxfmt", "oxlint", "tsrs"]);
/** Tools the oxc toolchain replaces, Astro included, and what does their job. */
const REPLACED: Readonly<Record<string, string>> = {
  eslint: "oxlint lints `.astro` frontmatter and scripts",
  prettier: "oxfmt formats, `.astro` files included",
  "@astrojs/check": "tsrs type checks `.astro` files through `@astrojs/ts-content-mapper`",
};
const TSGO_PLATFORMS = [
  "darwin-arm64",
  "darwin-x64",
  "linux-arm",
  "linux-arm64",
  "linux-x64",
  "win32-arm64",
  "win32-x64",
].map((p) => `@effect/tsgo-${p}`);
const STRICT_FLAGS = [
  "strict",
  "noUncheckedIndexedAccess",
  "noImplicitOverride",
  "noFallthroughCasesInSwitch",
  "exactOptionalPropertyTypes",
];
const DEP_FIELDS = ["dependencies", "devDependencies", "optionalDependencies"] as const;

const depsOf = (pkg: Pkg): [string, string][] =>
  DEP_FIELDS.flatMap((field) => Object.entries<string>(pkg.json[field] ?? {}));

export const pinRules = (repo: Repo): Finding[] => {
  const out: Finding[] = [];
  const root = repo.rootPkg;
  const cats = catalogs(repo);
  const f = (rule: string, where: string, message: string, script?: string) =>
    out.push({ rule, where, script, message });

  const pm = root.json.packageManager;
  if (typeof pm !== "string" || !/^bun@\d+\.\d+\.\d+$/.test(pm)) {
    f(
      "pins/package-manager",
      ".",
      `\`packageManager\` must be \`bun@<exact>\`; got ${JSON.stringify(pm)}`,
    );
  }
  const bunVersion = typeof pm === "string" ? pm.slice(4) : undefined;

  for (const [name, entries] of cats) {
    for (const [dep, spec] of Object.entries(entries)) {
      if (!EXACT.test(spec) && !PINNED_GIT.test(spec)) {
        f(
          "pins/exact",
          ".",
          `catalog \`${name || "default"}\`: \`${dep}\` is \`${spec}\`, not an exact version`,
        );
      }
    }
  }
  const resolve = (dep: string, spec: string): string | undefined => {
    if (!spec.startsWith("catalog:")) {
      return spec;
    }
    return cats.get(spec.slice(8))?.[dep];
  };
  const catalogued = new Set([...cats.values()].flatMap((e) => Object.keys(e)));
  const bunTypes = new Set<string>();
  // The binaries the repo's scripts call directly, such as `oxfmt` in a script that formats.
  const direct = new Set(
    [root, ...repo.workspaces].flatMap((pkg) =>
      Object.values(pkg.scripts).flatMap((body) => parseScript(body).map((cmd) => cmd.argv[0])),
    ),
  );

  for (const pkg of [root, ...repo.workspaces]) {
    for (const [dep, spec] of depsOf(pkg)) {
      if (repo.vitePlus && VITE_PLUS_BUNDLED.has(dep) && !direct.has(dep)) {
        f(
          "pins/toolchain-deps",
          pkg.dir,
          `\`${dep}\` comes with \`vite-plus\`, and no script runs it directly; remove it, so one version is installed`,
        );
      }
      if (spec.startsWith("catalog:")) {
        if (resolve(dep, spec) === undefined) {
          f("pins/exact", pkg.dir, `\`${dep}\`: \`${spec}\` has no entry for it`);
        }
      } else if (spec.startsWith("workspace:")) {
        continue;
      } else if (!EXACT.test(spec) && !PINNED_GIT.test(spec)) {
        f("pins/exact", pkg.dir, `\`${dep}\` is \`${spec}\`, not an exact version`);
      } else if (repo.isWorkspace && catalogued.has(dep)) {
        f(
          "pins/use-catalog",
          pkg.dir,
          `\`${dep}\` is in a root catalog; use \`catalog:\` instead of \`${spec}\``,
        );
      }
      if (dep === "oxlint-tsgolint") {
        f(
          "pins/toolchain-deps",
          pkg.dir,
          "`oxlint-tsgolint` is not used: tsrs serves type-aware lint",
        );
      }
      if (dep === "typescript" && pkg.toolchain !== "pulumi") {
        f(
          "pins/toolchain-deps",
          pkg.dir,
          "`typescript` is only for Pulumi packages; tsrs is the compiler",
        );
      }
      const replacedBy = REPLACED[dep];
      if (replacedBy !== undefined) {
        f("pins/toolchain-deps", pkg.dir, `\`${dep}\` is not used: ${replacedBy}`);
      }
      if (dep === "bun-types" || dep === "@types/bun") {
        bunTypes.add(dep);
        const v = resolve(dep, spec);
        if (bunVersion !== undefined && v !== bunVersion) {
          f(
            "pins/bun-types",
            pkg.dir,
            `\`${dep}\` is ${v}, \`packageManager\` is bun@${bunVersion}`,
          );
        }
      }
    }
  }
  const rootDev = root.json.devDependencies ?? {};
  for (const tool of repo.vitePlus ? VITE_PLUS_ROOT_TOOLS : ROOT_TOOLS) {
    if (rootDev[tool] === undefined) {
      f("pins/toolchain-deps", ".", `root \`devDependencies\` lacks \`${tool}\``);
    }
  }
  if (root.scripts.prepare !== PREPARE) {
    f("pins/prepare", ".", `expected \`${PREPARE}\`; got \`${root.scripts.prepare}\``, "prepare");
  }

  // bunfig.toml
  const bunfigPath = join(repo.root, "bunfig.toml");
  if (!existsSync(bunfigPath)) {
    f("pins/bunfig", ".", "no `bunfig.toml`");
  } else {
    const install: any = (Bun.TOML.parse(readFileSync(bunfigPath, "utf8")) as any).install ?? {};
    if (typeof install.minimumReleaseAge !== "number" || install.minimumReleaseAge < 86_400) {
      f(
        "pins/bunfig",
        "bunfig.toml",
        `\`[install] minimumReleaseAge\` must be at least 86400; got ${JSON.stringify(install.minimumReleaseAge)}`,
      );
    }
    const excludes: string[] = install.minimumReleaseAgeExcludes ?? [];
    // pins/bun-types holds the Bun types at the packageManager version, which can be a day old.
    const missing = ["@effect/tsgo", ...TSGO_PLATFORMS, ...bunTypes].filter(
      (p) => !excludes.includes(p),
    );
    // Without it a new release of this package waits a day to install. Bun matches these by
    // exact name: a scope glob such as `@jfalava/*` excludes nothing.
    if (!excludes.includes("@jfalava/ts-standard")) {
      missing.push(
        excludes.includes("@jfalava/*")
          ? "@jfalava/ts-standard (Bun ignores the `@jfalava/*` glob)"
          : "@jfalava/ts-standard",
      );
    }
    if (missing.length > 0) {
      f("pins/bunfig", "bunfig.toml", `\`minimumReleaseAgeExcludes\` lacks ${missing.join(", ")}`);
    }
  }

  out.push(...tsconfigRules(repo));
  return out;
};

const pluginEntry = (tsconfig: any) =>
  (tsconfig?.compilerOptions?.plugins ?? []).find(
    (p: { name?: string }) => p.name === "@effect/language-service",
  );

/** The tsconfig files of the root and of each workspace package. */
const tsconfigsOf = (repo: Repo): string[] =>
  [repo.rootPkg, ...repo.workspaces].flatMap((pkg) =>
    readdirSync(pkg.abs)
      .filter((n) => /^tsconfig(\..+)?\.json$/.test(n))
      .map((n) => join(pkg.abs, n)),
  );

const tsconfigRules = (repo: Repo): Finding[] => {
  const out: Finding[] = [];
  const baseName = repo.isWorkspace ? "tsconfig.base.json" : "tsconfig.json";
  const basePath = join(repo.root, baseName);
  if (!existsSync(basePath)) {
    out.push({ rule: "tsconfig/base", where: baseName, message: "missing" });
    return out;
  }
  const base: any = readJsonc(basePath);
  const co = base.compilerOptions ?? {};
  if (base.$schema !== "./node_modules/@effect/tsgo/schema.json") {
    out.push({
      rule: "tsconfig/base",
      where: baseName,
      message: "`$schema` must be `./node_modules/@effect/tsgo/schema.json`",
    });
  }
  const effectPlugin = pluginEntry(base);
  if (!effectPlugin) {
    out.push({
      rule: "tsconfig/effect-plugin",
      where: baseName,
      message: "no `@effect/language-service` plugin entry; Effect diagnostics are off",
    });
  } else if (effectPlugin.diagnostics === false) {
    // Typecheck and oxlint's `--type-check` both pass a floating Effect with it.
    out.push({
      rule: "tsconfig/effect-plugin",
      where: baseName,
      message:
        "the `@effect/language-service` entry sets `diagnostics: false`; Effect diagnostics are off",
    });
  }
  if (co.noEmit !== true) {
    out.push({ rule: "tsconfig/no-emit", where: baseName, message: "`noEmit` must be true" });
  }
  for (const flag of ["strict", "noUncheckedIndexedAccess"]) {
    if (co[flag] !== true) {
      out.push({
        rule: "tsconfig/strict-in-base",
        where: baseName,
        message: `\`${flag}\` must be true in the base`,
      });
    }
  }
  for (const path of tsconfigsOf(repo)) {
    const rel = relative(repo.root, path);
    const ts: any = readJsonc(path);
    if (pluginEntry(ts)?.ignoreEffectWarningsInTscExitCode === true) {
      out.push({
        rule: "tsconfig/no-ignore-effect-warnings",
        where: rel,
        message: "`ignoreEffectWarningsInTscExitCode: true` lets Effect warnings pass the gate",
      });
    }
  }
  // Without the mapper tsrs never reads a `.astro` file, and typecheck passes on none of them.
  // It lives in its own file because oxlint's type-aware lint rejects a tsconfig with
  // `contentMappers`: tsrs needs `--runExternalCode` for them, and oxlint cannot pass it.
  for (const pkg of [repo.rootPkg, ...repo.workspaces]) {
    if (pkg.toolchain !== "astro") {
      continue;
    }
    const p = join(pkg.abs, "tsconfig.astro.json");
    const mappers: { package?: string; extensions?: string[] }[] = existsSync(p)
      ? ((readJsonc(p) as any).contentMappers ?? [])
      : [];
    if (
      !mappers.some(
        (m) => m.package === "@astrojs/ts-content-mapper" && m.extensions?.includes(".astro"),
      )
    ) {
      out.push({
        rule: "tsconfig/astro-content-mapper",
        where: relative(repo.root, p),
        message:
          'no `contentMappers` entry `{ package: "@astrojs/ts-content-mapper", extensions: [".astro"] }`; tsrs skips `.astro` files',
      });
    }
  }
  if (!repo.isWorkspace) {
    return out;
  }
  for (const pkg of repo.workspaces) {
    if (pkg.toolchain === "astro" || pkg.toolchain === "pulumi") {
      continue;
    }
    const p = join(pkg.abs, "tsconfig.json");
    if (!existsSync(p)) {
      out.push({ rule: "tsconfig/extends-base", where: pkg.dir, message: "no `tsconfig.json`" });
      continue;
    }
    const ts: any = readJsonc(p);
    const ext = new Set([ts.extends ?? []].flat());
    const want = relative(pkg.abs, basePath);
    if (!ext.has(want) && !ext.has(`./${want}`)) {
      out.push({
        rule: "tsconfig/extends-base",
        where: `${pkg.dir}/tsconfig.json`,
        message: `must extend \`${want}\``,
      });
    }
    const set = STRICT_FLAGS.filter((k) => ts.compilerOptions?.[k] !== undefined);
    if (set.length > 0) {
      out.push({
        rule: "tsconfig/strict-in-base",
        where: `${pkg.dir}/tsconfig.json`,
        message: `sets ${set.join(", ")}; strict flags belong in the base`,
      });
    }
    if (ts.compilerOptions?.plugins !== undefined) {
      out.push({
        rule: "tsconfig/effect-plugin",
        where: `${pkg.dir}/tsconfig.json`,
        message: "overrides `plugins`; the Effect policy lives in the base",
      });
    }
    const extra = readdirSync(pkg.abs).filter((n) => /^tsconfig\..+\.json$/.test(n));
    if (extra.length > 0) {
      out.push({
        rule: "tsconfig/one-per-package",
        where: pkg.dir,
        message: `${extra.join(", ")}: list tests in \`tsconfig.json\`'s \`include\` instead`,
      });
    }
  }
  return out;
};
