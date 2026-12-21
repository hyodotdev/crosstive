# @crosstive/google-mobile-ads

Google AdMob for React Native: banners, native ads drawn in the app's colors,
interstitial, rewarded, and app open ads, and Google's consent form.
Implemented in Swift on Google Mobile Ads 13 and in Kotlin on Google's
Next-Gen SDK, configured from `crosstive.json`.

**Works on:** iOS, Android.

```tsx
import { BannerAd, GoogleMobileAds } from "@crosstive/google-mobile-ads";

await GoogleMobileAds.updateConsent({});
const { canRequestAds } = await GoogleMobileAds.showConsentForm();
if (canRequestAds) await GoogleMobileAds.start();

const reward = await GoogleMobileAds.show(rewardedUnitId); // after `load`
<BannerAd
  unitId={bannerUnitId}
  style={{ height }}
  onLoaded={(size) => setHeight(size.height)}
/>;
```

## Install

```bash
npx crosstive add google-mobile-ads
npm install
```

Set the AdMob app ID under `ios.infoPlist.GADApplicationIdentifier` and
`android.metaData["com.google.android.gms.ads.APPLICATION_ID"]` in
`crosstive.json`, add Google's `SKAdNetworkItems` on iOS, then build the app
again: `npm run ios` or `npm run android`. The
[documentation](https://crosstive.hyo.dev/modules/google-mobile-ads) shows the
consent and start order, Google's test units, each ad format in a working
screen, and Google's policies. Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/google-mobile-ads/generated/reference.md),
which is generated from the module's Rust spec.
