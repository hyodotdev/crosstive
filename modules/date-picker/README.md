# @crosstive/date-picker

The system's date and time pickers, as a modal picker and as a view in the screen, implemented in Swift and Kotlin, and in TypeScript on the web.

**Works on:** iOS, Android, Web.

```tsx
import { useState } from "react";
import { DatePicker, DatePickerView } from "@crosstive/date-picker";

// The system's own dialog. On the web, call it from a tap or a key press.
const day = await DatePicker.pick({ mode: "date" }); // "2026-12-24", or null when cancelled

// The picker as a part of your screen.
export function DayField() {
  const [day, setDay] = useState("2026-12-22");
  return (
    <DatePickerView
      value={day}
      onChanged={({ value }) => setDay(value)}
      style={{ height: 216 }}
    />
  );
}
```

Values are text without a time zone: `2026-12-22`, `14:30`, `2026-12-22T14:30`.
The view shows `value`: a choice that does not come back as `value` within
250 ms is undone.

## Install

```bash
npx crosstive add date-picker
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, sizes, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/date-picker). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/date-picker/generated/reference.md),
which is generated from the module's Rust spec.
