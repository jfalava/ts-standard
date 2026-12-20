import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";

import type { StandardConfig, Toolchain } from "./config.ts";

export interface Pkg {
  /** Repo-relative directory, "." for the root. */
  readonly dir: string;
  readonly abs: string;
  readonly json: any;
  readonly scripts: Readonly<Record<string, string>>;
  readonly toolchain: Toolchain;
}

export interface Repo {
  readonly name: string;
  readonly root: string;
  readonly config: StandardConfig;
  readonly rootPkg: Pkg;
  /** Workspace packages, excluding the root. Empty for single-package repos. */
  readonly workspaces: readonly Pkg[];
  readonly isWorkspace: boolean;
  /** A script runs `vp lint` or `vp check`, so the repo lints through its root `vite.config.ts`. */
  readonly vitePlus: boolean;
  pkgAt(dir: string): Pkg | undefined;
}

export const readJsonc = (path: string): unknown => Bun.JSONC.parse(readFileSync(path, "utf8"));

/** Whether a script lints with Vite+, which reads the root `vite.config.ts` `lint` block. */
export const runsVitePlusLint = (script: string): boolean =>
  /(?:^|[\s;&|(])vp\s+(?:lint|check)(?:\s|$)/.test(script);

const readPkg = (root: string, dir: string) => {
  const abs = join(root, dir);
  const json = JSON.parse(readFileSync(join(abs, "package.json"), "utf8"));
  return { dir, abs, json, scripts: (json.scripts ?? {}) as Record<string, string> };
};

/** Expands `dir/*` and literal workspace patterns to the directories that hold `manifest`. */
export const expandWorkspaceGlobs = (
  root: string,
  patterns: readonly string[],
  manifest = "package.json",
): string[] => {
  const dirs: string[] = [];
  for (const pattern of patterns) {
    if (pattern.endsWith("/*")) {
      const parent = pattern.slice(0, -2);
      // Sorted: readdir order differs between filesystems, and findings follow this order.
      const entries = readdirSync(join(root, parent), { withFileTypes: true }).toSorted((a, b) =>
        a.name.localeCompare(b.name),
      );
      for (const entry of entries) {
        if (entry.isDirectory() && existsSync(join(root, parent, entry.name, manifest))) {
          dirs.push(`${parent}/${entry.name}`);
        }
      }
    } else if (existsSync(join(root, pattern, manifest))) {
      dirs.push(pattern);
    }
  }
  return dirs;
};

export const loadRepo = (root: string, config: StandardConfig): Repo => {
  const rootRead = readPkg(root, ".");
  const ws = rootRead.json.workspaces;
  const patterns: string[] = Array.isArray(ws) ? ws : (ws?.packages ?? []);
  const read = expandWorkspaceGlobs(root, patterns).map((dir) => readPkg(root, dir));
  const vitePlus = [rootRead, ...read].some((p) => Object.values(p.scripts).some(runsVitePlusLint));
  // In a Vite+ repo, packages the config does not list follow the Vite+ column.
  const fallback: Toolchain = vitePlus ? "vite-plus" : "oxc";
  const withToolchain = (p: ReturnType<typeof readPkg>): Pkg => ({
    ...p,
    toolchain: config.toolchains?.[p.dir] ?? fallback,
  });
  const rootPkg = withToolchain(rootRead);
  const workspaces = read.map(withToolchain);
  const all = [rootPkg, ...workspaces];
  return {
    name: basename(root),
    root,
    config,
    rootPkg,
    workspaces,
    isWorkspace: patterns.length > 0,
    vitePlus,
    pkgAt: (dir) => {
      const d = dir.replace(/^\.\//, "").replace(/\/$/, "") || ".";
      return all.find((p) => p.dir === d);
    },
  };
};

export const catalogs = (repo: Repo): Map<string, Record<string, string>> => {
  const ws = repo.rootPkg.json.workspaces ?? {};
  const out = new Map<string, Record<string, string>>();
  if (ws.catalog) {
    out.set("", ws.catalog);
  }
  for (const [name, entries] of Object.entries(ws.catalogs ?? {})) {
    out.set(name, entries as Record<string, string>);
  }
  return out;
};
