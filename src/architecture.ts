import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { Finding } from "./finding.ts";
import { expandWorkspaceGlobs } from "./repo.ts";
import type { Repo } from "./repo.ts";

const DOC = "ARCHITECTURE.md";
/** Above this, the map is turning into a manual; `architecture/size` warns. */
const MAX_LINES = 300;
/** First segments of `type/subtype` media types, which read like paths. */
const MEDIA_TYPES = new Set([
  "application",
  "audio",
  "font",
  "image",
  "multipart",
  "text",
  "video",
]);
const DEP_FIELDS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];

/** Inline code spans outside fenced blocks, with their 1-based line numbers. */
const codeSpans = (text: string): { line: number; span: string }[] => {
  const out: { line: number; span: string }[] = [];
  let fence: string | undefined;
  text.split("\n").forEach((raw, i) => {
    const marker = /^\s*(`{3,}|~{3,})/.exec(raw)?.[1];
    if (marker !== undefined && (fence === undefined || marker.startsWith(fence))) {
      fence = fence === undefined ? marker : undefined;
      return;
    }
    if (fence !== undefined) {
      return;
    }
    for (const m of raw.matchAll(/`([^`]+)`/g)) {
      out.push({ line: i + 1, span: m[1]!.trim().replace(/^\.\//, "") });
    }
  });
  return out;
};

/** The repo path a span names, or undefined when it is not a repo-relative path. */
const pathOf = (span: string, deps: ReadonlySet<string>): string | undefined => {
  if (!span.includes("/") || /[\s<>${}()=,;'"]|:\/\//.test(span) || /^([@/~-]|\.\.)/.test(span)) {
    return undefined;
  }
  // `effect/Schema` is an import, `text/html` a media type, `clanka.jfa.dev/admin` a URL.
  const first = span.split("/")[0]!;
  if (MEDIA_TYPES.has(first) || deps.has(first) || /^[^.]+\./.test(first)) {
    return undefined;
  }
  // `src/x.ts:42` and `src/x.ts#L42` name a line; `crates/*` names the directory before the glob.
  const path = span.replace(/(:\d+)+$|#.*$/, "");
  const glob = path.search(/[*?[]/);
  return glob < 0 ? path : path.slice(0, path.lastIndexOf("/", glob) + 1);
};

/** Workspace packages: Bun workspaces plus Cargo `[workspace] members`, minus `exclude`. */
const packageDirs = (repo: Repo): string[] => {
  const cargoPath = join(repo.root, "Cargo.toml");
  const cargo: any = existsSync(cargoPath)
    ? Bun.TOML.parse(readFileSync(cargoPath, "utf8"))
    : undefined;
  const excluded = new Set<string>(cargo?.workspace?.exclude ?? []);
  const crates = expandWorkspaceGlobs(repo.root, cargo?.workspace?.members ?? [], "Cargo.toml");
  return [...repo.workspaces.map((p) => p.dir), ...crates.filter((d) => !excluded.has(d))].filter(
    (d) => d !== ".",
  );
};

/** Checks the root `ARCHITECTURE.md`, when the repo has one. */
export const architectureRules = (repo: Repo): Finding[] => {
  const path = join(repo.root, DOC);
  if (!existsSync(path)) {
    return [];
  }
  const out: Finding[] = [];
  const f = (rule: string, where: string, message: string) => out.push({ rule, where, message });
  const text = readFileSync(path, "utf8");

  const agentsPath = join(repo.root, "AGENTS.md");
  if (!existsSync(agentsPath)) {
    f(
      "architecture/agents-md",
      "AGENTS.md",
      `no \`AGENTS.md\` tells agents to keep \`${DOC}\` current`,
    );
  } else if (!readFileSync(agentsPath, "utf8").includes(DOC)) {
    f(
      "architecture/agents-md",
      "AGENTS.md",
      `does not mention \`${DOC}\`, so agents never update it`,
    );
  }

  const deps = new Set(
    [repo.rootPkg, ...repo.workspaces].flatMap((p) =>
      DEP_FIELDS.flatMap((field) => Object.keys(p.json[field] ?? {})),
    ),
  );
  const spans = codeSpans(text);
  for (const { line, span } of spans) {
    const target = pathOf(span, deps);
    if (target !== undefined && !existsSync(join(repo.root, target))) {
      f("architecture/paths", `${DOC}:${line}`, `\`${span}\` does not exist from the repo root`);
    }
  }

  const named = spans.map(({ span }) => span.replace(/\/$/, ""));
  for (const dir of packageDirs(repo)) {
    if (!named.some((s) => s === dir || s.startsWith(`${dir}/`))) {
      f("architecture/packages", dir, `the package \`${dir}\` is not in \`${DOC}\``);
    }
  }

  const lines = text.trimEnd().split("\n").length;
  if (lines > MAX_LINES) {
    f(
      "architecture/size",
      DOC,
      `${lines} lines, over ${MAX_LINES}; keep the map, move the rest out`,
    );
  }
  return out;
};
