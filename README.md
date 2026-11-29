# @jfalava/ts-standard

Checks a Bun repo against the TypeScript scripts and workflows standard: the `package.json` scripts of the root and every workspace, version pins, `bunfig.toml`, the tsconfig files and the GitHub workflows. It reads files and changes nothing.

It is a standalone checker, not an oxlint plugin, because oxlint only lints JavaScript and TypeScript: given a `package.json`, a `tsconfig.json` or a workflow, oxlint 1.95.0 reports `No files found to lint`, and its plugin API has no hook for other file types.

## Wiring it into a repo

1. Add it, with an exact version as the standard requires:

   ```sh
   bun add --dev --exact @jfalava/ts-standard
   ```

   In a workspace repo, put it in the root `catalogs` and reference it as `catalog:`.

2. Exclude the scope from the release-age wait in `bunfig.toml`, or every new version waits a day before it installs. The `pins/bunfig` rule requires this entry:

   ```toml
   [install]
   minimumReleaseAge = 86400
   minimumReleaseAgeExcludes = [
     "@jfalava/*",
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

An exception that covers nothing is itself an error, `standard/stale-exception`, so the list shrinks when the repo catches up with the standard.

## Rules

Every rule is an error except `workflows/reference-pins`, which is a warning: it prints and does not fail.

A package is a workspace package in a workspace repo, or the root in a single-package repo.

### Scripts

| Rule                            | Checks                                                                                                                                                                                                                        |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/required`              | Every package has `check`, `fix`, `lint`, `lint:fix`, `format`, `format:check` and `typecheck`. A workspace root also has `test`.                                                                                             |
| `scripts/check-body`            | A package's `check` is `bun run lint && bun run format:check && bun run typecheck && bun run test` (`test` only if it has one), followed only by `bun run <thing>:check`.                                                     |
| `scripts/check-read-only`       | Nothing reached from any `check`, following `bun run`, `--cwd` and `--workspaces`, writes files: no `--fix`, `--write`, bare `oxfmt` or `vp fmt`.                                                                             |
| `scripts/check-runs-own-checks` | Every `<thing>:check` script is reached from that package's `check`.                                                                                                                                                          |
| `scripts/no-bare-bun-test`      | Only `test` and `test:*` call `bun test`; aggregates call `bun run test`.                                                                                                                                                     |
| `scripts/fix-body`              | `fix` is `bun run lint:fix && bun run format`.                                                                                                                                                                                |
| `scripts/fix-pairs`             | Every `lint*:fix` is its `lint*` with `--fix`, or calls the `:fix` variants.                                                                                                                                                  |
| `scripts/format-pair`           | `format:check` is `format` in check mode (`--check` in place of `--write`, or appended).                                                                                                                                      |
| `scripts/lint-type-aware`       | Every `oxlint` reached from `lint` in an `oxc` or `astro` package passes `--type-aware --type-check`.                                                                                                                         |
| `scripts/lint-body`             | An Astro package's `lint` is `bun run lint:oxlint && bun run lint:astro && bun run lint:docs`.                                                                                                                                |
| `scripts/typecheck`             | `typecheck` is the toolchain's command.                                                                                                                                                                                       |
| `scripts/test-runs-once`        | `test` does not start watch mode: `vitest run`, not `vitest`.                                                                                                                                                                 |
| `scripts/root-fan-out`          | Each root verb fans out with `bun run --workspaces`; `check` without `--if-present`, the others with it. Only a repo-wide prerequisite such as `bun run build:types` may run before the fan-out. Every package has a `check`. |
| `scripts/no-global-suffix`      | No script name ends in `:global`.                                                                                                                                                                                             |
| `scripts/no-root-shortcuts`     | No root script is only `bun run --cwd <pkg> <script>`, except `dev` and the deploy scripts.                                                                                                                                   |
| `scripts/no-filter`             | No `bun run --filter`: it does not pass stdin.                                                                                                                                                                                |
| `scripts/no-bunx`               | No `bunx` or `bun x`.                                                                                                                                                                                                         |
| `scripts/no-hooks`              | No `pre<script>` hooks beside `prepare`.                                                                                                                                                                                      |
| `scripts/ci-build`              | The root `ci:build` is `bun run check` or `bun run check && bun run build`, it exists when `ci:deploy` does, and no package has one.                                                                                          |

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

| Rule                   | Checks                                                                                                                                                         |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pins/package-manager` | The root `packageManager` is `bun@<exact>`.                                                                                                                    |
| `pins/exact`           | Every catalog entry and dependency is an exact version (`npm:` aliases and SHA-pinned git URLs included), and every `catalog:` reference resolves.             |
| `pins/use-catalog`     | In a workspace repo, a dependency that a root catalog lists uses `catalog:`.                                                                                   |
| `pins/toolchain-deps`  | The root has `@effect/tsgo`, `@oxlint/plugins`, `oxfmt`, `oxlint` and `tsrs`; nothing has `oxlint-tsgolint`; only Astro and Pulumi packages have `typescript`. |
| `pins/bun-types`       | `bun-types` or `@types/bun` is the `packageManager` version.                                                                                                   |
| `pins/prepare`         | The root `prepare` is `effect-tsgo patch --no-typescript --tsrs --oxlint`.                                                                                     |
| `pins/bunfig`          | `bunfig.toml` exists, sets `minimumReleaseAge` to at least 86400, and excludes `@effect/tsgo`, its seven platform packages and `@jfalava/*`.                   |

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

## Developing

`bun run check` is the gate; `bun run fix` rewrites. The tests in `test/check.test.ts` run the checker on copies of six repos' files (`test/fixtures/repos`, with the commits in `test/fixtures/README.md`) against reviewed results in `test/golden/`, and on three fixtures built to break specific rules. After a rule change, compare the new output with the golden by hand before updating it.

`reference/ci.yml` is the shared `ci.yml`, copied from lazyotp. Update it here first; every repo's `workflows/ci-reference` then reports the difference until its copy matches.

## Releasing

Bump `version` in `package.json`, commit, then tag and push `v<version>`. `.github/workflows/release.yml` checks that the tag matches, runs `bun run check`, and publishes to npm through trusted publishing, with a provenance attestation and no stored npm token.

The first version cannot go through the workflow: npm attaches a trusted publisher only to a package that already exists. See the setup below.

### npm setup (once)

1. On npmjs.com, enable two-factor authentication on the account that owns the `@jfalava` scope.
2. Create the package with one version from a logged-in npm CLI (npm 11.15.0 or later, Node 22.14.0 or later), from a clean checkout of the tagged commit:

   ```sh
   npm login
   npm publish --access public
   ```

   Or stage it instead, which creates the package without a live release: `npm stage publish`, then approve it with 2FA through `npm stage approve <stage-id>` or the **Staged Packages** tab. Until approval the package shows a public `0.0.0-stage` placeholder.

3. Open npmjs.com → Packages → `@jfalava/ts-standard` → Settings → Trusted publishing, choose **GitHub Actions**, and enter:
   - Organization or user: `jfalava`
   - Repository: `ts-standard`
   - Workflow filename: `release.yml`
   - Environment name: empty
   - Allowed actions: **Allow npm publish** (new configurations allow only `npm stage publish` by default, and the workflow runs `npm publish`)
4. Push the next `v<version>` tag within 2 days. A new trusted publisher that has not published successfully within 2 days expires and must be deleted and recreated. The tag of the version published by hand can be pushed at any time: its release run finds that version on npm and skips the publish.
5. Once that release has published, set Settings → Publishing access to **Require two-factor authentication and disallow tokens**, and revoke any npm token used in step 2.

npm does not check these values when they are saved. A mismatch, such as a different workflow filename, fails only at publish time, often as a 404. `repository.url` in `package.json` must stay `git+https://github.com/jfalava/ts-standard.git`.
