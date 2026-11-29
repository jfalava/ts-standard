import { expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const fixture = join(import.meta.dir, "fixtures", "oxlint");

// oxlint loads JS plugins in Node, which will not strip types under node_modules, so a repo can
// only load the built plugins. This builds them, installs this package into a throwaway repo as a
// dependency and lints a file with one finding per published rule.
test("the built plugins load from node_modules and report every published rule", () => {
  expect(Bun.spawnSync(["bun", "run", "build:oxlint"], { cwd: root }).exitCode).toBe(0);
  const repo = mkdtempSync(join(tmpdir(), "ts-standard-oxlint-"));
  mkdirSync(join(repo, "node_modules", "@jfalava"), { recursive: true });
  mkdirSync(join(repo, "node_modules", "@oxlint"), { recursive: true });
  symlinkSync(root, join(repo, "node_modules", "@jfalava", "ts-standard"));
  symlinkSync(
    join(root, "node_modules", "@oxlint", "plugins"),
    join(repo, "node_modules", "@oxlint", "plugins"),
  );
  cpSync(fixture, repo, { recursive: true });
  const lint = Bun.spawnSync(
    [
      join(root, "node_modules", ".bin", "oxlint"),
      "-c",
      ".oxlintrc.json",
      "-f",
      "json",
      "sample.ts",
    ],
    { cwd: repo },
  );
  rmSync(repo, { recursive: true });
  const report: { diagnostics: { code: string; labels: { span: { line: number } }[] }[] } =
    JSON.parse(lint.stdout.toString());
  expect(report.diagnostics.map((d) => [d.code, d.labels[0]?.span.line])).toEqual([
    ["anti-slop-effect(no-service-constructor-imports)", 5],
    ["anti-slop(no-module-mocking)", 11],
    ["anti-slop(require-safety-comment-for-type-assertion)", 13],
    ["anti-slop-effect(no-manual-effect-error-tag)", 16],
    ["anti-slop-effect(no-manual-tag-comparison)", 19],
    ["anti-slop-effect(no-manual-tagged-construction)", 21],
    ["anti-slop-effect(prefer-effect-match)", 23],
  ]);
});
