# Lint rules

Every repo lints over [`@cloudflare/oxlint-config`](https://www.npmjs.com/package/@cloudflare/oxlint-config). The [anti-slop](https://github.com/dmmulroy/anti-slop) rules it does not carry ship in this package as two oxlint JS plugins, built from `oxlint/` (MIT, Dillon Mulroy; see `oxlint/UPSTREAM.md`):

| Specifier                            | Plugin name        | Rules                                                                                                                                              |
| ------------------------------------ | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@jfalava/ts-standard/oxlint`        | `anti-slop`        | `no-module-mocking`, `require-safety-comment-for-type-assertion`                                                                                   |
| `@jfalava/ts-standard/oxlint/effect` | `anti-slop-effect` | `no-manual-effect-error-tag`, `no-manual-tag-comparison`, `no-manual-tagged-construction`, `no-service-constructor-imports`, `prefer-effect-match` |

Load them by absolute path, so a workspace config that spreads the root one resolves them the same; they need `@oxlint/plugins`, which `pins/toolchain-deps` already requires:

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

| Rule             | Checks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lint/preset`    | The root `oxlint.config.ts` imports `@cloudflare/oxlint-config`, splits off its root-only `options` (`const { options: presetOptions, ...preset } = cloudflare`) and spreads them back, and sets `categories.correctness`. No `oxlint.config.ts` uses `extends`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `lint/anti-slop` | Each package with an `oxlint` script loads its oxlint config as oxlint does (the `-c` file, or the nearest `oxlint.config.ts`) and reads the resolved `jsPlugins` and `rules`. It loads `@jfalava/ts-standard/oxlint` as `anti-slop`. It loads `@jfalava/ts-standard/oxlint/effect` as `anti-slop-effect` exactly when it depends on `effect`. Every rule of a loaded plugin is on or pending, at the top level and in every `overrides` entry: off or `warn` (`0` or `1`) only as `"anti-slop/x": "off", // <findings>` in a file the package's config is built from (the config and the files it imports by relative path), or excepted at `<package dir>:<plugin>/<rule>`. The repo no longer vendors `tools/oxlint/anti-slop`. |
| `lint/pending`   | A warning fails nothing, so a rule the repo's own config files set to `warn` (or `1`), at the top level or in an `overrides` entry, is pending work: it carries its count, as `"x": "warn", // <findings>` in a file the package's config is built from, or is excepted at `<package dir>:<rule>`. Warnings a preset sets, such as `@effect/tsgo`'s diagnostics, are the preset's policy and are not checked.                                                                                                                                                                                                                                                                                                                      |
| `lint/react`     | Each package with an `oxlint` script enables oxlint's `react` plugin, in its resolved `plugins` or in an `overrides` entry's `plugins`, exactly when its own `package.json` lists `react` in `dependencies`, `devDependencies`, `peerDependencies` or `optionalDependencies`. `@types/react` and `react-dom` alone do not count. Excepted at `<package dir>:react`.                                                                                                                                                                                                                                                                                                                                                                |

Known gaps in the lint rules above:

- Without the `react` plugin, non-React JSX also loses its JSX-generic rules: `jsx-no-duplicate-props` and `jsx-no-undef`, which TypeScript also reports, and `jsx-no-target-blank`, `jsx-no-script-url`, `button-has-type`, `jsx-no-comment-textnodes`, `void-dom-elements-no-children` and `jsx-props-no-spread-multi`. `jsx-a11y` does not see Solid's lowercase `autofocus` or `on:click` handlers.
- `lint/react` checks the plugin only, not `label-has-associated-control` or any `react/*` rule.
- They read only packages with a script that runs `oxlint`. A `vite-plus` package that lints with `vp lint` is skipped, so its plugins and pending rules go unchecked until the web round covers it.
- A category set to `warn`, such as `categories: { suspicious: "warn" }`, is not a rule entry, so `lint/pending` does not see it.
- Counts are not verified against a lint run; a pending entry only has to carry one.
