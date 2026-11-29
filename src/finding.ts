/** One way a repo differs from the standard. Severity comes from the rule (`severityOf`). */
export interface Finding {
  readonly rule: string;
  /** Package directory or repo-relative file. */
  readonly where: string;
  readonly script?: string | undefined;
  readonly message: string;
}
