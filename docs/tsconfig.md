# tsconfig rules

The base is `tsconfig.base.json` in a workspace repo and `tsconfig.json` otherwise.

| Rule                                 | Checks                                                                                                                              |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `tsconfig/base`                      | The base exists and its `$schema` is `./node_modules/@effect/tsgo/schema.json`.                                                     |
| `tsconfig/effect-plugin`             | The base has the `@effect/language-service` plugin entry without `diagnostics: false`, and no package tsconfig overrides `plugins`. |
| `tsconfig/no-emit`                   | The base sets `noEmit: true`.                                                                                                       |
| `tsconfig/strict-in-base`            | The base sets `strict` and `noUncheckedIndexedAccess`; package tsconfigs set no strict flags.                                       |
| `tsconfig/extends-base`              | Each `oxc` or `vite-plus` package has a `tsconfig.json` that extends the base.                                                      |
| `tsconfig/one-per-package`           | No `tsconfig.*.json` beside a package's `tsconfig.json`.                                                                            |
| `tsconfig/no-ignore-effect-warnings` | No tsconfig sets `ignoreEffectWarningsInTscExitCode: true`.                                                                         |
| `tsconfig/astro-content-mapper`      | Each `astro` package has a `tsconfig.astro.json` with a `contentMappers` entry for `@astrojs/ts-content-mapper` on `.astro`.        |
