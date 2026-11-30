# @jfalava/ts-standard

Checks a Bun repo against the TypeScript scripts and workflows standard: the `package.json` scripts of the root and every workspace, version pins, `bunfig.toml`, the tsconfig files and the GitHub workflows. It reads files and changes nothing.

It is a standalone checker, not an oxlint plugin, because oxlint only lints JavaScript and TypeScript: given a `package.json`, a `tsconfig.json` or a workflow, oxlint 1.95.0 reports `No files found to lint`, and its plugin API has no hook for other file types.

An agent skill for applying the standard to a new or existing repo is in [`skills/ts-standard`](../skills/ts-standard/SKILL.md).

## Wiring it into a repo

1. Add it, with an exact version as the standard requires:

   ```sh
   bun add --dev --exact @jfalava/ts-standard
   ```

   In a workspace repo, put it in the root `catalogs` and reference it as `catalog:`.

2. Exclude the package from the release-age wait in `bunfig.toml`, or every new version waits a day before it installs. Bun matches these entries by exact name, so a scope glob such as `@jfalava/*` excludes nothing. The `pins/bunfig` rule requires this entry:

   ```toml
   [install]
   minimumReleaseAge = 86400
   minimumReleaseAgeExcludes = [
     "@jfalava/ts-standard",
     # …
   ]
   ```

3. Add the script and end the root `check` with it:

   ```json
   {
     "scripts": {
       "check": "bun run --workspaces check && bun run standard:check",
       "standard:check": "ts-standard"
     }
   }
   ```

   In a single-package repo, append `&& bun run standard:check` to `check` after `bun run test`.

4. If the repo differs from the standard anywhere, add a `standard.config.ts` at its root. Without one, every rule applies with the defaults.

`ts-standard [dir] [--config <file>] [--json]` checks `dir` (default `.`) with `<dir>/standard.config.ts`. It exits 1 when an error is left, and 0 when only warnings are.

## `standard.config.ts`

```ts
import { defineStandard } from "@jfalava/ts-standard";

export default defineStandard({
  // "private" repos gate on Workers Builds and must not have a ci.yml. Default "public".
  visibility: "public",
  // Which column of the standard's script table a package follows. Unlisted packages are "oxc".
  toolchains: { docs: "astro" },
  // What this repo's ci.yml adds to the reference.
  ci: {
    ignoreAdd: ["docs/AGENT.md", "LICENSES/**"], // extra negations in the `code` filter, no "!"
    ignoreRemove: ["**/README.md"], // standard negations this repo counts as code
    filters: ["rust"], // filters beside `code` in the `changes` step
    jobs: ["advisories", "rust"], // jobs beside `changes` and `check`
    env: ["CARGO_TERM_COLOR"], // top-level env keys
  },
  exceptions: [
    {
      rule: "scripts/check-runs-own-checks",
      where: "docs", // package directory ("." for the root) or repo-relative file
      script: "licenses:check", // optional, for script rules
      why: "Needs cargo and the network, which Workers Builds lacks.",
    },
  ],
});
```

Toolchains set what `typecheck` must be: `effect-tsgo tsrs --noEmit` for `oxc` and `vite-plus`, `astro check` for `astro`, and `tsc --noEmit` for `pulumi`. `astro` and `pulumi` packages may also depend on `typescript`, and are not held to the tsconfig base rules.

### Exceptions

An exception covers every finding with the same `rule` whose `where` and `script` match. Omitting `where` or `script` matches any. A `where` of a file also covers its line findings, such as `.github/workflows/ci.yml:33`. Each needs a `why`; keep it in step with the exceptions table in the repo's README.

An exception that covers nothing is itself an error, `standard/stale-exception`, so the list shrinks when the repo catches up with the standard. An exception for `lint/anti-slop` or `lint/pending` names what it excuses, `<package dir>:<plugin>` or `<package dir>:<rule>`, and matches only that; one without, such as `where: "."`, would excuse a whole package and is an error, `standard/broad-exception`.

## Rules

Every rule is an error except `workflows/reference-pins`, which is a warning: it prints and does not fail.

A package is a workspace package in a workspace repo, or the root in a single-package repo.

### Scripts

| Rule                             | Checks                                                                                                                                                                                                                        |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/required`               | Every package has `check`, `fix`, `lint`, `lint:fix`, `format`, `format:check` and `typecheck`. A workspace root also has `test`.                                                                                             |
| `scripts/check-body`             | A package's `check` is `bun run lint && bun run format:check && bun run typecheck && bun run test` (`test` only if it has one), followed only by `bun run <thing>:check`.                                                     |
| `scripts/check-read-only`        | Nothing reached from any `check`, following `bun run`, `--cwd` and `--workspaces`, writes files: no `--fix`, `--write`, bare `oxfmt` or `vp fmt`.                                                                             |
| `scripts/check-runs-own-checks`  | Every `<thing>:check` script is reached from that package's `check`.                                                                                                                                                          |
| `scripts/no-bare-bun-test`       | Only `test` and `test:*` call `bun test`; aggregates call `bun run test`.                                                                                                                                                     |
| `scripts/fix-body`               | `fix` is `bun run lint:fix && bun run format`.                                                                                                                                                                                |
| `scripts/fix-pairs`              | Every `lint*:fix` is its `lint*` with `--fix`, or calls the `:fix` variants.                                                                                                                                                  |
| `scripts/format-pair`            | `format:check` is `format` in check mode (`--check` in place of `--write`, or appended).                                                                                                                                      |
| `scripts/lint-type-aware`        | Every `oxlint` reached from `lint` in an `oxc` or `astro` package passes `--type-aware --type-check`.                                                                                                                         |
| `scripts/lint-unused-directives` | In a workspace repo, every `oxlint` reached from a workspace package's `lint` passes `--report-unused-disable-directives-severity=error`. The preset's `reportUnusedDisableDirectives` is a root-only option.                 |
| `scripts/lint-body`              | An Astro package's `lint` is `bun run lint:oxlint && bun run lint:astro && bun run lint:docs`.                                                                                                                                |
| `scripts/typecheck`              | `typecheck` is the toolchain's command.                                                                                                                                                                                       |
| `scripts/test-runs-once`         | `test` does not start watch mode: `vitest run`, not `vitest`.                                                                                                                                                                 |
| `scripts/root-fan-out`           | Each root verb fans out with `bun run --workspaces`; `check` without `--if-present`, the others with it. Only a repo-wide prerequisite such as `bun run build:types` may run before the fan-out. Every package has a `check`. |
| `scripts/no-global-suffix`       | No script name ends in `:global`.                                                                                                                                                                                             |
| `scripts/no-root-shortcuts`      | No root script is only `bun run --cwd <pkg> <script>`, except `dev` and the deploy scripts.                                                                                                                                   |
| `scripts/no-filter`              | No `bun run --filter`: it does not pass stdin.                                                                                                                                                                                |
| `scripts/no-bunx`                | No `bunx` or `bun x`.                                                                                                                                                                                                         |
| `scripts/no-hooks`               | No `pre<script>` hooks beside `prepare`.                                                                                                                                                                                      |
| `scripts/ci-build`               | The root `ci:build` is `bun run check` or `bun run check && bun run build`, it exists when `ci:deploy` does, and no package has one.                                                                                          |

### Deploy

These apply to `plan`, `deploy`, `ci:deploy` and `destroy` commands that run `alchemy` or `pulumi`.

| Rule                     | Checks                                                                                      |
| ------------------------ | ------------------------------------------------------------------------------------------- |
| `deploy/explicit-target` | The command names its target: `--stage`, `--stack` or a variable assignment in front of it. |
| `deploy/same-target`     | All four scripts in a package name the same target.                                         |
| `deploy/interactive`     | `ci:deploy` passes `--yes`; `deploy` and `destroy` do not.                                  |
| `deploy/plan`            | `plan` is `alchemy plan`, and exists when `deploy` does.                                    |
| `deploy/no-checks`       | `deploy` and `ci:deploy` run none of the check verbs and rewrite no files.                  |

### Pins

| Rule                   | Checks                                                                                                                                                                                      |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pins/package-manager` | The root `packageManager` is `bun@<exact>`.                                                                                                                                                 |
| `pins/exact`           | Every catalog entry and dependency is an exact version (`npm:` aliases and SHA-pinned git URLs included), and every `catalog:` reference resolves.                                          |
| `pins/use-catalog`     | In a workspace repo, a dependency that a root catalog lists uses `catalog:`.                                                                                                                |
| `pins/toolchain-deps`  | The root has `@cloudflare/oxlint-config`, `@effect/tsgo`, `@oxlint/plugins`, `oxfmt`, `oxlint` and `tsrs`; nothing has `oxlint-tsgolint`; only Astro and Pulumi packages have `typescript`. |
| `pins/bun-types`       | `bun-types` or `@types/bun` is the `packageManager` version.                                                                                                                                |
| `pins/prepare`         | The root `prepare` is `effect-tsgo patch --no-typescript --tsrs --oxlint`.                                                                                                                  |
| `pins/bunfig`          | `bunfig.toml` exists, sets `minimumReleaseAge` to at least 86400, and excludes `@effect/tsgo`, its seven platform packages and `@jfalava/ts-standard`.                                      |

### Lint

Every repo lints over [`@cloudflare/oxlint-config`](https://www.npmjs.com/package/@cloudflare/oxlint-config). The [anti-slop](https://github.com/dmmulroy/anti-slop) rules it does not carry ship in this package as two oxlint JS plugins, built from `oxlint/` (MIT, Dillon Mulroy; see `oxlint/UPSTREAM.md`):

| Specifier                            | Plugin name        | Rules                                                                                                                                              |
| ------------------------------------ | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@jfalava/ts-standard/oxlint`        | `anti-slop`        | `no-module-mocking`, `require-safety-comment-for-type-assertion`                                                                                   |
| `@jfalava/ts-standard/oxlint/effect` | `anti-slop-effect` | `no-manual-effect-error-tag`, `no-manual-tag-comparison`, `no-manual-tagged-construction`, `no-service-constructor-imports`, `prefer-effect-match` |

Load them by absolute path, so a workspace config that spreads the root one resolves them the same; they need `@oxlint/plugins`, which `pins/toolchain-deps` already requires:

```ts
import { fileURLToPath } from "node:url";

const antiSlop = fileURLToPath(import.meta.resolve("@jfalava/ts-standard/oxlint"));

export default defineConfig({
  jsPlugins: [...(preset.jsPlugins ?? []), { name: "anti-slop", specifier: antiSlop }],
  // …
});
```

| Rule             | Checks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lint/preset`    | The root `oxlint.config.ts` imports `@cloudflare/oxlint-config`, splits off its root-only `options` (`const { options: presetOptions, ...preset } = cloudflare`) and spreads them back, and sets `categories.correctness`. No `oxlint.config.ts` uses `extends`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `lint/anti-slop` | Each package with an `oxlint` script loads its oxlint config as oxlint does (the `-c` file, or the nearest `oxlint.config.ts`) and reads the resolved `jsPlugins` and `rules`. It loads `@jfalava/ts-standard/oxlint` as `anti-slop`. It loads `@jfalava/ts-standard/oxlint/effect` as `anti-slop-effect` exactly when it depends on `effect`. Every rule of a loaded plugin is on or pending, at the top level and in every `overrides` entry: off or `warn` (`0` or `1`) only as `"anti-slop/x": "off", // <findings>` in a file the package's config is built from (the config and the files it imports by relative path), or excepted at `<package dir>:<plugin>/<rule>`. The repo no longer vendors `tools/oxlint/anti-slop`. |
| `lint/pending`   | A warning fails nothing, so a rule the repo's own config files set to `warn` (or `1`), at the top level or in an `overrides` entry, is pending work: it carries its count, as `"x": "warn", // <findings>` in a file the package's config is built from, or is excepted at `<package dir>:<rule>`. Warnings a preset sets, such as `@effect/tsgo`'s diagnostics, are the preset's policy and are not checked.                                                                                                                                                                                                                                                                                                                      |

Known gaps in the two lint rules above:

- They read only packages with a script that runs `oxlint`. A `vite-plus` package that lints with `vp lint` is skipped, so its plugins and pending rules go unchecked until the web round covers it.
- A category set to `warn`, such as `categories: { suspicious: "warn" }`, is not a rule entry, so `lint/pending` does not see it.
- Counts are not verified against a lint run; a pending entry only has to carry one.

### tsconfig

The base is `tsconfig.base.json` in a workspace repo and `tsconfig.json` otherwise.

| Rule                                 | Checks                                                                                                 |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `tsconfig/base`                      | The base exists and its `$schema` is `./node_modules/@effect/tsgo/schema.json`.                        |
| `tsconfig/effect-plugin`             | The base has the `@effect/language-service` plugin entry, and no package tsconfig overrides `plugins`. |
| `tsconfig/no-emit`                   | The base sets `noEmit: true`.                                                                          |
| `tsconfig/strict-in-base`            | The base sets `strict` and `noUncheckedIndexedAccess`; package tsconfigs set no strict flags.          |
| `tsconfig/extends-base`              | Each `oxc` or `vite-plus` package has a `tsconfig.json` that extends the base.                         |
| `tsconfig/one-per-package`           | No `tsconfig.*.json` beside a package's `tsconfig.json`.                                               |
| `tsconfig/no-ignore-effect-warnings` | No tsconfig sets `ignoreEffectWarningsInTscExitCode: true`.                                            |

### Workflows

| Rule                                 | Checks                                                                                                                                                                                         |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `workflows/ci-reference`             | A public repo has `ci.yml` and a private one does not. `ci.yml` equals `reference/ci.yml` once the additions in `ci` are taken out, ignoring action refs. Filter differences name the pattern. |
| `workflows/actions-pinned`           | Every `uses:` outside the repo is pinned to a 40-character SHA with a `# v…` comment.                                                                                                          |
| `workflows/reference-pins`           | Warning. An action the reference also uses is at the reference's SHA.                                                                                                                          |
| `workflows/dependabot`               | `.github/dependabot.yml` has a `github-actions` entry.                                                                                                                                         |
| `workflows/hygiene`                  | Every workflow has top-level `permissions` and a `concurrency` group (reusable workflows excepted), and every job that runs steps has `timeout-minutes`.                                       |
| `workflows/bun-from-package-manager` | No `setup-bun` step sets `bun-version`.                                                                                                                                                        |
| `workflows/scripts-only`             | `run:` steps call bun only as `bun install --frozen-lockfile` or `bun run <script>`, never `bunx`, and never `--ignore-scripts`.                                                               |
| `workflows/release-check`            | A tag-triggered workflow runs `bun run check`.                                                                                                                                                 |
| `workflows/release-version`          | A tag-triggered workflow checks the tag against the package version (`${GITHUB_REF_NAME#v}`).                                                                                                  |
| `workflows/release-build`            | A tag-triggered workflow calls `build:<target>` scripts, and every matrix target exists as a script in the package it runs in.                                                                 |
