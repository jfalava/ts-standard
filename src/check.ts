import { architectureRules } from "./architecture.ts";
import type { Exception, StandardConfig } from "./config.ts";
import type { Finding } from "./finding.ts";
import { lintRules } from "./lint.ts";
import { pinRules } from "./pins.ts";
import { loadRepo } from "./repo.ts";
import { scriptRules } from "./scripts.ts";
import { workflowRules } from "./workflows.ts";

export type Severity = "error" | "warn";

/** Rules that print but do not fail. Every other rule is an error. */
const WARN_RULES: ReadonlySet<string> = new Set(["workflows/reference-pins", "architecture/size"]);

export const severityOf = (rule: string): Severity => (WARN_RULES.has(rule) ? "warn" : "error");

export interface Result {
  readonly repo: string;
  /** Findings no exception covers, plus exceptions that cover nothing. */
  readonly errors: readonly Finding[];
  readonly warnings: readonly Finding[];
  /** How many findings an exception covered. */
  readonly excepted: number;
}

/** Its exceptions name one plugin or rule of one package and match it exactly, not by prefix. */
const EXACT_RULES: ReadonlySet<string> = new Set(["lint/anti-slop", "lint/pending"]);

const matches = (e: Exception, f: Finding): boolean =>
  e.rule === f.rule &&
  (EXACT_RULES.has(e.rule)
    ? e.where === f.where
    : e.where === undefined || e.where === f.where || f.where.startsWith(`${e.where}:`)) &&
  (e.script === undefined || e.script === f.script);

/** An exception for an exact rule that names no plugin or rule would excuse a whole package. */
const isBroad = (e: Exception): boolean =>
  EXACT_RULES.has(e.rule) && (e.where === undefined || !e.where.includes(":"));

/** Runs every rule against the repo at `root`. Reads files only. */
export const check = (root: string, config: StandardConfig): Result => {
  const repo = loadRepo(root, config);
  const findings = [
    ...scriptRules(repo),
    ...pinRules(repo),
    ...lintRules(repo),
    ...workflowRules(repo),
    ...architectureRules(repo),
  ];
  const broad: Finding[] = (config.exceptions ?? []).filter(isBroad).map((e) => ({
    rule: "standard/broad-exception",
    where: e.where ?? "*",
    message: `exception for \`${e.rule}\` must name a plugin or rule, as \`<package dir>:<plugin>\` or \`<package dir>:<rule>\``,
  }));
  const exceptions = (config.exceptions ?? []).filter((e) => !isBroad(e));
  const used = new Set<Exception>();
  const open = findings.filter((f) => {
    const e = exceptions.find((x) => matches(x, f));
    if (e) {
      used.add(e);
    }
    return !e;
  });
  const stale: Finding[] = exceptions
    .filter((e) => !used.has(e))
    .map((e) => ({
      rule: "standard/stale-exception",
      where: e.where ?? "*",
      script: e.script,
      message: `exception for \`${e.rule}\` matches nothing; remove it`,
    }));
  return {
    repo: repo.name,
    errors: [...open.filter((f) => severityOf(f.rule) === "error"), ...broad, ...stale],
    warnings: open.filter((f) => severityOf(f.rule) === "warn"),
    excepted: findings.length - open.length,
  };
};
