import { expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const fixture = join(import.meta.dir, "fixtures", "oxlint");

// A repo loads the built plugins, so both tests below need them.
if (Bun.spawnSync(["bun", "run", "build:oxlint"], { cwd: root }).exitCode !== 0) {
  throw new Error("bun run build:oxlint failed");
}

type Report = {
  diagnostics: { code: string; filename: string; labels: { span: { line: number } }[] }[];
};

// oxlint loads JS plugins in Node, which will not strip types under node_modules, so a repo can
// only load the built plugins. This builds them, installs this package into a throwaway repo as a
// dependency and lints a file with one finding per published rule.
test("the built plugins load from node_modules and report every published rule", () => {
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
  const report: Report = JSON.parse(lint.stdout.toString());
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

// The example base drops oxlint's `react` plugin, and with it every `react/*` rule the preset sets,
// and React packages add it back with `react`. A Solid component and an Effect `Tag.use` call show
// what each config reports. This fails if the base keeps the plugin, if it drops `jsx-a11y` with
// it, or if an oxlint upgrade starts running `react/*` rules while the plugin is off.
test("the example base runs jsx-a11y on any JSX and React rules only with `react`", () => {
  const repo = mkdtempSync(join(tmpdir(), "ts-standard-react-"));
  const modules = join(repo, "node_modules");
  mkdirSync(join(modules, "@jfalava"), { recursive: true });
  symlinkSync(root, join(modules, "@jfalava", "ts-standard"));
  for (const dep of ["@cloudflare", "@effect", "@oxlint", "oxlint"]) {
    symlinkSync(join(root, "node_modules", dep), join(modules, dep));
  }
  cpSync(join(fixture, "jsx"), repo, { recursive: true });
  cpSync(join(root, "examples", "workspace", "oxlint.config.ts"), join(repo, "oxlint.config.ts"));
  writeFileSync(join(repo, "base.ts"), 'export { base as default } from "./oxlint.config.ts";\n');
  writeFileSync(
    join(repo, "react.ts"),
    `import { base, react } from "./oxlint.config.ts";
export default {
  ...base,
  plugins: [...(base.plugins ?? []), react.plugin],
  rules: { ...base.rules, ...react.rules },
};
`,
  );
  const findings = (config: string): string[] => {
    const lint = Bun.spawnSync(
      [
        join(root, "node_modules", ".bin", "oxlint"),
        "-c",
        config,
        "-f",
        "json",
        "gate.tsx",
        "env.ts",
      ],
      { cwd: repo },
    );
    const report: Report = JSON.parse(lint.stdout.toString());
    return report.diagnostics
      .map((d) => `${d.filename}:${d.labels[0]?.span.line} ${d.code}`)
      .sort();
  };
  try {
    expect(findings("base.ts")).toEqual(["gate.tsx:6 jsx-a11y(prefer-tag-over-role)"]);
    expect(findings("react.ts")).toEqual([
      "env.ts:4 react-hooks(rules-of-hooks)",
      "gate.tsx:4 jsx-a11y(label-has-associated-control)",
      "gate.tsx:4 react(no-unknown-property)",
      "gate.tsx:5 react(no-unknown-property)",
      "gate.tsx:6 jsx-a11y(prefer-tag-over-role)",
      "gate.tsx:6 react(no-unescaped-entities)",
    ]);
  } finally {
    rmSync(repo, { recursive: true });
  }
});
