---
title: Intents
description: Opens screens of the system and of other apps on Android, and returns what they answer. Implemented in Kotlin.
generated: api intents
---

```bash
npx crosstive add intents
```

```ts
import { Platform } from "react-native";

import { Intents } from "@crosstive/intents";

export async function openWifiSettings() {
  if (Platform.OS !== "android") return;
  await Intents.start({ action: "android.settings.WIFI_SETTINGS" });
}
```

Only Android has intents. On iOS and the web every call rejects with `unavailable`, so
check the platform first, as here.

An intent is Android's way to say what should open: an action, what to do it
with, and further values. `start` opens it and returns when the user is back.

**Where you do not need it.** React Native's `Linking` opens web pages, phone
numbers, and your app's settings, on iOS too. [Composer](/modules/composer)
writes emails, [DocumentPicker](/modules/document-picker) opens and saves files,
and [Sharing](/modules/sharing) shows the share sheet. The build needs nothing
from you for this module.

## Examples

```ts
import { Intents } from "@crosstive/intents";

// Notification settings of one app.
await Intents.start({
  action: "android.settings.APP_NOTIFICATION_SETTINGS",
  extras: { "android.provider.extra.APP_PACKAGE": "com.example.app" },
});

// A place, in the map app the user chose.
await Intents.start({ data: "geo:0,0?q=Seoul+Station" });

// A file of your app, in another app that shows PDFs.
await Intents.start({ data: "file:///path/to/ticket.pdf" });

// Another app, at its first screen.
await Intents.openApp("com.google.android.calendar");
```

Without `action`, an intent views its `data`. The names of actions and extras
are the constants' values in Android's documentation, such as
[Settings](https://developer.android.com/reference/android/provider/Settings)
and [common intents](https://developer.android.com/guide/components/intents-common).

The other app may read a `file://` file: the module gives it a read-only copy.
The copy stays until the next file is opened, so do not open what must not leave
your app.

## The answer

```ts
import { Intents, IntentsError } from "@crosstive/intents";

/** Returns the ringtone's URI, or `null` when the user chose none. */
export async function pickRingtone(): Promise<string | null> {
  try {
    const { completed, extras } = await Intents.start({
      action: "android.intent.action.RINGTONE_PICKER",
    });
    const uri = extras["android.intent.extra.ringtone.PICKED_URI"];
    return completed && typeof uri === "string" ? uri : null;
  } catch (error) {
    if (error instanceof IntentsError && error.code === "unavailable")
      return null;
    throw error;
  }
}
```

`completed` is `true` when the screen reports success. Most settings screens
report nothing, which is `false`: read the setting again instead. `data` holds a
URI the screen returns, and `extras` its other values. Android's `Uri` values
come as text, and what JSON cannot hold is left out.

## Extras

Android gives each extra a type, and a screen ignores one of the wrong type:

| In JavaScript           | In Android                                         |
| ----------------------- | -------------------------------------------------- |
| Text, `true`, `false`   | `String`, `boolean`                                |
| A whole number          | `int`, or `long` when it is too large for an `int` |
| Another number          | `double`                                           |
| A list of texts         | `String[]`                                         |
| A list of whole numbers | `ArrayList<Integer>`, or `long[]` with a large one |
| A list of other numbers | `double[]`                                         |
| An object               | `Bundle`                                           |

No other list works, such as one that mixes texts and numbers.

## Errors

| Code                | When                                                                            |
| ------------------- | ------------------------------------------------------------------------------- |
| `unavailable`       | No app opens this, or the app of `packageName` is not installed                 |
| `permission-denied` | The screen is not open to other apps, or needs a permission; `message` names it |
| `busy`              | Your app is not on screen, or a screen that `start` opened still is             |
| `invalid-input`     | A value of the intent is wrong; `message` says which                            |
| `unreadable`        | `data` names a file that is not there                                           |

Android 11 and later hide which apps are installed, so there is no call that
asks first. Open the intent, and handle `unavailable`. On Android 11 and 12 `openApp` can
fail with `unavailable` for an app that is installed but hidden from yours.

`className` names a screen of the app in `packageName`, so set both. A call with
`className` alone, or with a list that [extras](#extras) cannot hold, fails with
`invalid-input`.

A screen may need a permission of your app: `android.intent.action.SET_ALARM`
needs `com.android.alarm.permission.SET_ALARM`. Add it under
`android.permissions` in `crosstive.json`.

## Platform notes

- **iOS, Apple TV, and the web** have no intents. Use `Linking` there.
- **When Android ends your app** while the other screen is open, the answer is
  lost and the app starts anew. When it only replaces the app's activity, such as for
  another font size, the answer is lost too and `start` says `completed: false`.

## Coming from `expo-intent-launcher`

- `start({ action, data, extras })` replaces
  `startActivityAsync(action, params)`, and `openApp` replaces
  `openApplication`.
- `mimeType` replaces `type`, `categories` replaces `category` and takes several,
  and `extras` replaces `extra`.
- A `file://` URI works as it is. You need no `getContentUriAsync`.
