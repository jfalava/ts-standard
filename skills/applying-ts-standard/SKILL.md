---
name: applying-ts-standard
description: "Applies jfalava's TypeScript scripts and workflows standard, enforced by @jfalava/ts-standard, to a Bun repo: package.json script names and fan-out, exact pins, effect-tsgo typecheck, oxlint with the anti-slop plugin and the zero-pending policy, GitHub ci.yml, release.yml and Dependabot, Cloudflare Workers Builds triggers and watch-path excludes, and standard.config.ts. Use when setting up a new TypeScript repo, bringing an existing one into line, fixing `standard:check` or lint findings, adding or renaming scripts, editing CI workflows or oxlint config, or deciding a Workers Builds exclude list. Not for Rust, Astro-only content edits, or Cloudflare product choice."
---

# TypeScript scripts and workflows standard

The checker is `@jfalava/ts-standard`. Its docs (`docs/` in https://github.com/jfalava/ts-standard, indexed from the README, and in an installed repo at `node_modules/@jfalava/ts-standard/docs/` from 0.3.4) list every rule and are the detail behind this skill; read the page for the area you are changing when a case below is not covered. `bun run standard:check` decides whether a repo complies, so run it instead of reasoning about compliance.

Copy from the examples the package ships instead of writing from memory. They are in `node_modules/@jfalava/ts-standard/examples/` once the package is installed (from 0.3.5), and in `examples/` in the GitHub repo before that. Each passes `ts-standard` with no findings:

- `examples/package/`: a single package without `effect` (`package.json`, `bunfig.toml`, `tsconfig.json`, `oxlint.config.ts`).
- `examples/workspace/`: a workspace with a root catalog, `tsconfig.base.json`, a root `oxlint.config.ts` exporting `base` and `react`, two packages that depend on `effect`, an Alchemy `iac` package and a React `web` package.
- `examples/github/`: `dependabot.yml` and a tag-triggered `release.yml`. `ci.yml` is `reference/ci.yml`.

## Scripts

Every package with TypeScript defines these names, each with one meaning. A package leaves a verb out only when it has nothing to do, such as `test` with no tests.

- `lint`: read-only, `oxlint --type-aware --type-check`. `lint:fix` is the same with `--fix`.
- `format`: writes, `oxfmt`. `format:check` is `oxfmt --check`.
- `typecheck`: `effect-tsgo tsrs --noEmit`, never plain `tsrs --noEmit`, which silently passes when the patch did not run. Astro packages use `astro sync && effect-tsgo tsrs -p tsconfig.astro.json --noEmit --runExternalCode`; Pulumi packages use `tsc --noEmit`.
- `test`: runs once and exits (`vitest run` or `bun test`), with no network, credentials or deployed infrastructure. Suites that need those are `test:integration` and stay out of `test`.
- `check`: the read-only gate, exactly `bun run lint && bun run format:check && bun run typecheck && bun run test`, followed only by the package's `bun run <thing>:check` scripts. Every `<thing>:check` must be reached from `check`. Nothing reached from `check` may write a tracked file.
- `fix`: exactly `bun run lint:fix && bun run format`. This is the only command that rewrites files.
- `build`: produces the artifact and nothing else. Release targets are `build:<os>-<arch>`.
- `ci:build` and `ci:deploy`: root only, for Workers Builds. `ci:build` is `bun run check`, or `bun run check && bun run build` when the deploy needs built output. `ci:deploy` is the non-interactive deploy (`--yes`) and runs no checks.
- `plan`, `deploy`, `destroy`: `plan` is `alchemy plan`; `deploy` and `destroy` are interactive. All four deploy scripts name the same explicit target (`--stage prod`, `--stack`, or a variable assignment in front). Read the deployed stage from `alchemy state` before adding a `--stage`, because a new name creates a second stack.

Names for everything else: a variant is `<verb>:<variant>` (`test:workers`, `lint:docs`); a read-only verifier of a generator is `<thing>:check`. Aggregates call `bun run test`, never bare `bun test`. No `bunx` or `bun x`, no `pre<script>` hooks besides `prepare`, no `--filter`, no `:global` suffix. A script works on a fresh clone after `bun install`, generating any input it needs.

In a workspace repo the root uses the same names and fans out:

- `check` is `bun run --workspaces check` with no `--if-present`, so a package without `check` fails the gate. Repo-wide checks (root `oxfmt --check`, `bun run standard:check`) chain after it. Only a repo-wide prerequisite may run before it.
- Every other verb is `bun run --workspaces --if-present <verb>`.
- Delegating to one package uses `bun run --cwd <pkg> <script>`, and only for `dev` and the deploy scripts. There are no root shortcuts such as `test:cli`.
- Workspace package `lint` and `lint:fix` also pass `--report-unused-disable-directives-severity=error`, because the preset's unused-directive option is root-only.

When `check` used to be a fixer in a repo, update its `AGENTS.md` and README in the same change, or agents keep running `check` expecting autofixes.

## Typecheck and pins

- Root `prepare` is exactly `effect-tsgo patch --no-typescript --tsrs --oxlint`. It runs on every `bun install`. `--no-typescript` is required when no native `typescript` package is installed, and only Pulumi packages may depend on `typescript`. Never install with `--ignore-scripts`.
- Root `packageManager` is `bun@1.5.0`, the only place the bun version lives. `bun-types` or `@types/bun` uses the same version. Workflows and Workers Builds read it; remove `bun-version:` inputs and `BUN_VERSION` build variables.
- Workspace repos keep tool versions exact in a root catalog and reference them as `catalog:build`. The current set is `@cloudflare/oxlint-config` 0.3.0, `@effect/tsgo` 0.79.0, `@jfalava/ts-standard` 0.8.0, `@oxlint/plugins` 1.98.0, `oxfmt` 0.83.0, `oxlint` 1.98.0, `tsrs` 7.1.0. All seven are root `devDependencies`. Single-package repos use the same exact versions in `devDependencies`. Every dependency is an exact version. No `oxlint-tsgolint`.
- Bump `@effect/tsgo`, `tsrs` and `oxlint` (with `@oxlint/plugins`) in one change; `prepare` fails the install with `UnsupportedTargetPackageVersionError` on an unsupported pair. Take the pins from the examples of the installed ts-standard version, and check npm for newer supported sets before a bump.
- `bunfig.toml` sets `minimumReleaseAge = 86400` and lists in `minimumReleaseAgeExcludes`, by exact name, `@jfalava/ts-standard` and the `bun-types` or `@types/bun` the repo depends on, which `packageManager` can move on the day Bun releases. A scope glob such as `@jfalava/*` excludes nothing.
- tsconfig: one base (`tsconfig.base.json` in a workspace repo, `tsconfig.json` otherwise) with `$schema` `./node_modules/@effect/tsgo/schema.json`, `noEmit: true`, `strict`, `noUncheckedIndexedAccess`, and a `plugins` entry named `@effect/language-service`. Without that entry Effect diagnostics are off and typecheck passes on a floating Effect. Each package has one `tsconfig.json` that extends the base, sets no strict flags or `plugins`, and includes its tests; no `tsconfig.test.json`. Never set `ignoreEffectWarningsInTscExitCode`.
- Astro packages (`toolchains: { docs: "astro" }`) need no TypeScript 6. Typecheck reads `.astro` files through a `tsconfig.astro.json` that extends the package's `tsconfig.json` and adds `contentMappers: [{ package: "@astrojs/ts-content-mapper", extensions: [".astro"] }]`; keep the mapper out of `tsconfig.json`, which oxlint's type-aware lint reads and rejects with it. oxlint lints `.astro` frontmatter and scripts, so drop `**/*.astro` ignores; oxfmt formats them with `astro: true` and `@astrojs/compiler-rs`. Remove `eslint`, `prettier`, `@astrojs/check` and `typescript`, and their configs. `lint` is `bun run lint:oxlint && bun run lint:docs`.

## Lint

The root `oxlint.config.ts` builds on `@cloudflare/oxlint-config`: it splits off the preset's root-only options with `const { options: presetOptions, ...preset } = cloudflare`, exports an options-free `base`, and its default export spreads `base` with `options: { ...presetOptions, typeAware: true, typeCheck: true }`. It sets `categories.correctness`. The Effect team's diagnostics are the standard's Effect lint: they fail typecheck and oxlint's `--type-check` through the base tsconfig's `@effect/language-service` entry, which must not set `diagnostics: false`. Do not add `recommended` from `@effect/tsgo/oxlint-presets`: it reports the same diagnostics a second time, and its suggestions fail nothing; remove it where a repo has it. Package configs spread `base`; never use `extends`, which drops `env` and `overrides`.

The anti-slop rules come from the package, loaded by absolute path so every workspace config resolves them the same way:

- `anti-slop`, from `fileURLToPath(import.meta.resolve("@jfalava/ts-standard/oxlint"))`, in every config: `no-module-mocking` and `require-safety-comment-for-type-assertion`.
- ts-standard no longer ships `anti-slop-effect` (`@jfalava/ts-standard/oxlint/effect`). Remove the plugin, its rules, any export that carries them, the `oxlint-disable` comments that name its rules (`--report-unused-disable-directives-severity=error` fails on them) and `standard.config.ts` exceptions for them (they turn into `standard/stale-exception`); a config that still loads it cannot load.
- Every kept rule is at `error`. Delete any vendored `tools/oxlint/anti-slop` folder; the checker fails while it exists.

The preset also turns on oxlint's `react` plugin, which holds the hooks rules too. Keep it in exactly the packages whose `package.json` lists `react`, and nowhere else: its rules report Solid's `class`, Effect's `Tag.use(...)` and other non-React code. The base filters `react` out of `plugins` and turns `jsx-a11y/label-has-associated-control` off, because oxlint's version reads only React's `htmlFor`. React packages add both back with the `react` export, as `examples/workspace/web/oxlint.config.ts` does. The rest of `jsx-a11y` stays on for any JSX. `lint/react` fails while a package's plugin and its dependency disagree.

Zero pending is the policy for every lint rule. A rule that fails when first turned on may go into a pending map as `"<rule>": "off", // <count>`, but the map is a to-do list that ends empty. A rule at `warn` counts as pending too, because warnings fail nothing. Clear each finding by fixing it, or silence it with one of three forms, each naming one rule and carrying a reason after `--`:

- Default: `// oxlint-disable-next-line <rule> -- <reason>` on the line above.
- A file that is one repeated pattern: one `// oxlint-disable <rule> -- <reason>` at the top of the file.
- A single if/else chain: `// oxlint-disable <rule> -- <reason>` before it and `// oxlint-enable <rule>` after it. A pair without its enable disables to the end of the file.

Unused disables are errors, so a disable goes when its finding does. Moving a rule from the pending map into the policy map as a plain `off` passes the checker; treat it as a policy change the user decides, not a way to empty the map.

Accepted gaps, which pass the checker and need no fix: a `categories: { suspicious: "warn" }` entry may stay where a repo has one, and no check sees a category; pending counts are not compared with a lint run; `@effect/tsgo` preset rules at `warn` are the preset's policy.

## Vite+ repos

A repo where any script runs `vp lint` or `vp check` is a Vite+ repo, and every package it does not list in `toolchains` follows the `vite-plus` column. Start from `examples/vite-plus`.

- Lint config lives only in the root `vite.config.ts` `lint` block, which `vp lint` and `vp check` read from every package directory. It is the root `oxlint.config.ts` above moved into `lint`: the preset spread in, `options` split off and spread into `lint.options` with `typeAware: true` and `typeCheck: true`, `react` filtered out of `plugins`, and the anti-slop plugin by absolute path. Delete every `oxlint.config.ts`, and keep no `lint` or `fmt` block in a package's `vite.config.ts`; `vp check` ignores both.
- A package's own settings, such as `react`, live in a file the package exports from (`web/lint.ts`) and enter the root config as a `lint.overrides` entry with `files: ["<pkg>/**"]`. The checker applies an override to a package when its `files` match one of the package's files.
- Package scripts: `check` is `vp check && bun run test`, one pass that formats, lints and type checks; `fix` is `vp check --fix`; `lint` is `vp lint`, `lint:fix` is `vp lint --fix`; `format` is `vp fmt`, `format:check` is `vp fmt --check`; `typecheck` is `vp check --no-fmt --no-lint`; `test` is `vp test run`. The root fans out as above and runs `vp fmt --check` where an `oxc` repo runs `oxfmt --check`.
- Root `devDependencies` are `@cloudflare/oxlint-config`, `@effect/tsgo`, `@jfalava/ts-standard` and `vite-plus` 1.11.1; drop `oxlint`, `oxfmt`, `tsrs` and `@oxlint/plugins` everywhere, because Vite+ pins its own and `effect-tsgo patch` patches them. Bump `vite-plus` and `@effect/tsgo` together: `prepare` fails when `@effect/tsgo` does not list the `tsrs` and `oxlint` versions that `vite-plus` pins.

## Workflows

Public repos gate on GitHub. Copy `reference/ci.yml` from the ts-standard package (`node_modules/@jfalava/ts-standard/reference/ci.yml`) unchanged: it runs on every branch push and pull request, its `changes` job (pinned `dorny/paths-filter`, `predicate-quantifier: some-with-excludes`) decides whether `check` runs, and `check` runs `bun install --frozen-lockfile` then `bun run check`. Edit only the filter list or add jobs and filters, and declare each addition in `standard.config.ts` under `ci`. Never add `paths-ignore` to the trigger: a skipped workflow leaves the required check pending. The branch rule requires the job named `check`, never `changes`. A repo that promotes `main` to a release branch such as `stable` may instead run CI only on pushes to and pull requests into those two: name them in both triggers and declare them as `ci.branches`, never as an exception.

- Pin every action to a 40-character SHA with a `# v<version>` comment, and add `.github/dependabot.yml` with a `github-actions` entry so the pins move.
- Every workflow has top-level `permissions`, a `concurrency` group and `timeout-minutes` on each job. `run:` steps call bun only as `bun install --frozen-lockfile` or `bun run <script>`.
- No workflow caches `~/.bun/install/cache`: restoring and saving it takes longer than a cold install. The checker reports the step in `ci.yml` only, so remove it from `release.yml` by hand.
- `release.yml` triggers on tags `v*` only. Release tags are plain `v<version>`, monorepos included; there is no `cli-v` or other prefix. It checks the tag against the released package's version (`test "${GITHUB_REF_NAME#v}" = "$(jq -r .version package.json)"`), runs `bun run check`, builds with the `build:<target>` scripts in a matrix, and deploys nothing.
- A repo with a release branch releases from it: the version bump lands on `main`, a pull request from `main` into the branch is merged with a merge commit, and the tag goes on that merge commit. Declare `release: { branch: "stable" }`, and in the release workflow's first job check out with `fetch-depth: 0` and fail unless `git merge-base --is-ancestor HEAD origin/stable`. A tag pushed before the merge fails; re-run the workflow once it is merged.

Private repos set `visibility: "private"` in `standard.config.ts`, have no `ci.yml`, and use Workers Builds as their only check.

Deploys always run on Workers Builds; no workflow deploys and no Cloudflare token goes into GitHub secrets.

- Public repo: one trigger, on the deploy branch (`main`, or a release branch such as `stable`), build command `bun run ci:build`, deploy command `bun run ci:deploy`. Delete a non-production trigger only after `ci.yml` and the branch rule exist.
- Private repo: production trigger on the deploy branch with `bun run ci:build` and `bun run ci:deploy`, plus a non-production trigger on every other branch with `bun run ci:build` and deploy command `true`.
- Both: build cache on, no `BUN_VERSION` variable.

## Workers Builds watch paths

Every trigger includes `*` and carries an exclude list. Cloudflare evaluates excludes first, so a push touching only excluded paths starts no build, and a new path builds by default. Patterns match from the start of the path and take a wildcard only at the start or end: `oxlint.config.ts` is the root file only, `*README.md` is every README, a directory needs `/*` (`common/` without it is a literal path and matches nothing).

Derive the excludes from what the build reads:

1. Start from the base list. Public: `*README.md`, `*AGENTS.md`, `*CLAUDE.md`, `STANDARD.md`, `LICENSE*`, `.agents/*`, `.zed/*`, `.vscode/*`, `.github/*`, `.gitignore`, `tools/*`, `oxlint.config.ts`, `oxfmt.config.ts`, `.oxfmtrc.json`, `standard.config.ts`. Private: only the first ten, `*README.md` through `.gitignore`, because the build is the only check and lint, format and standard configs change what `check` reports. Drop entries for paths the repo does not have.
2. Public only: add packages and paths the deploy never reads, such as `cli/*` or `test/*`. Trace `ci:deploy` through every script it runs, every file those scripts copy into assets, and every import of the deployed packages. A deploy that runs `scripts/*` or copies `LICENSE` into its assets must not exclude them.
3. Private only: add host files that no package reads and `check` does not cover, such as backup manifests or `*.nix` host config. Leave `.github/*` off when the repo has workflow files and runs `standard:check`, which reads them.
4. Never exclude `package.json`, `bun.lock`, `bunfig.toml` or `tsconfig*`.
5. Give every entry a reason, and record the triggers, commands and exclude list as a table in the repo's README. A new path that is not code goes on the list in the same change.
6. `check` must not read a skipped path. A push touching only that path runs no check, so a mistake in it fails the next unrelated build and blocks its deploy. This covers the exclude list and the paths the `ci.yml` `changes` filter negates. oxfmt formats Markdown, JSON and YAML, so list each skipped path it would read in `ignorePatterns` of every oxfmt config in the repo (`oxfmt.config.ts`, or `.oxfmtrc.json` where one remains): oxfmt formats a file with its nearest config, whose patterns match only below its own directory, so the root config does not cover a package with its own. Write bare names (`README.md`, `AGENTS.md`, `CLAUDE.md`) so they match at any depth, and directory globs (`.agents/**`) or root paths (`STANDARD.md`, `.github/dependabot.yml`) in the root config.

You write the repo side: scripts, the README settings table and the exclude list with reasons. The user changes Cloudflare: triggers, commands, watch paths, variables and cache are dashboard settings. End with the exact settings to enter, and say that renaming a script the dashboard calls breaks the build until the dashboard changes too. Branch rules on GitHub are shared state; ask before changing them.

## `standard.config.ts`

A repo needs it only where it differs from the defaults (public, every package `oxc`):

```ts
import { defineStandard } from "@jfalava/ts-standard";

export default defineStandard({
  visibility: "private",
  toolchains: { docs: "astro" },
  ci: { ignoreAdd: ["LICENSES/**"], jobs: ["rust"] },
  exceptions: [
    {
      rule: "scripts/check-runs-own-checks",
      where: "docs",
      script: "licenses:check",
      why: "Needs the network.",
    },
  ],
});
```

Every exception has a `why` and a matching row in the exceptions table of the repo's root `STANDARD.md` (`| Rule | Where | Script | Why |`, format in `docs/configuration.md`), changed in the same change as the exception. The README keeps only the Workers Builds tables. An exception that matches nothing fails as `standard/stale-exception`. Exceptions for `lint/anti-slop` or `lint/pending` must name exactly `<pkg>:<plugin>/<rule>` or `<pkg>:<rule>`; a broader `where` fails as `standard/broad-exception`. Prefer fixing the repo to adding an exception.

Root `check` ends with `bun run standard:check`, and `standard:check` is `ts-standard`. It exits 1 on any error; `workflows/reference-pins` and `architecture/size` are the only warnings. A repo with a root `ARCHITECTURE.md` is also held to the `architecture/*` rules; the `writing-architecture-md` skill covers that file. `ts-standard --json` gives machine-readable findings.

## Applying the standard to a repo

1. Read the repo: `git status`, `gh repo view --json visibility`, workspace or single package, which packages list `effect`, the deploy branch, and the current scripts, workflows, README settings table and `STANDARD.md`. Move an exceptions table still in the README to `STANDARD.md`. For a new repo, copy the matching example instead of starting blank.
2. Add the pins, `prepare`, `bunfig.toml` and tsconfig base, then run `bun install`. Confirm `node_modules/.bin/tsrs --version` contains `+effect-tsgo`; without it the patch did not run.
3. Rename and rewrite scripts, then the root fan-out and `ci:build` and `ci:deploy`.
4. Write `oxlint.config.ts` and the package configs with the anti-slop plugin. Run `bun run lint` and clear every finding by the zero-pending policy.
5. Add the workflows and Dependabot (public) or set `visibility: "private"`, add `standard.config.ts` only if needed with its exceptions in `STANDARD.md`, and update the README tables and any `AGENTS.md` that names the old scripts.
6. Verify: `bun run fix`, then `bun run check` from a clean tree, then `git status --porcelain` empty (proves `check` is read-only), then `bun run standard:check` with 0 errors. For a public repo, confirm the `check` job is green on the pushed commit.
7. Report the Cloudflare and GitHub settings the user must change, with the exact values.
