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

`oxlint/` is a file with one finding for each published anti-slop rule, linted by `test/oxlint.test.ts` through the built plugins.
