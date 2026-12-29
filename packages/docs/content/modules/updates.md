---
title: Updates
description: New JavaScript and images for an app people already have, without a store release, signed by you and served from any web host. Implemented in Swift and Kotlin.
generated: api updates
---

```bash
npx crosstive add updates
```

Make the key that signs your updates, once for the app:

```bash
npx crosstive updates key
```

It writes the private key to `crosstive-updates.key` and prints the public one. Put
that in `crosstive.json`, with the address your files will have:

```json title="crosstive.json"
{
  "updates": {
    "url": "https://updates.example.com",
    "publicKey": "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE..."
  }
}
```

Build the app again and release it in the store. From then on, a change to your screens
reaches people in two steps:

```bash
npx crosstive updates export ios android --message "Fixes the checkout"
```

```bash
aws s3 sync build/updates/files s3://updates.example.com/files && aws s3 sync build/updates s3://updates.example.com
```

That is all. The app looks for an update when it opens, gets it while people use the app,
and runs it from the next start. The upload is an example: any host that serves files
over HTTPS will do, such as Cloudflare R2, GitHub Pages, or your own server.

To publish from one button, or from every push, let Codemagic do both steps:
[Publish updates with Codemagic](/guides/codemagic) has the whole workflow.

## Keep the private key

Installed apps take only updates signed with your key. Whoever has it can run code in
your app, and without it you cannot update the apps people have, so:

- Keep a copy outside the project, where you keep the keys for the stores.
- `updates key` lists the file in `.gitignore`. Do not commit it.
- On a build server, put the text of the file in the variable `$CROSSTIVE_UPDATES_KEY`.
  [On Codemagic](/guides/codemagic#add-the-keys-to-codemagic) that is a secret variable.

## What an update can change

An update holds JavaScript and the images it uses. Native code comes only from the store,
so each update names the native code it was made for, its **runtime**, and only apps with
that runtime get it. You do not manage it: the CLI works it out from your packages with
native code and your native settings. Only a package whose native code you change yourself
[needs your care](/cli/updates#updates-runtime).

So a new module, a React Native upgrade, or a new permission text is a store release. If
you export an update after such a change, the apps in the store do not get it. Let the
CLI stop you. Note the runtime of each release:

```bash
npx crosstive updates runtime ios
```

```bash
npx crosstive updates export ios --runtime 8c1f0a52be79d364
```

The second command fails with `UPDATES_RUNTIME` when the native code is another one now.

Both stores allow updates that fix and improve the app. Neither allows one that makes it
another app than the one they reviewed.

## Ask people to restart

To run an update at once, tell people that one is ready:

```tsx
import { useEffect, useState } from "react";
import { Button } from "react-native";

import { Updates, type Update } from "@crosstive/updates";

export function RestartButton() {
  const [update, setUpdate] = useState<Update>();

  useEffect(() => {
    const listener = Updates.onDownloaded(setUpdate);
    // One that came before this screen.
    Updates.check().then(
      (found) => found?.downloaded && setUpdate(found),
      () => {}, // offline
    );
    return () => listener.remove();
  }, []);

  if (!update) return null;
  return <Button title="Restart to update" onPress={() => Updates.reload()} />;
}
```

`reload` starts your JavaScript again. The app stays open, but what its screens hold in
memory is lost, so do not call it while someone types.

## Update before the app opens

An app that must not run old code waits for the update, behind a screen of its own:

```tsx
import { useEffect, useState, type ReactNode } from "react";
import { Text } from "react-native";

import { Updates } from "@crosstive/updates";

export function UpToDate({ children }: { children: ReactNode }) {
  const [percent, setPercent] = useState(0);
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    const listener = Updates.onProgressed(({ bytes, total }) =>
      setPercent(Math.round((100 * bytes) / total)),
    );
    Updates.download()
      .then((update) => (update ? Updates.reload() : setIsReady(true)))
      .catch(() => setIsReady(true)); // offline: go on with what is there
    return () => listener.remove();
  }, []);

  return isReady ? children : <Text>Updating {percent}%</Text>;
}
```

## When an update is broken

An update that crashes the app at its start is taken back by itself. If the app ends
within ten seconds of the first screen, or before it, while someone looks at it, the next
start runs the last update that worked, or the JavaScript in the app. The broken one does
not run on that device again. `failedId` of `running()` names it, for a crash report.

For any other mistake, export a fixed update. To go back to the JavaScript in the store
version at once:

```bash
npx crosstive updates export ios android --built-in
```

To go back to an earlier state of your code, check it out and export it again. Do not put
old files on the host: an app takes only an update that was made after the last one it
took. An app took none yet when it is newly installed, just changed its channel, or came from
the store with another runtime, and would run the old one. After a store release with the same
runtime, the last one it took still counts.

## Channels

A channel is a line of updates of its own. The app follows `production` unless
`updates.channel` in `crosstive.json` says otherwise. Give testers another one:

```bash
npx crosstive updates export ios android --channel beta
```

```ts
import { Updates } from "@crosstive/updates";

export async function joinBeta(isTester: boolean) {
  await Updates.setChannel(isTester ? "beta" : null);
  await Updates.download();
  await Updates.reload();
}
```

The choice stays on the device.

## What runs now

```ts
import { Updates } from "@crosstive/updates";

const running = Updates.running(); // null on the web
console.log(running?.source, running?.update?.message, running?.runtime);
```

`source` is `built-in` for the JavaScript in the app, `update` for a downloaded one, and
`development` in a debug build, which gets its JavaScript from Metro and finds no updates.
To try updates, use a release build:

```bash
npm run ios -- --mode Release
```

## The files on the host

`updates export` writes this, and changes no file that is there from earlier:

```text
build/updates/
  production/ios-8c1f0a52be79d364.json      the newest update for one runtime
  production/android-41d6e09b7ac25f88.json
  files/9b74c989…                           JavaScript and images, named by their content
```

- **Upload `files/` first**, or the app may ask for a file that is not there yet. It
  tries again later when that happens.
- **Keep the files of earlier updates** as long as apps may still get them. They never
  change, so browsers and networks may keep them forever.
- **The `.json` files change with every export.** Let nothing keep them for long:
  `Cache-Control: no-cache`.
- **Turn on compression** for `files/` if your host has it. JavaScript gets less than half
  as big.
- **A missing file must answer 404.** Amazon S3 answers 403 unless the app may list the
  bucket, and `check` then rejects with `network`.
- **An app gets only what it lacks**: not an image that is in the app or in the update
  it runs.

`build/updates-source-maps/` has the source map of each update, for your crash reports.
Do not upload it to the host.

## Without the automatic check

The app looks for an update when it opens, and when it returns to the screen an hour or
more after the last time. To decide yourself, turn that off and call `download`:

```json title="crosstive.json"
{
  "updates": {
    "url": "https://updates.example.com",
    "publicKey": "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE...",
    "automatic": false
  }
}
```

Leave it on if you can. It runs before your JavaScript, so it still gets the fix when an
update is too broken to ask for one.

## Setup

An app whose native projects you maintain by hand copies the bundle's choice from a new
app with Updates in it:

- On iOS `SceneDelegate.swift`, `CrosstiveAppHooks.swift`, and the `CrosstiveUpdates` entry
  of `Info.plist`. From `AppDelegate.swift` it takes the lines with `cts_updates_launch`
  and `JavaScriptBundle.reloader`, and `CrosstiveModules.h` as the bridging header.
- On Android `MainApplication.kt`, `CrosstiveAppHooks.kt`, and the `<meta-data>` entries of
  `AndroidManifest.xml` whose names begin with `io.github.hyodotdev.crosstive`.

Without them the app keeps running the JavaScript it was built with.

On the web there is nothing to do: a browser gets the newest version when the page loads.

## Errors

| Code             | When                                                                                                       |
| ---------------- | ---------------------------------------------------------------------------------------------------------- |
| `not-configured` | `crosstive.json` has no `updates` in this build.                                                           |
| `invalid-input`  | `setChannel` got a name that is not one; `message` says what a name may hold.                              |
| `network`        | The device is offline, or the host did not answer with the file. `message` has the address and the status. |
| `untrusted`      | The update is not signed with your key, or a file is not the one that was signed. Nothing of it runs.      |
| `failed`         | The device could not store the update, such as with a full disk.                                           |
| `unavailable`    | `check`, `download`, `reload`, and `setChannel` on the web.                                                |

## Coming from Expo

- `eas update` becomes `crosstive updates export` and an upload. There is no server and no
  account.
- `runtimeVersion` with the `fingerprint` policy is how it always works, with nothing to
  set.
- `checkForUpdateAsync` and `fetchUpdateAsync` are `check` and `download`, `reloadAsync` is
  `reload`, and what `useUpdates` returns is in `running()`, `onProgressed`, and
  `onDownloaded`.
- A rollout to a part of the users is not built in. Use a channel.
