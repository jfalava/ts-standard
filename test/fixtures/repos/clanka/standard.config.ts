// The config clanka would add, from its README's "Exceptions to the scripts standard" and "CI and deploys".
export default {
  toolchains: { docs: "astro" },
  ci: {
    ignoreAdd: ["docs/AGENT.md", "LICENSES/**", "REUSE.toml"],
    filters: ["rust"],
    jobs: ["advisories", "rust"],
    env: ["CARGO_TERM_COLOR"],
  },
  exceptions: [
    {
      rule: "scripts/check-runs-own-checks",
      where: "docs",
      script: "licenses:check",
      why: "Needs cargo and the network, which Workers Builds lacks.",
    },
    {
      rule: "workflows/release-check",
      where: ".github/workflows/release.yml",
      why: "release.yml is Rust only; cargo is its own task runner.",
    },
    {
      rule: "workflows/release-build",
      where: ".github/workflows/release.yml",
      why: "release.yml is Rust only; cargo is its own task runner.",
    },
  ],
};
