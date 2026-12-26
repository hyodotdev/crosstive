# UI example app

One app for `@crosstive/ui`. It opens each file of `packages/ui/examples`, or
the Storybook of `packages/ui/stories`.

```bash
bun install --cwd apps/ui
cargo build -p crosstive-cli
cd apps/ui
../../target/debug/crosstive run ios      # or: run android, run web
```

`bun run storybook` starts Metro with the stories in place of the examples.
Start it before the app, or press `r` in the app after it.

The packages are links into the repository, so a change in `packages/ui` shows at
once. Use CocoaPods here, as `crosstive.json` says: SwiftPM follows the links
into the repository's `node_modules` and finds React Native's files twice.

The docs run the web build of the examples: `bun run docs:example ui` at the
root. They hold the web Storybook too: `bun run docs:storybook`.
