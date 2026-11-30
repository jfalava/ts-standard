import { defineConfig } from "oxlint";

import { antiSlopEffect, base } from "../oxlint.config.ts";

// This package lists `effect`, so it adds the Effect plugin to the root base.
export default defineConfig({
  ...base,
  jsPlugins: [...(base.jsPlugins ?? []), antiSlopEffect.jsPlugin],
  rules: { ...base.rules, ...antiSlopEffect.rules },
});
