# Fixtures

`repos/` holds the files ts-standard reads (every `package.json` and `tsconfig*.json` of the root and its workspaces, `bunfig.toml`, `.github/dependabot.yml` and the workflows) copied from:

| Fixture | Repo | Commit |
| --- | --- | --- |
| `lazyotp` | jfalava/lazyotp | `74f310c` |
| `lazyotp-893bf11` | jfalava/lazyotp, before the standard | `893bf11` |
| `canary` | jfalava/canary | `20d71e0` |
| `machine-memory` | jfalava/machine-memory | `b5d974f` |
| `outfitting-manager` | jfalava/outfitting-manager | `e75a2ba` |
| `manifold` | jfalava/manifold | `47caa36` |
| `clanka` | jfalava/clanka | `4d8b7a5` |

Each `standard.config.ts` there is the config that repo would add, built from the exceptions its README documents. `test/golden/` holds the findings for each.

`drift-package` and `warn-only` are `lazyotp` with `@jfalava/*` added to `bunfig.toml` and one change per rule; `drift-workspace` is a two-package workspace written to break the workspace rules. `test/check.test.ts` lists the findings each must produce.
