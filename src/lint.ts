import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import type { Finding } from "./finding.ts";
import type { Repo } from "./repo.ts";

const PRESET = "@cloudflare/oxlint-config";
/** The anti-slop rules the preset does not carry, as this package publishes them. */
const ANTI_SLOP = "@jfalava/ts-standard/oxlint";
/** Where repos vendored those rules before this package published them. */
const VENDORED = "tools/oxlint/anti-slop";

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
    if (!text.includes(`"${ANTI_SLOP}"`) && !text.includes(`'${ANTI_SLOP}'`)) {
      f("lint/anti-slop", "oxlint.config.ts", `does not load the \`${ANTI_SLOP}\` plugin`);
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

  if (existsSync(join(repo.root, VENDORED))) {
    f(
      "lint/anti-slop",
      VENDORED,
      `a vendored copy; load \`${ANTI_SLOP}\` (and \`${ANTI_SLOP}/effect\`) and delete it`,
    );
  }
  return out;
};
