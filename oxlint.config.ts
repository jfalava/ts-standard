import { recommended } from "@effect/tsgo/oxlint-presets";
import { defineConfig } from "oxlint";

// Type-aware linting over the built-in plugins and the @effect/tsgo recommended preset.
// `bun run lint` also passes `--type-aware --type-check`.
export default defineConfig({
  plugins: [...(recommended.plugins ?? []), "typescript", "unicorn", "oxc", "import"],
  categories: { correctness: "error" },
  env: { builtin: true },
  // Fixtures are copies of other repos' files, read as data.
  ignorePatterns: ["test/fixtures/**"],
  rules: {
    ...recommended.rules,
    "typescript/no-floating-promises": "error",
    "import/no-duplicates": "error",
  },
  options: {
    typeAware: true,
    typeCheck: true,
  },
});
