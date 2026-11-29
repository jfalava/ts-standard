import cloudflare from "@cloudflare/oxlint-config";
import { recommended } from "@effect/tsgo/oxlint-presets";
import { defineConfig } from "oxlint";
import type { DummyRuleMap, OxlintConfig } from "oxlint";

// @cloudflare/oxlint-config is the base. `options` is root-only, so it is added back below.
const { options: presetOptions, ...preset } = cloudflare;

// The anti-slop rules the preset does not carry. This package ships the copy every repo vendors
// in tools/oxlint/anti-slop, so it lints with that copy.
const antiSlop = new URL("./reference/anti-slop/", import.meta.url).pathname;

const plugins: NonNullable<OxlintConfig["plugins"]> = [
  ...(preset.plugins ?? []),
  ...(recommended.plugins ?? []),
  "typescript",
  "unicorn",
  "oxc",
  "import",
];

const antiSlopRules: DummyRuleMap = {
  "anti-slop/no-module-mocking": "error",
  "anti-slop/no-runtime-typeof": "error",
  "anti-slop/no-shape-in-symbol-names": "error",
  "anti-slop/no-unknown-parameters": "error",
  "anti-slop/require-safety-comment-for-type-assertion": "error",
};

// Preset rules turned off for good.
const policyRules: DummyRuleMap = {
  // Off as before the preset; not widened yet.
  "typescript/no-non-null-assertion": "off",
  "typescript/no-unsafe-type-assertion": "off",
  // Taste: `T[]` and `Array<T>` are both fine.
  "typescript/array-type": "off",
};

// @cloudflare/oxlint-config rules that fail today, with their finding counts. Off until each is
// fixed or kept off with a reason, as the preset's migrate-oxlint-config skill describes.
const pendingRules: DummyRuleMap = {
  // The checker reads package.json, tsconfig and workflow files as untyped JSON and YAML.
  "typescript/no-explicit-any": "off", // 29
  "typescript/no-unsafe-argument": "off", // 11
  "typescript/no-unsafe-assignment": "off", // 27
  "typescript/no-unsafe-call": "off", // 15
  "typescript/no-unsafe-member-access": "off", // 78
  "typescript/no-unsafe-return": "off", // 9
  "anti-slop/no-runtime-typeof": "off", // 10
  "anti-slop/require-safety-comment-for-type-assertion": "off", // 6
  "quality/no-unknown-returns": "off", // 1
  "unicorn/consistent-function-scoping": "off", // 1
};

// Type-aware linting over @cloudflare/oxlint-config, the @effect/tsgo recommended preset and the
// anti-slop remainder. `bun run lint` also passes `--type-aware --type-check`.
export default defineConfig({
  ...preset,
  plugins: plugins.filter((plugin, index) => plugins.indexOf(plugin) === index),
  jsPlugins: [...(preset.jsPlugins ?? []), { name: "anti-slop", specifier: `${antiSlop}index.ts` }],
  categories: { correctness: "error" },
  env: { ...preset.env, builtin: true },
  // Fixtures are copies of other repos' files, read as data; the remainder is vendored upstream
  // code, as in every repo's "tools/oxlint/anti-slop/**". The fixtures also carry their repos'
  // oxlint configs, so `bun run lint` passes `--disable-nested-config`.
  ignorePatterns: [...preset.ignorePatterns, "test/fixtures/**", "reference/anti-slop/**"],
  overrides: [
    ...(preset.overrides ?? []),
    {
      // The preset relaxes these in tests; restore the correctness rule that ran there before.
      files: ["**/*.{test,spec,integration,e2e}.{ts,tsx,mts,cts}"],
      rules: { "typescript/unbound-method": "error" },
    },
  ],
  rules: {
    ...preset.rules,
    ...recommended.rules,
    "typescript/no-floating-promises": "error",
    "import/no-duplicates": "error",
    ...antiSlopRules,
    ...policyRules,
    ...pendingRules,
  },
  options: {
    ...presetOptions,
    typeAware: true,
    typeCheck: true,
  },
});
