import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig([
  ...tseslint.configs.recommended,
  // Better Auth stays behind src/accounts, so sign-in rules live in one place.
  {
    files: ["src/**/*.ts"],
    ignores: ["src/accounts/**", "**/*.test.ts"],
    rules: {
      "no-restricted-imports": ["error", { patterns: ["better-auth", "better-auth/*", "@better-auth/*"] }],
    },
  },
  globalIgnores(["src/database/generated/**"]),
]);
