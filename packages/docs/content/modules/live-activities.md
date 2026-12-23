---
title: LiveActivities
description: A delivery, a ride, or a timer in view outside the app, as a Live Activity on iOS and a Live Update on Android. Implemented in Swift and Kotlin.
generated: api live-activities
---

```bash
npx crosstive add live-activities
```

```ts
import { LiveActivities } from "@crosstive/live-activities";

export async function followOrder() {
  await LiveActivities.requestPermission();
  return LiveActivities.start({
    title: "On the way",
    text: "Mina picked up your order",
    shortText: "8 min",
    symbol: "bicycle",
    progress: 0.5,
    steps: 4,
  });
}
```

The order is now on the Lock Screen and in the Dynamic Island of an iPhone, and at the top of the
notifications and in the status bar of an Android phone. The module brings the layout for all of them,
so there is nothing to write in Swift or Kotlin.

Use one for something the user started and wants to follow until it ends. For news, use
[Notifications](/modules/notifications).

## Setup

Nothing is needed in `crosstive.json`. The build adds an app extension to the iOS app, with the app's
bundle ID and `.liveactivity`, and the app group `group.` and the bundle ID. Xcode makes both at Apple by
itself when it signs automatically. A team that signs by hand creates the ID and the group, and a
provisioning profile for the extension.

An app that changes a live activity by push more than a few times an hour asks for it:

```json
{
  "ios": {
    "infoPlist": { "NSSupportsLiveActivitiesFrequentUpdates": true }
  }
}
```

## Start, change, and end one

Give it an `id` of your own, such as the number of the order, and the app finds it again after a restart.
`update` replaces everything, so pass the whole content each time.

```ts
import {
  LiveActivities,
  type LiveActivityContent,
} from "@crosstive/live-activities";

type Order = { id: string; stop: number; minutes: number };

const content = ({ id, stop, minutes }: Order): LiveActivityContent => ({
  title: minutes > 2 ? "On the way" : "Almost there",
  text: `Stop ${stop} of 4`,
  shortText: `${minutes} min`,
  symbol: "bicycle",
  progress: stop / 4,
  steps: 4,
  color: "#0A7A4B",
  url: `shop://orders/${id}`,
});

export async function follow(order: Order) {
  await LiveActivities.start(content(order), { id: order.id });
}

export async function move(order: Order) {
  const isClose = order.minutes <= 2;
  await LiveActivities.update(order.id, content(order), { alert: isClose });
}

export async function arrive(order: Order) {
  await LiveActivities.end(order.id, {
    content: {
      title: "Delivered",
      text: "Enjoy your meal",
      symbol: "checkmark",
    },
    keepSeconds: 600,
  });
}
```

When calls for one `id` overlap, such as while an `imageUri` loads, the last call wins.

`end` without `content` takes it off the screen at once. `alert` lights up the screen and plays a sound:
keep it for what the user must not miss.

## What it shows

| Field                     | What it is                                                                                                     |
| ------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `title`, `text`           | What is going on, and a line below it                                                                          |
| `shortText`               | A few characters for the Dynamic Island and the status bar. Without it, the time that runs                     |
| `symbol`                  | An [SF Symbol](https://developer.apple.com/sf-symbols/) on iOS. Android shows the app's notification icon      |
| `imageUri`                | A small picture, from a file or an `https` address. It replaces the symbol on iOS                              |
| `progress`, `steps`       | A bar from `0` to `1`, in one piece or in up to 12 parts                                                       |
| `endsAtMs`, `startedAtMs` | A time that counts down to one moment, or up from another, by itself                                           |
| `color`                   | The color of the bar, the symbol, and the time                                                                 |
| `url`                     | The link a tap opens the app with, which the [router](/guides/navigation) or React Native's `Linking` receives |
| `buttons`                 | Up to two, each with a `title` and a `url` that opens the app                                                  |

## A timer that runs by itself

The system moves the time, so a timer needs no updates, and the app may be closed.

```tsx
import { LiveActivities } from "@crosstive/live-activities";
import { Button } from "react-native";

export function Tea() {
  const steep = async () => {
    await LiveActivities.requestPermission();
    const now = Date.now();
    await LiveActivities.start(
      {
        title: "Green tea",
        symbol: "cup.and.saucer.fill",
        startedAtMs: now,
        endsAtMs: now + 3 * 60_000,
      },
      { id: "tea" },
    );
  };
  return <Button title="Steep for 3 minutes" onPress={steep} />;
}
```

The time stops at zero and the live activity stays until `end`. To ring when the time is up, schedule a
[notification](/modules/notifications) for the same moment.

## When the user does not want it

`requestPermission` asks on Android 13 and later. iOS shows a live activity at once and asks below the first
one whether to keep them. Without permission, `start` throws `not-permitted`; the user changes it in the
settings, which `Linking.openSettings()` of React Native opens.

```ts
import { LiveActivities } from "@crosstive/live-activities";

LiveActivities.onRemoved(({ id }) => {
  console.log(`The user took ${id} off the screen, so stop updating it`);
});
```

## Change it from a server

**On Android**, send a data message with [Firebase Messaging](/modules/firebase-messaging) and call `update`
in its background handler.

**On iOS**, start it with `push: true` and send the token to your server. The app needs the
`aps-environment` entitlement, as for [other push messages](/modules/notifications).

```ts
import { LiveActivities } from "@crosstive/live-activities";

LiveActivities.onPushTokenIOS(async ({ id, token }) => {
  await fetch("https://api.example.com/live-activities", {
    method: "POST",
    body: JSON.stringify({ order: id, token }),
  });
});

await LiveActivities.start(
  { title: "On the way", shortText: "8 min", symbol: "bicycle" },
  { id: "order-42", push: true },
);
```

The server sends the new content to Apple's push service, under the names it has in JavaScript. Set the
header `apns-push-type` to `liveactivity`, and `apns-topic` to the bundle ID and
`.push-type.liveactivity`.

```json
{
  "aps": {
    "timestamp": 1766450000,
    "event": "update",
    "content-state": {
      "title": "Almost there",
      "shortText": "2 min",
      "symbol": "bicycle",
      "progress": 0.9
    },
    "alert": {
      "title": "Almost there",
      "body": "Your order arrives in 2 minutes"
    }
  }
}
```

A token whose `id` is `null` starts a live activity from the server, from iOS 17.2. For that, set `event` to
`start` and add `"attributes-type": "CrosstiveActivity"` and `"attributes": { "id": "order-43" }`. A push
carries no picture.

## Platform notes

- **iOS** needs 16.2; before that every call throws `unsupported`. iOS starts one only while the app is in
  front, and `not-in-front` tells otherwise. It ends one after eight hours, which calls `onRemoved`. The
  content may be 4 KB at most.
- **Android 16** promotes it to a Live Update, unless the user turned that off for the app. Before that it is
  an ongoing notification with the same content. The bar moves only when the app updates it, also with a
  time. The user can swipe it away from Android 14.
- **Android's status bar** shows `shortText` when it has up to 7 characters, and often shortens a longer one.
- **When a countdown is over while Android has stopped the app**, the time runs on below zero until the app
  calls `update` or `end`.
- **An app that keeps its native projects by hand** adds the extension to its Xcode project itself.
- **Apple TV and the web** have nothing like it. There `start` rejects with `unavailable`.
