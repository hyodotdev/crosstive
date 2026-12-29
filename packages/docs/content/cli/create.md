---
title: crosstive create
description: Create a React Native app on the New Architecture with the Crosstive runtime.
generated: flags create
---

```bash
npx crosstive create my-app
```

Writes a React Native app into `my-app/`: `App.tsx` and the JavaScript entry
files, the first screen in `app/`, where
[each file is a screen](/guides/navigation), `crosstive.json`, the `ios/`,
`android/`, and `web/` projects a [build](/cli/build) writes, and `AGENTS.md`
with `CLAUDE.md`, which point an
[AI coding assistant](/guides/ai-assistants) at the brief for this app. The app template is inside the command,
so it also works offline; it asks npm only for the newest fix of the router. The iOS project builds with
[SwiftPM](/cli/build#swiftpm-or-cocoapods), so CocoaPods is not needed.

The directory name becomes the app name: `my-app` is `MyApp`. The bundle
identifier and the Android package start as `com.example.myapp`; change them
in `crosstive.json` and build the app again.

The app's `web` script bundles it for the browser into `web/`, with React
Native for Web; serve that directory with any static web server.

## In a monorepo

Create the app in one of the folders your workspace lists, and install at the top:

```bash
npx crosstive create apps/mobile
npm install
```

A build finds React Native and the modules wherever npm, pnpm, Yarn, or Bun put
them. The app can import the other packages of the workspace: `withRouter` in
`metro.config.js` shows them to Metro. Run `npx crosstive` in the app's directory.

With pnpm, a shared package names what it imports, such as `react-native` or
`@crosstive/ui`, in `devDependencies` too, so that TypeScript finds the types.

## What it does not do

- It does not install dependencies or create a Git repository. It prints
  the next steps, one command per line, for the package manager you name with
  `--package-manager`. The iOS step appears only on macOS, the one system
  that builds iOS.
- It does not write into a directory that holds files unless you pass
  `--yes`. Without it the command exits `3` and changes nothing. With it,
  files the template names are replaced.

## Output

`--json` returns the app's name, its directory, every file written, and the
steps to run next:

```json
{
  "ok": true,
  "data": {
    "name": "MyApp",
    "directory": "/work/my-app",
    "files": [".gitignore", "App.tsx", "crosstive.json"],
    "nextSteps": [
      "cd my-app",
      "npm install",
      "npm run ios",
      "npm run android",
      "npm run web"
    ]
  }
}
```
