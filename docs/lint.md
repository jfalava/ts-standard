# Lint rules

Every repo lints over [`@cloudflare/oxlint-config`](https://www.npmjs.com/package/@cloudflare/oxlint-config). The two [anti-slop](https://github.com/dmmulroy/anti-slop) rules it does not carry ship in this package as an oxlint JS plugin, built from `oxlint/` (MIT, Dillon Mulroy; see `oxlint/UPSTREAM.md`). Effect code is linted by the Effect team's own diagnostics, which fail typecheck and oxlint's `--type-check` through the tsconfig's `@effect/language-service` entry, so no oxlint preset is needed. `recommended` from `@effect/tsgo/oxlint-presets` would report them a second time. This package no longer ships anti-slop's Effect plugin, and none of its five rules has an equivalent that fails a check.

| Specifier                     | Plugin name | Rules                                                            |
| ----------------------------- | ----------- | ---------------------------------------------------------------- |
| `@jfalava/ts-standard/oxlint` | `anti-slop` | `no-module-mocking`, `require-safety-comment-for-type-assertion` |

Load it by absolute path, so a workspace config that spreads the root one resolves it the same; it needs `@oxlint/plugins`, which `pins/toolchain-deps` already requires:

```ts
import { fileURLToPath } from "node:url";

const antiSlop = fileURLToPath(import.meta.resolve("@jfalava/ts-standard/oxlint"));

export default defineConfig({
  jsPlugins: [...(preset.jsPlugins ?? []), { name: "anti-slop", specifier: antiSlop }],
  // …
});
```

The preset also turns on oxlint's `react` plugin, which holds the React rules and the hooks rules (configured as `react/rules-of-hooks`, reported as `react-hooks(rules-of-hooks)`). They assume React: they report Solid's `class`, Effect's `Tag.use(...)` as a hook call, and Solid code under the React Compiler's render rules. So the shared base filters `react` out of `plugins`, and only packages whose `package.json` lists `react` add it back. Without the plugin, oxlint ignores the preset's `react/*` entries in `rules`. `jsx-a11y` stays on for any JSX, except `label-has-associated-control`: oxlint's version reads only React's `htmlFor` and reports Solid's `<label for>`, so the base turns it off and React packages turn it back on. `examples/workspace/oxlint.config.ts` exports both as `react`, and `examples/workspace/web` adds them:

```ts
export default defineConfig({
  ...base,
  plugins: [...(base.plugins ?? []), react.plugin],
  rules: { ...base.rules, ...react.rules },
});
```

A Vite+ repo, where a script runs `vp lint` or `vp check`, keeps all of this in the `lint` block of its root `vite.config.ts`: Vite+ reads only that block, even from a package directory, and ignores a package's own. The preset is spread into `lint` with its `options` split off and spread into `lint.options`, which also sets `typeAware` and `typeCheck` so that `vp check` type checks. A package that needs its own settings, such as `react`, exports them and the root config adds them as a `lint.overrides` entry whose `files` cover the package. The rules below read each package's settings as the root block plus the overrides whose `files` match one of its files. `examples/vite-plus` has `web/lint.ts`, which `vite.config.ts` imports:

```ts
import { react } from "./web/lint.ts";

export default defineConfig({
  lint: {
    // …
    overrides: [...(preset.overrides ?? []), { files: ["web/**"], ...react }],
  },
});
```

| Rule             | Checks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lint/preset`    | The root `oxlint.config.ts`, or `vite.config.ts` in a Vite+ repo, imports `@cloudflare/oxlint-config`, splits off its root-only `options` (`const { options: presetOptions, ...preset } = cloudflare`) and spreads them back, and sets `categories.correctness`. No `oxlint.config.ts` uses `extends`.                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `lint/anti-slop` | Each package with an `oxlint` script loads its oxlint config as oxlint does (the `-c` file, or the nearest `oxlint.config.ts`) and reads the resolved `jsPlugins` and `rules`; one whose scripts run `vp lint` or `vp check` reads the root `vite.config.ts` `lint` block and the `overrides` entries that reach it. It loads `@jfalava/ts-standard/oxlint` as `anti-slop`. Every rule of the plugin is on or pending, at the top level and in every `overrides` entry: off or `warn` (`0` or `1`) only as `"anti-slop/x": "off", // <findings>` in a file the package's config is built from (the config and the files it imports by relative path), or excepted at `<package dir>:anti-slop/<rule>`. The repo no longer vendors `tools/oxlint/anti-slop`. |
| `lint/pending`   | A warning fails nothing, so a rule the repo's own config files set to `warn` (or `1`), at the top level or in an `overrides` entry, is pending work: it carries its count, as `"x": "warn", // <findings>` in a file the package's config is built from, or is excepted at `<package dir>:<rule>`. Warnings a preset sets, such as `@effect/tsgo`'s diagnostics, are the preset's policy and are not checked.                                                                                                                                                                                                                                                                                                                                               |
| `lint/effect`    | A package config built from a file that names `@jfalava/ts-standard/oxlint/effect`, and that fails to load, gets this finding instead of `lint/anti-slop`'s load error: ts-standard no longer ships that plugin. Excepted at `<package dir>:anti-slop-effect`. Effect code is linted by `@effect/tsgo`'s diagnostics, which `tsconfig/effect-plugin` keeps on.                                                                                                                                                                                                                                                                                                                                                                                              |
| `lint/react`     | Each linted package enables oxlint's `react` plugin, in its resolved `plugins` or in an `overrides` entry's `plugins`, exactly when its own `package.json` lists `react` in `dependencies`, `devDependencies`, `peerDependencies` or `optionalDependencies`. `@types/react` and `react-dom` alone do not count. Excepted at `<package dir>:react`.                                                                                                                                                                                                                                                                                                                                                                                                          |
| `lint/vite-plus` | In a Vite+ repo: the root `vite.config.ts` has a `lint` block whose `options` keep `typeAware` and `typeCheck` on, since without both `vp check` skips the type check and Effect diagnostics fail nothing; no package's `vite.config.ts` has its own `lint` or `fmt` block, which `vp check` ignores; and no `oxlint.config.ts` is left that no package lints with.                                                                                                                                                                                                                                                                                                                                                                                         |

Known gaps in the lint rules above:

- Without the `react` plugin, non-React JSX also loses its JSX-generic rules: `jsx-no-duplicate-props` and `jsx-no-undef`, which TypeScript also reports, and `jsx-no-target-blank`, `jsx-no-script-url`, `button-has-type`, `jsx-no-comment-textnodes`, `void-dom-elements-no-children` and `jsx-props-no-spread-multi`. `jsx-a11y` does not see Solid's lowercase `autofocus` or `on:click` handlers.
- `lint/react` checks the plugin only, not `label-has-associated-control` or any `react/*` rule.
- They read only packages with a script that runs `oxlint`, `vp lint` or `vp check`.
- In a Vite+ repo, an override reaches a package when one of its `files` globs matches a file there now, so a `files: ["**/*.tsx"]` entry does not reach a package with no `.tsx` file yet.
- A category set to `warn`, such as `categories: { suspicious: "warn" }`, is not a rule entry, so `lint/pending` does not see it.
- Counts are not verified against a lint run; a pending entry only has to carry one.
