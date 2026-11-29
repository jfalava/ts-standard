import { defineStandard } from "./src/config.ts";

export default defineStandard({
  exceptions: [
    {
      rule: "lint/anti-slop",
      where: "oxlint.config.ts",
      why: "This package publishes the anti-slop plugins and lints with their source in oxlint/.",
    },
  ],
});
