import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

// Only the two rules tsc cannot do: a promise nobody awaits is a write that
// may never happen, and the type checker says nothing about it.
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
  },
});
