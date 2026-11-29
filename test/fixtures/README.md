# Fixtures

`repos/` holds the files ts-standard reads (every `package.json`, `tsconfig*.json` and `oxlint.config.ts` of the root and its workspaces, the root oxfmt config, `tools/oxlint/anti-slop`, `bunfig.toml`, `.github/dependabot.yml` and the workflows) copied from:

| Fixture | Repo | Commit |
| --- | --- | --- |
| `lazyotp` | jfalava/lazyotp | `6a600bc` |
| `lazyotp-893bf11` | jfalava/lazyotp, before the standard | `893bf11` |
| `canary` | jfalava/canary | `f9e6756` |
| `machine-memory` | jfalava/machine-memory | `82d17bd` |
| `outfitting-manager` | jfalava/outfitting-manager | `e4596f6` |
| `manifold` | jfalava/manifold | `b16fb80` |
| `clanka` | jfalava/clanka | `fd9b7de` |

Each `standard.config.ts` there is the config that repo would add, built from the exceptions its README documents. `test/golden/` holds the findings for each.

`drift-package` and `warn-only` are `lazyotp` with `@jfalava/ts-standard` added to `bunfig.toml` and one change per rule; `drift-package` also drops the preset from `devDependencies`, adds `extends` to `oxlint.config.ts` and edits one remainder file. `drift-workspace` is a two-package workspace written to break the workspace rules. `test/check.test.ts` lists the findings each must produce.
