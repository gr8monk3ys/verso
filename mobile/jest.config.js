const preset = require("jest-expo/jest-preset");

/**
 * The screens, drawn in Node by the app's own router, over real SQLite and
 * against a real Verso server at EXPO_PUBLIC_API_URL (`npm run test:screens`).
 * `npm test` covers what needs neither React Native nor a server.
 */
module.exports = {
  ...preset,
  roots: ["<rootDir>/screens-test"],
  testTimeout: 60_000,
  // The web app's rules that the phone shares are outside this folder: some
  // are .mjs files, and they find Babel's helpers here.
  moduleNameMapper: { ...preset.moduleNameMapper, "^@babel/runtime/(.*)$": "<rootDir>/node_modules/@babel/runtime/$1" },
  transform: { ...preset.transform, "\\.mjs$": preset.transform["\\.[jt]sx?$"] },
  setupFilesAfterEnv: ["<rootDir>/screens-test/setup.ts"],
};
