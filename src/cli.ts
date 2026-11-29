#!/usr/bin/env bun
// `ts-standard [dir] [--config file] [--json]`: read-only. Exits 1 when an error is left after the
// repo's exceptions, including an exception that matches nothing. Warnings print and pass.
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

import { check } from "./check.ts";
import type { StandardConfig } from "./config.ts";
import type { Finding } from "./finding.ts";

const args = process.argv.slice(2);
const configIdx = args.indexOf("--config");
const dirArg = args.find((a, i) => !a.startsWith("--") && (configIdx < 0 || i !== configIdx + 1));
const root = resolve(dirArg ?? ".");
const configArg = configIdx >= 0 ? args[configIdx + 1] : undefined;
const configPath = configArg === undefined ? join(root, "standard.config.ts") : resolve(configArg);
const config: StandardConfig = existsSync(configPath) ? (await import(configPath)).default : {};

const result = check(root, config);

const line = (level: string, f: Finding) =>
  `${level} ${f.rule}  ${f.where}${f.script === undefined ? "" : ` [${f.script}]`}  ${f.message}`;

if (args.includes("--json")) {
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
} else {
  const out = [
    ...result.errors.map((f) => line("error", f)),
    ...result.warnings.map((f) => line("warn ", f)),
    `${result.repo}: ${result.errors.length} error(s), ${result.warnings.length} warning(s), ${result.excepted} excepted`,
  ];
  process.stdout.write(`${out.join("\n")}\n`);
}
process.exit(result.errors.length > 0 ? 1 : 0);
