# anti-slop remainder

- Source: https://github.com/dmmulroy/anti-slop at `63dbb09` (2026-11-20), `skills/install-anti-slop/assets/anti-slop/`, by Dillon Mulroy under the MIT license in `LICENSE` beside this file. Its rule files are identical to `13909c9`.
- Only the rules that `@cloudflare/oxlint-config` does not carry and the standard keeps are here, unchanged:
  - `anti-slop` (`index.ts`, published as `@jfalava/ts-standard/oxlint`): `no-module-mocking` and `require-safety-comment-for-type-assertion`, with `shared/scope.ts`. `index.ts` is upstream's with the other rules removed.
  - `anti-slop-effect` (`effect/index.ts`, published as `@jfalava/ts-standard/oxlint/effect`): all five rules and `effect/shared/tagged-values.ts`. `effect/index.ts` is upstream's.
- Dropped: `no-runtime-typeof`, `no-shape-in-symbol-names` and `no-unknown-parameters`. The other twelve generic rules are in the preset as `quality/*`; `require-readable-spacing` is not kept.
- None of the five `anti-slop-effect` rules is in the `@effect/tsgo` `recommended` oxlint preset. Its `catch-all-tag-dispatch-to-catch-tag` and `catch-tag-to-catch-reason` flag only catch-all handlers that re-fail unmatched tags, a narrower case than `no-manual-effect-error-tag`.
- oxlint loads JS plugins in Node, which does not strip types under `node_modules`, so `bun run build:oxlint` bundles each plugin into `dist/oxlint/` for publishing, leaving `@oxlint/plugins` to the consuming repo.
