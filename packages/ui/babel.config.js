// `bun run test:runtime` leaves the plugin out, to cover an app without it.
const plugins = process.env.CROSSTIVE_UI_RUNTIME
  ? []
  : [require.resolve("./src/babel.js")];

module.exports = {
  // The helpers go into each file: this package does not depend on @babel/runtime.
  presets: [
    ["module:@react-native/babel-preset", { enableBabelRuntime: false }],
  ],
  plugins: [...plugins, "react-native-worklets/plugin"],
};
