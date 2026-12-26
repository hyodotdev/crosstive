import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { StorybookConfig } from "@storybook/react-webpack5";
import webpack from "webpack";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const require = createRequire(import.meta.url);

/** The folder of an installed package. */
const packageRoot = (name: string): string => {
  let folder = path.dirname(require.resolve(name));
  while (!fs.existsSync(path.join(folder, "package.json"))) {
    folder = path.dirname(folder);
  }
  return folder;
};

const examples = path.join(root, "examples");
const exampleSources = (): Record<string, string> =>
  Object.fromEntries(
    fs
      .readdirSync(examples)
      .map((file) => [
        path.basename(file, ".tsx"),
        fs.readFileSync(path.join(examples, file), "utf8"),
      ]),
  );

/** Published as source or with class properties, which webpack cannot parse. */
const TRANSPILED = [
  "react-native-gesture-handler",
  "react-native-reanimated",
  "react-native-svg",
  "react-native-worklets",
  "@shopify/flash-list",
];

const config: StorybookConfig = {
  stories: ["../stories/*.stories.tsx"],
  storySorts: [
    {
      order: [
        "Foundations",
        ["Colors", "Typography"],
        "Actions",
        "Inputs",
        "Charts",
        "Feedback",
        "Display",
        "Media",
      ],
    },
  ],
  addons: [
    "@storybook/addon-docs",
    "@storybook/addon-a11y",
    "@storybook/addon-react-native-web",
    "@storybook/addon-webpack5-compiler-babel",
  ],
  framework: { name: "@storybook/react-webpack5", options: {} },
  docs: { defaultName: "Docs" },
  core: { disableTelemetry: true },
  features: { sidebarOnboardingChecklist: false },

  webpackFinal: async (config, { configType }) => {
    // The site serves the build, and nobody debugs it there.
    if (configType === "PRODUCTION") config.devtool = false;
    config.resolve ??= {};
    config.resolve.alias = {
      ...config.resolve.alias,
      // These are this package's, and others import them too.
      "@babel/runtime": packageRoot("@babel/runtime/package.json"),
      "react-native$": packageRoot("react-native-web"),
      // The module is Rust, which only a build of an app adds.
      "@crosstive/haptics$": path.resolve(here, "haptics.ts"),
      // react-native-web still calls `findDOMNode`, which React 19 removed.
      "react-dom$": path.resolve(here, "react-dom-shim.js"),
      // react-native-svg asks for the registry that React Native 0.88 dropped.
      "@react-native/assets-registry/registry": path.join(
        packageRoot("react-native-web"),
        "dist/modules/AssetRegistry",
      ),
    };
    config.plugins ??= [];
    config.plugins.push(
      // The async functions that React Native's Babel preset writes use it.
      new webpack.ProvidePlugin({ regeneratorRuntime: "regenerator-runtime" }),
      // A component page prints the example that its `Usage` story draws.
      new webpack.DefinePlugin({
        __UI_EXAMPLES__: webpack.DefinePlugin.runtimeValue(
          () => JSON.stringify(exampleSources()),
          { contextDependencies: [examples] },
        ),
      }),
    );
    config.module ??= {};
    config.module.rules ??= [];
    config.module.rules.push({
      test: /\.(js|jsx|ts|tsx)$/,
      include: TRANSPILED.map(packageRoot),
      use: {
        loader: require.resolve("babel-loader"),
        options: {
          babelrc: false,
          configFile: false,
          presets: [
            ["@babel/preset-env", { modules: false }],
            ["@babel/preset-react", { runtime: "automatic" }],
            "@babel/preset-typescript",
          ],
          plugins: [
            "babel-plugin-react-native-web",
            "react-native-worklets/plugin",
          ],
        },
      },
    });
    return config;
  },
};

export default config;
