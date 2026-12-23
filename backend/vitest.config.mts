import { defineConfig } from "vitest/config";

// The tests use a database of their own in the local PostgreSQL (`npm run setup`), one file after the other.
export default defineConfig({
  test: { globalSetup: "./test/create-database.ts", include: ["src/**/*.test.ts"], fileParallelism: false },
});
