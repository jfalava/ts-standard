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
  pkgAt(dir: string): Pkg | undefined;
}

export const readJsonc = (path: string): unknown => Bun.JSONC.parse(readFileSync(path, "utf8"));

const loadPkg = (root: string, dir: string, config: StandardConfig): Pkg => {
  const abs = join(root, dir);
  const json = JSON.parse(readFileSync(join(abs, "package.json"), "utf8"));
  return {
    dir,
    abs,
    json,
    scripts: json.scripts ?? {},
    toolchain: config.toolchains?.[dir] ?? "oxc",
  };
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
  const rootPkg = loadPkg(root, ".", config);
  const ws = rootPkg.json.workspaces;
  const patterns: string[] = Array.isArray(ws) ? ws : (ws?.packages ?? []);
  const workspaces = expandWorkspaceGlobs(root, patterns).map((dir) => loadPkg(root, dir, config));
  const all = [rootPkg, ...workspaces];
  return {
    name: basename(root),
    root,
    config,
    rootPkg,
    workspaces,
    isWorkspace: patterns.length > 0,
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
