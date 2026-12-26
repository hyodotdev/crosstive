const path = require("path");
const { getDefaultConfig, mergeConfig } = require("@react-native/metro-config");

const repoRoot = path.resolve(__dirname, "../..");
const entry = path.join(__dirname, "index.js");
const storybook = process.env.STORYBOOK === "1";
const linked = [
  path.join(repoRoot, "packages/core"),
  path.join(repoRoot, "packages/ui"),
  path.join(repoRoot, "modules/haptics"),
];

/**
 * The packages are symlinks into the repository, so Metro watches their real
 * directories, and what they import comes from the app: a second copy of React
 * Native or Reanimated from the repository's own node_modules would not match
 * the native code.
 *
 * @type {import('@react-native/metro-config').MetroConfig}
 */
const config = {
  watchFolders: linked,
  transformer: {
    // Where the web finds its assets: the docs site serves the app in a folder.
    publicPath: process.env.EXAMPLE_PUBLIC_PATH ?? "/assets",
    unstable_allowRequireContext: true,
  },
  resolver: {
    nodeModulesPaths: [path.join(__dirname, "node_modules")],
    resolveRequest(context, name, platform) {
      const fromPackage = linked.some((directory) =>
        context.originModulePath.startsWith(directory + path.sep),
      );
      // `bun run storybook` opens the stories in place of the examples.
      if (storybook && name === "./App" && context.originModulePath === entry) {
        return context.resolveRequest(context, "./.ondevice/index", platform);
      }
      const origin =
        fromPackage && !name.startsWith(".") && !path.isAbsolute(name)
          ? { ...context, originModulePath: entry }
          : context;
      return context.resolveRequest(origin, name, platform);
    },
  },
};

const merged = mergeConfig(getDefaultConfig(__dirname), config);

if (storybook) {
  process.env.STORYBOOK_DISABLE_TELEMETRY ??= "1";
  const {
    withStorybook,
  } = require("@storybook/react-native/metro/withStorybook");
  module.exports = withStorybook(merged, {
    configPath: path.join(__dirname, ".ondevice"),
  });
} else {
  module.exports = merged;
}
