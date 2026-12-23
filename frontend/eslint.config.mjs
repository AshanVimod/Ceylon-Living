import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// The structure rules of docs/architecture.md, checked by `npm run lint`.
const noMocks = {
  group: ["@/mocks/*", "**/mocks/*"],
  message: "Only src/services may read the sample data. Add a function there and call it instead.",
};
const noBackend = {
  group: ["@ceyliving/backend", "@ceyliving/backend/*"],
  message: "Only src/services may use the backend. Add a function there and call it instead.",
};
const noFeatures = {
  group: ["@/features/*", "**/features/*"],
  message: "Shared code must not depend on one feature. Move the shared part to components/ or lib/.",
};
const restrict = (...patterns) => ({ "no-restricted-imports": ["error", { patterns }] });

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  { files: ["src/app/**", "src/features/**"], ignores: ["**/*.test.*"], rules: restrict(noMocks, noBackend) },
  {
    files: ["src/components/**", "src/lib/**"],
    ignores: ["**/*.test.*"],
    rules: restrict(noMocks, noBackend, noFeatures),
  },
  { files: ["src/services/**", "src/mocks/**"], ignores: ["**/*.test.*"], rules: restrict(noFeatures) },
  // A <form> with neither `action` nor `method` puts everything typed in the address bar before JavaScript loads.
  {
    files: ["src/**/*.tsx"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "JSXOpeningElement[name.name='form']:not(:has(JSXAttribute[name.name='action'])):not(:has(JSXAttribute[name.name='method']))",
          message:
            'Give every <form> an `action` (a server action) or a `method` ("post", or "get" only for search forms).',
        },
      ],
    },
  },
  globalIgnores([".next/**", "next-env.d.ts"]),
]);
