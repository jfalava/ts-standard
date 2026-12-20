import { fileURLToPath } from "node:url";

import cloudflare from "@cloudflare/oxlint-config";
import { defineConfig } from "vite-plus";
import type { DummyRuleMap, OxlintConfig } from "vite-plus/lint";

import { react } from "./web/lint.ts";

// `vp lint` and `vp check` read only this `lint` block, from every package directory. A package
// that needs its own settings exports them and gets an `overrides` entry here, as `web` does.

// @cloudflare/oxlint-config with its `options` split off, to spread into `lint.options`.
const { options: presetOptions, ...preset } = cloudflare;

// The anti-slop rules the preset does not carry, by absolute path. Effect code needs no oxlint
// preset: the tsconfig's `@effect/language-service` entry makes the type check report
// @effect/tsgo's diagnostics.
const antiSlop = fileURLToPath(import.meta.resolve("@jfalava/ts-standard/oxlint"));

const antiSlopRules: DummyRuleMap = {
  "anti-slop/no-module-mocking": "error",
  "anti-slop/require-safety-comment-for-type-assertion": "error",
};

// @cloudflare/oxlint-config turns on oxlint's `react` plugin, hooks included, for every package.
// Its rules assume React and report Solid and Effect code, so the base leaves it out and the
// `overrides` entry of each package that lists `react` adds it back.
const plugins: NonNullable<OxlintConfig["plugins"]> = [
  ...(preset.plugins ?? []),
  "typescript",
  "unicorn",
  "oxc",
  "import",
];

// Preset rules turned off for good, each with its reason.
const policyRules: DummyRuleMap = {
  // Effect idioms: `import * as Schema`, Data.TaggedError classes checked with instanceof, and
  // generator callbacks declared next to their Effect.gen.
  "import/no-namespace": "off",
  "@nkzw/no-instanceof": "off",
  "unicorn/consistent-function-scoping": "off",
  // It reads only React's `htmlFor` and reports Solid's `<label for>`; `react` turns it on.
  "jsx-a11y/label-has-associated-control": "off",
};

// Rules that fail when first turned on go here as `"<rule>": "off", // <findings>` until each
// finding is fixed or disabled at its line with a reason. The map ends empty.
const pendingRules: DummyRuleMap = {};

export default defineConfig({
  lint: {
    ...preset,
    plugins: plugins.filter(
      (plugin, index) => plugin !== "react" && plugins.indexOf(plugin) === index,
    ),
    jsPlugins: [...(preset.jsPlugins ?? []), { name: "anti-slop", specifier: antiSlop }],
    // The preset turns oxlint's correctness category off.
    categories: { correctness: "error" },
    rules: {
      ...preset.rules,
      ...antiSlopRules,
      ...policyRules,
      ...pendingRules,
    },
    // Without both, `vp check` skips the type check, and with it the Effect diagnostics.
    options: {
      ...presetOptions,
      typeAware: true,
      typeCheck: true,
    },
    overrides: [...(preset.overrides ?? []), { files: ["web/**"], ...react }],
  },
});
