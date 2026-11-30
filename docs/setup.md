# Wiring it into a repo

1. Add it, with an exact version as the standard requires. `examples/` has complete files to copy from.

   ```sh
   bun add --dev --exact @jfalava/ts-standard
   ```

   In a workspace repo, put it in the root `catalogs` and reference it as `catalog:`.

2. Exclude the package from the release-age wait in `bunfig.toml`, or every new version waits a day before it installs. Bun matches these entries by exact name, so a scope glob such as `@jfalava/*` excludes nothing. The `pins/bunfig` rule requires this entry:

   ```toml
   [install]
   minimumReleaseAge = 86400
   minimumReleaseAgeExcludes = [
     "@jfalava/ts-standard",
     # …
   ]
   ```

3. Add the script and end the root `check` with it:

   ```json
   {
     "scripts": {
       "check": "bun run --workspaces check && bun run standard:check",
       "standard:check": "ts-standard"
     }
   }
   ```

   In a single-package repo, append `&& bun run standard:check` to `check` after `bun run test`.

4. If the repo differs from the standard anywhere, add a [`standard.config.ts`](configuration.md) at its root. Without one, every rule applies with the defaults.

`ts-standard [dir] [--config <file>] [--json]` checks `dir` (default `.`) with `<dir>/standard.config.ts`. It exits 1 when an error is left, and 0 when only warnings are.
