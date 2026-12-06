import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { Finding } from "./finding.ts";
import type { Repo } from "./repo.ts";
import { asBunRun, parseScript } from "./shell.ts";

/** The shared `ci.yml`, copied from lazyotp. */
const REFERENCE = join(import.meta.dir, "..", "reference", "ci.yml");
const PINNED = /^\s*(?:-\s+)?uses:\s*([^@\s]+)@([0-9a-f]{40})\s+#\s*v\d/;
const USES = /^\s*(?:-\s+)?uses:\s*(\S+)/;

const stripRef = (v: any): any => {
  if (Array.isArray(v)) {
    return v.map(stripRef);
  }
  if (v && typeof v === "object") {
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => [
        k,
        k === "uses" && typeof x === "string" ? x.replace(/@.*$/, "") : stripRef(x),
      ]),
    );
  }
  return v;
};

const diffPaths = (a: any, b: any, path = ""): string[] => {
  if (JSON.stringify(a) === JSON.stringify(b)) {
    return [];
  }
  if (
    a &&
    b &&
    typeof a === "object" &&
    typeof b === "object" &&
    Array.isArray(a) === Array.isArray(b)
  ) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].flatMap((k) => diffPaths(a[k], b[k], path ? `${path}.${k}` : k));
  }
  return [`${path || "<root>"}: expected ${JSON.stringify(a)}, got ${JSON.stringify(b)}`];
};

/** Removes the repo's declared additions so what remains must equal the reference. */
const normalizeCi = (ci: any, repo: Repo): any => {
  const c = structuredClone(ci);
  const extra = repo.config.ci ?? {};
  for (const k of extra.env ?? []) {
    delete c.env?.[k];
  }
  if (c.env && Object.keys(c.env).length === 0) {
    delete c.env;
  }
  for (const j of extra.jobs ?? []) {
    delete c.jobs?.[j];
  }
  const changes = c.jobs?.changes;
  for (const k of extra.filters ?? []) {
    delete changes?.outputs?.[k];
  }
  const step = changes?.steps?.find(
    (s: any) => typeof s.uses === "string" && s.uses.startsWith("dorny/paths-filter"),
  );
  if (step?.with?.filters) {
    const filters: any = Bun.YAML.parse(step.with.filters);
    for (const k of extra.filters ?? []) {
      delete filters[k];
    }
    if (Array.isArray(filters.code)) {
      const added = new Set((extra.ignoreAdd ?? []).map((p) => `!${p}`));
      const code = filters.code.filter((p: string) => !added.has(p));
      const removed = (extra.ignoreRemove ?? []).map((p) => `!${p}`);
      filters.code = [...code, ...removed];
    }
    step.with.filters = filters;
  }
  return c;
};

const referenceCi = (): any => {
  const ref: any = Bun.YAML.parse(readFileSync(REFERENCE, "utf8"));
  const step = ref.jobs.changes.steps.find((s: any) => s.uses?.startsWith("dorny/paths-filter"));
  step.with.filters = Bun.YAML.parse(step.with.filters);
  return ref;
};

/** Takes the `code` filter's patterns out of a parsed ci.yml, so they can be compared as a set. */
const takeCode = (ci: any): string[] => {
  const step = ci.jobs?.changes?.steps?.find((s: any) =>
    s.uses?.startsWith?.("dorny/paths-filter"),
  );
  const code = step?.with?.filters?.code;
  if (!Array.isArray(code)) {
    return [];
  }
  delete step.with.filters.code;
  return code;
};

const runLines = (wf: any): { job: string; line: string }[] =>
  Object.entries<any>(wf.jobs ?? {}).flatMap(([job, j]) =>
    (j.steps ?? []).flatMap((s: any) =>
      typeof s.run === "string"
        ? s.run.split("\n").map((line: string) => ({ job, line: line.trim() }))
        : [],
    ),
  );

/** `release.yml`, or a prefixed one such as `manifold-cli-release.yml`. */
const RELEASE_NAME = /(?:^|-)release\.ya?ml$/;

/** Publishes a package or a GitHub release, whatever the workflow is named. */
const publishes = (wf: any): boolean =>
  Object.values<any>(wf.jobs ?? {}).some((j) =>
    (j.steps ?? []).some(
      (s: any) => typeof s.uses === "string" && s.uses.startsWith("softprops/action-gh-release"),
    ),
  ) ||
  runLines(wf).some(({ line }) =>
    parseScript(line).some(({ argv: [bin, sub, arg] }) =>
      ["npm", "bun", "pnpm", "yarn"].includes(bin!)
        ? sub === "publish"
        : bin === "gh" && sub === "release" && arg === "create",
    ),
  );

export const workflowRules = (repo: Repo): Finding[] => {
  const out: Finding[] = [];
  const f = (rule: string, where: string, message: string) => out.push({ rule, where, message });
  const dir = join(repo.root, ".github", "workflows");
  const files = existsSync(dir) ? readdirSync(dir).filter((n) => /\.ya?ml$/.test(n)) : [];
  const visibility = repo.config.visibility ?? "public";

  if (visibility === "public" && !files.includes("ci.yml")) {
    f(
      "workflows/ci-reference",
      ".github/workflows/ci.yml",
      "public repos gate on `ci.yml`; it is missing",
    );
  }
  if (visibility === "private" && files.includes("ci.yml")) {
    f(
      "workflows/ci-reference",
      ".github/workflows/ci.yml",
      "private repos gate on Workers Builds, not `ci.yml`",
    );
  }

  const depPath = join(repo.root, ".github", "dependabot.yml");
  const dep: any = existsSync(depPath) ? Bun.YAML.parse(readFileSync(depPath, "utf8")) : undefined;
  if (
    files.length > 0 &&
    !dep?.updates?.some((u: any) => u["package-ecosystem"] === "github-actions")
  ) {
    f(
      "workflows/dependabot",
      ".github/dependabot.yml",
      "no `github-actions` update entry, so the SHA pins never move",
    );
  }

  const ref = referenceCi();
  const refPins = new Map<string, string>();
  for (const line of readFileSync(REFERENCE, "utf8").split("\n")) {
    const m = PINNED.exec(line);
    if (m) {
      refPins.set(m[1]!, m[2]!);
    }
  }

  for (const name of files) {
    const where = `.github/workflows/${name}`;
    const text = readFileSync(join(dir, name), "utf8");
    const wf: any = Bun.YAML.parse(text);

    // Pins are read from the text: the version comment is not in the parsed YAML.
    text.split("\n").forEach((line, i) => {
      const u = USES.exec(line);
      if (!u || u[1]!.startsWith("./")) {
        return;
      }
      const p = PINNED.exec(line);
      if (!p) {
        f(
          "workflows/actions-pinned",
          `${where}:${i + 1}`,
          `\`${u[1]}\` is not pinned to a commit SHA with a \`# v…\` comment`,
        );
      } else if (refPins.has(p[1]!) && refPins.get(p[1]!) !== p[2]) {
        f(
          "workflows/reference-pins",
          `${where}:${i + 1}`,
          `\`${p[1]}\` is at ${p[2]!.slice(0, 7)}, the reference at ${refPins.get(p[1]!)!.slice(0, 7)}`,
        );
      }
    });

    if (wf.permissions === undefined) {
      f("workflows/hygiene", where, "no top-level `permissions`");
    }
    if (wf.concurrency === undefined && wf.on?.workflow_call === undefined) {
      f("workflows/hygiene", where, "no `concurrency` group");
    }
    for (const [job, j] of Object.entries<any>(wf.jobs ?? {})) {
      if (j.uses === undefined && j["timeout-minutes"] === undefined) {
        f("workflows/hygiene", where, `job \`${job}\` has no \`timeout-minutes\``);
      }
      for (const s of j.steps ?? []) {
        if (
          typeof s.uses === "string" &&
          s.uses.startsWith("oven-sh/setup-bun") &&
          s.with?.["bun-version"] !== undefined
        ) {
          f(
            "workflows/bun-from-package-manager",
            where,
            `job \`${job}\` sets \`bun-version\`; setup-bun reads \`packageManager\``,
          );
        }
      }
    }
    for (const { job, line } of runLines(wf)) {
      for (const cmd of parseScript(line)) {
        const [bin, sub] = cmd.argv;
        if (bin === "bunx" || (bin === "bun" && sub === "x")) {
          f("workflows/scripts-only", where, `job \`${job}\`: \`${cmd.raw}\`; call a script`);
        } else if (bin === "bun" && sub === "install" && !cmd.argv.includes("--frozen-lockfile")) {
          f(
            "workflows/scripts-only",
            where,
            `job \`${job}\`: \`${cmd.raw}\` without \`--frozen-lockfile\``,
          );
        } else if (bin === "bun" && sub !== "install" && !asBunRun(cmd)) {
          f(
            "workflows/scripts-only",
            where,
            `job \`${job}\`: \`${cmd.raw}\` is inline; make it a script`,
          );
        }
        if (
          bin === "bun" &&
          (sub === "install" || sub === "i") &&
          cmd.argv.includes("--ignore-scripts")
        ) {
          f(
            "workflows/scripts-only",
            where,
            `job \`${job}\`: \`--ignore-scripts\` skips the Effect patch`,
          );
        }
      }
    }

    if (name === "ci.yml") {
      const got = stripRef(normalizeCi(wf, repo));
      const want = stripRef(structuredClone(ref));
      const branches = repo.config.ci?.branches;
      if (branches !== undefined) {
        want.on = { push: { branches }, pull_request: { branches } };
      }
      const gotCode = new Set(takeCode(got));
      const wantCode = takeCode(want);
      for (const p of wantCode.filter((x) => !gotCode.has(x))) {
        f(
          "workflows/ci-reference",
          where,
          `the \`code\` filter lacks "${p}"; declare it in \`ci.ignoreRemove\` if intended`,
        );
      }
      for (const p of [...gotCode].filter((x) => !wantCode.includes(x))) {
        f(
          "workflows/ci-reference",
          where,
          `the \`code\` filter has "${p}"; declare it in \`ci.ignoreAdd\` if intended`,
        );
      }
      for (const d of diffPaths(want, got)) {
        f("workflows/ci-reference", where, d);
      }
    }

    const tags = wf.on?.push?.tags;
    if (
      (tags !== undefined || RELEASE_NAME.test(name) || publishes(wf)) &&
      JSON.stringify(wf.on) !== JSON.stringify({ push: { tags: ["v*"] } })
    ) {
      f(
        "workflows/release-trigger",
        where,
        `triggers on \`${JSON.stringify(wf.on)}\`; a release workflow runs on \`push: tags: ["v*"]\` only`,
      );
    }
    if (tags !== undefined) {
      out.push(...releaseRules(repo, where, wf));
    }
  }
  return out;
};

const releaseRules = (repo: Repo, where: string, wf: any): Finding[] => {
  const out: Finding[] = [];
  const lines = runLines(wf);
  const runs = lines.flatMap(({ job, line }) =>
    parseScript(line).map((cmd) => ({ job, cmd, run: asBunRun(cmd) })),
  );
  if (!runs.some((r) => r.run?.script === "check")) {
    out.push({
      rule: "workflows/release-check",
      where,
      message: "no job runs `bun run check` before releasing",
    });
  }
  if (!lines.some(({ line }) => line.includes("GITHUB_REF_NAME#v"))) {
    out.push({
      rule: "workflows/release-version",
      where,
      message: "no step checks the tag against the package version",
    });
  }
  const branch = repo.config.release?.branch;
  if (branch !== undefined) {
    // `git merge-base --is-ancestor <commit> origin/<branch>`, the commit usually HEAD.
    const checks = lines.filter(({ line }) => {
      const w = line.replaceAll(/["']/g, "").split(/[\s;]+/);
      const i = w.indexOf("merge-base");
      return w[i - 1] === "git" && w[i + 1] === "--is-ancestor" && w[i + 3] === `origin/${branch}`;
    });
    // A checkout of a tag fetches only the tag; `fetch-depth: 0` also fetches every branch.
    const fullHistory = (job: string) =>
      (wf.jobs[job].steps ?? []).some(
        (s: any) =>
          typeof s.uses === "string" &&
          s.uses.startsWith("actions/checkout") &&
          String(s.with?.["fetch-depth"]) === "0",
      );
    if (checks.length === 0) {
      out.push({
        rule: "workflows/release-branch",
        where,
        message: `no step checks that the tag's commit is on \`${branch}\` (\`git merge-base --is-ancestor HEAD origin/${branch}\`)`,
      });
    } else if (!checks.some(({ job }) => fullHistory(job))) {
      out.push({
        rule: "workflows/release-branch",
        where,
        message: `job \`${checks[0]!.job}\` checks the tag against \`origin/${branch}\` but does not check out with \`fetch-depth: 0\`, so the branch is missing`,
      });
    }
  }
  const builds = runs.filter((r) => r.run?.script.startsWith("build:"));
  if (builds.length === 0) {
    out.push({
      rule: "workflows/release-build",
      where,
      message: "no step calls a `build:<target>` script",
    });
  }
  for (const b of builds) {
    const pkg = repo.pkgAt(b.run!.cwd ?? ".");
    const job = wf.jobs[b.job];
    const targets: string[] = (job?.strategy?.matrix?.include ?? [])
      .map((m: any) => m.target)
      .filter(Boolean);
    const names = b.run!.script.includes("${{ matrix.target }}")
      ? targets.map((t) => b.run!.script.replace("${{ matrix.target }}", t))
      : [b.run!.script];
    for (const n of names) {
      if (pkg?.scripts[n] === undefined) {
        out.push({
          rule: "workflows/release-build",
          where,
          message: `calls \`${n}\`, which ${pkg?.dir ?? b.run!.cwd} does not define`,
        });
      }
    }
  }
  return out;
};
