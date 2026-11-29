import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import type { Finding } from "./finding.ts";
import type { Repo } from "./repo.ts";

const PRESET = "@cloudflare/oxlint-config";
const REMAINDER = "tools/oxlint/anti-slop";
/** The anti-slop rules @cloudflare/oxlint-config does not carry, as every repo vendors them. */
const REFERENCE_REMAINDER = join(import.meta.dir, "..", "reference", "anti-slop");
const OXFMT_CONFIGS = ["oxfmt.config.ts", ".oxfmtrc.json", ".oxfmtrc.jsonc"];

const filesUnder = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)))
    .sort();

/** SHA-256 over every file's relative path and bytes, in path order. */
export const treeHash = (dir: string): string => {
  const hash = createHash("sha256");
  for (const file of filesUnder(dir)) {
    hash.update(`${file}\0`);
    hash.update(readFileSync(join(dir, file)));
    hash.update("\0");
  }
  return hash.digest("hex");
};

const ignores = (text: string): boolean =>
  /["'](tools\/\*\*|tools\/oxlint\/anti-slop\/\*\*)["']/.test(text);

export const lintRules = (repo: Repo): Finding[] => {
  const out: Finding[] = [];
  const f = (rule: string, where: string, message: string) => out.push({ rule, where, message });

  const rootConfig = join(repo.root, "oxlint.config.ts");
  if (!existsSync(rootConfig)) {
    f("lint/preset", "oxlint.config.ts", "missing");
  } else {
    const text = readFileSync(rootConfig, "utf8");
    if (!new RegExp(`from\\s+["']${PRESET}["']`).test(text)) {
      f("lint/preset", "oxlint.config.ts", `does not import \`${PRESET}\``);
    }
    // `options` (type-aware, unused directives) is root-only: oxlint rejects it from a config
    // that another config spreads, so it is split off the preset and spread back at the root.
    const split = /const\s*\{\s*options\s*:\s*(\w+)\s*,\s*\.\.\.\s*\w+\s*\}\s*=/.exec(text);
    if (!split) {
      f(
        "lint/preset",
        "oxlint.config.ts",
        "split the preset's root-only `options` off (`const { options: presetOptions, ...preset } = cloudflare`)",
      );
    } else if (!text.includes(`...${split[1]}`)) {
      f("lint/preset", "oxlint.config.ts", `\`${split[1]}\` is never spread into \`options\``);
    }
    if (!/\bcorrectness\s*:/.test(text)) {
      f(
        "lint/preset",
        "oxlint.config.ts",
        "set `categories.correctness`; the preset turns the category off",
      );
    }
    if (!ignores(text)) {
      f(
        "lint/anti-slop-remainder",
        "oxlint.config.ts",
        `\`ignorePatterns\` lacks \`${REMAINDER}\``,
      );
    }
  }
  for (const pkg of [repo.rootPkg, ...repo.workspaces]) {
    const path = join(pkg.abs, "oxlint.config.ts");
    if (existsSync(path) && /\bextends\s*:/.test(readFileSync(path, "utf8"))) {
      f(
        "lint/preset",
        relative(repo.root, path),
        "uses `extends`, which drops env, globals and overrides and lets the preset's rule aliases win; spread the config instead",
      );
    }
  }

  const remainder = join(repo.root, REMAINDER);
  if (!existsSync(remainder)) {
    f("lint/anti-slop-remainder", REMAINDER, "missing");
  } else if (treeHash(remainder) !== treeHash(REFERENCE_REMAINDER)) {
    f(
      "lint/anti-slop-remainder",
      REMAINDER,
      "differs from the remainder every repo shares; copy node_modules/@jfalava/ts-standard/reference/anti-slop",
    );
  }
  const oxfmt = OXFMT_CONFIGS.find((name) => existsSync(join(repo.root, name)));
  if (oxfmt === undefined) {
    f("lint/anti-slop-remainder", ".", "no oxfmt config");
  } else if (!ignores(readFileSync(join(repo.root, oxfmt), "utf8"))) {
    f("lint/anti-slop-remainder", oxfmt, `\`ignorePatterns\` lacks \`${REMAINDER}\``);
  }
  return out;
};
