# Fixtures

`repos/` holds the files ts-standard reads (every `package.json`, `tsconfig*.json` and `oxlint.config.ts` of the root and its workspaces, the root oxfmt config, `bunfig.toml`, `.github/dependabot.yml` and the workflows) copied from:

| Fixture | Repo | Commit |
| --- | --- | --- |
| `lazyotp` | jfalava/lazyotp | `5585528` |
| `lazyotp-893bf11` | jfalava/lazyotp, before the standard | `893bf11` |
| `canary` | jfalava/canary | `d2f8b40` |
| `machine-memory` | jfalava/machine-memory | `5fa4641` |
| `outfitting-manager` | jfalava/outfitting-manager | `aee34e5` |
| `manifold` | jfalava/manifold | `f842f6c` |
| `clanka` | jfalava/clanka | `608f15b` |

Each `standard.config.ts` is the repo's own, importing `defineStandard` from `src/config.ts`; lazyotp and canary have none, so theirs is empty. `lint/anti-slop` loads each package's `oxlint.config.ts`, which resolves `@jfalava/ts-standard/oxlint` as the repo does: `test/check.test.ts` builds the plugins and links this package at `fixtures/node_modules/@jfalava/ts-standard` first. `test/golden/` holds the findings for each.

`drift-package` and `warn-only` are `lazyotp` with `@jfalava/ts-standard` added to `bunfig.toml` and one change per rule, and `warn-only` and `drift-workspace` lint as lazyotp does after it loads `@jfalava/ts-standard/oxlint`; `drift-package` also drops the preset from `devDependencies`, adds `extends` to `oxlint.config.ts` and still vendors `tools/oxlint/anti-slop` instead of loading `@jfalava/ts-standard/oxlint`. `drift-workspace` is a two-package workspace written to break the workspace rules. `test/check.test.ts` lists the findings each must produce.

The repo copies loaded anti-slop's Effect plugin, which ts-standard no longer ships; their configs drop it, as each repo does on upgrade, and `lint/effect` tests add it back.

The workflows of the repo copies, `drift-package` and `warn-only` restored `~/.bun/install/cache` with `actions/cache`, which `reference/ci.yml` no longer does; the step is removed from them, as each repo does on upgrade.

`oxlint/` is a file with one finding for each published anti-slop rule, linted by `test/oxlint.test.ts` through the built plugins. `oxlint/jsx/` is a Solid component and an Effect `Tag.use` call; the same test lints them with the `base` of `examples/workspace/oxlint.config.ts`, which reports only `jsx-a11y`, and with `base` plus its `react` export, which adds the React rules.

The repo copies predate `lint/react`, so their goldens list it for every linted package, since each loads oxlint's `react` plugin and none depends on `react` except `manifold/admin`. Tests that need lazyotp or clanka clean drop the plugin first (`dropReact` in `test/check.test.ts`). `drift-package`, `drift-workspace` and `warn-only` drop it in their own configs.

clanka, machine-memory, manifold and outfitting-manager also predate the content mapper: their `docs` type check with `astro check` and lint with ESLint, so their goldens list `scripts/typecheck`, `scripts/lint-body`, `pins/toolchain-deps` for `@astrojs/check`, `eslint`, `prettier` and `typescript`, and `tsconfig/astro-content-mapper`. Tests that need clanka clean, or check the migrated form, move its `docs` to tsrs and oxlint first (`migrateAstro` in `test/check.test.ts`).
