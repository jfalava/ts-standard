import { defineStandard } from "./src/config.ts";

export default defineStandard({
  exceptions: [
    {
      rule: "lint/anti-slop-remainder",
      why: "This package ships the remainder every repo vendors, in reference/anti-slop, and lints with it.",
    },
    {
      rule: "workflows/release-build",
      where: ".github/workflows/release.yml",
      why: "The package ships its TypeScript source to npm; there is nothing to build.",
    },
  ],
});
