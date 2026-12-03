---
name: writing-architecture-md
description: "Writes and updates a repo's root ARCHITECTURE.md, the map of where each part of the code lives and how the parts connect, plus the one AGENTS.md line that keeps it current. @jfalava/ts-standard's `architecture/*` rules check it. Use when asked to document or map a repo's architecture, write or refresh ARCHITECTURE.md, or fix `architecture/*` findings from `standard:check`. Not for decisions, conventions or gotchas, which go in machine-memory."
---

# ARCHITECTURE.md

`ARCHITECTURE.md` is the map of a repo: which package or directory owns what, how a unit of work moves through them, who owns each piece of state, and the boundaries the code keeps. It answers "where is the thing that does X?" for someone who has not read the code. It changes only when the structure does.

Write one for a repo with several packages, crates or deploy targets. A single package whose layout fits in its README needs none; the checks run only when the file exists.

## What goes where

- `ARCHITECTURE.md`: the structure, as it is today.
- machine-memory: decisions and their reasons, conventions, gotchas and status, one fact per record. It stays the main store of what agents learn about a repo. Read it while mapping, because recorded decisions often name the boundaries and invariants, but write the map in the file and keep decisions in memory; do not copy one into the other.
- `AGENTS.md`: one line, and no other architecture text:

  ```md
  - `ARCHITECTURE.md` maps this repo. Update it in the same change when you add, move, rename or remove a package, entry point or boundary; otherwise leave it alone. Decisions, conventions and gotchas go in machine-memory, not there.
  ```

## Sections

Use the ones the repo has something to say in, in this order:

1. One paragraph: what the repo does, from its input to its output.
2. Packages: one bullet per workspace package and Cargo crate, starting with its directory in backticks, saying what it owns and what it depends on. When packages form layers, add the dependency graph as a `text` diagram.
3. Flow: one unit of work (a request, a CLI command, a job) end to end, as numbered steps naming the package and file that does each.
4. State: each store (D1, KV, R2, Durable Objects, SQLite, files on disk) with the one package that writes it and the ones that only read it.
5. Entry points: Workers, CLIs, crons, queues and release workflows, and what each runs.
6. Invariants: the rules the structure keeps, often as absence, such as "`admin/` never writes to the database".

## Writing it

- Describe the code as it is. Plans and roadmaps live elsewhere; when the code and a plan differ, the file follows the code.
- Leave out anything a routine change moves: counts of files, lines, tests or fields, versions, and line numbers.
- Name every package, file, type and function in backticks, so readers can search for it. Write paths from the repo root (`crates/cli/src/upgrade.rs`, not `src/upgrade.rs`) and do not hyperlink them.
- Backtick only paths a fresh clone has. `architecture/paths` checks each one, so write gitignored files, build output (`dist/`, `target/`) and paths in other repos as plain text or a URL.
- Stay under 300 lines; past that `architecture/size` warns. Move detail into code comments, package READMEs or machine-memory instead of growing the map.
- Update the file in place: change the sections that no longer hold and keep the rest. Delete it only when the user asks.

## Steps

1. Read the README, `AGENTS.md`, the root `package.json` workspaces, `Cargo.toml` `[workspace] members` if present, each package's entry point and the deploy config. Query machine-memory for the repo's boundaries and decisions.
2. Write or update `ARCHITECTURE.md`.
3. Add the `AGENTS.md` line if it is missing.
4. Run `bun run standard:check` and clear every `architecture/*` finding. `docs/architecture.md` in the ts-standard package lists what each rule reads. In a repo without ts-standard, check by hand that every backticked path exists and every package is named.
