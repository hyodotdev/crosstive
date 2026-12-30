---
title: Calls
description: Shows the calls of your app the way the phone shows its own, on the lock screen, in the car, and on a headset. Implemented in Swift with CallKit and in Kotlin with Android's telephony library.
generated: api calls
---

```bash
npx crosstive add calls
```

```ts
import { Calls } from "@crosstive/calls";

/** Follows the calls of the app. Call it once, when the app starts. */
export function followCalls(
  connect: (id: string) => void,
  leave: (id: string) => void,
) {
  const subscriptions = [
    Calls.onAnswered(({ id }) => connect(id)),
    Calls.onEnded(({ id }) => leave(id)),
  ];
  return () => subscriptions.forEach((one) => one.remove());
}
```

The module tells the phone about your calls and tells you what the user does with
them. The sound and the picture are yours, such as with a WebRTC library.

## Setup

- **iOS** needs two background modes, a text for the microphone, and for calls that
  ring a closed app the push entitlement. Set them in `crosstive.json` and build the
  app again:

  ```json
  {
    "ios": {
      "infoPlist": {
        "UIBackgroundModes": ["voip", "audio"],
        "NSMicrophoneUsageDescription": "Your friends hear you in a call."
      },
      "entitlements": { "aps-environment": "development" }
    }
  }
  ```

  Turn on Push Notifications for the App ID in the Apple Developer portal too. Xcode
  signs App Store and TestFlight builds with `production`.

- **Android** needs nothing from you: the build adds the permissions. It works from
  Android 8 on. Google Play asks you to declare the full screen notification, which
  apps for calls may use.

## Someone calls

Each call has an `id`, a UUID that your server gives it, so both sides name the same
call. You get it back as you wrote it, and upper and lower case name the same call.
Give every call a new one: iOS may end a call that takes the `id` of one that is just over.

```ts
import { Calls } from "@crosstive/calls";

export async function incoming(id: string, caller: string) {
  await Calls.showIncoming({ id, name: caller, handle: caller, video: true });
}

/** The other side gave up before anyone answered. */
export async function gaveUp(id: string) {
  await Calls.end(id, "remote-hung-up");
}
```

- The phone rings, and `onAnswered` or `onEnded` tells what the user does. After a
  minute without an answer the call ends by itself, and `onEnded` tells that too.
- `showIncoming` fails with `filtered` when the user blocked the caller or turned on Do
  Not Disturb on iOS. Tell the other side that nobody answers.

iOS shows its own screen for the call. Android shows a notification, and opens your
app over the lock screen when the phone lies there: draw the screen for the call while
`active` has one that rings, with buttons that call `answer` and `end`. Your app stays over the
lock screen until the call ends, so show nothing private meanwhile.

## The app calls

```ts
import { Calls } from "@crosstive/calls";

export async function callFriend(
  id: string,
  name: string,
  connect: () => Promise<void>,
) {
  await Calls.startOutgoing({ id, name, handle: name });
  try {
    await connect();
    await Calls.setConnected(id);
  } catch {
    await Calls.end(id, "failed");
  }
}
```

`setConnected` starts the time that the phone shows, so call it when the other side
picked up.

Try this on a real iPhone: the simulator ends a call of the app at once, because it has no
app that shows it.

## Sound

Start your sound when `onAudioChanged` says so, not when the user answers: iOS gives an app
the microphone and the speaker only then. For a call of the app, iOS says so while it still
dials, and Android only after `setConnected`, so a dialing tone cannot wait for it there. With
two calls, Android says `false` once neither is connected.

```ts
import { Calls } from "@crosstive/calls";

export function followSound(
  start: () => void,
  stop: () => void,
  mute: (off: boolean) => void,
) {
  const subscriptions = [
    Calls.onAudioChanged(({ active }) => (active ? start() : stop())),
    Calls.onMuteChanged(({ muted }) => mute(muted)),
  ];
  return () => subscriptions.forEach((one) => one.remove());
}
```

An event tells only what the user or the system did. For a button of your own, call
`setMuted` or `setOnHold` and change your sound yourself.

## Ring a closed app

**iOS** has pushes for calls alone. Send your server the address of the device, also
when Apple changes it:

```ts
import { Platform } from "react-native";

import { Calls } from "@crosstive/calls";

/** Call it once, when the app starts. */
export function followPushToken(sendToServer: (token: string) => void) {
  if (Platform.OS !== "ios") return;
  const token = Calls.pushTokenIOS();
  if (token) sendToServer(token);
  Calls.onPushTokenChangedIOS(({ token }) => sendToServer(token));
}
```

The push must hold the call:

```json
{
  "call": {
    "id": "6f1c2a4e-0d5b-4c8e-9a51-3f2b7c1d8e90",
    "name": "Mina",
    "handle": "mina@example.com",
    "video": true
  }
}
```

Send it to Apple with the push type `voip` and the topic of your bundle ID with
`.voip` at the end. The phone rings before your JavaScript starts, and events that came
earlier wait for the first listener. iOS allows such a push only for a call, and rings
for every one. The app may call `showIncoming` with the same `id` too: a call that the phone
knows stays as it is.

**Android** uses a data message of high priority. Handle it with
[FirebaseMessaging](/modules/firebase-messaging#in-the-background), and call
`showIncoming` there. When the caller gives up, send another one, and call `end`
for it.

After such a start, `active` tells which call the app was opened for.

## Platform notes

- **On iOS in China** Apple does not allow CallKit. Leave the module out of the app you
  offer there.
- **The user's list of calls** on iOS shows the app's calls too. A tap on one opens the
  app.
- **Android has one switch for the microphone**, so `setMuted` turns it off for every
  call.
- **The iOS simulator** gives no push address, and it may end a call right after the user
  answers, because it has no app that shows it. Try calls on a real iPhone.
