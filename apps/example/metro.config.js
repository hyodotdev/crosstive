const path = require("path");
const { getDefaultConfig, mergeConfig } = require("@react-native/metro-config");

const repoRoot = path.resolve(__dirname, "../..");
const entry = path.join(__dirname, "index.js");
// The repository has its own React Native, which is not react-native-tvos.
const shared = /^(react|react-native)(\/|$)/;

/**
 * The runtime and the modules are symlinks into the repository, so Metro
 * watches their real directories and resolves React and React Native from
 * the app.
 *
 * @type {import('@react-native/metro-config').MetroConfig}
 */
const config = {
  watchFolders: [
    path.join(repoRoot, "packages/core"),
    path.join(repoRoot, "packages/conformance"),
    path.join(repoRoot, "modules"),
    path.join(repoRoot, "specs/module-spec/fixtures"),
  ],
  // Where the web finds its assets: the docs site serves the app in a folder.
  transformer: { publicPath: process.env.EXAMPLE_PUBLIC_PATH ?? "/assets" },
  resolver: {
    nodeModulesPaths: [path.join(__dirname, "node_modules")],
    // One copy of React and React Native in the bundle: the app's.
    resolveRequest(context, name, platform) {
      const origin = shared.test(name)
        ? { ...context, originModulePath: entry }
        : context;
      return context.resolveRequest(origin, name, platform);
    },
  },
};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);
