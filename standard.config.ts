import { defineStandard } from "./src/config.ts";

export default defineStandard({
  exceptions: [
    {
      rule: "workflows/release-build",
      where: ".github/workflows/release.yml",
      why: "The package ships its TypeScript source to npm; there is nothing to build.",
    },
  ],
});
