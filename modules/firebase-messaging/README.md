# @crosstive/firebase-messaging

Firebase Cloud Messaging with Firebase installation IDs: the ID your server
sends to, topics, and the messages that arrive while the app runs. Implemented in Swift and Kotlin on
Firebase's SDK, configured from `crosstive.json` without
`GoogleService-Info.plist` or `google-services.json`.

**Works on:** iOS, Android.

```ts
import { FirebaseMessaging } from "@crosstive/firebase-messaging";

const id = await FirebaseMessaging.register();
await saveDeviceOnServer(id); // the server sends to it as `fid`
FirebaseMessaging.onRegistered(({ installationId }) =>
  saveDeviceOnServer(installationId),
);
FirebaseMessaging.onMessage((message) => console.log(message.data));
```

## Install

```bash
npx crosstive add firebase-messaging
npm install
```

Set the four Firebase keys under `ios.infoPlist`, the three under
`android.values`, and the `aps-environment` entitlement in `crosstive.json`,
then build the app again: `npm run ios` or `npm run android`. The
[documentation](https://crosstive.hyo.dev/modules/firebase-messaging) lists
each key and where to copy it from, the APNs key to upload to Firebase, a
complete app and server example, and how to move a server from tokens. Every
member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/firebase-messaging/generated/reference.md),
which is generated from the module's Rust spec.
