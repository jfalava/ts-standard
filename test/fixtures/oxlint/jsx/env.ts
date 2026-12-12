declare const AdminEnv: { use: <A>(f: (env: number) => A) => A };

// Effect's `Tag.use`, which the hooks rule reads as React's `use`.
export const run = () => AdminEnv.use((env) => env + 1);
