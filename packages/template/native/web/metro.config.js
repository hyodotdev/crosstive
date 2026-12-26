// Metro for the web: the app's own config, with `react-native` resolved to
// React Native for Web and `.wasm` and `.txt` files bundled as assets.

const path = require("path");

const app = path.resolve(__dirname, "..");
const base = require(path.join(app, "metro.config.js"));

module.exports = {
  ...base,
  transformer: {
    ...base.transformer,
    assetRegistryPath: "react-native-web/dist/modules/AssetRegistry",
  },
  resolver: {
    ...base.resolver,
    assetExts: [...base.resolver.assetExts, "wasm", "txt"],
    platforms: [...base.resolver.platforms, "web"],
    // A `.native` file is for iOS and Android, so the web never prefers it.
    resolveRequest(context, name, platform) {
      const resolve = base.resolver.resolveRequest ?? context.resolveRequest;
      if (
        name === "./exports/useColorScheme" &&
        context.originModulePath.includes("react-native-web")
      ) {
        // This one also starts right on a page that a server drew.
        const from = {
          ...context,
          originModulePath: path.join(app, "index.js"),
        };
        return resolve(from, "crosstive/src/web/useColorScheme", platform);
      }
      return resolve(
        { ...context, preferNativePlatform: false },
        name === "react-native" ? "react-native-web" : name,
        platform,
      );
    },
  },
};
