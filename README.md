# @jfalava/ts-standard

[![skills.sh](https://skills.sh/b/jfalava/ts-standard)](https://skills.sh/jfalava/ts-standard)

TypeScript monorepos standards enforcement

## About

Checks a Bun monorepo against the TypeScript scripts and workflows standard: the `package.json` scripts of the root and every workspace, version pins, `bunfig.toml`, the tsconfig files, the GitHub workflows and, when there is one, `ARCHITECTURE.md`. It reads files and changes nothing. It also ships the anti-slop oxlint plugins the standard uses.

It is a standalone checker, not an oxlint plugin, because oxlint lints only JavaScript and TypeScript and has no hook for `package.json`, tsconfig or workflow files.

## Docs

- [Wiring it into a repo](../docs/setup.md): install, `bunfig.toml`, the `standard:check` script and the CLI.
- [`standard.config.ts`](../docs/configuration.md): visibility, toolchains, `ci.yml` additions, and exceptions with their `STANDARD.md` table.
- Rules. Every rule is an error except `workflows/reference-pins` and `architecture/size`, warnings that print and do not fail. A package is a workspace package in a workspace repo, or the root in a single-package repo.
  - [Scripts](../docs/scripts.md): script names and bodies, `check` and `fix`, the root fan-out and `ci:build`.
  - [Deploy](../docs/deploy.md): `plan`, `deploy`, `ci:deploy` and `destroy`.
  - [Pins](../docs/pins.md): `packageManager`, exact versions and catalogs, toolchain dependencies, `prepare` and `bunfig.toml`.
  - [Lint](../docs/lint.md): the oxlint preset, the anti-slop plugins, pending rules and known gaps.
  - [tsconfig](../docs/tsconfig.md): the base config, the Effect plugin entry and strict flags.
  - [Workflows](../docs/workflows.md): `ci.yml` against the reference, action pins, Dependabot and release workflows.
  - [Architecture](../docs/architecture.md): the `AGENTS.md` line, paths, packages and size of a root `ARCHITECTURE.md`.
- [Examples](../examples/README.md): a single-package repo, a workspace repo and the GitHub files, each passing with no findings.
- Agent skills: [applying the standard](../skills/applying-ts-standard/SKILL.md) to a new or existing repo, and [writing `ARCHITECTURE.md`](../skills/writing-architecture-md/SKILL.md).
