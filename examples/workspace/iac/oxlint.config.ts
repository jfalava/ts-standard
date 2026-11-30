import { defineConfig } from "oxlint";

import { base } from "../oxlint.config.ts";

// This package does not list `effect`, so it takes the root base as it is, without the Effect
// plugin.
export default defineConfig({ ...base });
