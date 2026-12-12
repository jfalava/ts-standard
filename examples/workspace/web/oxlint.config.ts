import { defineConfig } from "oxlint";

import { base, react } from "../oxlint.config.ts";

// This package lists `react`, so it adds oxlint's React plugin and rules to the root base.
export default defineConfig({
  ...base,
  plugins: [...(base.plugins ?? []), react.plugin],
  rules: { ...base.rules, ...react.rules },
});
