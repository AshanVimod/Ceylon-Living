import { defineConfig } from "vitest/config";

// The tests use databases of their own in the local PostgreSQL (`npm run setup`).
export default defineConfig({
  test: {
    globalSetup: "./test/create-database.ts",
    include: ["src/**/*.test.ts"],
    maxWorkers: 3,
    testTimeout: 20_000, // password checks are slow on purpose
    hookTimeout: 40_000, // making a database is slow on a busy disk
  },
});
