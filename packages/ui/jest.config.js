const path = require("node:path");

const native = require("@react-native/jest-preset/jest-preset");

// The preset may resolve another copy of React Native, with another React.
const reactNative = path.dirname(require.resolve("react-native/package.json"));

process.env.TZ = "Asia/Seoul";

const WEB_TEST = "\\.web\\.test\\.tsx?$";
const NODE_TESTS = ["<rootDir>/src/styled/", "<rootDir>/src/babel.test.ts"];

const shared = {
  clearMocks: true,
  transformIgnorePatterns: [
    "node_modules/(?!(\\.bun|(jest-)?react-native|@react-native|@crosstive|@shopify|crosstive)[+@/-]?)",
  ],
};

/** @type {import("jest").Config} */
module.exports = {
  projects: [
    {
      ...shared,
      ...native,
      displayName: "native",
      moduleNameMapper: {
        "^react-native/react-private-interface$": `${reactNative}/src/react-private-interface.js`,
        "^react-native/setup-env$": `${reactNative}/src/setup-env.js`,
        "^react-native($|/.*)": `${reactNative}/$1`,
      },
      resolver: "react-native-reanimated/jest/resolver",
      transformIgnorePatterns: shared.transformIgnorePatterns,
      setupFiles: [
        ...(native.setupFiles ?? []),
        "react-native-gesture-handler/jestSetup",
      ],
      setupFilesAfterEnv: ["<rootDir>/test/setup.ts"],
      testMatch: ["<rootDir>/src/**/*.test.ts?(x)"],
      testPathIgnorePatterns: ["/node_modules/", WEB_TEST, ...NODE_TESTS],
    },
    {
      ...shared,
      displayName: "web",
      testEnvironment: "jsdom",
      moduleFileExtensions: [
        "web.tsx",
        "web.ts",
        "web.js",
        "tsx",
        "ts",
        "js",
        "json",
      ],
      moduleNameMapper: {
        "^react-native$": require.resolve("react-native-web"),
        // The hooks of `crosstive` are in another package, with its own React.
        "^react$": require.resolve("react"),
      },
      setupFiles: ["<rootDir>/test/setup.web.ts"],
      testMatch: ["<rootDir>/src/**/*.web.test.ts?(x)"],
    },
    {
      ...shared,
      displayName: "styles",
      setupFilesAfterEnv: ["<rootDir>/src/styled/__tests__/setup.ts"],
      testEnvironment: "node",
      testMatch: [
        "<rootDir>/src/styled/__tests__/*.test.tsx",
        "<rootDir>/src/babel.test.ts",
        "<rootDir>/test/*.test.ts",
      ],
    },
  ],
};
