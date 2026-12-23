---
title: Widgets
description: Widgets on the Home Screen and the Lock Screen that the app fills from TypeScript, without SwiftUI or Android layouts. Implemented in Swift and Kotlin.
generated: api widgets
---

```bash
npx crosstive add widgets
```

Name the widget in `crosstive.json`, and build the app again:

```json
{
  "widgets": [
    {
      "name": "Steps",
      "title": "Steps",
      "description": "How far you went today.",
      "sizes": ["small", "medium"]
    }
  ]
}
```

Then say what it shows, as often as that changes:

```ts
import { Widgets } from "@crosstive/widgets";

export async function showSteps(steps: number, goal: number) {
  await Widgets.show("Steps", [
    {
      rows: [
        { items: [{ symbol: "figure.walk", color: "#2B8A3E" }] },
        { items: [{ text: steps.toLocaleString(), size: 34, weight: "bold" }] },
        { items: [{ text: `of ${goal.toLocaleString()} steps` }] },
        {
          items: [{ progress: Math.min(steps / goal, 1), color: "#2B8A3E" }],
        },
      ],
      url: "myapp://steps",
    },
  ]);
}
```

Every copy of the widget on the user's screens now shows the steps, also after the app is closed and the
phone restarts. Until the first `show`, a widget shows its title.

## Setup

Each entry of `widgets` is a widget people can pick:

| Key           | What it is                                                                        |
| ------------- | --------------------------------------------------------------------------------- |
| `name`        | What the app calls it in `Widgets.show`. Keep it: a new name is a new widget      |
| `title`       | What people see where they pick one                                               |
| `description` | A sentence below the title                                                        |
| `sizes`       | The sizes it comes in. Unset: `small` and `medium`. Android starts with the first |

| Size                                         | Place                                                             |
| -------------------------------------------- | ----------------------------------------------------------------- |
| `small`, `medium`, `large`                   | The Home Screen: a square, twice as wide, and four times as large |
| `extra-large`                                | The Home Screen of an iPad                                        |
| `lock-circle`, `lock-rectangle`, `lock-line` | The Lock Screen of iOS, which draws them in one color             |

The build adds an app extension to the iOS app, with the app's bundle ID and `.widgets`, and the app group
`group.` and the bundle ID. Xcode makes both at Apple by itself when it signs automatically. A team that
signs by hand creates the ID and the group, and a provisioning profile for the extension. On Android the
build adds each widget to the manifest.

## What a widget shows

A widget shows a _face_: rows from top to bottom, each with items beside each other. An item is one of
these:

| Item                 | What it is                                                                                                                          |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `text`               | A text on one line, or on as many as `lines` says                                                                                   |
| `symbol`             | An [SF Symbol](https://developer.apple.com/sf-symbols/) on iOS. Set `imageUri` beside it for Android, which leaves it out otherwise |
| `imageUri`           | A picture, from a file or an `https` address                                                                                        |
| `untilMs`, `sinceMs` | A time that counts down to one moment, or up from another, by itself                                                                |
| `progress`           | A bar from `0` to `1`, or a ring with `ring: true`                                                                                  |

Each takes a `size`, a `color`, and a `colorDark` for dark mode; texts and symbols also take a `weight`. Without
a color, the widget follows the system in light and dark mode.

A row stands at the start unless `align` says `center`, `end`, or `apart`. One with `fill: true` takes the
height that is left; with no items it pushes the rows below it to the bottom.

```ts
import { Widgets, type WidgetRow } from "@crosstive/widgets";

const city: WidgetRow = {
  align: "apart",
  items: [
    { text: "Seoul", size: 17, weight: "bold", color: "#FFFFFF" },
    { text: "-3°", size: 17, color: "#FFFFFF" },
  ],
};

await Widgets.show("Weather", [
  {
    background: "#1C5D99",
    backgroundDark: "#0B2545",
    rows: [
      city,
      { items: [], fill: true },
      { items: [{ text: "Snow in the evening", color: "#FFFFFF", lines: 2 }] },
    ],
  },
]);
```

`backgroundUri` fills the widget with a picture behind the rows.

## A face for each size

A face with `sizes` is for these sizes only. One without is for all others.

People can only add the sizes that the widget comes in. For this example, set its `sizes` in
`crosstive.json` to `["small", "medium", "lock-circle"]` and build the app again.

```ts
import { Widgets } from "@crosstive/widgets";

await Widgets.show("Steps", [
  {
    sizes: ["lock-circle"],
    rows: [{ align: "center", items: [{ progress: 0.8, ring: true }] }],
  },
  {
    rows: [
      { items: [{ text: "8,241", size: 34, weight: "bold" }] },
      { items: [{ text: "steps" }] },
    ],
  },
]);
```

## Plan ahead

A face with `fromMs` takes over at that time, without the app. Hand over the whole day at once, and the widget
is right even when nobody opens the app.

```ts
import { Widgets, type WidgetFace } from "@crosstive/widgets";

type Meeting = { title: string; startsAt: Date; endsAt: Date };

const during = ({ title, startsAt, endsAt }: Meeting): WidgetFace => ({
  fromMs: startsAt.getTime(),
  rows: [
    { items: [{ text: title, weight: "bold", lines: 2 }] },
    { items: [{ text: "ends in" }, { untilMs: endsAt.getTime() }] },
  ],
});

const free: WidgetFace = { rows: [{ items: [{ text: "Nothing planned" }] }] };

export async function showDay(meetings: Meeting[]) {
  const faces = meetings.flatMap((meeting) => [
    during(meeting),
    { ...free, fromMs: meeting.endsAt.getTime() },
  ]);
  await Widgets.show("Agenda", [free, ...faces]);
}
```

For what nobody knows ahead, call `show` in a [background task](/modules/background-tasks), or in the
background handler of [Firebase Messaging](/modules/firebase-messaging).

## Open the right screen

A tap on a widget opens the app with the `url` of its face, which the [router](/guides/navigation) or
`Linking` of React Native receives. An item with a `url` of its own opens that one; iOS has this from
`medium` on.

## Offer the widget

People rarely know that an app has a widget. Android can ask them to add it; on iOS, show them how.

```tsx
import { useEffect, useState } from "react";
import { Widgets } from "@crosstive/widgets";
import { Button, Platform, Text } from "react-native";

export function WidgetOffer() {
  const [hasOne, setHasOne] = useState(true);

  useEffect(() => {
    Widgets.placed().then((placed) => setHasOne(placed.length > 0));
  }, []);

  if (hasOne) return null;
  if (Platform.OS === "android") {
    return (
      <Button
        title="Add the widget"
        onPress={() => Widgets.requestAddAndroid("Steps")}
      />
    );
  }
  return <Text>Hold the Home Screen, tap Edit, and add the widget.</Text>;
}
```

`requestAddAndroid` returns `false` when the launcher has no such question. The question shows the widget as it looks now,
so call `show` before it.

## Platform notes

- **iOS** has these widgets from iOS 16; before that every call throws `unsupported`. The system redraws a
  widget at once while the app is in front. In the background it allows some 40 to 70 changes a day, so plan
  ahead where you can.
- **Android** changes the face at the time of `fromMs`, or some minutes later when the phone sleeps. A
  countdown can run below zero for as long. Before Android 12, a bar keeps the system's color and height,
  and a widget takes the colors for dark mode only when it is drawn next, such as at the next `show`.
- **A widget runs no JavaScript.** A tap opens the app.
- **Pictures are copied** when `show` is called, in the size they are shown in. Call `show` again when a
  picture at an address has changed. Android limits what all pictures of a widget may take together, so
  the module makes large ones smaller.
- **When calls for one widget overlap**, such as while a picture loads, the last call wins.
- **An app that keeps its native projects by hand** adds the extension, the receivers, and `CrosstiveWidgets`
  in `Info.plist`, a list of the names, itself.
- **Apple TV and the web** have no widgets. There `show` rejects with `unavailable`.
