// The config manifold would add, from its README's "Exceptions to the scripts standard" and "CI and releases".
export default {
  toolchains: { docs: "astro" },
  ci: { ignoreRemove: ["**/README.md", ".github/dependabot.yml"] },
  exceptions: [
    {
      rule: "scripts/no-root-shortcuts",
      where: ".",
      script: "manifold",
      why: "`bun run manifold` is how the docs tell people to run the CLI from source.",
    },
    {
      rule: "tsconfig/no-emit",
      where: "tsconfig.base.json",
      why: "`build:types` emits the declarations the project references read; each package sets `noEmit`.",
    },
  ],
};
