# DatePicker Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to DatePicker.

- **Values never pass through a locale or a formatter that parses.** Each
  platform reads the text with a fixed pattern of ASCII digits
  (`ios/DateText.swift`, `android/DateText.kt`, `web/index.ts`) and writes it
  with a locale-free format. Texts of one mode sort as their values do, so
  bounds compare as strings.
- **Time zones.** A `date` is read at noon (bounds at 00:00 and 23:59), which
  exists in every zone, so a day never moves. A `time` is read on 2001-01-01
  in GMT on iOS, and as plain hours and minutes on Android, so no summer-time
  change moves it. A `date-time` is read in the device's zone; a time in a gap
  moves to the next one that exists.
- **iOS 12/24 hours** go through the locale's hour cycle (`hours=h23`/`h12`):
  UIDatePicker has no other switch. `Locale.Components` on iOS 16 and later,
  the locale identifier's keyword before.
- **Android uses the platform dialogs**, not Material's: the template's
  theme is AppCompat, and `MaterialDatePicker` needs a Material theme. The
  calendar's header takes the device's language until it hears of a
  configuration change, so the module dispatches the localized one to it.
  `accentColor` needs a theme resource Android cannot build at run time.
- **Android bounds.** A `DatePicker` limits itself to 1900 to 2100 unless
  told otherwise, so both bounds are always set: the given ones, or
  0001-01-01 and 9999-12-31, every day a value can name. The view clamps what
  the user chose (a clock, or a day with the time it keeps, can pass a bound)
  and shows the clamped value.
- **The view is controlled.** After reporting `changed` it waits 250 ms for
  props with the reported `value`; props with another value in that time may
  predate the report, so they wait too. Without that answer it shows the
  last props' `value` again, and while a finger or a decelerating wheel is on
  the picker (a scroll view tracking or decelerating on iOS, a touch on
  Android) it waits another 250 ms. Only props other than `value`, `enabled`,
  `accentColor`, and `appearance` rebuild the picker.
- **iOS `pick` settles however the sheet goes**: the buttons, a swipe, a tap
  outside, or the app dismissing a controller under it (a `Modal` closed from
  code), which UIKit does without making the sheet `isBeingDismissed`; the
  sheet then reads `presentingViewController` after `viewDidDisappear`. A
  presentation UIKit refuses is `busy`.
- **The web's field keeps a value outside the bounds while the user types**, because the
  first digit of a year is a year too. It moves into them on Enter or when the field
  loses focus.
- **The web** throws `not-allowed` when the page has no user activation, and
  for a `NotAllowedError` from `showPicker`.
- **Verify:** type-check Swift for iOS 15.1 and 27.0, compile Kotlin against
  android.jar, run the DateText cases in several time zones, then the
  module's conformance suite on a device (`date-picked` and `date-cancelled`
  need a person).
