import { defineStandard } from "./src/config.ts";

export default defineStandard({
  exceptions: [
    {
      rule: "lint/anti-slop",
      where: ".:anti-slop",
      why: "This package publishes the anti-slop plugin and lints with its source in oxlint/.",
    },
  ],
});
