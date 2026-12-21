# `standard.config.ts`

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
    branches: ["main", "stable"], // optional: CI runs only on pushes to and pull requests into these
  },
  // Optional: a release tag's commit must be on this branch.
  release: { branch: "stable" },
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

`ci.branches` and `release.branch` are for repos that promote `main` to a release branch, such as `stable`, through a merged pull request and tag only what that branch holds. With `ci.branches`, `ci.yml` triggers on `push: branches: [...]` and `pull_request: branches: [...]` naming exactly those branches, in that order, instead of the reference's every push and pull request; the rest of `ci.yml` is still compared with the reference. A push to any other branch then runs CI only through its pull request. With `release.branch`, every tag-triggered workflow fails a tag whose commit is not on that branch (`workflows/release-branch`). Both are opt-in: a repo without a release branch, such as one that tags `main`, omits them.

Toolchains set what `typecheck` must be: `effect-tsgo tsrs --noEmit` for `oxc`, `vp check --no-fmt --no-lint` for `vite-plus`, `astro sync && effect-tsgo tsrs -p tsconfig.astro.json --noEmit --runExternalCode` for `astro`, and `tsc --noEmit` for `pulumi`. A `vite-plus` package's `check` is `vp check && bun run test`, which formats, lints and type checks in one pass, and its `fix` is `vp check --fix`. `astro` and `pulumi` packages are not held to the tsconfig base rules, and only `pulumi` packages may depend on `typescript`.

An `astro` package type checks its `.astro` files with tsrs through `@astrojs/ts-content-mapper`, lints their frontmatter and `<script>` blocks with oxlint (1.98 or later) and formats them with oxfmt's `astro: true` and the `@astrojs/compiler-rs` peer. The mapper goes in `tsconfig.astro.json`, which extends the package's `tsconfig.json`: oxlint's type-aware lint reads `tsconfig.json`, and it rejects one with `contentMappers` because tsrs runs a mapper only with `--runExternalCode`, which oxlint cannot pass. oxlint does not lint the expressions inside the template.

A repo where any script runs `vp lint` or `vp check` lints through its root `vite.config.ts` (see [lint rules](lint.md)), and packages it does not list in `toolchains` are `vite-plus`. Elsewhere they are `oxc`.

## Exceptions

An exception covers every finding with the same `rule` whose `where` and `script` match. Omitting `where` or `script` matches any. A `where` of a file also covers its line findings, such as `.github/workflows/ci.yml:33`. Each needs a `why`, and a row in the exceptions table of the repo's root `STANDARD.md`, which lists every exception with its `rule`, `where`, `script` and reason. Change the table in the same change as the exception.

```md
# Standard exceptions

Exceptions to [@jfalava/ts-standard](https://github.com/jfalava/ts-standard) declared in `standard.config.ts`.

| Rule                            | Where  | Script           | Why                                                      |
| ------------------------------- | ------ | ---------------- | -------------------------------------------------------- |
| `scripts/check-runs-own-checks` | `docs` | `licenses:check` | Needs cargo and the network, which Workers Builds lacks. |
```

An exception that covers nothing is itself an error, `standard/stale-exception`, so the list shrinks when the repo catches up with the standard. An exception for `lint/anti-slop` or `lint/pending` names what it excuses, `<package dir>:<plugin>` or `<package dir>:<rule>`, and matches only that; one without, such as `where: "."`, would excuse a whole package and is an error, `standard/broad-exception`.
