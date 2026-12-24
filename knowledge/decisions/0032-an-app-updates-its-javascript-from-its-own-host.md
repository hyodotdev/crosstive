# 0032: An app updates its JavaScript from a host of its own

## Status

Accepted on 2026-12-24. Hyo read a summary and left the decision to the agent that
wrote it.

## Context

A React Native app can run JavaScript that came after its store release. Expo sells
this as a service; the open protocol behind it needs a server that answers each app.
Crosstive has no service, and its apps run a build command that knows all of their
native code.

Two mistakes make such updates dangerous. An update may call native code that the
installed app lacks, and an update may break the start of the app, and with it the code
that would get the next one.

## Decision

1. **An update is files on any web host.** `crosstive updates export` writes one JSON
   file for each channel, platform, and runtime, and the files it names by their
   SHA-256. The app asks for one address; no server decides anything.

   ```json
   {
     "updates": {
       "url": "https://updates.example.com",
       "publicKey": "MFkwEwYH..."
     }
   }
   ```

2. **Every update is signed.** `crosstive updates key` makes a P-256 key, the curve that
   CryptoKit and every Android version check without a library. The app holds the public
   half. There is no way to turn the check off.

3. **The CLI works out what an update runs on.** The runtime is a hash of the native
   project as a build writes it and of the versions of the packages with native code. The
   app's version, its pictures, and `updates` itself are left out. The developer chooses
   nothing, so nothing can be chosen wrongly.

4. **The module starts with the app and chooses the bundle**, through
   `JavaScriptBundle` in the runtime on both platforms. The app template asks it at every
   start of JavaScript. `CrosstiveAppHooks.bundleURL` and `jsBundleFile` still go first,
   so another update tool can take over.

5. **An update is on trial.** If the app ends within ten seconds of its first screen
   while someone looks at it, the next start runs the last update that worked. The check
   for updates runs in native code, so a broken update cannot stop it.

6. **On Android the template makes the React host with the runtime's
   `JavaScriptBundle.createHost`**, because React Native's own function fixes the path of
   the bundle for the life of the process. A reload could not run a new one.

## Consequences

- `updates` in `crosstive.json`, three `updates` commands, the files on the host, and
  `JavaScriptBundle` are public contracts. Installed apps read the files for years.
- A new version of Crosstive changes the native project and so the runtime, as does any
  package with native code. The update after it needs a store release first.
- A package that is linked from a folder counts with its version only. A change of its
  native code without a new version is not seen.
- A lost private key ends the updates of the installed apps. The next store release can
  bring a new one.

## Alternatives

- **Hot Updater**, which the docs named so far. It works beside Crosstive and still can,
  but it needs a server function or a database, and its plugins for hosts.
- **Expo's update protocol.** Every host would need a program that picks the manifest and
  signs it, and the client is part of `expo-modules-core`.
- **A runtime version the developer writes.** Expo offers it, and forgetting to raise it
  crashes installed apps.
- **Binary patches between two updates.** They make downloads smaller, but need every
  earlier update at export and native patch code. The files of an unchanged image are
  not downloaded either way. It can come later as an optional field.
