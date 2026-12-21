import { describe, expect, test } from "bun:test";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

import { check } from "../src/check.ts";
import type { Result } from "../src/check.ts";
import type { StandardConfig } from "../src/config.ts";

const root = join(import.meta.dir, "..");
const fixtures = join(import.meta.dir, "fixtures");

// `lint/anti-slop` loads each fixture's oxlint config, which resolves the plugins as a repo does
// (`import.meta.resolve("@jfalava/ts-standard/oxlint")`) through the committed link
// `fixtures/node_modules/@jfalava/ts-standard` to this package. The link is committed because Bun
// caches the directory listing before a test could create it. Build what it points at.
if (Bun.spawnSync(["bun", "run", "build:oxlint"], { cwd: root }).exitCode !== 0) {
  throw new Error("bun run build:oxlint failed");
}

const run = async (path: string): Promise<Result> => {
  const config: StandardConfig = (await import(join(path, "standard.config.ts"))).default;
  return check(path, config);
};

/** Copies a fixture beside the others, so its configs resolve the same, edits it and checks it. */
const variant = async (from: string, edit: (dir: string) => void): Promise<Result> => {
  const dir = mkdtempSync(join(dirname(join(fixtures, from)), ".variant-"));
  try {
    cpSync(join(fixtures, from), dir, { recursive: true });
    edit(dir);
    return await run(dir);
  } finally {
    rmSync(dir, { recursive: true });
  }
};

const replaceIn = (path: string, from: string, to: string): void => {
  const text = readFileSync(path, "utf8");
  if (!text.includes(from)) {
    throw new Error(`${path} lacks ${from}`);
  }
  writeFileSync(path, text.replace(from, to));
};

const ASTRO_MAPPER = { package: "@astrojs/ts-content-mapper", extensions: [".astro"] };

/**
 * The repo copies with Astro docs predate the content mapper: their `docs` type checks with
 * `astro check` and lints with ESLint. A test that needs one to pass clean moves it to tsrs and
 * oxlint first, as the repo does on upgrade.
 */
const migrateAstro = (dir: string, mapper: object = ASTRO_MAPPER): void => {
  const path = join(dir, "docs/package.json");
  const pkg = JSON.parse(readFileSync(path, "utf8"));
  delete pkg.scripts["lint:astro"];
  delete pkg.scripts["lint:astro:fix"];
  pkg.scripts.lint = "bun run lint:oxlint && bun run lint:docs";
  pkg.scripts["lint:fix"] = "bun run lint:oxlint:fix && bun run lint:docs:fix";
  pkg.scripts.typecheck =
    "astro sync && effect-tsgo tsrs -p tsconfig.astro.json --noEmit --runExternalCode";
  for (const dep of ["@astrojs/check", "eslint", "prettier", "typescript"]) {
    delete pkg.devDependencies[dep];
  }
  pkg.devDependencies["@astrojs/ts-content-mapper"] = "0.2.1";
  writeFileSync(path, JSON.stringify(pkg));
  writeFileSync(
    join(dir, "docs/tsconfig.astro.json"),
    JSON.stringify({ extends: "./tsconfig.json", contentMappers: [mapper] }),
  );
};

/**
 * The repo copies predate `lint/react` and load oxlint's `react` plugin without depending on
 * `react`. A test that needs one to pass clean drops the plugin first, as the repo does on upgrade.
 */
const dropReact = (dir: string): void =>
  replaceIn(
    join(dir, "oxlint.config.ts"),
    "...(preset.plugins ?? []),",
    '...(preset.plugins ?? []).filter((plugin) => plugin !== "react"),',
  );

type Row = [rule: string, where: string, script: string | null];
const rows = (findings: Result["errors"]): Row[] =>
  findings.map((f) => [f.rule, f.where, f.script ?? null]);
const sorted = (r: Row[]) =>
  [...r].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

// The files ts-standard reads from each repo, copied at the commits named in test/fixtures/README.md.
// Each golden lists every finding, reviewed by hand; a change to it is a change in what the
// standard enforces.
describe("golden: the six repos", () => {
  for (const name of readdirSync(join(fixtures, "repos"))) {
    test(name, async () => {
      const result = await run(join(fixtures, "repos", name));
      const golden = JSON.parse(
        readFileSync(join(import.meta.dir, "golden", `${name}.json`), "utf8"),
      );
      expect({
        errors: rows(result.errors),
        warnings: rows(result.warnings),
        excepted: result.excepted,
      }).toEqual(golden);
    });
  }
});

/** Copies an example with the GitHub files beside it, as a repo has them, edits it and checks it. */
const example = (
  name: "package" | "workspace" | "vite-plus",
  edit: (dir: string) => void = () => {},
): Result => {
  const examples = join(root, "examples");
  const dir = mkdtempSync(join(fixtures, ".variant-"));
  try {
    cpSync(join(examples, name), dir, { recursive: true });
    cpSync(join(root, "reference/ci.yml"), join(dir, ".github/workflows/ci.yml"));
    cpSync(join(examples, "github/dependabot.yml"), join(dir, ".github/dependabot.yml"));
    if (name === "workspace") {
      cpSync(join(examples, "github/release.yml"), join(dir, ".github/workflows/release.yml"));
    }
    edit(dir);
    return check(dir, {});
  } finally {
    rmSync(dir, { recursive: true });
  }
};

// The package ships examples/ for repos to copy, so each must pass with the GitHub files beside it.
describe("examples pass with no findings", () => {
  for (const name of ["package", "workspace", "vite-plus"] as const) {
    test(name, () => {
      const result = example(name);
      expect({ errors: rows(result.errors), warnings: rows(result.warnings) }).toEqual({
        errors: [],
        warnings: [],
      });
    });
  }
});

// A Vite+ repo lints every package from the root `vite.config.ts` `lint` block. Each case edits one
// thing in the example, which passes, so the findings below have one cause.
describe("Vite+: the root vite.config.ts lint block, per package", () => {
  const viteConfig = (dir: string) => join(dir, "vite.config.ts");

  test("an override applies only to the packages whose files its globs match", () => {
    const result = example("vite-plus", (dir) =>
      replaceIn(
        viteConfig(dir),
        '{ files: ["web/**"], ...react }',
        '{ files: ["api/**"], ...react }',
      ),
    );
    expect(sorted(rows(result.errors))).toEqual(
      sorted([
        ["lint/react", "api:react", null],
        ["lint/react", "web:react", null],
      ]),
    );
  });

  test("a kept rule quieted in a package's override is pending only there", () => {
    const quiet = (count: string) => (dir: string) =>
      replaceIn(
        join(dir, "web/lint.ts"),
        '"jsx-a11y/label-has-associated-control": "error",',
        `"jsx-a11y/label-has-associated-control": "error",\n    "anti-slop/no-module-mocking": "off",${count}`,
      );
    expect(rows(example("vite-plus", quiet("")).errors)).toEqual([
      ["lint/anti-slop", "web:anti-slop/no-module-mocking", null],
    ]);
    expect(rows(example("vite-plus", quiet(" // 2")).errors)).toEqual([]);
  });

  // The preset's own `options` turn both on, so only an explicit `false` turns the check off.
  test("lint.options type checks", () => {
    const result = example("vite-plus", (dir) =>
      replaceIn(viteConfig(dir), "typeCheck: true,", "typeCheck: false,"),
    );
    expect(rows(result.errors)).toEqual([["lint/vite-plus", "vite.config.ts", null]]);
  });

  test("no config that Vite+ ignores, and no second copy of a tool it brings", () => {
    const result = example("vite-plus", (dir) => {
      writeFileSync(join(dir, "web/vite.config.ts"), "export default {\n  lint: {},\n};\n");
      cpSync(
        join(root, "examples/workspace/api/oxlint.config.ts"),
        join(dir, "api/oxlint.config.ts"),
      );
      replaceIn(
        join(dir, "package.json"),
        '"vite-plus": "catalog:build"\n',
        '"vite-plus": "catalog:build",\n    "oxfmt": "0.83.0"\n',
      );
    });
    expect(sorted(rows(result.errors))).toEqual(
      sorted([
        ["lint/vite-plus", "web/vite.config.ts", null],
        ["lint/vite-plus", "api/oxlint.config.ts", null],
        ["pins/toolchain-deps", ".", null],
      ]),
    );
    // A script that runs the tool itself keeps it.
    const used = example("vite-plus", (dir) => {
      replaceIn(
        join(dir, "package.json"),
        '"vite-plus": "catalog:build"\n',
        '"vite-plus": "catalog:build",\n    "oxfmt": "0.83.0"\n',
      );
      replaceIn(
        join(dir, "package.json"),
        '"lint": "bun',
        '"fmt:md": "oxfmt docs",\n    "lint": "bun',
      );
    });
    expect(rows(used.errors)).toEqual([]);
  });

  test("packages follow the Vite+ script bodies unless the config lists them", () => {
    const oxcCheck = "bun run lint && bun run format:check && bun run typecheck && bun run test";
    const result = example("vite-plus", (dir) =>
      replaceIn(join(dir, "api/package.json"), '"vp check && bun run test"', `"${oxcCheck}"`),
    );
    expect(rows(result.errors)).toEqual([["scripts/check-body", "api", "check"]]);
  });
});

describe("drift fixtures", () => {
  // lazyotp with one change per rule, so each finding below has exactly one cause.
  test("single package", async () => {
    const result = await run(join(fixtures, "drift-package"));
    expect(sorted(rows(result.errors))).toEqual(
      sorted([
        ["scripts/test-runs-once", ".", "test"],
        ["scripts/format-pair", ".", "format:check"],
        ["deploy/interactive", ".", "deploy"],
        ["deploy/interactive", ".", "ci:deploy"],
        ["deploy/same-target", ".", null],
        ["deploy/no-checks", ".", "deploy"],
        ["pins/bun-types", ".", null],
        ["pins/toolchain-deps", ".", null],
        ["lint/preset", "oxlint.config.ts", null],
        ["lint/anti-slop", ".:anti-slop", null],
        ["lint/anti-slop", "tools/oxlint/anti-slop", null],
        ["tsconfig/no-ignore-effect-warnings", "tsconfig.json", null],
        ["workflows/ci-reference", ".github/workflows/ci.yml", null],
        ["workflows/ci-reference", ".github/workflows/ci.yml", null],
        ["workflows/ci-reference", ".github/workflows/ci.yml", null],
        ["standard/stale-exception", "*", null],
      ]),
    );
    expect(rows(result.warnings)).toEqual([
      ["workflows/reference-pins", ".github/workflows/ci.yml:33", null],
      ["workflows/reference-pins", ".github/workflows/ci.yml:56", null],
    ]);
  });

  test("ci.yml filter drift names the pattern, not an index", async () => {
    const result = await run(join(fixtures, "drift-package"));
    const messages = result.errors
      .filter((f) => f.rule === "workflows/ci-reference")
      .map((f) => f.message);
    expect(messages).toContain(
      'the `code` filter lacks "!.zed/**"; declare it in `ci.ignoreRemove` if intended',
    );
    expect(messages).toContain(
      'the `code` filter has "!docs/**"; declare it in `ci.ignoreAdd` if intended',
    );
    expect(messages).toContain("jobs.check.timeout-minutes: expected 15, got 20");
  });

  test("lint drift names the preset, the extends and the vendored anti-slop copy", async () => {
    const result = await run(join(fixtures, "drift-package"));
    const message = (rule: string) => result.errors.find((f) => f.rule === rule)?.message;
    expect(message("pins/toolchain-deps")).toBe(
      "root `devDependencies` lacks `@cloudflare/oxlint-config`",
    );
    expect(message("lint/preset")).toStartWith("uses `extends`");
    expect(result.errors.filter((f) => f.rule === "lint/anti-slop").map((f) => f.message)).toEqual([
      "a vendored copy; load `@jfalava/ts-standard/oxlint` and delete it",
      "does not load `@jfalava/ts-standard/oxlint`",
    ]);
  });

  test("workspace", async () => {
    const result = await run(join(fixtures, "drift-workspace"));
    expect(sorted(rows(result.errors))).toEqual(
      sorted([
        ["scripts/required", "iac", "check"],
        ["scripts/fix-pairs", "app", "lint:fix"],
        ["scripts/root-fan-out", ".", "check"],
        ["scripts/root-fan-out", ".", "typecheck"],
        ["scripts/no-global-suffix", ".", "lint:global"],
        ["scripts/no-filter", ".", "lint:global"],
        ["scripts/no-bunx", ".", "typecheck"],
        ["scripts/no-hooks", "app", "prebuild"],
        ["scripts/check-read-only", "app", "lint"],
        ["scripts/lint-unused-directives", "app", "lint"],
        ["scripts/no-root-shortcuts", ".", "test:app"],
        ["scripts/ci-build", ".", "ci:build"],
        ["scripts/ci-build", "app", "ci:build"],
        ["deploy/plan", "iac", "plan"],
        ["deploy/explicit-target", "iac", "deploy"],
        ["deploy/interactive", "iac", "ci:deploy"],
        ["deploy/same-target", "iac", null],
        ["pins/exact", ".", null],
        ["pins/use-catalog", "app", null],
        ["tsconfig/no-ignore-effect-warnings", "app/tsconfig.test.json", null],
        ["tsconfig/strict-in-base", "app/tsconfig.json", null],
        ["tsconfig/one-per-package", "app", null],
      ]),
    );
  });
});

// Bun matches minimumReleaseAgeExcludes by exact name, so the scope glob lets nothing through.
test("pins/bunfig rejects the @jfalava/* glob", async () => {
  const result = await variant("warn-only", (dir) =>
    replaceIn(join(dir, "bunfig.toml"), '"@jfalava/ts-standard"', '"@jfalava/*"'),
  );
  expect(result.errors.map((f) => [f.rule, f.message])).toEqual([
    [
      "pins/bunfig",
      "`minimumReleaseAgeExcludes` lacks @jfalava/ts-standard (Bun ignores the `@jfalava/*` glob)",
    ],
  ]);
});

// pins/bun-types holds the Bun types at packageManager's version, which Bun can release today.
test("pins/bunfig excludes the Bun types package the repo depends on", async () => {
  const result = await variant("warn-only", (dir) =>
    replaceIn(join(dir, "package.json"), '"bun-types": "1.5.0"', '"@types/bun": "1.5.0"'),
  );
  expect(
    result.errors.filter((f) => f.rule.startsWith("pins/")).map((f) => [f.rule, f.message]),
  ).toEqual([["pins/bunfig", "`minimumReleaseAgeExcludes` lacks @types/bun"]]);
});

// manifold's docs as the repo migrates them; its golden holds the findings for the old form.
describe("astro: tsrs type checks .astro files through the content mapper", () => {
  const migrate = (mapper: object) => (dir: string) => migrateAstro(dir, mapper);
  const docs = (result: Result) =>
    rows(result.errors).filter(([, where]) => where.startsWith("docs") && !where.includes(":"));

  test("the migrated package passes", async () => {
    expect(docs(await variant(join("repos", "manifold"), migrate(ASTRO_MAPPER)))).toEqual([]);
  });

  test("a mapper for other files leaves .astro unchecked", async () => {
    const result = await variant(
      join("repos", "manifold"),
      migrate({ ...ASTRO_MAPPER, extensions: [".vue"] }),
    );
    expect(docs(result)).toEqual([
      ["tsconfig/astro-content-mapper", "docs/tsconfig.astro.json", null],
    ]);
  });

  test("the tools the mapper replaces are toolchain-deps findings", async () => {
    const result = await variant(join("repos", "manifold"), (dir) => {
      migrate(ASTRO_MAPPER)(dir);
      replaceIn(
        join(dir, "docs/package.json"),
        '"devDependencies":{',
        '"devDependencies":{"eslint":"10.16.0",',
      );
    });
    expect(result.errors.filter((f) => f.where === "docs").map((f) => f.message)).toEqual([
      "`eslint` is not used: oxlint lints `.astro` frontmatter and scripts",
    ]);
  });
});

// Each case edits one thing in a repo that passes, so the findings below have one cause.
describe("lint/anti-slop reads each linted package's resolved oxlint config", () => {
  const antiSlop = (result: Result) =>
    result.errors.filter((f) => f.rule === "lint/anti-slop").map((f) => [f.where, f.message]);

  test("every rule of a loaded plugin is on or pending", async () => {
    const config = (dir: string) => join(dir, "oxlint.config.ts");
    const missing = '  "anti-slop/no-module-mocking": "error",\n';
    const safety = '"anti-slop/require-safety-comment-for-type-assertion": "error",';
    const silent = await variant(join("repos", "lazyotp"), (dir) => {
      replaceIn(config(dir), missing, "");
      replaceIn(
        config(dir),
        safety,
        '"anti-slop/require-safety-comment-for-type-assertion": "off",',
      );
    });
    expect(antiSlop(silent)).toEqual([
      [".:anti-slop/no-module-mocking", "is not configured, so it never runs; turn it on"],
      [
        ".:anti-slop/require-safety-comment-for-type-assertion",
        'is `off` with no pending count; turn it on, or list it as `"anti-slop/require-safety-comment-for-type-assertion": "off", // <findings>`',
      ],
    ]);
    const pending = await variant(join("repos", "lazyotp"), (dir) =>
      replaceIn(
        config(dir),
        safety,
        '"anti-slop/require-safety-comment-for-type-assertion": "off", // 3',
      ),
    );
    expect(antiSlop(pending)).toEqual([]);
    const excepted = await variant(join("repos", "lazyotp"), (dir) => {
      replaceIn(
        config(dir),
        safety,
        '"anti-slop/require-safety-comment-for-type-assertion": "off",',
      );
      writeFileSync(
        join(dir, "standard.config.ts"),
        `export default { exceptions: [{ rule: "lint/anti-slop", where: ".:anti-slop/require-safety-comment-for-type-assertion", why: "test" }] };`,
      );
    });
    expect([antiSlop(excepted), excepted.excepted]).toEqual([[], 1]);
  });

  test("the plugin keeps the name its rules use", async () => {
    const result = await variant(join("repos", "lazyotp"), (dir) =>
      replaceIn(
        join(dir, "oxlint.config.ts"),
        '{ name: "anti-slop", specifier',
        '{ name: "slop", specifier',
      ),
    );
    expect(antiSlop(result)).toEqual([
      [".:anti-slop", 'loads `@jfalava/ts-standard/oxlint` as "slop"; name it "anti-slop"'],
    ]);
  });

  // Every outfitting-manager package config spreads the root one, which keeps the rule pending.
  test("a pending count counts only in the files a package's config is built from", async () => {
    const rule = "anti-slop/require-safety-comment-for-type-assertion";
    const counted = `"${rule}": "off", // 31 (new to this repo)`;
    const off = `"${rule}": "off",`;
    const pending = `"${rule}": "off", // 31`;
    // docs counts it in its own config, which no other package imports.
    const elsewhere = await variant(join("repos", "outfitting-manager"), (dir) => {
      replaceIn(join(dir, "oxlint.config.ts"), counted, off);
      const docs = join(dir, "docs", "oxlint.config.ts");
      writeFileSync(docs, `// ${pending}\n${readFileSync(docs, "utf8")}`);
    });
    expect(antiSlop(elsewhere).map(([where]) => where)).toEqual(
      ["api", "cli", "contract", "iac", "router"].map((pkg) => `${pkg}:${rule}`),
    );
    const shared = await variant(join("repos", "outfitting-manager"), (dir) =>
      replaceIn(join(dir, "oxlint.config.ts"), counted, pending),
    );
    expect(antiSlop(shared)).toEqual([]);
  });

  test("an override that turns a kept rule off must be pending", async () => {
    const tests = '"max-statements": "off",';
    const silent = await variant(join("repos", "lazyotp"), (dir) =>
      replaceIn(
        join(dir, "oxlint.config.ts"),
        tests,
        `${tests} "anti-slop/no-module-mocking": "off",`,
      ),
    );
    const found = antiSlop(silent);
    expect(found.map(([where]) => where)).toEqual([".:anti-slop/no-module-mocking"]);
    expect(found[0]?.[1]).toMatch(
      /^is `off` in `overrides\[\d+\]` \(\*\.test\.ts\) with no pending count; /,
    );
    const pending = await variant(join("repos", "lazyotp"), (dir) =>
      replaceIn(
        join(dir, "oxlint.config.ts"),
        tests,
        `${tests}\n"anti-slop/no-module-mocking": "off", // 2\n`,
      ),
    );
    expect(antiSlop(pending)).toEqual([]);
  });

  test("a kept rule at warn is quiet like off, at the top level and in overrides", async () => {
    const config = (dir: string) => join(dir, "oxlint.config.ts");
    const safety = '"anti-slop/require-safety-comment-for-type-assertion": "error",';
    const tests = '"max-statements": "off",';
    const warned = await variant(join("repos", "lazyotp"), (dir) => {
      replaceIn(config(dir), safety, '"anti-slop/require-safety-comment-for-type-assertion": 1,');
      replaceIn(config(dir), tests, `${tests} "anti-slop/no-module-mocking": ["warn"],`);
    });
    expect(antiSlop(warned)).toEqual([
      [
        ".:anti-slop/no-module-mocking",
        'is `warn` in `overrides[6]` (*.test.ts) with no pending count; turn it on there, or list it as `"anti-slop/no-module-mocking": "off", // <findings>`',
      ],
      [
        ".:anti-slop/require-safety-comment-for-type-assertion",
        'is `1` with no pending count; turn it on, or list it as `"anti-slop/require-safety-comment-for-type-assertion": "off", // <findings>`',
      ],
    ]);
    const pending = await variant(join("repos", "lazyotp"), (dir) =>
      replaceIn(
        config(dir),
        safety,
        '"anti-slop/require-safety-comment-for-type-assertion": "warn", // 3',
      ),
    );
    expect(antiSlop(pending)).toEqual([]);
  });

  test("an exception names the plugin or rule it excuses", async () => {
    const broad = await variant(join("repos", "lazyotp"), (dir) => {
      dropReact(dir);
      replaceIn(
        join(dir, "oxlint.config.ts"),
        '"anti-slop/require-safety-comment-for-type-assertion": "error",',
        '"anti-slop/require-safety-comment-for-type-assertion": "off",',
      );
      writeFileSync(
        join(dir, "standard.config.ts"),
        `export default { exceptions: [
          { rule: "lint/anti-slop", where: ".", why: "test" },
          { rule: "lint/anti-slop", why: "test" },
        ] };`,
      );
    });
    expect(rows(broad.errors)).toEqual([
      ["lint/anti-slop", ".:anti-slop/require-safety-comment-for-type-assertion", null],
      ["standard/broad-exception", ".", null],
      ["standard/broad-exception", "*", null],
    ]);
    // A plugin-level exception covers only the plugin finding, not the rules under it.
    const plugin = await variant(join("repos", "lazyotp"), (dir) => {
      dropReact(dir);
      replaceIn(
        join(dir, "oxlint.config.ts"),
        '"anti-slop/require-safety-comment-for-type-assertion": "error",',
        '"anti-slop/require-safety-comment-for-type-assertion": "off",',
      );
      writeFileSync(
        join(dir, "standard.config.ts"),
        `export default { exceptions: [{ rule: "lint/anti-slop", where: ".:anti-slop", why: "test" }] };`,
      );
    });
    expect(rows(plugin.errors)).toEqual([
      ["lint/anti-slop", ".:anti-slop/require-safety-comment-for-type-assertion", null],
      ["standard/stale-exception", ".:anti-slop", null],
    ]);
  });
});

// @effect/tsgo's diagnostics are the Effect lint; ts-standard no longer ships an Effect plugin.
describe("Effect lint comes from @effect/tsgo's diagnostics", () => {
  // The specifier no longer resolves, so the config cannot load; the finding says what to do. A
  // comment that names it changes nothing, since the config still loads.
  test("a config that still loads the removed anti-slop Effect plugin", async () => {
    const effect = (result: Result) =>
      result.errors.filter((f) => f.rule === "lint/effect").map((f) => [f.where, f.message]);
    const append = (line: string) => (dir: string) => {
      const config = join(dir, "oxlint.config.ts");
      writeFileSync(config, `${readFileSync(config, "utf8")}\n${line}\n`);
    };
    const loads = await variant(
      join("repos", "canary"),
      append('export const gone = import.meta.resolve("@jfalava/ts-standard/oxlint/effect");'),
    );
    expect(effect(loads)).toEqual([
      [
        ".:anti-slop-effect",
        "loads `@jfalava/ts-standard/oxlint/effect`, which ts-standard no longer ships; remove the `anti-slop-effect` plugin, its rules, and the `oxlint-disable` comments and `standard.config.ts` exceptions that name them. @effect/tsgo's diagnostics lint Effect code",
      ],
    ]);
    const mentions = await variant(
      join("repos", "canary"),
      append("// 0.4.0 dropped @jfalava/ts-standard/oxlint/effect"),
    );
    expect(effect(mentions)).toEqual([]);
  });

  // `diagnostics: false` silences both typecheck and oxlint's `--type-check`.
  test("the Effect language service keeps its diagnostics on", () => {
    const result = example("workspace", (dir) =>
      replaceIn(
        join(dir, "tsconfig.base.json"),
        '{ "name": "@effect/language-service" }',
        '{ "name": "@effect/language-service", "diagnostics": false }',
      ),
    );
    expect(result.errors.map((f) => [f.rule, f.where, f.message])).toEqual([
      [
        "tsconfig/effect-plugin",
        "tsconfig.base.json",
        "the `@effect/language-service` entry sets `diagnostics: false`; Effect diagnostics are off",
      ],
    ]);
  });
});

// examples/workspace passes clean, and `web` is its one React package, so each edit has one cause.
describe("lint/react: oxlint's react plugin exactly where the package depends on react", () => {
  const reactFindings = (result: Result) =>
    result.errors.filter((f) => f.rule === "lint/react").map((f) => [f.where, f.message]);
  const missing =
    "depends on `react` but does not enable oxlint's `react` plugin; add `react.plugin` and `react.rules` from the root config, as examples/workspace/web does";
  const extra =
    "enables oxlint's `react` plugin without depending on `react`; its rules assume React and report Solid's `class`, Effect's `Tag.use(...)` and other non-React code";

  test("a React package without the plugin", () => {
    const result = example("workspace", (dir) =>
      replaceIn(
        join(dir, "web", "oxlint.config.ts"),
        "plugins: [...(base.plugins ?? []), react.plugin],",
        "",
      ),
    );
    expect(reactFindings(result)).toEqual([["web:react", missing]]);
  });

  test("the plugin in a package that does not depend on react", () => {
    const result = example("workspace", (dir) =>
      replaceIn(
        join(dir, "iac", "oxlint.config.ts"),
        "defineConfig({ ...base })",
        'defineConfig({ ...base, plugins: [...(base.plugins ?? []), "react"] })',
      ),
    );
    expect(reactFindings(result)).toEqual([["iac:react", extra]]);
  });

  test("react as a peer dependency, with the plugin enabled by an override", () => {
    const result = example("workspace", (dir) => {
      const pkg = join(dir, "web", "package.json");
      replaceIn(pkg, '"dependencies"', '"peerDependencies"');
      replaceIn(
        join(dir, "web", "oxlint.config.ts"),
        "plugins: [...(base.plugins ?? []), react.plugin],",
        'overrides: [{ files: ["src/**"], plugins: [...(base.plugins ?? []), react.plugin] }],',
      );
    });
    expect(reactFindings(result)).toEqual([]);
  });

  test("@types/react and react-dom are not react", () => {
    const result = example("workspace", (dir) =>
      replaceIn(
        join(dir, "web", "package.json"),
        '"react": "catalog:react"',
        '"react-dom": "catalog:react"',
      ),
    );
    expect(reactFindings(result)).toEqual([["web:react", extra]]);
  });
});

describe("lint/pending: a rule the repo sets to warn carries its count", () => {
  const pending = (result: Result) =>
    result.errors.filter((f) => f.rule === "lint/pending").map((f) => [f.where, f.message]);
  const tests = '"max-statements": "off",';

  // lazyotp's resolved config carries @effect/tsgo's warn-level diagnostics; only the repo's own
  // warnings count, so the unchanged fixture has none.
  test("a warn map hides pending work unless it counts its findings", async () => {
    const config = (dir: string) => join(dir, "oxlint.config.ts");
    expect(pending(await run(join(fixtures, "repos", "lazyotp")))).toEqual([]);
    const silent = await variant(join("repos", "lazyotp"), (dir) =>
      replaceIn(config(dir), tests, '"max-statements": "warn",'),
    );
    expect(pending(silent)).toEqual([
      [
        ".:max-statements",
        'is `warn` in `overrides[6]` (*.test.ts) with no pending count; turn it on, or list it as `"max-statements": "warn", // <findings>`',
      ],
    ]);
    const counted = await variant(join("repos", "lazyotp"), (dir) =>
      replaceIn(config(dir), tests, '"max-statements": ["warn", { max: 30 }], // 12'),
    );
    expect(pending(counted)).toEqual([]);
  });

  test("an exception names the package and rule", async () => {
    const edit = (where: string) => (dir: string) => {
      dropReact(dir);
      replaceIn(join(dir, "oxlint.config.ts"), tests, '"max-statements": "warn",');
      writeFileSync(
        join(dir, "standard.config.ts"),
        `export default { exceptions: [{ rule: "lint/pending", where: "${where}", why: "test" }] };`,
      );
    };
    const exact = await variant(join("repos", "lazyotp"), edit(".:max-statements"));
    expect([exact.errors, exact.excepted]).toEqual([[], 1]);
    const broad = await variant(join("repos", "lazyotp"), edit("."));
    expect(rows(broad.errors)).toEqual([
      ["lint/pending", ".:max-statements", null],
      ["standard/broad-exception", ".", null],
    ]);
  });
});

// lazyotp's release.yml runs on `v*` tags and publishes a GitHub release; each case changes one
// thing about it. The other release rules key on a tag trigger, so this rule alone catches the rest.
describe("workflows/release-trigger: a release workflow runs on `v*` tags only", () => {
  const release = (dir: string) => join(dir, ".github", "workflows", "release.yml");
  const tagsOnly = 'push:\n    tags: ["v*"]';
  const trigger = (result: Result) =>
    rows(result.errors).filter(([rule]) => rule === "workflows/release-trigger");

  test("release.yml on a branch push, and its exception", async () => {
    const branch = (dir: string) => {
      dropReact(dir);
      replaceIn(release(dir), tagsOnly, "push:\n    branches: [main]");
    };
    expect(rows((await variant(join("repos", "lazyotp"), branch)).errors)).toEqual([
      ["workflows/release-trigger", ".github/workflows/release.yml", null],
    ]);
    const excepted = await variant(join("repos", "lazyotp"), (dir) => {
      branch(dir);
      writeFileSync(
        join(dir, "standard.config.ts"),
        `export default { exceptions: [{ rule: "workflows/release-trigger", where: ".github/workflows/release.yml", why: "test" }] };`,
      );
    });
    expect([excepted.errors, excepted.excepted]).toEqual([[], 1]);
  });

  test("a prefixed tag or a second trigger", async () => {
    const prefixed = await variant(join("repos", "lazyotp"), (dir) =>
      replaceIn(release(dir), '["v*"]', '["cli-v*"]'),
    );
    expect(trigger(prefixed)).toEqual([
      ["workflows/release-trigger", ".github/workflows/release.yml", null],
    ]);
    const dispatch = await variant(join("repos", "lazyotp"), (dir) =>
      replaceIn(release(dir), tagsOnly, `${tagsOnly}\n  workflow_dispatch:`),
    );
    expect(trigger(dispatch)).toEqual([
      ["workflows/release-trigger", ".github/workflows/release.yml", null],
    ]);
  });

  test("a workflow of another name that publishes", async () => {
    const ghRelease = await variant(join("repos", "lazyotp"), (dir) => {
      dropReact(dir);
      const text = readFileSync(release(dir), "utf8").replace(
        tagsOnly,
        "push:\n    branches: [main]",
      );
      rmSync(release(dir));
      writeFileSync(join(dir, ".github", "workflows", "ship.yml"), text);
    });
    expect(rows(ghRelease.errors)).toEqual([
      ["workflows/release-trigger", ".github/workflows/ship.yml", null],
    ]);
    const npm = await variant(join("repos", "lazyotp"), (dir) => {
      dropReact(dir);
      writeFileSync(
        join(dir, ".github", "workflows", "npm.yml"),
        `on:
  push:
    branches: [main]
concurrency: npm
permissions:
  contents: read
jobs:
  publish:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - run: |
          for tarball in */*.tgz; do
            npm publish "./$tarball" --access public
          done
`,
      );
    });
    expect(rows(npm.errors)).toEqual([
      ["workflows/release-trigger", ".github/workflows/npm.yml", null],
    ]);
  });
});

// clanka's ci.yml runs on main and stable only, and its release.yml refuses a tag whose commit is
// not on stable; `ci.branches` and `release.branch` declare both. Each case edits lazyotp.
describe("ci.branches and release.branch", () => {
  const workflow = (dir: string, name: string) => join(dir, ".github", "workflows", name);
  const configure = (dir: string, config: StandardConfig) =>
    writeFileSync(join(dir, "standard.config.ts"), `export default ${JSON.stringify(config)};`);
  const ruleRows = (result: Result, rule: string) =>
    rows(result.errors).filter(([r]) => r === rule);
  const anyBranch = 'push:\n    branches: ["**"]\n  pull_request:\n';

  test("ci.yml on the declared branches only", async () => {
    const triggers = (pr: string) => (dir: string) =>
      replaceIn(
        workflow(dir, "ci.yml"),
        anyBranch,
        `push:\n    branches: [main, stable]\n  pull_request:${pr}\n`,
      );
    const both = triggers("\n    branches: [main, stable]");
    const ciRows = async (edit: (dir: string) => void) =>
      ruleRows(await variant(join("repos", "lazyotp"), edit), "workflows/ci-reference");
    const declared = (dir: string) => configure(dir, { ci: { branches: ["main", "stable"] } });

    expect(await ciRows(both)).not.toEqual([]);
    expect(
      await ciRows((dir) => {
        both(dir);
        declared(dir);
      }),
    ).toEqual([]);
    // Pull requests into any branch still run, so the triggers differ from the declared ones.
    expect(
      await ciRows((dir) => {
        triggers("")(dir);
        declared(dir);
      }),
    ).not.toEqual([]);
    // The declaration also requires the triggers: the reference's are now a finding.
    expect(await ciRows(declared)).not.toEqual([]);
  });

  test("release.yml checks the tag's commit is on the declared branch", async () => {
    const tagCheck = 'test "${GITHUB_REF_NAME#v}" = "$(jq -r .version package.json)"';
    const checkout =
      "steps:\n      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n      - uses: oven-sh";
    const onBranch = (ref: string, fullHistory: boolean) => (dir: string) => {
      configure(dir, { release: { branch: "stable" } });
      replaceIn(
        workflow(dir, "release.yml"),
        tagCheck,
        `${tagCheck}\n      - run: |\n          if ! git merge-base --is-ancestor HEAD ${ref}; then exit 1; fi`,
      );
      if (fullHistory) {
        replaceIn(
          workflow(dir, "release.yml"),
          checkout,
          checkout.replace(
            "\n      - uses: oven-sh",
            "\n        with:\n          fetch-depth: 0\n      - uses: oven-sh",
          ),
        );
      }
    };
    const branchRows = async (edit: (dir: string) => void) =>
      ruleRows(await variant(join("repos", "lazyotp"), edit), "workflows/release-branch");
    const finding: Row = ["workflows/release-branch", ".github/workflows/release.yml", null];

    expect(await branchRows(onBranch("origin/stable", true))).toEqual([]);
    expect(await branchRows((dir) => configure(dir, { release: { branch: "stable" } }))).toEqual([
      finding,
    ]);
    expect(await branchRows(onBranch("origin/main", true))).toEqual([finding]);
    expect(await branchRows(onBranch("origin/stable", false))).toEqual([finding]);
  });
});

// clanka's six Bun workspaces plus a Cargo workspace written in: core and cli are members, py is
// excluded. The fixture has no ARCHITECTURE.md, so its golden shows the rules stay off without one.
describe("architecture: a root ARCHITECTURE.md stays a current map", () => {
  const withDoc = (doc: string, agents?: string) => (dir: string) => {
    dropReact(dir);
    migrateAstro(dir);
    writeFileSync(
      join(dir, "Cargo.toml"),
      '[workspace]\nmembers = ["crates/*"]\nexclude = ["crates/py"]\n',
    );
    for (const crate of ["core", "cli", "py"]) {
      mkdirSync(join(dir, "crates", crate), { recursive: true });
      writeFileSync(join(dir, "crates", crate, "Cargo.toml"), "[package]\n");
    }
    writeFileSync(join(dir, "ARCHITECTURE.md"), doc);
    if (agents !== undefined) {
      writeFileSync(join(dir, "AGENTS.md"), agents);
    }
  };
  const all =
    "`admin/`, `docs/`, `iac/`, `ingest/`, `router/`, `web/`, `crates/core/`, `crates/cli/`";
  const agents = "- `ARCHITECTURE.md` maps this repo; update it when the structure changes.\n";

  test("dead paths, missing packages and no AGENTS.md line", async () => {
    const doc = [
      "# clanka architecture",
      "",
      "`admin/` and `docs` lint with `.github/workflows/ci.yml:10` and `./router/package.json#L2`.",
      "`router/src/gone.ts:42` and `.github/workflows/gone.yml` route requests.",
      "`crates/core/`, `crates/*`, `effect/Schema`, `application/json`, `clanka.jfa.dev/admin`, `/api/v1`, `bun run --cwd iac deploy`.",
      "```text",
      "`web/nope.ts`",
      "```",
    ].join("\n");
    const result = await variant(join("repos", "clanka"), withDoc(doc));
    expect(sorted(rows(result.errors))).toEqual(
      sorted([
        ["architecture/agents-md", "AGENTS.md", null],
        ["architecture/paths", "ARCHITECTURE.md:4", null],
        ["architecture/paths", "ARCHITECTURE.md:4", null],
        ["architecture/packages", "iac", null],
        ["architecture/packages", "ingest", null],
        ["architecture/packages", "web", null],
        ["architecture/packages", "crates/cli", null],
      ]),
    );
    const unmentioned = await variant(join("repos", "clanka"), withDoc(all, "# Agents\n"));
    expect(rows(unmentioned.errors)).toEqual([["architecture/agents-md", "AGENTS.md", null]]);
  });

  test("a complete map passes, and warns only past 300 lines", async () => {
    const padded = (lines: number) => [all, ...Array<string>(lines - 1).fill("-")].join("\n");
    const fits = await variant(join("repos", "clanka"), withDoc(padded(300), agents));
    expect([rows(fits.errors), rows(fits.warnings)]).toEqual([[], []]);
    const long = await variant(join("repos", "clanka"), withDoc(padded(301), agents));
    expect([rows(long.errors), rows(long.warnings)]).toEqual([
      [],
      [["architecture/size", "ARCHITECTURE.md", null]],
    ]);
  });
});

describe("severity", () => {
  // lazyotp with one action pinned to a different SHA than the reference.
  test("a warning alone passes", async () => {
    const result = await run(join(fixtures, "warn-only"));
    expect(result.errors).toEqual([]);
    expect(rows(result.warnings)).toEqual([
      ["workflows/reference-pins", ".github/workflows/ci.yml:33", null],
    ]);
  });

  test("the CLI exits 0 on warnings and 1 on errors", () => {
    const cli = join(import.meta.dir, "..", "src", "cli.ts");
    const exit = (dir: string) => Bun.spawnSync(["bun", cli, join(fixtures, dir)]).exitCode;
    expect(exit("warn-only")).toBe(0);
    expect(exit("drift-package")).toBe(1);
  });
});
