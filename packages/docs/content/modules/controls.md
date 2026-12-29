---
title: Controls
description: The system's own slider, segmented control, picker, and menu as views. Implemented in Swift and Kotlin, and in TypeScript on the web.
generated: api controls
---

```bash
npx crosstive add controls
```

```tsx
import { Slider } from "@crosstive/controls";
import { useState } from "react";
import { Text, View } from "react-native";

export function Volume() {
  const [volume, setVolume] = useState(0.5);

  return (
    <View>
      <Text>{Math.round(volume * 100)}%</Text>
      <Slider
        style={{ height: 40 }}
        label="Volume"
        value={volume}
        onChanged={({ value }) => setVolume(value)}
      />
    </View>
  );
}
```

Each control shows the value you pass, as React Native's `TextInput` does: keep
what the event reports in your state, and pass it back. A control whose new value
you do not take moves back.

Every control needs a height in its `style`. For a switch, use React Native's
[`Switch`](https://reactnative.dev/docs/switch), and for a date the
[DatePicker](/modules/date-picker).

## Setup

None.

## Slider

`minimum` and `maximum` set the range, `0` to `1` unless set, and `step` the
distance between two values. `onChanged` comes many times in one drag, and
`onFinished` once at its end, which is the time to save or to send:

```tsx
import { Slider } from "@crosstive/controls";
import { useState } from "react";

export function TextSize({ save }: { save: (size: number) => void }) {
  const [size, setSize] = useState(16);

  return (
    <Slider
      style={{ height: 40 }}
      label="Text size"
      value={size}
      minimum={12}
      maximum={24}
      step={2}
      onChanged={({ value }) => setSize(value)}
      onFinished={({ value }) => save(value)}
    />
  );
}
```

## SegmentedControl

For two to five options that are all visible. An option has an `id` for your code
and a `title` for the user:

```tsx
import { SegmentedControl } from "@crosstive/controls";
import { useState } from "react";

const views = [
  { id: "day", title: "Day" },
  { id: "week", title: "Week" },
  { id: "month", title: "Month" },
];

export function CalendarHeader() {
  const [view, setView] = useState("week");

  return (
    <SegmentedControl
      style={{ height: 36 }}
      options={views}
      selected={view}
      onChanged={({ id }) => setView(id)}
    />
  );
}
```

## Picker

For more options. It shows the one that is on, and opens the list when touched:

```tsx
import { Picker } from "@crosstive/controls";
import { useState } from "react";

const countries = [
  { id: "kr", title: "South Korea" },
  { id: "jp", title: "Japan" },
  { id: "us", title: "United States" },
];

export function CountryField() {
  const [country, setCountry] = useState<string>();

  return (
    <Picker
      style={{ height: 44 }}
      label="Country"
      placeholder="Choose a country"
      options={countries}
      selected={country}
      onChanged={({ id }) => setCountry(id)}
    />
  );
}
```

`displayIOS="wheel"` draws iOS's wheel, which needs about 200 points of height. While
nothing is selected, it begins with a row that shows the `placeholder`. Android and
the web draw the menu.

## MenuArea

Opens a menu over content of your own. The area is invisible: lay it over the
content, inside the same `View`:

```tsx
import { MenuArea } from "@crosstive/controls";
import { StyleSheet, Text, View } from "react-native";

export function MessageRow({
  text,
  copy,
  remove,
}: {
  text: string;
  copy: () => void;
  remove: () => void;
}) {
  return (
    <View>
      <Text>{text}</Text>
      <MenuArea
        style={StyleSheet.absoluteFill}
        label={`Actions for ${text}`}
        longPress
        items={[
          { id: "copy", title: "Copy", symbolIOS: "doc.on.doc" },
          {
            id: "delete",
            title: "Delete",
            symbolIOS: "trash",
            destructive: true,
          },
        ]}
        onChosen={({ id }) => (id === "copy" ? copy() : remove())}
      />
    </View>
  );
}
```

- A tap opens it, or a long press with `longPress`. On the web that is a long
  touch or the right mouse button.
- `checked` puts a check mark on an item, for a setting inside the menu.
- `symbolIOS` is the name of an
  [SF Symbol](https://developer.apple.com/sf-symbols/). Android's menus have no
  icons, and Android shows a `destructive` item as the others; iOS and the web draw
  it in red.
- The area takes the touches of what lies under it. A row that also opens on a tap
  keeps its `onPress` when the area covers only its menu button.

## How they look

- **iOS** draws UIKit's controls, with Liquid Glass from iOS 26 on.
- **Android** draws Material 3, in the colors of the user's wallpaper from Android
  12 on.
- **The web** draws the browser's own fields.

`color` sets the slider's line and the option that is on, as `#RRGGBB`. All of
them follow the light or dark appearance of the app.
