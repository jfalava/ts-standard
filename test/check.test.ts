import { describe, expect, test } from "bun:test";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { check } from "../src/check.ts";
import type { Result } from "../src/check.ts";
import type { StandardConfig } from "../src/config.ts";

const fixtures = join(import.meta.dir, "fixtures");

const run = async (path: string): Promise<Result> => {
  const config: StandardConfig = (await import(join(path, "standard.config.ts"))).default;
  return check(path, config);
};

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
        ["lint/anti-slop", "oxlint.config.ts", null],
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
      "does not load the `@jfalava/ts-standard/oxlint` plugin",
      "a vendored copy; load `@jfalava/ts-standard/oxlint` (and `@jfalava/ts-standard/oxlint/effect`) and delete it",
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
  const dir = mkdtempSync(join(tmpdir(), "ts-standard-"));
  cpSync(join(fixtures, "warn-only"), dir, { recursive: true });
  const bunfig = join(dir, "bunfig.toml");
  writeFileSync(
    bunfig,
    readFileSync(bunfig, "utf8").replace('"@jfalava/ts-standard"', '"@jfalava/*"'),
  );
  const result = await run(dir);
  rmSync(dir, { recursive: true });
  expect(result.errors.map((f) => [f.rule, f.message])).toEqual([
    [
      "pins/bunfig",
      "`minimumReleaseAgeExcludes` lacks @jfalava/ts-standard (Bun ignores the `@jfalava/*` glob)",
    ],
  ]);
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
