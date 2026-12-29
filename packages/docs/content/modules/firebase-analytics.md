---
title: FirebaseAnalytics
description: Google Analytics for Firebase on iOS and Android, implemented in Swift and Kotlin on Firebase's SDK and configured from crosstive.json without Google's config files. Events with ecommerce items, screen views, user IDs and properties, and consent mode, with an error for every value Analytics would drop.
generated: api firebase-analytics
---

```bash
npx crosstive add firebase-analytics
```

```ts
import { FirebaseAnalytics } from "@crosstive/firebase-analytics";

await FirebaseAnalytics.logEvent("share", {
  content_type: "photo",
  item_id: "photo-42",
});
```

The event shows in the Analytics dashboard of your Firebase project, next to
the first opens, sessions, and engagement Analytics measures without code. An
event Analytics would drop without a word, such as one with a parameter name
of 41 characters, rejects with `invalid-input` and a message that names the
rule instead.

## Setup

**1. Firebase console.** In one Firebase project with Google Analytics turned
on (**Project settings > Integrations > Google Analytics**), add an iOS app
with the app's bundle ID and an Android app with its package name. Download
each app's config file only to copy values from it; the app does not ship the
files.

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
`client_info.android_client_info.package_name` is the app's. The same keys
serve [`@crosstive/firebase-crashlytics`](/modules/firebase-crashlytics) and
[`@crosstive/firebase-messaging`](/modules/firebase-messaging); set them once.

**2. `crosstive.json`.**

```json
{
  "ios": {
    "infoPlist": {
      "FirebaseAppID": "1:<project number>:ios:<app hash>",
      "FirebaseAPIKey": "<ios api key>",
      "FirebaseProjectID": "<project id>",
      "FirebaseSenderID": "<project number>"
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

Then build the app again. Analytics starts with the app on both platforms,
before any JavaScript runs, so the first open and the first session are
counted.

- **A build without the three `android.values` fails** with
  `ANDROID_VALUE_MISSING`. A build that sets them to `""` runs without
  Firebase, and every member rejects with `not-configured`.
- **Without the four iOS keys** every member rejects with `not-configured`.
  Nothing fails at launch.
- **Automatic screen reporting is off.** A React Native app is one activity
  and one view controller, so the SDK would report one screen for the whole
  app. The module sets `FirebaseAutomaticScreenReportingEnabled` to `false`
  on iOS and `google_analytics_automatic_screen_reporting_enabled` to
  `false` on Android; report screens with `logScreenView`, below. An app that
  sets the iOS key to another value fails the build with `CONFIG_INVALID`.

## Typed events

Name each event and its parameters once, so a typo fails `tsc` instead of
creating a new event in the dashboard. Use
[Google's recommended events](https://support.google.com/analytics/answer/9267735)
where one fits: the dashboard has reports for them.

```ts
// analytics.ts
import {
  FirebaseAnalytics,
  FirebaseAnalyticsError,
} from "@crosstive/firebase-analytics";

type Events = {
  login: { method: "email" | "google" | "apple" };
  share: { content_type: string; item_id: string };
  tutorial_complete: { step_count: number };
};

export function track<Name extends keyof Events>(
  name: Name,
  params: Events[Name],
): void {
  FirebaseAnalytics.logEvent(name, params).catch(reportAnalyticsError);
}

export function reportAnalyticsError(error: unknown): void {
  // not-configured: a build without the Firebase keys, such as a local one.
  if (
    error instanceof FirebaseAnalyticsError &&
    error.code === "not-configured"
  ) {
    return;
  }
  console.error(error); // invalid-input names the rule the call broke
}
```

```ts
track("share", { content_type: "photo", item_id: photo.id });
```

`track` does not wait for the promise: Analytics only queues the event on the
device and uploads it later. A rejection goes to the console.

## Screens

Report a screen each time the route changes. With
[`@crosstive/router`](/guides/navigation), read the path in the root layout:

```tsx
// app/_layout.tsx
import { Stack, usePathname } from "@crosstive/router";
import { useEffect } from "react";
import { FirebaseAnalytics } from "@crosstive/firebase-analytics";
import { reportAnalyticsError } from "../analytics";

// One screen per file, not per ID: /items/42 is reported as /items/[id].
const screenName = (path: string) =>
  path.replace(/^\/items\/[^/]+$/, "/items/[id]");

export default function Layout() {
  const pathname = usePathname();
  useEffect(() => {
    FirebaseAnalytics.logScreenView(screenName(pathname)).catch(
      reportAnalyticsError,
    );
  }, [pathname]);
  return <Stack />;
}
```

With React Navigation's own container, report the focused route by name:

```tsx
import {
  NavigationContainer,
  useNavigationContainerRef,
  type ParamListBase,
} from "@react-navigation/native";
import { useRef, type ReactNode } from "react";
import { FirebaseAnalytics } from "@crosstive/firebase-analytics";
import { reportAnalyticsError } from "./analytics";

export function Navigation({ children }: { children: ReactNode }) {
  const navigation = useNavigationContainerRef<ParamListBase>();
  const current = useRef<string | undefined>(undefined);
  const report = () => {
    const name = navigation.getCurrentRoute()?.name;
    if (!name || name === current.current) return;
    current.current = name;
    FirebaseAnalytics.logScreenView(name).catch(reportAnalyticsError);
  };
  return (
    <NavigationContainer
      ref={navigation}
      onReady={report}
      onStateChange={report}
    >
      {children}
    </NavigationContainer>
  );
}
```

`logScreenView(name, screenClass)` sends Google's `screen_view` event with
`screen_name`, and `screen_class` when you pass one. With `null`, Analytics
sets the class to the app's activity on Android and its view controller on
iOS.

## Signed-in users

```ts
import { FirebaseAnalytics } from "@crosstive/firebase-analytics";

export async function signedIn(account: { id: string; plan: "free" | "pro" }) {
  await FirebaseAnalytics.setUserId(account.id);
  await FirebaseAnalytics.setUserProperties({ plan: account.plan });
  await FirebaseAnalytics.logEvent("login", { method: "email" });
}

export async function signedOut() {
  await FirebaseAnalytics.setUserId(null);
  await FirebaseAnalytics.setUserProperties({ plan: null });
}
```

The user ID joins one person's sessions across devices in reports. Use an ID
from your own system; Google's policy forbids an email address, a name, or
anything else that identifies the person. Register each user property under
**Analytics > Custom definitions** in the Firebase console to see it in
reports.

## Purchases

The store events take a list of products under `items`, the only parameter
that takes a list:

```ts
import { FirebaseAnalytics } from "@crosstive/firebase-analytics";

type Order = {
  id: string;
  total: number;
  lines: { sku: string; name: string; price: number; quantity: number }[];
};

export async function purchased(order: Order) {
  await FirebaseAnalytics.logEvent("purchase", {
    transaction_id: order.id,
    currency: "USD",
    value: order.total,
    items: order.lines.map((line) => ({
      item_id: line.sku,
      item_name: line.name,
      price: line.price,
      quantity: line.quantity,
    })),
  });
}
```

`value` with `currency` is what the revenue reports add up. Analytics logs
`in_app_purchase` by itself for purchases through the App Store and Google
Play; log `purchase` for what the stores do not sell, so revenue is not
counted twice.

## Consent

**Ask before collecting anything.** Turn collection off and deny every
consent type until the user answers:

```json
{
  "ios": {
    "infoPlist": {
      "FIREBASE_ANALYTICS_COLLECTION_ENABLED": false,
      "GOOGLE_ANALYTICS_DEFAULT_ALLOW_ANALYTICS_STORAGE": false,
      "GOOGLE_ANALYTICS_DEFAULT_ALLOW_AD_STORAGE": false,
      "GOOGLE_ANALYTICS_DEFAULT_ALLOW_AD_USER_DATA": false,
      "GOOGLE_ANALYTICS_DEFAULT_ALLOW_AD_PERSONALIZATION_SIGNALS": false
    }
  },
  "android": {
    "metaData": {
      "firebase_analytics_collection_enabled": "false",
      "google_analytics_default_allow_analytics_storage": "false",
      "google_analytics_default_allow_ad_storage": "false",
      "google_analytics_default_allow_ad_user_data": "false",
      "google_analytics_default_allow_ad_personalization_signals": "false"
    }
  }
}
```

Then act on the answer:

```ts
import { FirebaseAnalytics } from "@crosstive/firebase-analytics";

export async function answerConsent(answer: {
  analytics: boolean;
  ads: boolean;
}) {
  await FirebaseAnalytics.setConsent({
    analyticsStorage: answer.analytics,
    adStorage: answer.ads,
    adUserData: answer.ads,
    adPersonalization: answer.ads,
  });
  await FirebaseAnalytics.setCollectionEnabled(answer.analytics);
}
```

- **Both choices are kept** on the device and override `crosstive.json` at
  later starts, before any JavaScript runs, so call `answerConsent` once per
  answer, not at every start.
- **`setConsent` changes only the types you pass.** A field left out or
  `null` keeps its state.
- **Consent without the collection switch** is Google's advanced consent
  mode: with `analyticsStorage` denied, Analytics still sends events without
  the app instance ID or any other identifier, and `appInstanceId()` resolves
  `null`. Leave the two collection keys out of `crosstive.json` to work
  that way.
- **Withdrawing consent:** `reset()` deletes all Analytics data on the device
  and starts a new app instance ID.

## Advertising ID

- **iOS collects no IDFA.** The module installs Firebase's
  `FirebaseAnalyticsCore`, which leaves out Google's ad identity library, so
  Analytics does not read the advertising identifier. Google's guide also
  asks that the app not link Apple's AdSupport framework, which an ads SDK
  such as [`@crosstive/google-mobile-ads`](/modules/google-mobile-ads) links;
  with one installed, answer the App Store privacy questions as an app that
  collects the IDFA. Your answers also cover what Analytics always collects;
  Firebase lists it in
  [Data disclosure for Apple's App Store](https://firebase.google.com/docs/ios/app-store-data-collection).
  Analytics reads the vendor identifier (IDFV) too; to stop it, set
  `"ios": { "infoPlist": { "GOOGLE_ANALYTICS_IDFV_COLLECTION_ENABLED": false } }`.
  Measuring ads with the IDFA is not offered yet.
- **Android collects the advertising ID by default**, as Google's SDK does,
  and the SDK adds the `com.google.android.gms.permission.AD_ID` permission to
  the app, so Play Console asks about the advertising ID. To stop Analytics
  from reading it, set:

  ```json
  {
    "android": {
      "metaData": { "google_analytics_adid_collection_enabled": "false" }
    }
  }
  ```

  The permission stays in the app. Denied `adStorage` consent also keeps
  Analytics from reading the ID.

## See events as they happen

Analytics uploads events about once an hour. In DebugView
(**Analytics > DebugView** in the Firebase console) a device in debug mode
shows each event within seconds.

- **iOS:** start the app with the argument `-FIRDebugEnabled`: in Xcode under
  **Product > Scheme > Edit Scheme > Run > Arguments**, or on a simulator:

  ```bash
  xcrun simctl launch booted <bundle id> -FIRDebugEnabled
  ```

  Debug mode stays on until the app starts once with `-FIRDebugDisabled`.

- **Android:**

  ```bash
  adb shell setprop debug.firebase.analytics.app <package name>
  ```

  Debug mode stays on until `adb shell setprop debug.firebase.analytics.app .none.`.

## What you get

**Parameter values.** Analytics stores text, integers, and decimals; the
module converts each JSON value:

| JavaScript value         | Sent as                                                                 |
| ------------------------ | ----------------------------------------------------------------------- |
| `"text"`                 | Text, up to 100 characters                                              |
| `3`, `-1`, `0`           | An integer (`Int64` on iOS, `Long` on Android), so reports can count it |
| `12.5`                   | A decimal (`Double`)                                                    |
| `true`, `false`          | The integer `1` or `0`; Analytics has no booleans                       |
| `null`                   | Left out; in `setDefaultEventParams`, clears that parameter             |
| a list under `items`     | A list of products, each an object of text and numbers                  |
| any other list or object | Rejected with `invalid-input`                                           |

A number is sent as an integer when it has no fractional part and fits in 64
bits. Characters are counted as Unicode code points.

**Limits.** Each one is checked before the call reaches the SDK, which would
otherwise drop the event, the parameter, or the property:

| Rule                                                                                  | Applies to                                 |
| ------------------------------------------------------------------------------------- | ------------------------------------------ |
| Starts with an ASCII letter; only letters, digits, and `_`; up to 40 characters       | Event names, parameter names, `items` keys |
| Up to 24 characters, same characters                                                  | User property names                        |
| Does not start with `firebase_`, `google_`, or `ga_`                                  | Every name                                 |
| Not one of the events Analytics logs itself, such as `first_open` and `session_start` | Event names                                |
| Not `first_open_time`, `last_deep_link_referrer`, or `user_id`                        | User property names                        |
| Up to 25 parameters                                                                   | An event; one `setDefaultEventParams` call |
| Up to 100 characters                                                                  | Text values, `screenName`, `screenClass`   |
| Up to 36 characters                                                                   | User property values                       |
| Not empty, up to 256 characters                                                       | `setUserId`                                |
| A positive number of milliseconds                                                     | `setSessionTimeout`                        |
| Up to 200 products                                                                    | `items`                                    |

The limits are those of a standard Google Analytics property, from Google's
[collection limits](https://support.google.com/analytics/answer/9267744),
the [SDK reference](https://firebase.google.com/docs/reference/android/com/google/firebase/analytics/FirebaseAnalytics),
and the [ecommerce guide](https://developers.google.com/analytics/devguides/collection/ga4/ecommerce).
Analytics 360 allows longer text, which the module still limits to 100
characters. Two limits are not checked, because they span many calls: 500
distinct event names, and 25 user properties.

- **`setDefaultEventParams`** adds parameters to every later event, the
  automatic ones included; an event's own parameter of the same name wins.
  They are kept across starts until you clear them with `null`.
- **`setUserProperties`** sets each property given; `null` removes one. The
  whole call is checked before any property is set.
- **`setCollectionEnabled`** is kept across starts and overrides
  `crosstive.json`.
- **`appInstanceId()`** is Analytics' ID of this install, as BigQuery exports
  and the Measurement Protocol use it; `null` while `analyticsStorage` is
  denied.
- **`sessionId()`** is the number of the current session, the start time in
  seconds, as Google's reports have it; `null` while there is none: before the first session, after the
  session timeout, with collection off, or with `analyticsStorage`
  denied.
- **`setSessionTimeout(timeoutMs)`** sets how long the app may stay in the
  background before the next use starts a new session; 30 minutes
  (`1_800_000`) unless set. Google does not document whether the SDKs keep it
  across starts, so set it at every start.
- **`reset()`** deletes all Analytics data on the device and starts a new app
  instance ID.

## Errors

| Code             | When                                                                                                      |
| ---------------- | --------------------------------------------------------------------------------------------------------- |
| `not-configured` | The Firebase keys are missing from `crosstive.json`, or empty.                                            |
| `invalid-input`  | A name or value breaks a rule in the table above; `message` names it. Nothing of the call is sent.        |
| `failed`         | On Android, Analytics could not read the app instance ID or the session. `message` says what it reported. |

## Coming from `@react-native-firebase/analytics`

- **No `GoogleService-Info.plist`, `google-services.json`, or Google Services
  Gradle plugin.** The keys go in `crosstive.json`.
- **Errors instead of dropped data.** A name, a value, or a count that
  Analytics would drop rejects with `invalid-input`.
- **One `logEvent` for every event.** There are no `logPurchase`,
  `logLogin`, or other helpers; pass Google's event name, as in the typed
  helper above.
- **Names:** `getAppInstanceId` is `appInstanceId`, `getSessionId` is
  `sessionId`, `resetAnalyticsData` is `reset`,
  `setAnalyticsCollectionEnabled` is `setCollectionEnabled`,
  `setDefaultEventParameters` is `setDefaultEventParams`, and
  `logScreenView({ screen_name, screen_class })` takes two arguments.
- **Booleans are sent as `1` and `0`.**
- **`setSessionTimeoutDuration(milliseconds)`** is `setSessionTimeout(timeoutMs)`.
- **No IDFA on iOS** without any Podfile setting; see
  [Advertising ID](#advertising-id).

## Platform notes

- **Android starts Analytics with the process**, from the `android.values`,
  before the module runs. **iOS starts it inside `FirebaseApp.configure`**,
  which the module calls when the app launches, unless the app or another
  Firebase module configured Firebase first with the same keys.
- **Crashlytics reports carry the events** logged before a crash when
  [`@crosstive/firebase-crashlytics`](/modules/firebase-crashlytics) is
  installed too.
- **Analytics needs no permission prompt.** It uploads over the network when
  it can and keeps events on the device until then.
- **On Apple TV and the web** every member rejects with `unavailable`.
