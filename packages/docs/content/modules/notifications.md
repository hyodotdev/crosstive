---
title: Notifications
description: Local notifications shown now or at a time, the number on the app's icon, and the taps that open the app, local or remote, implemented in Swift and Kotlin.
generated: api notifications
---

```bash
npx crosstive add notifications
```

```tsx
import { Notifications, NotificationsError } from "@crosstive/notifications";
import { Alert, Button, Platform } from "react-native";

export function RemindMe() {
  if (Platform.OS === "web" || Platform.isTV) return null;
  const remind = async () => {
    if ((await Notifications.requestPermission()) === "denied") {
      Alert.alert("Notifications are off", "Allow them in Settings.");
      return;
    }
    try {
      await Notifications.schedule(
        { title: "Water the plants", data: { screen: "plants" } },
        Date.now() + 60_000,
      );
    } catch (error) {
      if (!(error instanceof NotificationsError)) throw error;
      Alert.alert("Not scheduled", error.message);
    }
  };
  return <Button title="Remind me in a minute" onPress={remind} />;
}
```

`onOpened` tells which notification the user tapped. Register it in the file
your app starts with, such as `App.tsx`, outside any component: the tap that
started the app arrives here too.

```ts
import { Notifications } from "@crosstive/notifications";
import { Linking } from "react-native";

Notifications.onOpened(({ notification }) => {
  const { screen } = notification.data;
  if (screen) Linking.openURL(`my-app://${screen}`);
});
```

`my-app` is the `scheme` in your `crosstive.json`.

## Setup

- **iOS** needs nothing for local notifications.
- **Android** needs nothing: the module declares the permission to post
  notifications, and the one to set scheduled notifications again after a
  reboot. The small icon is your launcher icon; for a proper one, add a white
  drawable named `ic_notification` in `native/android/res/drawable/`, which
  the module uses when it is there.

## Asking the user

`permission` returns `not-asked` until the app asks. `requestPermission`
shows the system's prompt once and returns the answer; after that it returns
the answer without asking, and only the system settings change it, which
`openSettings` opens. `show` and `schedule` fail with `not-permitted` until the
user allows notifications. The answer is
a text, so compare it: `if ("denied")` is true too.

- **`provisional: true`** on iOS delivers quietly to the notification list
  without a prompt, and returns `provisional`. A later call without it asks.
- **Android before 13** allows notifications without asking, so the answer is
  `granted` unless the user turned them off.

## Showing and scheduling

`show` returns the notification's id: the `id` you pass, which replaces the
notification with that id, or a new one. `schedule` shows it at `atMs`, also
while the app is closed; a time in the past shows it now. `scheduled` lists the
ids not shown yet, and `cancel` removes one, shown or scheduled.

`data` comes back in `onReceived` and `onOpened`. `imageUri` is a `file://` or
`https://` picture; one that cannot be read fails with `image-unreadable`.

## Taps and the app in front

`onOpened` reports every tap. The first listener also receives the taps from
before it listened, including the one that started the app, so register it
early. `actionId` is `null` for a tap on the notification itself.

`onReceived` reports a notification that arrives while the app is in front.
`setForegroundPresentation` decides how it shows then; every part is on until
you call it.

```ts
// Show the message inside the app instead of a banner.
Notifications.setForegroundPresentation({
  banner: false,
  sound: false,
  badge: true,
});
Notifications.onReceived((notification) => showToast(notification.title));
```

On Android a notification without `banner` does not show at all, so it makes no
sound either.

## Remote notifications

A tap on a push notification arrives in `onOpened` with `remote: true` and the
message's custom keys in `data`; values that are not strings arrive as JSON.
On iOS a push that arrives while the app is in front also reaches
`onReceived` and follows `setForegroundPresentation`.

- **Firebase Cloud Messaging**: get the installation ID from
  [`@crosstive/firebase-messaging`](/modules/firebase-messaging). This module
  reports the taps on the notifications Firebase shows.
- **APNs directly**: `pushTokenIOS` registers with Apple's push service and
  returns the device token as hex, for a server that sends to APNs itself. It
  needs the Push Notifications capability: turn it on for the App ID in the
  Apple Developer portal, and add the entitlement under `ios.entitlements` in
  `crosstive.json`. Without it, `pushTokenIOS` fails with `push-unavailable`,
  and so it does after 30 seconds without a network.

```json
{
  "ios": {
    "entitlements": { "aps-environment": "development" }
  }
}
```

Xcode signs App Store and TestFlight builds with `production`.

## Android channels

Every Android notification belongs to a channel, which the user can mute or
change in the settings. Without `channelId` a notification uses `default`,
which the module creates with the name "General". Create others with
`setChannelAndroid` before you use them; a notification for a channel that
does not exist fails with `failed`. Calling it again for an existing channel
changes only its name and description, because the user owns the rest.

Android 7 has no channels. A notification takes the sound and the banner from the
`importance` you gave its channel, and does not vibrate.

## Platform notes

- **Android may show a scheduled notification a few minutes late** to save
  battery; the module asks for no exact-alarm permission.
- **iOS keeps 64 scheduled notifications**, the ones that come first, and drops
  the rest without an error. Schedule the next ones when the app runs. Android
  takes 500 and fails with `failed` after that.
- **"Force stop" in Android's settings** clears the scheduled notifications.
  Before Android 15 they come back only when the app next uses `Notifications`.
- **The badge on Android** is a dot on most launchers. `setBadge` stores the
  number for the next notification, and `badge` returns the last number set.
- **`subtitle`** is the second line on iOS; Android shows it in the
  notification's header.
- **`onReceived` on Android** reports the notifications this module shows.
  Firebase hands a message that arrives in front to the app instead of
  showing it; see `onMessage` of `@crosstive/firebase-messaging`.
- **Apple TV and the web** show no notifications, so every call rejects with
  `unavailable`.
