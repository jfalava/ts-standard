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
