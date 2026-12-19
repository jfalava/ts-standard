# Pin rules

| Rule                   | Checks                                                                                                                                                                                                            |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pins/package-manager` | The root `packageManager` is `bun@<exact>`.                                                                                                                                                                       |
| `pins/exact`           | Every catalog entry and dependency is an exact version (`npm:` aliases and SHA-pinned git URLs included), and every `catalog:` reference resolves.                                                                |
| `pins/use-catalog`     | In a workspace repo, a dependency that a root catalog lists uses `catalog:`.                                                                                                                                      |
| `pins/toolchain-deps`  | The root has `@cloudflare/oxlint-config`, `@effect/tsgo`, `@oxlint/plugins`, `oxfmt`, `oxlint` and `tsrs`; nothing has `oxlint-tsgolint`; only Astro and Pulumi packages have `typescript`.                       |
| `pins/bun-types`       | `bun-types` or `@types/bun` is the `packageManager` version.                                                                                                                                                      |
| `pins/prepare`         | The root `prepare` is `effect-tsgo patch --no-typescript --tsrs --oxlint`.                                                                                                                                        |
| `pins/bunfig`          | `bunfig.toml` exists, sets `minimumReleaseAge` to at least 86400, and excludes `@effect/tsgo`, its seven platform packages, `@jfalava/ts-standard`, and `bun-types` or `@types/bun` when a package depends on it. |
