# Examples

Files that pass `ts-standard` with no findings, to copy into a repo and rename. Each example passes with `reference/ci.yml` at `.github/workflows/ci.yml` and `github/dependabot.yml` at `.github/dependabot.yml`; `test/check.test.ts` checks that.

- `package/`: a single-package repo with no `effect` or `react` dependency: `package.json`, `bunfig.toml`, `tsconfig.json` and `oxlint.config.ts`. It loads the `anti-slop` plugin only and drops the preset's `react` plugin.
- `workspace/`: a workspace repo with a root catalog and four packages. `api` and `cli` depend on `effect`, whose diagnostics typecheck and oxlint's `--type-check` report through the tsconfig; `iac` deploys with Alchemy. `web` is a React component library: it depends on `react` and adds oxlint's `react` plugin, which the base leaves out. The root has `tsconfig.base.json` and an `oxlint.config.ts` that exports `base` and `react`.
- `vite-plus/`: the same as `workspace/` on Vite+, with `api` and `web`. The root `vite.config.ts` holds the only `lint` block, the one `vp lint` and `vp check` read from every package, and adds `web/lint.ts` as an override for `web/**`, so the `react` plugin reaches only `web`. Each package's `check` is `vp check && bun run test`, one pass that formats, lints and type checks. The root depends on `vite-plus` instead of `oxlint`, `oxfmt` and `tsrs`, which Vite+ brings and `effect-tsgo patch` patches.
- `github/`: `dependabot.yml` and a tag-triggered `release.yml` for the workspace's `cli`. `ci.yml` is `reference/ci.yml`.

Add `standard.config.ts` only where a repo differs from the defaults, and list its exceptions in a root `STANDARD.md`; see `docs/configuration.md`.
