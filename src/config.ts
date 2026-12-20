// The public entry point: what a repo's `standard.config.ts` imports. It has no imports of its
// own, so a consumer's typecheck reads only this file, whatever its tsconfig flags are.

/** Which column of the standard's script table a package follows. */
export type Toolchain = "oxc" | "astro" | "pulumi" | "vite-plus";

/** A documented exception. It must match a finding, or it is reported as stale. */
export interface Exception {
  /** Rule id, such as "scripts/check-runs-own-checks". */
  readonly rule: string;
  /** Package directory ("." for the root) or repo-relative file. Omit to match anywhere. */
  readonly where?: string;
  /** Script name, for script rules. Omit to match every script. */
  readonly script?: string;
  /** Why the repo differs. Keep it in step with the exceptions table in the repo's root `STANDARD.md`. */
  readonly why: string;
}

export interface StandardConfig {
  /** Public repos gate on `ci.yml`; private ones gate on Workers Builds and have none. Default "public". */
  readonly visibility?: "public" | "private";
  /**
   * Package directory to toolchain. Packages not listed are "vite-plus" in a repo where a script
   * runs `vp lint` or `vp check`, and "oxc" elsewhere.
   */
  readonly toolchains?: Readonly<Record<string, Toolchain>>;
  /** What this repo's `ci.yml` adds to the reference. */
  readonly ci?: {
    /** Extra negations in the `code` filter, without the leading "!". */
    readonly ignoreAdd?: readonly string[];
    /** Standard negations this repo counts as code, without the leading "!". */
    readonly ignoreRemove?: readonly string[];
    /** Extra filters in the `changes` step, beside `code`. */
    readonly filters?: readonly string[];
    /** Extra jobs beside `changes` and `check`. */
    readonly jobs?: readonly string[];
    /** Extra top-level `env` keys. */
    readonly env?: readonly string[];
    /**
     * The only branches CI runs on: pushes to them and pull requests into them, such as
     * ["main", "stable"]. Omit to run on every push and pull request, as the reference does.
     */
    readonly branches?: readonly string[];
  };
  /** How this repo releases. */
  readonly release?: {
    /** The branch a release tag's commit must be on, such as "stable". Omit to tag any commit. */
    readonly branch?: string;
  };
  readonly exceptions?: readonly Exception[];
}

/** Identity function that types a `standard.config.ts`. */
export const defineStandard = (config: StandardConfig): StandardConfig => config;
