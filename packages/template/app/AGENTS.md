# Agent instructions

This is a React Native app built with [Crosstive](https://crosstive.hyo.dev).
Before you change it, run this and follow the brief it prints:

```bash
npx crosstive init --role app
```

The brief comes from the `crosstive` this app installs, so it matches the
app's version: the commands, where each kind of change goes, how to read
results, and when to stop and ask the developer.

What holds in every version:

- A screen is a file under `app/`.
- A native setting is a key of `crosstive.json`; native code goes in `native/`.
- A build writes its platform's directory: `ios/`, `android/`, or `web/`. Do
  not edit them.
- This is not an Expo app: no `app.json`, no `expo` packages, no config
  plugins.
