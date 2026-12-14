import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

// Only what tsc cannot do: a promise nobody awaits is a write that may never
// happen, and a page that sends a visitor to sign in without saying where from
// strands them on the feed afterwards.
export default defineConfig({
  files: ["src/**/*.{ts,tsx,mjs}", "e2e/**/*.ts", "playwright.config.ts"],
  plugins: { "@typescript-eslint": tseslint.plugin },
  languageOptions: {
    parser: tseslint.parser,
    parserOptions: { projectService: true },
  },
  rules: {
    "@typescript-eslint/no-floating-promises": "error",
    "@typescript-eslint/no-misused-promises": "error",
    "no-restricted-syntax": [
      "error",
      {
        selector:
          "CallExpression[callee.name='redirect'] > :matches(Literal[value=/^\\/sign-in/], TemplateLiteral[quasis.0.value.raw=/^\\/sign-in/])",
        message:
          "Call requireUser(path) from @/lib/auth/session instead: it sends a signed-out visitor to sign in and back to `path`.",
      },
    ],
  },
});
