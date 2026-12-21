import { join } from "node:path";

import type { Finding } from "./finding.ts";
import type { Pkg, Repo } from "./repo.ts";
import { asBunRun, isBareBunTest, isBunx, isWriter, parseScript } from "./shell.ts";
import type { Command } from "./shell.ts";

const VERBS = [
  "check",
  "fix",
  "lint",
  "lint:fix",
  "format",
  "format:check",
  "typecheck",
  "test",
] as const;
const DEPLOY = ["plan", "deploy", "ci:deploy", "destroy"] as const;
const UNUSED_DIRECTIVES = "--report-unused-disable-directives-severity=error";
const LEAF_REQUIRED = ["check", "fix", "lint", "lint:fix", "format", "format:check", "typecheck"];
const ROOT_REQUIRED = ["check", "fix", "lint", "format", "format:check", "typecheck", "test"];

interface Leaf {
  readonly pkg: Pkg;
  readonly script: string;
  readonly cmd: Command;
}

/** Follows `bun run` through the package, `--cwd` and `--workspaces`, calling back on every other command. */
const walk = (
  repo: Repo,
  pkg: Pkg,
  script: string,
  on: {
    leaf?: (l: Leaf) => void;
    script?: (p: Pkg, s: string) => void;
    missing?: (p: Pkg, s: string) => void;
  },
  seen = new Set<string>(),
): void => {
  const key = `${pkg.dir}#${script}`;
  if (seen.has(key)) {
    return;
  }
  seen.add(key);
  const body = pkg.scripts[script];
  if (body === undefined) {
    return;
  }
  on.script?.(pkg, script);
  for (const cmd of parseScript(body)) {
    const run = asBunRun(cmd);
    if (!run) {
      on.leaf?.({ pkg, script, cmd });
      continue;
    }
    const targets = run.workspaces
      ? repo.workspaces
      : [run.cwd ? repo.pkgAt(join(pkg.dir, run.cwd)) : pkg];
    for (const target of targets) {
      if (!target) {
        continue;
      }
      if (target.scripts[run.script] === undefined) {
        if (!run.ifPresent) {
          on.missing?.(target, run.script);
        }
        continue;
      }
      walk(repo, target, run.script, on, seen);
    }
  }
};

const raws = (body: string | undefined): string[] =>
  body === undefined ? [] : parseScript(body).map((c) => c.raw);
const leaves = (repo: Repo): Pkg[] => (repo.isWorkspace ? [...repo.workspaces] : [repo.rootPkg]);
const sameArgv = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

export const scriptRules = (repo: Repo): Finding[] => {
  const out: Finding[] = [];
  const f = (rule: string, pkg: Pkg, script: string | undefined, message: string) =>
    out.push({ rule, where: pkg.dir, script, message });

  // --- names that must exist
  for (const pkg of leaves(repo)) {
    for (const name of LEAF_REQUIRED) {
      if (pkg.scripts[name] === undefined) {
        f("scripts/required", pkg, name, `missing \`${name}\``);
      }
    }
  }
  if (repo.isWorkspace) {
    for (const name of ROOT_REQUIRED) {
      if (repo.rootPkg.scripts[name] === undefined) {
        f("scripts/required", repo.rootPkg, name, `missing \`${name}\``);
      }
    }
  }

  // --- leaf bodies
  for (const pkg of leaves(repo)) {
    const s = pkg.scripts;
    const vitePlus = pkg.toolchain === "vite-plus";
    if (s.check !== undefined) {
      // `vp check` formats, lints and type checks in one pass.
      const want = [
        ...(vitePlus
          ? ["vp check"]
          : ["bun run lint", "bun run format:check", "bun run typecheck"]),
        ...(s.test ? ["bun run test"] : []),
      ];
      const got = raws(s.check);
      const head = got.slice(0, want.length);
      const tail = got.slice(want.length);
      if (!sameArgv(head, want) || tail.some((c) => !/^bun run [\w:.-]+:check$/.test(c))) {
        f(
          "scripts/check-body",
          pkg,
          "check",
          `expected \`${want.join(" && ")}\` then only \`bun run <thing>:check\`; got \`${s.check}\``,
        );
      }
    }
    const fix = vitePlus ? "vp check --fix" : "bun run lint:fix && bun run format";
    if (s.fix !== undefined && s.fix !== fix) {
      f("scripts/fix-body", pkg, "fix", `expected \`${fix}\`; got \`${s.fix}\``);
    }
    const typecheck = {
      oxc: "effect-tsgo tsrs --noEmit",
      "vite-plus": "vp check --no-fmt --no-lint",
      // `astro sync` writes the git-ignored `.astro/` types a fresh clone lacks.
      // tsconfig.astro.json adds the `.astro` content mapper, external code tsrs runs only
      // with `--runExternalCode`.
      astro: "astro sync && effect-tsgo tsrs -p tsconfig.astro.json --noEmit --runExternalCode",
      pulumi: "tsc --noEmit",
    }[pkg.toolchain];
    if (s.typecheck !== undefined && s.typecheck !== typecheck) {
      f(
        "scripts/typecheck",
        pkg,
        "typecheck",
        `expected \`${typecheck}\` (${pkg.toolchain}); got \`${s.typecheck}\``,
      );
    }
    if (
      pkg.toolchain === "astro" &&
      s.lint !== undefined &&
      s.lint !== "bun run lint:oxlint && bun run lint:docs"
    ) {
      f(
        "scripts/lint-body",
        pkg,
        "lint",
        `Astro docs lint is \`bun run lint:oxlint && bun run lint:docs\`; got \`${s.lint}\``,
      );
    }
    if (s.lint !== undefined && (pkg.toolchain === "oxc" || pkg.toolchain === "astro")) {
      walk(repo, pkg, "lint", {
        leaf: ({ script, cmd }) => {
          if (
            cmd.argv[0] === "oxlint" &&
            !(cmd.argv.includes("--type-aware") && cmd.argv.includes("--type-check"))
          ) {
            f(
              "scripts/lint-type-aware",
              pkg,
              script,
              `\`${cmd.raw}\` lacks \`--type-aware --type-check\``,
            );
          }
          // A workspace config spreads the root's, so it cannot carry the preset's root-only
          // `reportUnusedDisableDirectives`; the flag puts it back.
          if (
            cmd.argv[0] === "oxlint" &&
            repo.isWorkspace &&
            pkg !== repo.rootPkg &&
            !cmd.argv.includes(UNUSED_DIRECTIVES)
          ) {
            f(
              "scripts/lint-unused-directives",
              pkg,
              script,
              `\`${cmd.raw}\` lacks \`${UNUSED_DIRECTIVES}\``,
            );
          }
        },
      });
    }
    if (s.test !== undefined) {
      for (const cmd of parseScript(s.test)) {
        const [bin, sub] = cmd.argv;
        if (
          (bin === "vitest" && sub !== "run") ||
          (bin === "vp" && sub === "test" && cmd.argv[2] !== "run")
        ) {
          f(
            "scripts/test-runs-once",
            pkg,
            "test",
            `\`${cmd.raw}\` starts watch mode; use \`${bin === "vp" ? "vp test run" : "vitest run"}\``,
          );
        }
      }
    }
  }

  // --- pairs: X:fix is X plus --fix, format:check is format in check mode
  for (const pkg of repo.isWorkspace ? leaves(repo) : [repo.rootPkg]) {
    for (const [name, body] of Object.entries(pkg.scripts)) {
      const fixBody = pkg.scripts[`${name}:fix`];
      if (!name.startsWith("lint") || name.endsWith(":fix") || fixBody === undefined) {
        continue;
      }
      const a = parseScript(body);
      const b = parseScript(fixBody);
      // Each command is the same, or the same plus `--fix`, or `bun run X` → `bun run X:fix`; at least one must fix.
      let fixes = false;
      const ok =
        a.length === b.length &&
        a.every((ca, i) => {
          const cb = b[i]!;
          const ra = asBunRun(ca);
          const rb = asBunRun(cb);
          if (ra && rb) {
            if (rb.script === `${ra.script}:fix`) {
              fixes = true;
            }
            return rb.script === `${ra.script}:fix` || rb.script === ra.script;
          }
          if (sameArgv(ca.argv, cb.argv)) {
            return true;
          }
          const plusFix =
            !ca.argv.includes("--fix") &&
            cb.argv.includes("--fix") &&
            sameArgv(
              cb.argv.filter((x) => x !== "--fix"),
              ca.argv,
            );
          if (plusFix) {
            fixes = true;
          }
          return plusFix;
        }) &&
        fixes;
      if (!ok) {
        f(
          "scripts/fix-pairs",
          pkg,
          `${name}:fix`,
          `\`${name}:fix\` should be \`${name}\` with \`--fix\`; got \`${fixBody}\``,
        );
      }
    }
    const fmt = pkg.scripts.format;
    const fmtCheck = pkg.scripts["format:check"];
    if (
      fmt !== undefined &&
      fmtCheck !== undefined &&
      !(repo.isWorkspace && pkg === repo.rootPkg)
    ) {
      const a = parseScript(fmt);
      const b = parseScript(fmtCheck);
      const toCheck = (argv: readonly string[]) => {
        if (argv.includes("--write")) {
          return argv.map((x) => (x === "--write" ? "--check" : x));
        }
        return [...argv, "--check"];
      };
      const ok =
        a.length === b.length &&
        a.every((ca, i) => sameArgv([...b[i]!.argv].sort(), [...toCheck(ca.argv)].sort()));
      if (!ok) {
        f(
          "scripts/format-pair",
          pkg,
          "format:check",
          `\`format:check\` should be \`format\` in check mode; got \`${fmtCheck}\` for \`${fmt}\``,
        );
      }
    }
  }

  // --- root fan-out
  if (repo.isWorkspace) {
    const root = repo.rootPkg;
    for (const verb of VERBS) {
      const body = root.scripts[verb];
      if (body === undefined) {
        continue;
      }
      const cmds = parseScript(body);
      const fanIdx = cmds.findIndex((c) => {
        const r = asBunRun(c);
        return r?.workspaces && r.script === verb;
      });
      if (fanIdx < 0) {
        f(
          "scripts/root-fan-out",
          root,
          verb,
          `expected \`bun run --workspaces${verb === "check" ? "" : " --if-present"} ${verb}\`; got \`${body}\``,
        );
        continue;
      }
      const fan = asBunRun(cmds[fanIdx]!)!;
      if (verb === "check" && fan.ifPresent) {
        f(
          "scripts/root-fan-out",
          root,
          verb,
          "root `check` must not pass `--if-present`, so a package without `check` fails the gate",
        );
      }
      if (verb !== "check" && !fan.ifPresent) {
        f("scripts/root-fan-out", root, verb, `root \`${verb}\` should pass \`--if-present\``);
      }
      const before = cmds.slice(0, fanIdx);
      for (const c of before) {
        const r = asBunRun(c);
        if (!r || r.workspaces || r.cwd || (VERBS as readonly string[]).includes(r.script)) {
          f(
            "scripts/root-fan-out",
            root,
            verb,
            `only a repo-wide prerequisite (\`bun run <script>\`) may run before the fan-out; got \`${c.raw}\``,
          );
        }
      }
    }
  }

  // --- every script, every package
  const reachedFromCheck = new Map<Pkg, Set<string>>();
  for (const pkg of [repo.rootPkg, ...repo.workspaces]) {
    for (const [name, body] of Object.entries(pkg.scripts)) {
      if (name.endsWith(":global")) {
        f(
          "scripts/no-global-suffix",
          pkg,
          name,
          "`:global` names are replaced by root fan-outs under the same name",
        );
      }
      for (const cmd of parseScript(body)) {
        if (isBunx(cmd.argv)) {
          f("scripts/no-bunx", pkg, name, `\`${cmd.raw}\`: install the tool and call it directly`);
        }
        if (isBareBunTest(cmd.argv) && name !== "test" && !name.startsWith("test:")) {
          f(
            "scripts/no-bare-bun-test",
            pkg,
            name,
            `\`${cmd.raw}\` bypasses the \`test\` script; call \`bun run test\``,
          );
        }
        const run = asBunRun(cmd);
        if (run?.filter !== undefined) {
          f(
            "scripts/no-filter",
            pkg,
            name,
            `\`${cmd.raw}\`: use \`--workspaces\` or \`--cwd\`; \`--filter\` drops stdin`,
          );
        }
      }
      if (
        name.startsWith("pre") &&
        pkg.scripts[name.slice(3)] !== undefined &&
        name !== "prepare"
      ) {
        f(
          "scripts/no-hooks",
          pkg,
          name,
          `\`${name}\` hook runs implicitly; chain it explicitly or move it to \`ci:build\``,
        );
      }
    }
    if (pkg.scripts.check !== undefined) {
      const reached = new Set<string>();
      walk(repo, pkg, "check", {
        script: (p, s) => {
          if (p === pkg) {
            reached.add(s);
          }
        },
        leaf: ({ pkg: lp, script, cmd }) => {
          if (isWriter(cmd.argv)) {
            out.push({
              rule: "scripts/check-read-only",
              where: lp.dir,
              script,
              message: `\`${cmd.raw}\` writes files and runs inside \`check\``,
            });
          }
        },
        missing: (p, s) => {
          if (s === "check") {
            out.push({
              rule: "scripts/root-fan-out",
              where: p.dir,
              script: "check",
              message: "package has no `check`, so the root fan-out fails",
            });
          }
        },
      });
      reachedFromCheck.set(pkg, reached);
    }
  }
  dedupe(out);

  for (const [pkg, reached] of reachedFromCheck) {
    for (const name of Object.keys(pkg.scripts)) {
      if (
        name.endsWith(":check") &&
        !(VERBS as readonly string[]).includes(name) &&
        !reached.has(name)
      ) {
        f("scripts/check-runs-own-checks", pkg, name, `\`${name}\` is not reached from \`check\``);
      }
    }
  }

  // --- root shortcuts and ci:build
  const root = repo.rootPkg;
  if (repo.isWorkspace) {
    for (const [name, body] of Object.entries(root.scripts)) {
      const cmds = parseScript(body);
      const run = cmds.length === 1 ? asBunRun(cmds[0]!) : undefined;
      if (run?.cwd && !(DEPLOY as readonly string[]).includes(name) && name !== "dev") {
        f(
          "scripts/no-root-shortcuts",
          root,
          name,
          `\`${body}\`: call \`bun run --cwd ${run.cwd} ${run.script}\` directly`,
        );
      }
    }
  }
  const ciBuild = root.scripts["ci:build"];
  if (
    ciBuild !== undefined &&
    ciBuild !== "bun run check" &&
    ciBuild !== "bun run check && bun run build"
  ) {
    f(
      "scripts/ci-build",
      root,
      "ci:build",
      `expected \`bun run check\` (optionally \`&& bun run build\`); got \`${ciBuild}\``,
    );
  }
  if (ciBuild === undefined && root.scripts["ci:deploy"] !== undefined) {
    f("scripts/ci-build", root, "ci:build", "`ci:deploy` exists but `ci:build` does not");
  }
  for (const pkg of repo.workspaces) {
    if (pkg.scripts["ci:build"] !== undefined) {
      f("scripts/ci-build", pkg, "ci:build", "`ci:build` belongs to the repo root only");
    }
  }

  out.push(...deployRules(repo));
  return out;
};

const dedupe = (out: Finding[]) => {
  const seen = new Set<string>();
  for (let i = out.length - 1; i >= 0; i--) {
    const k = JSON.stringify(out[i]);
    if (seen.has(k)) {
      out.splice(i, 1);
    } else {
      seen.add(k);
    }
  }
};

/** The explicit target of an alchemy/pulumi command: `--stage X`, `--stack X`, or the env assignments in front of it. */
const targetOf = (cmd: Command): string | undefined => {
  const i = cmd.argv.findIndex((a) => a === "--stage" || a === "--stack");
  const flag =
    i >= 0
      ? `${cmd.argv[i]} ${cmd.argv[i + 1]}`
      : cmd.argv.find((a) => a.startsWith("--stage=") || a.startsWith("--stack="));
  const env = [...cmd.env]
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join(" ");
  const parts = [env, flag].filter(Boolean);
  return parts.length > 0 ? parts.join(" ") : undefined;
};

const deployRules = (repo: Repo): Finding[] => {
  const out: Finding[] = [];
  for (const pkg of [repo.rootPkg, ...repo.workspaces]) {
    const targets = new Map<string, string | undefined>();
    for (const name of DEPLOY) {
      const body = pkg.scripts[name];
      if (body === undefined) {
        continue;
      }
      for (const cmd of parseScript(body)) {
        const [bin, sub] = cmd.argv;
        if (bin !== "alchemy" && bin !== "pulumi") {
          continue;
        }
        const target = targetOf(cmd);
        targets.set(name, target);
        if (target === undefined) {
          out.push({
            rule: "deploy/explicit-target",
            where: pkg.dir,
            script: name,
            message: `\`${cmd.raw}\` relies on the implicit stage`,
          });
        }
        const yes = cmd.argv.includes("--yes") || cmd.argv.includes("-y");
        if (name === "ci:deploy" && !yes) {
          out.push({
            rule: "deploy/interactive",
            where: pkg.dir,
            script: name,
            message: "`ci:deploy` must pass `--yes`",
          });
        }
        if ((name === "deploy" || name === "destroy") && yes) {
          out.push({
            rule: "deploy/interactive",
            where: pkg.dir,
            script: name,
            message: `\`${name}\` must ask for confirmation; drop \`--yes\``,
          });
        }
        if (name === "plan" && bin === "alchemy" && sub !== "plan") {
          out.push({
            rule: "deploy/plan",
            where: pkg.dir,
            script: name,
            message: `\`plan\` is \`alchemy plan\`; got \`${cmd.raw}\``,
          });
        }
      }
    }
    const distinct = new Set([...targets.values()].filter((t) => t !== undefined));
    if (distinct.size > 1) {
      out.push({
        rule: "deploy/same-target",
        where: pkg.dir,
        message: `deploy scripts disagree on the target: ${[...targets].map(([n, t]) => `${n}=${t}`).join(", ")}`,
      });
    }
    if (targets.has("deploy") && !targets.has("plan")) {
      out.push({
        rule: "deploy/plan",
        where: pkg.dir,
        script: "plan",
        message: "`deploy` exists but `plan` does not",
      });
    }
    for (const name of ["deploy", "ci:deploy"]) {
      if (pkg.scripts[name] === undefined) {
        continue;
      }
      const checks: string[] = [];
      walk(repo, pkg, name, {
        script: (_p, s) => {
          if ((VERBS as readonly string[]).includes(s)) {
            checks.push(s);
          }
        },
        leaf: ({ pkg: lp, script, cmd }) => {
          if (isWriter(cmd.argv)) {
            out.push({
              rule: "deploy/no-checks",
              where: lp.dir,
              script,
              message: `\`${cmd.raw}\` rewrites tracked files during \`${name}\``,
            });
          }
        },
      });
      if (checks.length > 0) {
        const list = checks.map((c) => `\`${c}\``).join(", ");
        out.push({
          rule: "deploy/no-checks",
          where: pkg.dir,
          script: name,
          message: `\`${name}\` runs ${list}; \`ci:build\` already checked`,
        });
      }
    }
  }
  return out;
};
