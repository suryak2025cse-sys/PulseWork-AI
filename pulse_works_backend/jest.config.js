export default {
  testEnvironment: "node",
  transform: {},
  testMatch: ["**/src/**/*.test.js", "**/tests/**/*.test.js"],
  collectCoverageFrom: [
    "src/**/*.js",
    "!src/server.js",
    "!src/seedAdmin.js",
    "!src/**/*.test.js",
  ],
  coverageDirectory: "coverage",
  coverageReporters: ["text", "lcov", "json-summary"],
  clearMocks: true,
  restoreMocks: true,
};
