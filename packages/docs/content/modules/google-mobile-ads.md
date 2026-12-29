---
title: GoogleMobileAds
description: Google AdMob banners, native ads drawn in the app's colors, interstitial, rewarded, and app open ads, and Google's consent form, implemented in Swift and Kotlin on Google's SDKs.
generated: api google-mobile-ads
---

```bash
npx crosstive add google-mobile-ads
```

```tsx
import { useState } from "react";
import { Platform } from "react-native";
import { BannerAd, GoogleMobileAds } from "@crosstive/google-mobile-ads";

// Once, when the app starts: ask for consent where the law wants it, then start.
export async function startAds() {
  if (Platform.OS === "web" || Platform.isTV) return; // they have no ads
  try {
    await GoogleMobileAds.updateConsent();
    await GoogleMobileAds.showConsentForm();
  } catch {
    // Offline: the answer from an earlier start still counts.
  }
  const { canRequestAds } = await GoogleMobileAds.consent();
  if (canRequestAds) await GoogleMobileAds.start();
}

export function Banner() {
  const [height, setHeight] = useState(60);
  return (
    <BannerAd
      unitId="ca-app-pub-3940256099942544/9214589741" // Google's test banner
      style={{ height }}
      onLoaded={(size) => setHeight(size.height)}
    />
  );
}
```

## Setup

Create the app in [AdMob](https://admob.google.com) for iOS and for Android,
and put each app ID in `crosstive.json`:

```json
{
  "ios": {
    "infoPlist": {
      "GADApplicationIdentifier": "ca-app-pub-<publisher id>~<ios app id>",
      "SKAdNetworkItems": [
        { "SKAdNetworkIdentifier": "cstr6suwn9.skadnetwork" }
      ],
      "NSUserTrackingUsageDescription": "Your data is used to show ads that suit you."
    }
  },
  "android": {
    "metaData": {
      "com.google.android.gms.ads.APPLICATION_ID": "ca-app-pub-<publisher id>~<android app id>"
    }
  }
}
```

Then build the app again.

- **`SKAdNetworkItems`** lets ad networks measure installs on iOS. Copy the
  whole list from Google's
  [SKAdNetwork page](https://developers.google.com/admob/ios/3p-skadnetworks);
  the example shows only Google's own entry. Add the entries of each
  mediation network you use to the same list.
- **`NSUserTrackingUsageDescription`** is needed only when the app asks for
  Apple's tracking permission, as the next section does. Add
  [`@crosstive/tracking-transparency`](/modules/tracking-transparency) for it.
- **Without an app ID** the app still starts. Every member that needs Google
  rejects with `not-configured`, and the views stay empty.
- While you build the app, use Google's sample app IDs,
  `ca-app-pub-3940256099942544~1458002511` on iOS and
  `ca-app-pub-3940256099942544~3347511713` on Android, with the test units
  [below](#test-ads).

## Start: consent, then the SDK

Ask for consent at every app start, before the first ad. Google's consent
form covers the GDPR in Europe and the privacy laws of some US states; it
shows only to the users it applies to. On iOS, Apple's tracking prompt comes
after it.

This example also uses [TrackingTransparency](/modules/tracking-transparency).

```bash
npx crosstive add tracking-transparency
```

```ts
import { GoogleMobileAds } from "@crosstive/google-mobile-ads";
import { TrackingTransparency } from "@crosstive/tracking-transparency";
import { Platform } from "react-native";

/** Settles consent and starts the SDK. Resolves `false` when no ad may load. */
export async function startAds(): Promise<boolean> {
  if (Platform.OS === "web" || Platform.isTV) return false; // they have no ads
  try {
    await GoogleMobileAds.updateConsent();
    await GoogleMobileAds.showConsentForm(); // returns at once when not required
  } catch {
    // Offline or a form error: the answer from an earlier start still counts.
  }
  // iOS only; `permission()` is null on Android.
  if (TrackingTransparency.permission() === "not-asked") {
    await TrackingTransparency.requestPermission();
  }
  const { canRequestAds } = await GoogleMobileAds.consent();
  if (!canRequestAds) return false;
  await GoogleMobileAds.start();
  return true;
}
```

`start` runs once; later calls return at once, so call `startAds()` wherever a
screen first needs ads. Banners and native ads wait for `start` before they
load, so a screen can render them early. `load` starts the SDK itself.

When the AdMob **Privacy & messaging** page has an IDFA explainer message,
Google's form asks for Apple's permission itself, and `permission()` is no longer
`not-asked` after it.

### A privacy settings button

Users in Europe must be able to change their answer. Offer a button when
`privacyOptionsRequired` is `true`:

```tsx
import { GoogleMobileAds } from "@crosstive/google-mobile-ads";
import { useEffect, useState } from "react";
import { Button } from "react-native";

export function PrivacySettingsButton() {
  const [required, setRequired] = useState(false);
  useEffect(() => {
    GoogleMobileAds.consent().then(
      (state) => setRequired(state.privacyOptionsRequired),
      console.warn,
    );
  }, []);
  if (!required) return null;
  return (
    <Button
      title="Privacy settings"
      onPress={() => GoogleMobileAds.showPrivacyOptions().catch(console.warn)}
    />
  );
}
```

## Test ads

Never load real ads while you develop: clicking your own ads can get the
AdMob account suspended. Use Google's test units, which always fill:

| Format                | iOS                                      | Android                                  |
| --------------------- | ---------------------------------------- | ---------------------------------------- |
| Adaptive banner       | `ca-app-pub-3940256099942544/2435281174` | `ca-app-pub-3940256099942544/9214589741` |
| Fixed banner          | `ca-app-pub-3940256099942544/2934735716` | `ca-app-pub-3940256099942544/6300978111` |
| Interstitial          | `ca-app-pub-3940256099942544/4411468910` | `ca-app-pub-3940256099942544/1033173712` |
| Rewarded              | `ca-app-pub-3940256099942544/1712485313` | `ca-app-pub-3940256099942544/5224354917` |
| Rewarded interstitial | `ca-app-pub-3940256099942544/6978759866` | `ca-app-pub-3940256099942544/5354046379` |
| App open              | `ca-app-pub-3940256099942544/5575463023` | `ca-app-pub-3940256099942544/9257395921` |
| Native                | `ca-app-pub-3940256099942544/3986624511` | `ca-app-pub-3940256099942544/2247696110` |
| Native video          | `ca-app-pub-3940256099942544/2521693316` | `ca-app-pub-3940256099942544/1044960115` |

To see your own units on a device without risk, make it a test device. The
SDK prints the device's ID in the log the first time it loads an ad:

```ts
import { GoogleMobileAds } from "@crosstive/google-mobile-ads";

if (__DEV__) {
  await GoogleMobileAds.configure({ testDeviceIds: ["<id from the log>"] });
  // Each unit, what it loaded, and why a request failed.
  await GoogleMobileAds.openAdInspector();
}
```

`configure` replaces every setting it was given before, so pass all of them
in one call: test devices, `maxContentRating`, `childDirected`,
`underAgeOfConsent`, `volume`, and `muted`.

Google has one setting for `childDirected` and `underAgeOfConsent`. Either one as `true`
asks for ads fit for children, and `false` is the same as leaving it out.

To test the consent form outside Europe, pass
`{ debugGeography: "eea", testDeviceIds: ["<id from the log>"] }` to
`updateConsent`, and `resetConsent()` to see it again.

The examples below share these units, and one way to show a full-screen ad
that the [app open example](#an-app-open-ad) relies on:

```ts
// ads.ts
import {
  type AdRequest,
  type FullScreenFormat,
  GoogleMobileAds,
} from "@crosstive/google-mobile-ads";
import { Platform } from "react-native";

const unit = (ios: string, android: string) =>
  `ca-app-pub-3940256099942544/${Platform.OS === "ios" ? ios : android}`;

export const units = {
  banner: unit("2435281174", "9214589741"),
  interstitial: unit("4411468910", "1033173712"),
  rewarded: unit("1712485313", "5224354917"),
  appOpen: unit("5575463023", "9257395921"),
  native: unit("3986624511", "2247696110"),
};

const hasAds = Platform.OS !== "web" && !Platform.isTV;

/** Whether `load` holds an ad for `unitId`; never on the web and Apple TV. */
export const adReady = async (unitId: string) =>
  hasAds && (await GoogleMobileAds.isLoaded(unitId));

/** Loads the next ad if consent allows ads. After a failure, call it again later. */
export async function preload(
  format: FullScreenFormat,
  unitId: string,
  request?: AdRequest,
) {
  if (!hasAds) return;
  try {
    const { canRequestAds } = await GoogleMobileAds.consent();
    if (canRequestAds) await GoogleMobileAds.load(format, unitId, request);
  } catch {
    // Offline or no ad to show: `adReady` stays false.
  }
}

let showing = false;

/** Whether a full-screen ad of the app shows now. */
export const showingAd = () => showing;

/** Shows the ad `load` holds for `unitId`; `null` when none showed or no reward. */
export async function showAd(unitId: string) {
  showing = true;
  try {
    return await GoogleMobileAds.show(unitId);
  } catch {
    return null;
  } finally {
    showing = false;
  }
}
```

## A banner at the bottom

A banner is as wide as its view and picks its height from that width. Start at a
height of 1, because Android draws nothing in a view without one, then give it
the height `onLoaded` reports:

```tsx
import { BannerAd } from "@crosstive/google-mobile-ads";
import { useState } from "react";

import { units } from "./ads";

export function BottomBanner() {
  const [height, setHeight] = useState(1);
  return (
    <BannerAd
      unitId={units.banner}
      style={{ alignSelf: "stretch", height }}
      onLoaded={(size) => setHeight(size.height)}
      onFailed={() => setHeight(1)}
    />
  );
}
```

Put it below the screen's content, inside the safe area. The banner loads
again when its width changes, such as after a rotation, and stops when the
view is removed.

## A banner in a list

`inline-adaptive` takes a taller ad that fits a scrolling screen. `maxHeight`
caps it:

```tsx
import { BannerAd } from "@crosstive/google-mobile-ads";
import { useState } from "react";

import { units } from "./ads";

export function InlineBanner() {
  const [height, setHeight] = useState(1);
  return (
    <BannerAd
      unitId={units.banner}
      size="inline-adaptive"
      maxHeight={250}
      request={{ keywords: ["recipes"] }}
      style={{ alignSelf: "stretch", height }}
      onLoaded={(size) => setHeight(size.height)}
    />
  );
}
```

`banner`, `large-banner`, and `medium-rectangle` are fixed sizes of 320 × 50,
320 × 100, and 300 × 250 points.

## An interstitial between levels

Load the next ad after each level, also when none was ready, so one failed load
does not end the ads:

```tsx
import { useEffect } from "react";
import { Button } from "react-native";

import { adReady, preload, showAd, units } from "./ads";

export function NextLevelButton({ onNext }: { onNext: () => void }) {
  useEffect(() => {
    preload("interstitial", units.interstitial);
  }, []);

  const next = async () => {
    if (await adReady(units.interstitial)) await showAd(units.interstitial);
    preload("interstitial", units.interstitial);
    onNext(); // the game goes on with or without an ad
  };

  return <Button title="Next level" onPress={next} />;
}
```

`show` resolves when the user closes the ad. Each `load` keeps one ad per
unit and replaces the one it kept. An ad expires an hour after it loads; then
`isLoaded` returns `false` and `show` rejects with `not-loaded`.

## A rewarded ad

`show` resolves with the reward once the user closes the ad, or `null` when
they closed it before earning it:

```tsx
import { useEffect, useState } from "react";
import { Button } from "react-native";

import { adReady, preload, showAd, units } from "./ads";

export function ExtraLifeButton({ userId }: { userId: string }) {
  const [ready, setReady] = useState(false);

  const loadNext = async () => {
    setReady(false);
    // Google sends the user ID to your server when the reward is earned.
    await preload("rewarded", units.rewarded, { rewardUserId: userId });
    setReady(await adReady(units.rewarded));
  };

  useEffect(() => {
    loadNext();
  }, []);

  const watch = async () => {
    const reward = await showAd(units.rewarded);
    if (reward) addLives(reward.amount); // `reward.kind` is the name set in AdMob
    loadNext();
  };

  return (
    <Button title="Watch an ad for a life" disabled={!ready} onPress={watch} />
  );
}

declare function addLives(amount: number): void;
```

Grant rewards that matter on your server, from Google's
[server-side verification](https://developers.google.com/admob/ios/ssv)
callback, which carries `rewardUserId` and `rewardCustomData`.
`rewarded-interstitial` works the same way, without the opt-in button.

## An app open ad

Show it when the user comes back to the app. It stays valid for four hours:

```tsx
import { useEffect } from "react";
import { AppState } from "react-native";

import { adReady, preload, showAd, showingAd, units } from "./ads";

/** Shows an app open ad each time the app returns from the background. */
export function useAppOpenAd() {
  useEffect(() => {
    preload("app-open", units.appOpen);
    let away = false;
    const subscription = AppState.addEventListener("change", async (state) => {
      // On Android a full-screen ad sends the app to `background` too.
      if (state === "background" && !showingAd()) away = true;
      if (state !== "active" || !away) return;
      away = false;
      if (await adReady(units.appOpen)) await showAd(units.appOpen);
      preload("app-open", units.appOpen); // also after a failed load or an expired ad
    });
    return () => subscription.remove();
  }, []);
}
```

Show every full-screen ad through `showAd`, so the app open ad does not
follow one of them on Android.

## Native ads in a feed

`NativeAd` draws the ad in the app's colors, with every part Google requires.
Pick the `layout` that looks like the list around it:

| `layout`           | What it draws                                                                                                                  | For                      |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------ |
| `medium` (default) | The picture or video on top, then icon, headline, text, and the button                                                         | An ad on its own         |
| `small`            | One row: icon, headline, text, and the button, about 90 points high; it shows no picture                                       | Below or between content |
| `row`              | One row: icon, headline over one line of text with the badge, a small picture, and the button, 72 to 90 points high            | A list of chats          |
| `card`             | Icon, headline, advertiser, and badge, then text, the picture or video cropped to 180 points, and a button as wide as the card | A feed of posts          |

Google requires the video of a video ad to be seen, at 120 × 120 points or
more. `small` and `row` then put it beside the other parts and are 144 points
high, so take the height from `onLoaded` instead of a fixed one:

```tsx
import { NativeAd } from "@crosstive/google-mobile-ads";
import { useState } from "react";
import { FlatList, Text } from "react-native";

import { units } from "./ads";

function FeedAd() {
  const [height, setHeight] = useState<number | null>(1);
  if (height === null) return null; // no ad for this slot
  return (
    <NativeAd
      unitId={units.native}
      layout="card"
      backgroundColor="#FFFFFF"
      headlineColor="#111111"
      bodyColor="#555555"
      buttonColor="#1A73E8"
      buttonTextColor="#FFFFFF"
      cornerRadius={8}
      style={{ height }}
      onLoaded={(ad) => setHeight(ad.height)}
      onFailed={() => setHeight(null)}
    />
  );
}

type Row =
  { kind: "post"; id: string; title: string } | { kind: "ad"; id: string };

/** A native ad after every fifth post. */
export function Feed({ posts }: { posts: { id: string; title: string }[] }) {
  const rows = posts.flatMap((post, index): Row[] => {
    const row: Row = { kind: "post", ...post };
    return (index + 1) % 5 === 0
      ? [row, { kind: "ad", id: `ad-${post.id}` }]
      : [row];
  });
  return (
    <FlatList
      data={rows}
      keyExtractor={(row) => row.id}
      renderItem={({ item }) =>
        item.kind === "ad" ? <FeedAd /> : <Text>{item.title}</Text>
      }
    />
  );
}
```

`badgeText` is the word that marks the ad, `Ad` unless you set it in the user's
language. `fontFamily` and `headlineFontFamily` name a font of your app as a
`Text` style does.

Each view holds one ad and destroys it when it is removed or loads another.
`onLoaded` comes again with a new `height` when the width changes.
`videoMuted` decides how the next video starts; it does not change the one
playing.

## Events

| Event                                                 | Where                                   | When                                      |
| ----------------------------------------------------- | --------------------------------------- | ----------------------------------------- |
| `onLoaded`                                            | `BannerAd` (size), `NativeAd` (content) | An ad arrived; a banner also on a refresh |
| `onFailed`                                            | `BannerAd`, `NativeAd`                  | No ad arrived; `errorCode` is Google's    |
| `onImpressionRecorded`                                | `BannerAd`, `NativeAd`                  | Google counted the ad as seen             |
| `onClicked`, `onPaid`                                 | `BannerAd`, `NativeAd`                  | The user touched the ad; it earned money  |
| `GoogleMobileAds.onClicked`, `GoogleMobileAds.onPaid` | full-screen ads                         | The same, with the ad's `unitId`          |

`onPaid` reports the revenue in the currency's units, such as `0.0012` USD,
for apps with impression-level ad revenue turned on in AdMob.

## Errors

| Code             | When                                                                                      |
| ---------------- | ----------------------------------------------------------------------------------------- |
| `not-configured` | The app sets no AdMob app ID, or one that is not `ca-app-pub-…~…`                         |
| `busy`           | A full-screen ad, a consent form, or the inspector shows, or the app is not in front      |
| `not-loaded`     | `show` found no ad: `load` was not called or not finished, or the ad was shown or expired |
| `load-failed`    | No ad arrived; `errorCode` and `message` are Google's (no fill, network, invalid request) |
| `invalid-input`  | `volume` is outside 0 to 1                                                                |
| `failed`         | The ad or the form could not show, or consent could not update                            |

A `load-failed` with no fill is normal: not every request gets an ad.

## Google's policies

- **Do not click your own ads** or ask users to; use test units and test
  devices while you develop.
- **Do not cover a native ad's "Ad" badge or AdChoices icon**, which the SDK
  puts in the top right corner, and keep the whole view visible.
- **A video in a native ad needs 120 × 120 points**; give `medium` at least
  144 points of width, and `small` and `row` at least 300. An ad unit that
  should bring no video turns it off in AdMob, under the unit's media types.
  On a test ad, Google's validator can warn "MediaView is too small for video"
  about a picture in `row`. Nothing is wrong: a video ad gets its own layout.
- **Show interstitials at natural breaks**, such as between levels, never
  while the user is in the middle of something or right as the app opens.
- **A rewarded ad is the user's choice**: show it only after they tap to
  watch it.
- **Apps for children** set `childDirected` and `maxContentRating` with
  `configure`, before `start`.

## Platform notes

- **iOS** uses Google Mobile Ads 13 and User Messaging Platform 3 through
  Swift Package Manager. The module sets `GADDelayInitialization` in
  `Info.plist`, so the SDK does nothing until `start`; without it the SDK
  stops an app that has no app ID at launch.
- **Android** uses Google's Next-Gen SDK, which needs Android 7.0 (API 24) and
  compile SDK 35. Mediation adapters must be the Next-Gen ones; Google asks
  apps to exclude `play-services-ads` and `play-services-ads-lite`.
- **A banner refreshes** at the rate set for its unit in AdMob, each time
  with `onLoaded`. Android stops refreshing while the banner is off screen,
  and both platforms destroy it when its view is removed or the screen ends.
- **`consent()`** reads what the device holds without asking Google, so it
  is current only after `updateConsent` on this start.
- **`nonPersonalized`** asks for ads without personalization for one request.
  The consent form's answer applies to every request without it.
- **Reloading the JavaScript** forgets the full-screen ads `load` held; one
  that shows stays until the user closes it.
- **The web and Apple TV** have no ads; the module's members reject.

## Coming from react-native-google-mobile-ads

- The app IDs go in `crosstive.json` under `ios.infoPlist` and
  `android.metaData`, not under a `react-native-google-mobile-ads` key.
- Consent is on `GoogleMobileAds`: `updateConsent`, `showConsentForm`,
  `showPrivacyOptions`, and `consent` replace `AdsConsent`.
- A full-screen ad is a unit ID, not an object: `load(format, unitId)` and
  `show(unitId)` replace `InterstitialAd.createForAdRequest`, `addAdEventListener`,
  and the hooks. `show` waits until the ad closes and returns the reward.
- `NativeAd` is one view with four layouts, and props for the colors and fonts, instead of
  composing `NativeAdView`, `NativeAsset`, and `NativeMediaView` in
  JavaScript.
- `BannerAd` reports its height with `onLoaded`; the size names are
  `anchored-adaptive`, `inline-adaptive`, `banner`, `large-banner`, and
  `medium-rectangle`.
- `requestNonPersonalizedAdsOnly` is `nonPersonalized`, and
  `serverSideVerificationOptions` is `rewardUserId` and `rewardCustomData`.
- Ad Manager units, custom targeting, and collapsible banners are not
  supported.
