import type { OxlintOverride } from "vite-plus/lint";

// This package lists `react`, so the root `vite.config.ts` applies this to `web/**`. An override's
// `plugins` add to the root's.
export const react = {
  plugins: ["react"],
  rules: {
    // Off in the root: oxlint's version reads only React's `htmlFor`.
    "jsx-a11y/label-has-associated-control": "error",
  },
} satisfies Omit<OxlintOverride, "files">;
