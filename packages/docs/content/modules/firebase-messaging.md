---
title: FirebaseMessaging
description: Firebase Cloud Messaging on iOS and Android with Firebase installation IDs, implemented in Swift and Kotlin on Firebase's SDK and configured from crosstive.json without Google's config files.
generated: api firebase-messaging
---

```bash
npx crosstive add firebase-messaging
npx crosstive add notifications
```

```ts
import { FirebaseMessaging } from "@crosstive/firebase-messaging";

FirebaseMessaging.onMessage((message) => console.log(message.data));

// The Firebase installation ID. It rejects offline and without keys.
const id = await FirebaseMessaging.register();
console.log(id); // save it on your server, which sends to it as `fid`
```

The module registers the app with Firebase Cloud Messaging, changes topics,
and reports messages. It never shows a notification: the system shows a
notification message while the app is in the background, and
[`@crosstive/notifications`](/modules/notifications) asks for permission, shows
one while the app is in front, and reports taps.

## Setup

**1. Firebase console.** In one Firebase project, add an iOS app with the
app's bundle ID and an Android app with its package name. Download each app's
config file only to copy values from it; the app does not ship the files.

| `crosstive.json` key              | Copied from                                                       |
| --------------------------------- | ----------------------------------------------------------------- |
| `ios.infoPlist.FirebaseAppID`     | GOOGLE_APP_ID in `GoogleService-Info.plist`                       |
| `ios.infoPlist.FirebaseAPIKey`    | API_KEY in `GoogleService-Info.plist`                             |
| `ios.infoPlist.FirebaseProjectID` | PROJECT_ID in `GoogleService-Info.plist`                          |
| `ios.infoPlist.FirebaseSenderID`  | GCM_SENDER_ID in `GoogleService-Info.plist`                       |
| `android.values.google_app_id`    | `client[].client_info.mobilesdk_app_id` in `google-services.json` |
| `android.values.google_api_key`   | `client[].api_key[0].current_key` in `google-services.json`       |
| `android.values.project_id`       | `project_info.project_id` in `google-services.json`               |

In `google-services.json`, use the `client` entry whose
`client_info.android_client_info.package_name` is the app's. The console shows
the same values under **Project settings > General**: the project ID, the
project number (the sender ID), and each app's App ID.

**2. Apple push.** In the
[Apple Developer account](https://developer.apple.com/account/resources/authkeys/list)
create a key with **Apple Push Notifications service (APNs)** enabled and
download its `.p8` file. In the Firebase console, under **Project settings >
Cloud Messaging > Apple app configuration**, upload it with its key ID and your
team ID. One key serves development and production builds.

**3. `crosstive.json`.**

```json
{
  "ios": {
    "infoPlist": {
      "FirebaseAppID": "1:<project number>:ios:<app hash>",
      "FirebaseAPIKey": "<ios api key>",
      "FirebaseProjectID": "<project id>",
      "FirebaseSenderID": "<project number>",
      "UIBackgroundModes": ["remote-notification"]
    },
    "entitlements": {
      "aps-environment": "development"
    }
  },
  "android": {
    "values": {
      "google_app_id": "1:<project number>:android:<app hash>",
      "google_api_key": "<android api key>",
      "project_id": "<project id>"
    }
  }
}
```

Then build the app again.

- **`aps-environment`** turns on the Push Notifications capability. Xcode signs
  TestFlight and App Store builds for the production environment.
- **`UIBackgroundModes`** lets a data message with `content-available` reach
  the app in the background. Leave it out when you send only notification
  messages.
- **The module sets the rest itself:** registration by installation ID on both
  platforms, and `FirebaseAppDelegateProxyEnabled` set to `false` on iOS, so
  Firebase replaces no method of the app delegate. Setting either key to
  another value in `crosstive.json` fails the build with `CONFIG_INVALID`.
- **A build without the three `android.values`** fails with
  `ANDROID_VALUE_MISSING`. Without the four iOS keys, or with the Android
  values set to empty text, every member rejects with `not-configured`.

## In the app

Register at every start, send the ID to your server, and send it again when
Firebase reports a new one. Show a message that arrives while the app is in
front on Android, and open the right screen when the user taps a
notification.

```tsx
import { FirebaseMessaging } from "@crosstive/firebase-messaging";
import { Notifications } from "@crosstive/notifications";
import { useEffect } from "react";
import { Platform } from "react-native";

export function usePush(
  userId: string,
  open: (data: Record<string, string>) => void,
) {
  useEffect(() => {
    if (Platform.OS === "web" || Platform.isTV) return;
    // Offline, or the user allows no notifications: the next start tries again.
    const report = (error: unknown) => console.warn("Push", error);
    const save = (id: string) =>
      fetch("https://api.example.com/devices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, fid: id, platform: Platform.OS }),
      });

    const subscriptions = [
      // A new ID after Firebase rotated it, or the registration at a start.
      FirebaseMessaging.onRegistered(({ installationId }) =>
        save(installationId).catch(report),
      ),
      // A message while the app runs. iOS already shows a notification message.
      FirebaseMessaging.onMessage((message) => {
        if (Platform.OS === "android" && (message.title || message.body)) {
          Notifications.show({
            title: message.title,
            body: message.body,
            data: message.data,
            imageUri: message.imageUri,
          }).catch(report);
        }
      }),
      // A tap, also the one that started the app.
      Notifications.onOpened(({ notification }) => open(notification.data)),
    ];

    const register = async () => {
      await Notifications.requestPermission();
      await save(await FirebaseMessaging.register());
      await FirebaseMessaging.subscribe("news");
    };
    register().catch(report);

    return () => subscriptions.forEach((subscription) => subscription.remove());
  }, [userId]);
}
```

`register` needs no permission; a notification needs it, which
`Notifications.requestPermission` asks for once.

## On the server

Send to the installation ID with the Firebase Admin SDK for Node.js, version
14.1.0 or later, signed in with a service account of the project:

```ts
import { initializeApp } from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";

initializeApp(); // GOOGLE_APPLICATION_CREDENTIALS names the service account file

await getMessaging().send({
  fid: device.fid,
  notification: { title: "New reply", body: "Mina answered your question." },
  data: { screen: "thread", threadId: "42" },
  apns: { payload: { aps: { sound: "default" } } },
});
```

The FCM HTTP v1 API takes the same message with `fid` in place of `token`.
`data` values are strings; they arrive in `message.data` and
`notification.data`. A send to an ID that is no longer registered fails with
`messaging/registration-token-not-registered`; delete the ID then.

**Moving from tokens.** Firebase deprecated registration tokens. Once a device
registers this way, messages to its old token fail, so switch the server to
`fid` before you ship this module in an app that used tokens, and store the
ID from `register`.

## What you get

- **`register`** resolves with the installation ID, the same one each time
  until Firebase rotates it, which `onRegistered` reports. On iOS it first
  registers with Apple's push service.
- **`unregister`** ends the registration: a send to the ID fails until
  `register` runs again. Subscribe to topics again after that `register`.
- **`subscribe`** and **`unsubscribe`** take a topic name of letters, digits,
  and `-_.~%`; they register the app first when needed. Send to a topic with
  `{ topic: "news", ... }` on the server.
- **`onMessage`** receives a data message while the app runs, and a
  notification message that arrives while the app is in front. `title`,
  `body`, and `imageUri` are those of the `notification` part; `data` holds the
  `data` part.

## Errors

| Code             | When                                                                                                                             |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `not-configured` | The Firebase keys are missing from `crosstive.json`.                                                                             |
| `unavailable`    | Android has no Google Play services; Apple's push service gave iOS no device token; or Firebase did not report the ID.           |
| `failed`         | Firebase refused the request, such as without a network or for a topic name it does not accept. `message` says what it reported. |

## Platform notes

- **A message that arrives while JavaScript is not running is not reported.**
  The system shows a notification message, and `Notifications.onOpened`
  reports its tap with `remote: true`.
- **Android shows a background notification message** in Firebase's own
  channel, "Miscellaneous", unless the message names a channel the app created
  with `Notifications.setChannelAndroid`.
- **iOS `unavailable`**: an app without `aps-environment`, or a simulator that
  cannot reach Apple's push service.
- **On Apple TV and the web** every member rejects with `unavailable`.
