---
title: AgeRange
description: Asks for the user's age range, which the user or a guardian told Apple or Google Play, and tells what the law asks of the app. Implemented in Swift and Kotlin.
generated: api age-range
---

```bash
npx crosstive add age-range
```

```ts
import { AgeRange } from "@crosstive/age-range";

const age = await AgeRange.request([13, 16, 18]);
if (age === null) {
  // Not shared. Show what fits everyone.
} else if (age.atLeast >= 18) {
  // An adult.
}
```

You get a range such as 16 to 17, never a birthday. Apple and Google know it
from the account, and ask the user or a guardian before they share it.

## Setup

- **iOS** requires the Declared Age Range capability: turn it on for your app's ID
  in Apple's developer account, add the entitlement in `crosstive.json`, and
  build the app again:

  ```json
  {
    "ios": {
      "entitlements": {
        "com.apple.developer.declared-age-range": true
      }
    }
  }
  ```

- **Android** needs an app that was installed from Google Play. Set the ages in
  the Play Console on the **Age signals** page; without them the ranges are 0 to
  12, 13 to 15, 16 to 17, and 18 or older.

## Ask for the range

`ages` are the ages that matter to your app: one to three of them, at least two
years apart. On iOS they make the ranges; Google Play uses those of the Play
Console, so set the same ones there.

| For `[13, 16, 18]`, a user of | `atLeast` | `under` |
| ----------------------------- | --------- | ------- |
| 9                             | `0`       | `13`    |
| 14                            | `13`      | `16`    |
| 17                            | `16`      | `18`    |
| 40                            | `18`      | `null`  |

Compare with `atLeast`, and treat `null` like the youngest user:

```ts
import { AgeRange, AgeRangeError } from "@crosstive/age-range";

export async function mayChat(): Promise<boolean> {
  try {
    const age = await AgeRange.request([13, 18]);
    return (age?.atLeast ?? 0) >= 13;
  } catch (error) {
    if (!(error instanceof AgeRangeError)) throw error;
    return false; // older systems, no Google Play, or no network
  }
}
```

Call `request` when the user opens what depends on it, not when the app starts.
The system remembers the answer, so asking again shows nothing in most cases.
Do not keep the answer for long: a birthday changes it, and so can a guardian.

`source` tells how sure the age is: `"user"` and `"guardian"` said it,
`"estimated"` is Google's guess, and `"verified"` was checked, for example with an
ID card.

## What a law asks for

Some places require apps to use the age range. `requirements()` tells what
applies to this user:

```ts
import { AgeRange } from "@crosstive/age-range";

const requirements = await AgeRange.requirements();
if (requirements.includes("age-range")) {
  await AgeRange.request([13, 16, 18]);
}
```

| Requirement        | The app has to                                                                         |
| ------------------ | -------------------------------------------------------------------------------------- |
| `age-range`        | Call `request` and act on the answer                                                   |
| `update-notice`    | Call `showUpdateNoticeIOS` after a significant change, such as a new chat              |
| `parental-consent` | Wait for a guardian's consent to a significant change; this module does not ask for it |

The list is empty where nothing applies, and before iOS 26.2. Google Play reports
`age-range` only. Which laws apply to your app, and what they call a significant
change, is a question for a lawyer, not for this module.

On Android, `changeApprovalAndroid` tells whether a guardian allows the last
significant change you declared in the Play Console. Keep the new feature off
unless it is `"approved"` or `null`.

## Rules for the data

Google allows this age range for age-appropriate content and for following the
law, and for nothing else: no advertising, marketing, profiles, or analytics.
Apple asks for the same care. Do not log it or send it to other services.

## Errors

| Code                    | When                                                          | Then                                            |
| ----------------------- | ------------------------------------------------------------- | ----------------------------------------------- |
| `unavailable`           | iOS before 26, or a device Google Play does not support       | Ask in your own way, or show what fits everyone |
| `play-unavailable`      | Google Play is missing or too old, or did not install the app | The same; it is normal in a build of your own   |
| `verification-required` | The law asks the user to confirm their age in Google Play     | Tell the user to open the Play Store            |
| `invalid-input`         | Not one to three ages at least two years apart                | Change `ages`                                   |
| `busy`                  | The app is not on screen                                      | Call it from a screen                           |
| `network`               | No network, or a passing failure                              | Try again later                                 |
| `failed`                | Another failure; `message` holds it                           | On iOS, check the entitlement                   |

## Try it

- **iOS**: in **Settings**, under **Developer**, a sandbox Apple Account can have
  test ages.
- **Android**: Google Play answers for an app from a test track, for the accounts
  under **License testing** in the Play Console.

## Platform notes

- **Apple TV and the web** have no age range: every call rejects with
  `unavailable`.
- **iOS** returns `null` when the user closes the question, and also when the
  account shares no age with any app. The two cannot be told apart.
- **Android** marks a user under supervision with `installIdAndroid`. Google Play sends
  it to your server when a guardian no longer allows the app.

## Coming from `expo-age-range`

- `request([13, 18])` replaces
  `requestAgeRangeAsync({ threshold1: 13, threshold2: 18 })`.
- `atLeast` and `under` replace `lowerBound` and `upperBound`, and mean the same
  on both platforms.
- An age that is not shared is `null`, not an error.
